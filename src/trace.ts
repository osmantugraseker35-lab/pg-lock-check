import { type Catalog, type Change, compare, readCatalog, type Relation } from './catalog.ts';
import { type Mode, stronger } from './locks.ts';
import { split, type Statement } from './split.ts';

/** PGlite'ın kullanılan kısmı. */
export interface Database {
  exec(sql: string): Promise<unknown>;
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

export interface Migration {
  name: string;
  sql: string;
  /** Dosya tek işlemde mi çalışır. `BEGIN` içeren dosya kendi sınırlarını çizer. */
  transactional: boolean;
}

/** Tablonun büyüklüğüyle uzayan iş. */
export interface Work {
  table: Relation;
  kind: 'tarama' | 'yeniden-yazma' | 'indeks';
}

export interface Step extends Statement {
  /** Aynı numaralı komutlar aynı işlemdedir. */
  transaction: number;
  /** Komut bittiğinde işlemin tablo başına tuttuğu en güçlü kilit. `here`: bu komut aldı. Tabloyu kapatan indeks kilidi tablosuna yazılır. */
  held: { table: Relation; mode: Mode; here: boolean }[];
  work: Work[];
  changes: Change[];
  /** Komut işlem içinde çalışmıyor, kilidi gözlenemedi. */
  outside: boolean;
  lockTimeout: boolean;
  error: string | null;
}

export interface Trace {
  name: string;
  steps: Step[];
  /** Dosya çalışmadan önceki şema. */
  before: Catalog;
  after: Catalog;
  /** Tek işlemde çalışamadığı için her komut ayrı işlemde denendi. */
  forcedOutside: boolean;
}

interface PgError extends Error {
  code?: string;
}

const ACTIVE_TRANSACTION = '25001';
const UNDEFINED_OBJECT = '42704';
const READS_ROWS = /^(insert|update|delete|merge|select|with)\b/i;

const LOCKS = `select relation::bigint as oid, mode from pg_locks where pid = pg_backend_pid() and granted and locktype = 'relation'`;

export class Tracer {
  private readonly db: Database;
  private transaction = 0;

  /** Açık işlemden önceki şema. Başka bağlantılar işlem bitene kadar bunu görür. */
  private committed: Catalog | null = null;

  constructor(db: Database) {
    this.db = db;
  }

  /** Ölçmeden çalıştırır: var olan şema ya da eski dosyalar. */
  async apply({ name, sql }: Pick<Migration, 'name' | 'sql'>): Promise<void> {
    for (const statement of split(sql)) {
      try {
        await this.run(statement.text);
      } catch (error) {
        await this.db.exec('rollback').catch(() => {});
        throw new Error(`${name}:${statement.line}: ${(error as Error).message}`, { cause: error });
      }
    }
  }

  async trace(migration: Migration): Promise<Trace> {
    const before = await readCatalog(this.db);
    const statements = split(migration.sql);
    const explicit = statements.some(({ text }) => boundary(text) === 'begin');
    if (migration.transactional && !explicit) {
      this.committed = before;
      const steps = await this.together(statements);
      this.committed = null;
      if (steps) return { name: migration.name, steps, before, after: await readCatalog(this.db), forcedOutside: false };
    }
    const steps = await this.apart(statements);
    return { name: migration.name, steps, before, after: await readCatalog(this.db), forcedOutside: migration.transactional && !explicit };
  }

  /** Dosyanın tamamı tek işlemde. İşlem içinde çalışamayan komut varsa geri alır ve `null` döner. */
  private async together(statements: Statement[]): Promise<Step[] | null> {
    this.transaction++;
    await this.db.exec('begin');
    const steps: Step[] = [];
    for (const statement of statements) {
      const step = await this.inside(statement);
      if (step === null || step.error !== null) {
        await this.db.exec('rollback');
        return step && [...steps, step];
      }
      steps.push(step);
    }
    await this.db.exec('commit');
    return steps;
  }

