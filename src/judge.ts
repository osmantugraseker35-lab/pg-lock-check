import type { Change, Column, Relation } from './catalog.ts';
import { type Blocked, blocked, sqlName } from './locks.ts';
import type { Step, Trace, Work } from './trace.ts';

export type Level = 'dur' | 'uyar' | 'bilgi';

export interface Fix {
  /** Sırayla, her biri kendi işleminde. */
  steps: string[];
  note: string | null;
  /** `steps` komutun tamamının yerine geçer. */
  replaces: boolean;
}

export interface Finding {
  code: 'uzun-kilit' | 'hata' | 'boş-sütun' | 'toplu-yazma' | 'eski-sürüm' | 'bekleme' | 'anahtar-indeksi' | 'işlem-dışı';
  level: Level;
  /** `trace.steps` içindeki sırası. */
  step: number;
  line: number;
  title: string;
  why: string;
  fix: Fix | null;
}

const ACCEPTED = /^kilit:\s*tamam\b/im;

/** Yazının Türkçesini alır, `{0}` yerlerini doldurur. Sayfa kendi sözlüğünü verir. */
export type Translate = (tr: string, ...args: (string | number)[]) => string;

const plain: Translate = (tr, ...args) => tr.replace(/\{(\d)\}/g, (_, at: string) => String(args[Number(at)]));
let t = plain;

export function judge(trace: Trace, translate = plain): Finding[] {
  t = translate;
  const findings: Finding[] = [];
  /** Dosyadan önce de var olan, yani o an kullanılan tablo. */
  const used = (table: Relation): boolean => trace.before.relations.has(table.oid);
  let waits = false;

  trace.steps.forEach((step, index) => {
    if (ACCEPTED.test(step.comment)) return;
    const add = (code: Finding['code'], level: Level, title: string, why: string, fix: Fix | null = null): void =>
      void findings.push({ code, level, step: index, line: step.line, title, why, fix });

    if (step.error !== null) {
      const outside = /^(.*) işlem içinde çalışamaz$/.exec(step.error);
      add('hata', 'dur', t('Komut hata verdi'), outside ? t('{0} işlem içinde çalışamaz', outside[1]!) : step.error);
      return;
    }

    const work = step.work.filter(({ table }) => used(table));
    // Materialized view'a uygulama zaten yazamaz.
    const closed = step.held.filter(({ table, mode }) => used(table) && blocked(mode) && (table.kind !== 'm' || blocked(mode) === 'okuma-yazma'));
    // Zaten hata verecek komutun süresi anlamsız.
    const fails = step.changes.length > 0 && step.changes.every((change) => change.kind === 'sütun-ekle' && isUnfillable(change.column));
    if (work.length > 0 && closed.length > 0 && !fails) {
      const { title, why } = describe(step, index, work, closed, trace);
      add('uzun-kilit', 'dur', title, why, repair(step, trace, closed.every(({ here }) => !here)));
    } else if (/^(update|delete|merge|with)\b/i.test(step.text)) {
      const written = work.find(({ table }) => step.held.some((each) => each.table.oid === table.oid && each.mode === 'RowExclusiveLock'));
      if (written) {
        add('toplu-yazma', 'uyar', t('{0} baştan sona okunuyor', written.table.name), t('Değişen satırlar işlem bitene kadar kilitli kalır, o satırlara yazmak isteyen herkes bekler. Koşula uyan indeks yok ya da koşul yok.'), {
          steps: [], note: t('Birincil anahtar aralıklarıyla, her seferinde birkaç bin satır değiştirip arada işlemi bitir.'), replaces: false,
        });
      }
    }

    for (const change of step.changes) {
      if (change.kind === 'tablo-ekle' || !used(change.table)) continue;
      const { table } = change;
      if (change.kind === 'sütun-ekle' && isUnfillable(change.column)) {
        const { name, type } = change.column;
        add('boş-sütun', 'dur', t('{0} doldurulamaz', `${table.name}.${bare(name)}`), t('Sütun boş olamaz ama varsayılan değeri de yok. Tabloda tek satır bile varsa komut hata verir.'), {
          steps: [`ALTER TABLE ${table.name} ADD COLUMN ${name} ${type};`], note: t('Satırları doldurduktan sonra: {0}', requireValue(table, change.column).join(' ')), replaces: false,
        });
      }
      const old = breaksOldCode(change);
      if (old) add('eski-sürüm', 'uyar', old, t('Taşıma çalışırken uygulamanın eski sürümü hâlâ ayakta. Bu adı kullanan sorguları o andan sonra hata verir.'), { steps: [], note: advice(change), replaces: false });
      if (change.kind === 'kısıt-ekle' && change.constraint.type === 'f') {
        const { columns, name } = change.constraint;
        // Sütun da indeks de aynı dosyanın başka komutunda eklenmiş olabilir, dosyanın sonundaki şemaya bakılır.
        const covered = [...trace.after.indexes.values()].some((each) => each.table === table.oid && columns.every((column) => each.columns.slice(0, columns.length).includes(column)));
        const list = columns.map((number) => trace.after.columns.get(`${table.oid}.${number}`)?.name ?? '?').join(', ');
        if (!covered && !list.includes('?')) {
          add('anahtar-indeksi', 'bilgi', t('{0} için indeks yok', name), t('Karşı tablodan her satır silindiğinde {0} baştan sona okunur.', table.name), {
            steps: [`CREATE INDEX CONCURRENTLY ON ${table.name} (${list});`], note: null, replaces: false,
          });
        }
      }
    }

    const taken = closed.find(({ here }) => here);
    if (taken && !step.lockTimeout && !waits) {
      waits = true;
      add('bekleme', 'uyar', t('{0} kilidi süresiz bekleniyor', taken.table.name), blocked(taken.mode) === 'yazma'
        ? t('{0} kilidi, tabloya yazan en uzun işlemin bitmesini bekler. O beklerken sonradan gelen yazmalar da onun arkasına dizilir.', sqlName(taken.mode))
        : t('{0} kilidi, tabloda süren en uzun sorgunun bitmesini bekler. O beklerken sonradan gelen bütün sorgular onun arkasına dizilir.', sqlName(taken.mode)), {
        steps: [`SET lock_timeout = '2s';`], note: t('Dosyanın başına koy. Kilit iki saniyede alınamazsa taşıma hata verir, sonra yeniden denersin.'), replaces: false,
      });
    }
  });

  if (trace.forcedOutside && trace.steps.some(({ outside }) => outside)) {
    const index = trace.steps.findIndex(({ outside }) => outside);
    findings.push({
      code: 'işlem-dışı', level: 'bilgi', step: index, line: trace.steps[index]!.line,
      title: t('Bu dosya tek işlemde çalışmaz'), why: t('İçinde kendi işlemini açan bir komut var. Her komut ayrı işlemde denendi. Taşıma aracında bu dosya için işlemi kapatman gerekir.'), fix: null,
    });
  }
  const order: Level[] = ['dur', 'uyar', 'bilgi'];
  return findings.sort((a, b) => a.step - b.step || order.indexOf(a.level) - order.indexOf(b.level));
}

