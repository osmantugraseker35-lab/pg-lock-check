/** Postgres bu işçide çalışır, sayfa donmaz. */
import { type Extensions, PGlite } from '@electric-sql/pglite';

import { extensionNames, withoutExtensions } from '../src/extensions.ts';
import { type Finding, judge } from '../src/judge.ts';
import { forward } from '../src/split.ts';
import { type Trace, Tracer } from '../src/trace.ts';

export interface Request {
  id: number;
  schema: string;
  sql: string;
  transactional: boolean;
}

export type Reply =
  | { kind: 'iniyor'; loaded: number; total: number }
  | { kind: 'hazır'; version: string }
  | { kind: 'sonuç'; id: number; trace: Trace; findings: Finding[]; missing: string[] }
  | { kind: 'şema-hatası'; id: number; message: string }
  | { kind: 'açılamadı'; message: string };

const send = (reply: Reply): void => postMessage(reply);

/** Derlemede yerine konur: sıkıştırılmış dosya boyları. */
declare const SIZES: Record<string, number>;
/** Yanında dağıtılan eklentilerin adları. */
declare const EXTENSIONS: string[];
let loaded = 0;

async function fetchGzip(name: string): Promise<ArrayBuffer> {
  const response = await fetch(new URL(`${name}.gz`, import.meta.url));
  if (!response.ok || !response.body) throw new Error(`${name} indirilemedi (${response.status})`);
  const total = Object.values(SIZES).reduce((sum, size) => sum + size, 0);
  const counted = response.body.pipeThrough(new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(part, controller) {
      loaded += part.length;
      send({ kind: 'iniyor', loaded: Math.min(loaded, total), total });
      controller.enqueue(part);
    },
  }));
  return new Response(counted.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

const parts = Promise.all([
  fetchGzip('pglite.wasm').then((bytes) => WebAssembly.compile(bytes)),
  fetchGzip('initdb.wasm').then((bytes) => WebAssembly.compile(bytes)),
  fetchGzip('pglite.data').then((bytes) => new Blob([bytes])),
]);
const installed = new Set<string>();

async function open(): Promise<PGlite> {
  const [pgliteWasmModule, initdbWasmModule, fsBundle] = await parts;
  const extensions: Extensions = Object.fromEntries(Array.from(installed, (name) => [name.replaceAll('-', '_'), {
    name, setup: async () => ({ bundlePath: new URL(`eklenti/${name}.tar.gz`, import.meta.url) }),
  }]));
  const db = await PGlite.create({ pgliteWasmModule, initdbWasmModule, fsBundle, extensions });
  const { rows } = await db.query<{ version: string }>(`select current_setting('server_version') as version`);
  send({ kind: 'hazır', version: rows[0]!.version.split(' ')[0]! });
  return db;
}

const EMPTY = `
rollback;
reset all;
do $$ declare name text; begin
  for name in select nspname from pg_namespace where nspname <> 'information_schema' and nspname not like 'pg\\_%' loop
    execute format('drop schema %I cascade', name);
  end loop;
  create schema public;
end $$;`;

let database = open();

/** Eklenti yalnızca açılışta yüklenebiliyor, yenisi gerekince Postgres baştan açılır. */
async function withExtensions(names: string[]): Promise<PGlite> {
  const fresh = names.filter((name) => !installed.has(name));
  if (fresh.length > 0) {
    const old = await database;
    for (const name of fresh) installed.add(name);
    database = open();
    await database;
    await old.close();
  }
  return database;
}

database.catch((error: Error) => send({ kind: 'açılamadı', message: error.message }));

let queue: Promise<void> = Promise.resolve();
let newest = 0;

addEventListener('message', ({ data }: MessageEvent<Request>) => {
  newest = data.id;
  queue = queue.then(() => answer(data)).catch((error: Error) => send({ kind: 'şema-hatası', id: data.id, message: error.message }));
});

async function answer({ id, schema, sql, transactional }: Request): Promise<void> {
  await database;
  // Yazarken biriken eski istekler atlanır.
  if (id !== newest) return;
  const names = extensionNames(`${schema}\n${sql}`);
  const missing = extensionNames(schema).filter((name) => !EXTENSIONS.includes(name));
  const db = await withExtensions(names.filter((name) => EXTENSIONS.includes(name)));
  await db.exec(EMPTY);
  const tracer = new Tracer(db);
  await tracer.apply({ name: 'şema', sql: withoutExtensions(schema, missing) });
  await db.exec('reset all');
  const file = forward(sql);
  const trace = await tracer.trace({ name: 'taşıma', sql: file.sql, transactional: transactional && file.transactional });
  send({ kind: 'sonuç', id, trace, findings: judge(trace), missing });
}