  /** Her komut kendi işleminde, `BEGIN` ile `COMMIT` arası birlikte. */
  private async apart(statements: Statement[]): Promise<Step[]> {
    const steps: Step[] = [];
    let open = false;
    for (const statement of statements) {
      const edge = boundary(statement.text);
      if (edge === 'begin' || (edge !== null && open)) {
        await this.db.exec(statement.text);
        open = edge === 'begin';
        this.committed = open ? await readCatalog(this.db) : null;
        if (open) this.transaction++;
        continue;
      }
      if (!open) {
        this.transaction++;
        await this.db.exec('begin');
      }
      let step = await this.inside(statement);
      if (step === null) {
        await this.db.exec('rollback');
        step = open ? { ...this.blank(statement), error: `${firstWords(statement.text)} işlem içinde çalışamaz` } : await this.outside(statement);
      } else if (step.error !== null) {
        await this.db.exec('rollback');
      } else if (!open) {
        await this.db.exec('commit');
      }
      steps.push(step);
      if (step.error !== null) return steps;
    }
    if (open) await this.db.exec('commit');
    return steps;
  }

  private async inside(statement: Statement): Promise<Step | null> {
    if (REPACK_CONCURRENTLY.test(statement.text)) return null;
    const before = await readCatalog(this.db);
    const heldBefore = await this.locks();
    // Boş tabloda planlayıcı hep baştan sona okur. Kapatılınca geriye yalnızca indeksi olmayanlar kalır.
    const rows = READS_ROWS.test(statement.text);
    try {
      if (rows) await this.db.exec('set local enable_seqscan = off');
      await this.run(statement.text, true);
      if (rows) await this.db.exec('set local enable_seqscan to default');
    } catch (error) {
      if ((error as PgError).code === ACTIVE_TRANSACTION) return null;
      return { ...this.blank(statement), error: (error as Error).message };
    }
    const after = await readCatalog(this.db);
    const held = new Map<number, { mode: Mode; here: boolean }>();
    for (const [key, { oid, mode }] of await this.locks()) {
      const relation = before.relations.get(oid) ?? after.relations.get(oid);
      if (!relation) continue;
      let table = oid;
      if (relation.table !== null) {
        // Her sorgu tablonun bütün indekslerini de kilitler, tek indeksin kapanması tabloyu kapatır.
        // Bu işlemde kurulan indeksi ise başkası henüz görmez.
        if (mode !== 'AccessExclusiveLock' || !(this.committed ?? before).relations.has(oid)) continue;
        table = relation.table;
      }
      const known = held.get(table);
      if (!known || (known.mode !== mode && stronger(known.mode, mode) === mode)) held.set(table, { mode, here: !heldBefore.has(key) });
    }
    return {
      ...this.blank(statement),
      lockTimeout: (await this.db.query<{ on: boolean }>(`select setting::int > 0 as on from pg_settings where name = 'lock_timeout'`)).rows[0]!.on,
      held: [...held].flatMap(([oid, lock]) => {
        const table = after.relations.get(oid) ?? before.relations.get(oid);
        return table && 'rpm'.includes(table.kind) ? [{ table, ...lock }] : [];
      }),
      work: workBetween(before, after, /^truncate\b/i.test(statement.text)),
      changes: compare(before, after),
    };
  }

  /** `CONCURRENTLY` ve `VACUUM` gibi komutlar kendi işlemlerini açar, kilitleri dışarıdan görünmez. */
  private async outside(statement: Statement): Promise<Step> {
    // Arka plan işçisi ister, PGlite'ta yok. Şemayı değiştirmediği için atlanabilir.
    if (REPACK_CONCURRENTLY.test(statement.text)) return { ...this.blank(statement), outside: true };
    const before = await readCatalog(this.db);
    try {
      await this.run(statement.text);
    } catch (error) {
      return { ...this.blank(statement), outside: true, error: (error as Error).message };
    }
    const after = await readCatalog(this.db);
    const work = workBetween(before, after, false);
    const changes = compare(before, after);
    // Tabloyu baştan yazan (VACUUM FULL) tam kilit ister, ötekiler okumayı ve yazmayı durdurmayan kilitle çalışır.
    const rewritten = work.filter(({ kind }) => kind === 'yeniden-yazma').map(({ table }) => table);
    return { ...this.blank(statement), outside: true, held: rewritten.map((table) => ({ table, mode: 'AccessExclusiveLock', here: true })), work: work.filter(({ table }) => rewritten.includes(table)), changes };
  }

