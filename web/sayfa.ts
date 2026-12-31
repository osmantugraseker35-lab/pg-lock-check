import type { Relation } from '../src/catalog.ts';
import type { Finding } from '../src/judge.ts';
import { type Blocked, blocked } from '../src/locks.ts';
import type { Step, Trace } from '../src/trace.ts';
import type { Reply, Request } from './isci.ts';
import { keeper } from './kayitlar.ts';
import { SAMPLES, SCHEMA } from './ornekler.ts';

const find = <T extends HTMLElement>(id: string): T => document.querySelector<T>(`#${id}`)!;
const [migration, schema, single, sample] = [find<HTMLTextAreaElement>('tasima'), find<HTMLTextAreaElement>('sema'), find<HTMLInputElement>('tek'), find<HTMLSelectElement>('ornek')];
const [status, progress, chart, legend, share] = [find('durum'), find<HTMLProgressElement>('indirme'), find('cizelge'), find('anahtar'), find<HTMLButtonElement>('paylas')];

/** Bu kadar sürede bitmeyen SQL bitmeyecektir. */
const PATIENCE = 20_000;

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}

let worker = start();
let ready = false;
let asked = false;
let latest = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function start(): Worker {
  const made = new Worker(new URL('isci.js', import.meta.url), { type: 'module' });
  made.addEventListener('message', ({ data }: MessageEvent<Reply>) => receive(data));
  made.addEventListener('error', () => receive({ kind: 'açılamadı', message: 'işçi yüklenemedi' }));
  return made;
}

function run(): void {
  const request: Request = { id: ++latest, schema: schema.value, sql: migration.value, transactional: single.checked };
  worker.postMessage(request);
  asked = true;
  if (ready) wait();
}

function wait(): void {
  clearTimeout(timer);
  timer = setTimeout(() => {
    worker.terminate();
    ready = asked = false;
    show(null, `SQL ${PATIENCE / 1000} saniyede bitmedi, durduruldu.`);
    worker = start();
  }, PATIENCE);
}