const UNTIL: Record<Work['kind'], (table: string) => string> = {
  tarama: (table) => t('{0} baştan sona okunana kadar', table),
  'yeniden-yazma': (table) => t('{0} baştan yazılana kadar', table),
  indeks: (table) => t('{0} üzerindeki indeks kurulana kadar', table),
};

function describe(step: Step, index: number, work: Work[], closed: Step['held'], trace: Trace): { title: string; why: string } {
  const worst: Blocked = closed.some(({ mode }) => blocked(mode) === 'okuma-yazma') ? 'okuma-yazma' : 'yazma';
  // Bu komutun uğraştığı tablo başa, önceki komutlardan kapalı kalanlar sona.
  const rank = ({ table, here }: Step['held'][number]): number => (work.some((each) => each.table.oid === table.oid) ? 0 : here ? 1 : 2);
  const shown = closed.filter(({ mode }) => blocked(mode) === worst).sort((a, b) => rank(a) - rank(b));
  const names = list(shown.map(({ table }) => table.name));
  const title = worst === 'yazma' ? t('{0} yazılamaz', names) : t('{0} okunamaz ve yazılamaz', names);
  const { kind, table } = work[0]!;
  let why = t('{0} kilidi, {1} bırakılmaz. Süre tablonun büyüklüğüyle uzar.', sqlName(shown[0]!.mode), UNTIL[kind](table.name));
  if (shown.every(({ here }) => !here)) {
    const origin = trace.steps.slice(0, index).find((each) => each.transaction === step.transaction && each.held.some(({ table: held, here, mode }) => here && held.oid === shown[0]!.table.oid && blocked(mode) === worst));
    if (origin) why = t('Kilidi {0}. satırdaki komut aldı, işlem bitene kadar bırakmaz. Bu komut da {1} sürer.', origin.line, UNTIL[kind](table.name));
  }
  return { title, why };
}