  private blank(statement: Statement): Step {
    return { ...statement, transaction: this.transaction, held: [], work: [], changes: [], outside: false, lockTimeout: false, error: null };
  }

  private async locks(): Promise<Map<string, { oid: number; mode: Mode }>> {
    const { rows } = await this.db.query<{ oid: number; mode: Mode }>(LOCKS);
    return new Map(rows.map((row) => [`${row.oid} ${row.mode}`, row]));
  }

  /** Şemada adı geçen ama burada olmayan roller yolda oluşturulur. */
  private async run(sql: string, inTransaction = false): Promise<void> {
    // Dosyanın kendi kayıt noktaları araya girenin içinde kalmasın.
    if (/^(savepoint|release|rollback)\b/i.test(sql)) return void (await this.db.exec(sql));
    for (;;) {
      if (inTransaction) await this.db.exec('savepoint kilit');
      try {
        await this.db.exec(sql);
        if (inTransaction) await this.db.exec('release savepoint kilit');
        return;
      } catch (error) {
        const role = (error as PgError).code === UNDEFINED_OBJECT ? /^role "(.+)" does not exist$/.exec((error as Error).message)?.[1] : undefined;
        if (role === undefined) throw error;
        if (inTransaction) await this.db.exec('rollback to savepoint kilit');
        await this.db.exec(`create role "${role.replaceAll('"', '""')}"`);
      }
    }
  }
}

const REPACK_CONCURRENTLY = /^repack\s*\([^)]*\bconcurrently\b(?!\s*(false|off|0)\b)/i;

/** İşlem sınırı koyan komutlar. */
function boundary(sql: string): 'begin' | 'end' | null {
  if (/^(begin|start\s+transaction)\b/i.test(sql)) return 'begin';
  return /^(commit|end|rollback|abort)\b(?!\s+((work|transaction)\s+)?(to|prepared)\b)/i.test(sql) ? 'end' : null;
}

function firstWords(sql: string): string {
  return sql.split(/\s+/).slice(0, 3).join(' ').toUpperCase();
}

function workBetween(before: Catalog, after: Catalog, truncated: boolean): Work[] {
  const work: Work[] = [];
  for (const now of after.relations.values()) {
    const old = before.relations.get(now.oid);
    if (!old || truncated) continue;
    if ('rm'.includes(now.kind)) {
      if (old.file !== now.file) work.push({ table: now, kind: 'yeniden-yazma' });
      else if (now.scans > old.scans) work.push({ table: now, kind: 'tarama' });
    } else if (now.kind === 'i' && old.file !== now.file && now.table !== null) {
      const table = after.relations.get(now.table)!;
      if (before.relations.get(table.oid)?.file === table.file) work.push({ table, kind: 'indeks' });
    }
  }
  for (const index of after.indexes.values()) {
    const table = after.relations.get(index.table);
    const rebuilt = table && (before.relations.get(table.oid)?.file ?? -1) !== table.file;
    if (table && !rebuilt && !before.indexes.has(index.oid) && 'rm'.includes(table.kind)) work.push({ table, kind: 'indeks' });
  }
  // Aynı tablo için en ağır iş kalsın.
  const weight = { tarama: 0, indeks: 1, 'yeniden-yazma': 2 };
  const heaviest = new Map<number, Work>();
  for (const each of work) if (!heaviest.has(each.table.oid) || weight[each.kind] > weight[heaviest.get(each.table.oid)!.kind]) heaviest.set(each.table.oid, each);
  return [...heaviest.values()];
}