function receive(reply: Reply): void {
  if (reply.kind === 'iniyor') {
    // Durdurulan işçinin yerine açılan, sessizce açılır.
    if (progress.hidden) return;
    progress.max = reply.total;
    progress.value = reply.loaded;
    const megabytes = (bytes: number): string => (bytes / 1e6).toLocaleString('tr', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    status.textContent = reply.loaded < reply.total ? `Postgres iniyor: ${megabytes(reply.loaded)} / ${megabytes(reply.total)} MB` : (document.documentElement.lang === "en" ? "Starting PostgreSQL" : 'Postgres açılıyor');
  } else if (reply.kind === 'hazır') {
    ready = true;
    progress.hidden = true;
    if (asked) wait();
  } else if (reply.kind === 'açılamadı') {
    progress.hidden = true;
    show(null, `Postgres açılamadı: ${reply.message}. Sayfayı yenileyip yeniden dene.`);
  } else if (reply.id === latest) {
    clearTimeout(timer);
    asked = false;
    if (reply.kind === 'şema-hatası') show(null, `Var olan şema kurulamadı. ${reply.message}`);
    else show(reply, summary(reply.trace, reply.findings) + (reply.missing.length > 0 ? ` Bu sayfada bulunmayan eklenti atlandı: ${reply.missing.join(', ')}.` : ''));
  }
}

function summary({ steps }: Trace, findings: Finding[]): string {
  if (steps.length === 0) return (document.documentElement.lang === "en" ? "The migration file is empty." : 'Taşıma dosyası boş.');
  if (steps.at(-1)!.error) return 'Dosya hata verdi, bu yüzden hiçbir değişikliği kalıcı olmaz.';
  const stops = findings.filter(({ level }) => level === 'dur').length;
  if (stops > 0) return `${stops} komut tabloyu büyüklüğüyle uzayan bir süre kapatıyor ya da dolu tabloda hata veriyor.`;
  return findings.length > 0 ? 'Uzun süren kapanma yok. Yine de bakılacak yerler var.' : (document.documentElement.lang === "en" ? "No long-running locks." : 'Uzun süren kapanma yok.');
}

function show(result: { trace: Trace; findings: Finding[] } | null, message: string): void {
  status.textContent = message;
  const drawn = result && result.trace.steps.length > 0;
  chart.hidden = legend.hidden = !drawn;
  chart.replaceChildren(...(drawn ? [draw(result.trace, result.findings)] : []));
}

/** Zaman yukarıdan aşağı akar. Her tablo iki şeritli bir yol: solda okuma, sağda yazma. */
function draw(trace: Trace, findings: Finding[]): HTMLElement {
  const roads = new Map<number, Relation>();
  for (const { held, work } of trace.steps) {
    for (const { table } of [...held.filter(({ mode }) => mode !== 'AccessShareLock'), ...work]) if (trace.before.relations.has(table.oid)) roads.set(table.oid, trace.before.relations.get(table.oid)!);
  }
  const head = make('tr', '', make('th', 'komut', 'Komut'), ...[...roads.values()].map(({ name }) => {
    const cell = make('th', '', make('span', 'tablo', name), make('span', 'yonler', make('span', '', 'okuma'), make('span', '', 'yazma')));
    cell.scope = 'col';
    return cell;
  }));
  const table = make('table', '', make('thead', '', head));
  const cells = new Map<number, { cell: HTMLTableCellElement; closed: Blocked }>();
  const addRow = (step: Step | null, className: string, first: HTMLElement): void => {
    const row = make('tr', className, first);
    for (const oid of roads.keys()) {
      const mode = step?.held.find(({ table }) => table.oid === oid)?.mode;
      const closed = mode ? blocked(mode) : null;
      const above = cells.get(oid);
      // Süren kilit tek hücre olur, bariyer satır aralarında bölünmez.
      if (above?.closed === closed) above.cell.rowSpan++;
      else {
        const cell = road(closed);
        cells.set(oid, { cell, closed });
        row.append(cell);
      }
    }
    table.tBodies[table.tBodies.length - 1]!.append(row);
  };
  trace.steps.forEach((step, index) => {
    if (index === 0 || trace.steps[index - 1]!.transaction !== step.transaction) {
      table.append(make('tbody'));
      cells.clear();
    }
    addRow(step, '', describe(step, findings.filter((each) => each.step === index)));
    if (trace.steps[index + 1]?.transaction !== step.transaction && !step.outside) addRow(null, 'son', make('td', 'komut', step.error ? 'ROLLBACK' : 'COMMIT'));
  });
  return table;
}

function road(closed: Blocked): HTMLTableCellElement {
  const state = closed === 'okuma-yazma' ? 'okunamaz, yazılamaz' : closed ? 'okunur, yazılamaz' : 'açık';
  const cell = make('td', 'yol', make('span', 'gizli', state));
  if (closed) cell.append(make('span', closed === 'okuma-yazma' ? 'bariyer' : 'bariyer yazma'));
  return cell;
}

function describe(step: Step, findings: Finding[]): HTMLElement {
  const cell = make('th', 'komut', make('pre', '', step.text));
  cell.scope = 'row';
  for (const finding of findings) {
    const { level, title, why, fix } = finding;
    const box = make('div', `bulgu ${level}`, make('h3', '', title), make('p', '', why));
    if (fix?.steps.length) box.append(make('pre', 'oneri', fix.steps.join('\n')));
    if (fix?.note) box.append(make('p', '', fix.note));
    if (fix?.replaces) {
      const button = make('button', '', (document.documentElement.lang === "en" ? "Replace with this" : 'Bununla değiştir'));
      button.type = 'button';
      button.addEventListener('click', () => replace(step, fix.steps));
      box.append(button);
    }
    cell.append(box);
  }
  return cell;
}

/** Öneri ancak komutlar ayrı işlemlerdeyken işe yarar. */
function replace({ start: from, text }: Step, steps: string[]): void {
  const after = migration.value.slice(from + text.length).replace(/^\s*;/, '');
  migration.value = migration.value.slice(0, from) + steps.join('\n') + after;
  single.checked = false;
  run();
  status.scrollIntoView({ block: 'nearest' });
}

async function pack(): Promise<string> {
  const text = JSON.stringify([migration.value, schema.value, single.checked]);
  const bytes = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

async function unpack(hash: string): Promise<boolean> {
  try {
    const bytes = Uint8Array.from(atob(hash.replaceAll('-', '+').replaceAll('_', '/')), (letter) => letter.charCodeAt(0));
    const read = JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()) as unknown;
    if (!Array.isArray(read) || typeof read[0] !== 'string' || typeof read[1] !== 'string') return false;
    [migration.value, schema.value, single.checked] = [read[0], read[1], read[2] !== false];
    return true;
  } catch {
    return false;
  }
}

sample.append(...SAMPLES.map(([name], i) => new Option(name, String(i))));
/** Seçim kutusunda duran örnek. Elle yazılınca sonuncusu, "Kendi dosyan". */
let chosen = '0';
const own = (): void => {
  sample.selectedIndex = SAMPLES.length - 1;
  chosen = sample.value;
};

interface Work {
  sql: string;
  schema: string;
  single: boolean;
}

const kept = keeper<Work>({
  key: 'kilit',
  extension: '.sql',
  accept: '.sql,.txt,text/plain',
  suggest: document.documentElement.lang === 'en' ? 'migration' : 'taşıma',
  current: () => ({ sql: migration.value, schema: schema.value, single: single.checked }),
  open: (work) => {
    [migration.value, schema.value, single.checked] = [work.sql, work.schema, work.single];
    own();
    run();
  },
  toFile: ({ sql }) => sql,
  fromFile: (sql) => ({ sql, schema: schema.value, single: single.checked }),
});
find('dugmeler').prepend(...kept.buttons);

const schemaFile = find<HTMLInputElement>('sema-dosya');
find('sema-ac').addEventListener('click', () => schemaFile.click());
schemaFile.addEventListener('change', async () => {
  const text = await schemaFile.files?.[0]?.text();
  schemaFile.value = '';
  if (text === undefined) return;
  schema.value = text;
  own();
  run();
});

sample.addEventListener('change', () => {
  const wanted = sample.value;
  sample.value = chosen;
  kept.leave(() => {
    chosen = sample.value = wanted;
    [migration.value, schema.value, single.checked] = [SAMPLES[Number(wanted)]![1], SCHEMA, true];
    kept.forget();
    run();
  });
});
let typing: ReturnType<typeof setTimeout> | undefined;
for (const field of [migration, schema]) {
  field.addEventListener('input', () => {
    own();
    clearTimeout(typing);
    typing = setTimeout(run, 400);
  });
}
single.addEventListener('change', run);
share.addEventListener('click', async () => {
  history.replaceState(null, '', `#${await pack()}`);
  const label = share.textContent;
  try {
    await navigator.clipboard.writeText(location.href);
    share.textContent = (document.documentElement.lang === "en" ? "Copied" : 'Kopyalandı');
  } catch {
    share.textContent = (document.documentElement.lang === "en" ? "Copy from the address bar" : 'Adres çubuğundan kopyala');
  }
  setTimeout(() => (share.textContent = label), 2000);
});

if (location.hash.length > 1 && (await unpack(location.hash.slice(1)))) own();
else {
  [migration.value, schema.value] = [SAMPLES[0]![1], SCHEMA];
  kept.forget();
}
run();