function list(names: string[]): string {
  const shown = names.length > 3 ? [...names.slice(0, 2), t('{0} tablo daha', names.length - 2)] : names;
  return new Intl.ListFormat(t('tr')).format(shown);
}

/** Aynı sonuca tabloyu kapatmadan varan komutlar. */
function repair(step: Step, trace: Trace, carried: boolean): Fix {
  const own = alternative(step, trace);
  if (own.steps.length > 0 || own.note) return own;
  // Kilit önceki komuttan kalmaysa komutu ayırmak yeter. Baştan yazan komut ise kilidi tek başınayken de ister.
  const enough = carried && step.work.every(({ kind }) => kind !== 'yeniden-yazma');
  return { ...own, note: enough ? t('Bu komutu ayrı bir işleme, yani ayrı bir dosyaya al.') : t('Bu komutu ayrı bir işleme al, yükün az olduğu zamanda çalıştır.') };
}

function alternative(step: Step, trace: Trace): Fix {
  const text = step.text.trim();
  if (/^refresh\s+materialized\s+view\b/i.test(text)) {
    const view = step.held.find(({ table }) => table.kind === 'm')?.table;
    const unique = view && [...trace.before.indexes.values()].some((each) => each.table === view.oid && each.unique);
    if (unique) return { steps: [`REFRESH MATERIALIZED VIEW CONCURRENTLY ${view.name};`], note: null, replaces: true };
    return { steps: [], note: t('REFRESH MATERIALIZED VIEW CONCURRENTLY okumayı durdurmaz ama tekil (UNIQUE) bir indeks ister. Önce onu kur.'), replaces: false };
  }
  if (/^reindex\b/i.test(text)) return { steps: [`${text.replace(/^(reindex\s+(?:\([^)]*\)\s*)?(?:table|index|schema|database)\s+)/i, (kept: string) => `${kept.toUpperCase()}CONCURRENTLY `)};`], note: null, replaces: true };
  if (/^(vacuum|cluster|repack)\b/i.test(text)) return { steps: [], note: t('Yer açmak için çoğu zaman sıradan VACUUM yeter. Dosyanın gerçekten küçülmesi ya da sıralanması gerekiyorsa Postgres 19\'da REPACK (CONCURRENTLY), öncekilerde pg_repack eklentisi tabloyu yalnızca sonda kısa süre kapatır. Tabloda birincil anahtar olmalı.'), replaces: false };
  if (/\battach\s+partition\b/i.test(text)) {
    return { steps: [], note: t('Önce bağlanacak tabloya sınırını anlatan bir CHECK ekle (NOT VALID, sonra VALIDATE CONSTRAINT). Postgres kısıtı görünce tabloyu yeniden okumaz.'), replaces: false };
  }

  const steps: string[] = [];
  const notes: string[] = [];
  let left = 0;
  for (const change of step.changes) {
    const { table } = change;
    if (table.kind === 'p' && (change.kind === 'indeks-ekle' || change.kind === 'kısıt-ekle')) {
      notes.push(t('{0} bölünmüş tablo: indeksi her parçada CONCURRENTLY ile kur, ana tabloda ON ONLY ile oluşturup parçaları ATTACH PARTITION ile bağla.', table.name));
      left++;
    } else if (change.kind === 'indeks-ekle') {
      steps.push(`${concurrently(change.index.definition)};`);
    } else if (change.kind === 'kısıt-ekle') {
      const { type, name, definition } = change.constraint;
      if (type === 'c' || type === 'f') {
        steps.push(`ALTER TABLE ${table.name} ADD CONSTRAINT ${name} ${definition} NOT VALID;`, `ALTER TABLE ${table.name} VALIDATE CONSTRAINT ${name};`);
      } else if (type === 'x' || !change.index) {
        notes.push(t('EXCLUDE kısıtı tabloyu kapatmadan eklenemez. Yükün en az olduğu zamana bırak.'));
        left++;
      } else {
        const deferrable = /\)\s*(DEFERRABLE.*)$/.exec(definition)?.[1];
        steps.push(
          `${concurrently(change.index.definition)};`,
          `ALTER TABLE ${table.name} ADD CONSTRAINT ${name} ${type === 'p' ? 'PRIMARY KEY' : 'UNIQUE'} USING INDEX ${name}${deferrable ? ` ${deferrable}` : ''};`,
        );
      }
    } else if (change.kind === 'sütun-dolu') {
      // Birincil anahtar bunu kendisi istemiş olabilir, yine de önce gelmeli.
      steps.unshift(...requireValue(table, change.column));
    } else if (change.kind === 'sütun-tür') {
      notes.push(t('Yeni türde ikinci bir sütun ekle, tetikleyiciyle ikisini eşit tut, eski satırları parça parça kopyala, sonra adlarını değiştir.'));
      left++;
    } else if (change.kind === 'sütun-ekle' && change.column.default !== null && !change.column.computed && !/\bnextval\(/.test(change.column.default)) {
      const { name, type, default: value } = change.column;
      steps.push(`ALTER TABLE ${table.name} ADD COLUMN ${name} ${type};`, `ALTER TABLE ${table.name} ALTER COLUMN ${name} SET DEFAULT ${value};`);
      notes.push(change.column.notNull
        ? t('Varsayılan değer her satır için ayrı hesaplandığından tablo baştan yazılıyor. Eski satırları sonra parça parça doldur, en son sütunu zorunlu yap.')
        : t('Varsayılan değer her satır için ayrı hesaplandığından tablo baştan yazılıyor. Eski satırları sonra parça parça doldur.'));
      left++;
    } else if (change.kind === 'sütun-ekle') {
      if (step.changes.length === 1) notes.push(t('Sütunu önce boş ekle, eski satırları parça parça doldur, üretimi ve kısıtları sonra ekle.'));
      left++;
    } else {
      left++;
    }
  }
  if (steps.length > 0 && left > 0 && notes.length === 0) notes.push(t('Komuttaki öbür değişiklikler ayrı bir komut olarak kalabilir.'));
  return { steps, note: notes.join(' ') || null, replaces: steps.length > 0 && left === 0 };
}

