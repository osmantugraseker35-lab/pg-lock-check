import type { Database } from './trace.ts';

export interface Relation {
  oid: number;
  /** SQL'de yazılacak hâli, gerekiyorsa şemalı ve tırnaklı. */
  name: string;
  /** r tablo, p bölünmüş tablo, m materialized view, i/I indeks, v view, S sequence */
  kind: string;
  /** Diskteki dosya. Değiştiyse içerik baştan yazılmıştır. */
  file: number;
  /** İndeksin tablosu. */
  table: number | null;
  /** Bu işlemde baştan sona kaç kez okunduğu. */
  scans: number;
}

export interface Column {
  table: number;
  number: number;
  name: string;
  type: string;
  notNull: boolean;
  default: string | null;
  /** Değerini kendisi üretir: identity ya da generated. */
  computed: boolean;
}

export interface Constraint {
  oid: number;
  table: number;
  name: string;
  /** c check, f foreign key, u unique, p primary key, x exclude */
  type: string;
  valid: boolean;
  definition: string;
  index: number | null;
  references: number | null;
  columns: number[];
}

export interface Index {
  oid: number;
  table: number;
  definition: string;
  unique: boolean;
  valid: boolean;
  columns: number[];
}

export interface Catalog {
  relations: Map<number, Relation>;
  columns: Map<string, Column>;
  constraints: Map<number, Constraint>;
  indexes: Map<number, Index>;
}

const QUERY = `
with rel as (
  select c.* from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast') and n.nspname not like 'pg\\_temp%'
)
select json_build_object(
  'relations', (select coalesce(json_agg(json_build_object(
      'oid', r.oid::bigint, 'name', r.oid::regclass::text, 'kind', r.relkind, 'file', r.relfilenode::bigint,
      'table', i.indrelid::bigint, 'scans', case when r.relkind in ('r', 'm') then pg_stat_get_xact_numscans(r.oid) else 0 end)), '[]')
    from rel r left join pg_index i on i.indexrelid = r.oid),
  'columns', (select coalesce(json_agg(json_build_object(
      'table', a.attrelid::bigint, 'number', a.attnum, 'name', quote_ident(a.attname), 'type', format_type(a.atttypid, a.atttypmod),
      'notNull', a.attnotnull, 'default', pg_get_expr(d.adbin, d.adrelid), 'computed', a.attidentity <> '' or a.attgenerated <> '')), '[]')
    from pg_attribute a join rel r on r.oid = a.attrelid left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where a.attnum > 0 and not a.attisdropped and r.relkind in ('r', 'p')),
  'constraints', (select coalesce(json_agg(json_build_object(
      'oid', k.oid::bigint, 'table', k.conrelid::bigint, 'name', quote_ident(k.conname), 'type', k.contype, 'valid', k.convalidated,
      'definition', pg_get_constraintdef(k.oid), 'index', nullif(k.conindid::bigint, 0), 'references', nullif(k.confrelid::bigint, 0), 'columns', k.conkey)), '[]')
    from pg_constraint k join rel r on r.oid = k.conrelid where k.contype in ('c', 'f', 'u', 'p', 'x')),
  'indexes', (select coalesce(json_agg(json_build_object(
      'oid', i.indexrelid::bigint, 'table', i.indrelid::bigint, 'definition', pg_get_indexdef(i.indexrelid),
      'unique', i.indisunique, 'valid', i.indisvalid, 'columns', i.indkey::int2[])), '[]')
    from pg_index i join rel r on r.oid = i.indrelid)
)::text as catalog`;

export async function readCatalog(db: Database): Promise<Catalog> {
  const { rows } = await db.query<{ catalog: string }>(QUERY);
  const read = JSON.parse(rows[0]!.catalog) as { relations: Relation[]; columns: Column[]; constraints: Constraint[]; indexes: Index[] };
  return {
    relations: new Map(read.relations.map((each) => [each.oid, each])),
    columns: new Map(read.columns.map((each) => [`${each.table}.${each.number}`, each])),
    constraints: new Map(read.constraints.map((each) => [each.oid, each])),
    indexes: new Map(read.indexes.map((each) => [each.oid, each])),
  };
}