/** Sütunu, tabloyu tam kilit altında okutmadan zorunlu yapar. */
function requireValue(table: Relation, column: Column): string[] {
  const check = quote(`${bare(table.name.split('.').at(-1)!)}_${bare(column.name)}_dolu`);
  return [
    `ALTER TABLE ${table.name} ADD CONSTRAINT ${check} CHECK (${column.name} IS NOT NULL) NOT VALID;`,
    `ALTER TABLE ${table.name} VALIDATE CONSTRAINT ${check};`,
    `ALTER TABLE ${table.name} ALTER COLUMN ${column.name} SET NOT NULL;`,
    `ALTER TABLE ${table.name} DROP CONSTRAINT ${check};`,
  ];
}

function concurrently(definition: string): string {
  return definition.replace(/^CREATE (UNIQUE )?INDEX /, 'CREATE $1INDEX CONCURRENTLY ');
}

function isUnfillable({ notNull, default: value, computed }: Column): boolean {
  return notNull && value === null && !computed;
}

function breaksOldCode(change: Change): string | null {
  switch (change.kind) {
    case 'tablo-sil': return t('{0} siliniyor', change.table.name);
    case 'tablo-ad': return t('{0} tablosunun adı {1} oluyor', change.from, change.table.name);
    case 'sütun-sil': return t('{0} siliniyor', `${change.table.name}.${bare(change.column.name)}`);
    case 'sütun-ad': return t('{0} sütununun adı {1} oluyor', `${change.table.name}.${bare(change.from)}`, bare(change.column.name));
    default: return null;
  }
}

function advice({ kind }: Change): string {
  if (kind === 'tablo-sil' || kind === 'sütun-sil') return t('Önce kullanmayan sürümü yayınla, silmeyi bir sonraki yayına bırak.');
  if (kind === 'tablo-ad') return t('Eski adla bir view bırak, uygulama yeni ada geçince view\'ı sil.');
  return t('Yeni adla ikinci bir sütun ekle, ikisine birden yaz, eski sütunu sonraki yayında sil.');
}

function bare(name: string): string {
  return name.startsWith('"') ? name.slice(1, -1).replaceAll('""', '"') : name;
}

function quote(name: string): string {
  return /^[a-z_][a-z0-9_]*$/.test(name) ? name : `"${name.replaceAll('"', '""')}"`;
}