export type Change =
  | { kind: 'tablo-ekle'; table: Relation }
  | { kind: 'tablo-sil'; table: Relation }
  | { kind: 'tablo-ad'; table: Relation; from: string }
  | { kind: 'sütun-ekle'; table: Relation; column: Column }
  | { kind: 'sütun-sil'; table: Relation; column: Column }
  | { kind: 'sütun-ad'; table: Relation; column: Column; from: string }
  | { kind: 'sütun-tür'; table: Relation; column: Column; from: string }
  | { kind: 'sütun-dolu'; table: Relation; column: Column }
  | { kind: 'kısıt-ekle'; table: Relation; constraint: Constraint; index: Index | null }
  | { kind: 'kısıt-doğrula'; table: Relation; constraint: Constraint }
  | { kind: 'indeks-ekle'; table: Relation; index: Index }
  | { kind: 'indeks-sil'; table: Relation; name: string };

const TABLES = 'rpm';

/** Komuttan önceki ve sonraki şema arasındaki farklar. */
export function compare(before: Catalog, after: Catalog): Change[] {
  const changes: Change[] = [];
  for (const table of after.relations.values()) {
    if (!TABLES.includes(table.kind)) continue;
    const old = before.relations.get(table.oid);
    if (!old) changes.push({ kind: 'tablo-ekle', table });
    else if (old.name !== table.name) changes.push({ kind: 'tablo-ad', table, from: old.name });
  }
  for (const table of before.relations.values()) if (TABLES.includes(table.kind) && !after.relations.has(table.oid)) changes.push({ kind: 'tablo-sil', table });

  /** İki şemada da olan tablo. */
  const kept = (oid: number): Relation | null => (before.relations.has(oid) ? after.relations.get(oid) ?? null : null);
  for (const [key, column] of after.columns) {
    const table = kept(column.table);
    if (!table) continue;
    const old = before.columns.get(key);
    if (!old) {
      changes.push({ kind: 'sütun-ekle', table, column });
      continue;
    }
    if (old.name !== column.name) changes.push({ kind: 'sütun-ad', table, column, from: old.name });
    if (old.type !== column.type) changes.push({ kind: 'sütun-tür', table, column, from: old.type });
    if (!old.notNull && column.notNull) changes.push({ kind: 'sütun-dolu', table, column });
  }
  for (const [key, column] of before.columns) {
    const table = kept(column.table);
    if (table && !after.columns.has(key)) changes.push({ kind: 'sütun-sil', table, column });
  }
  const backing = new Set<number>();
  for (const constraint of after.constraints.values()) {
    const table = kept(constraint.table);
    const old = before.constraints.get(constraint.oid);
    if (!table || (old && old.valid === constraint.valid)) continue;
    if (old) {
      changes.push({ kind: 'kısıt-doğrula', table, constraint });
      continue;
    }
    // Yabancı anahtarda `index` karşı tablonun indeksidir.
    const index = constraint.type !== 'f' && constraint.index !== null && !before.indexes.has(constraint.index) ? after.indexes.get(constraint.index)! : null;
    if (index) backing.add(index.oid);
    changes.push({ kind: 'kısıt-ekle', table, constraint, index });
  }
  for (const index of after.indexes.values()) {
    const table = kept(index.table);
    if (table && !before.indexes.has(index.oid) && !backing.has(index.oid)) changes.push({ kind: 'indeks-ekle', table, index });
  }
  for (const index of before.indexes.values()) {
    const table = kept(index.table);
    if (table && !after.indexes.has(index.oid)) changes.push({ kind: 'indeks-sil', table, name: before.relations.get(index.oid)!.name });
  }
  return changes;
}
