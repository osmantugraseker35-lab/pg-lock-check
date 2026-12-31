/** Postgres bu işçide çalışır, sayfa donmaz. */
import { PGlite } from '@electric-sql/pglite';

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
  | { kind: 'sonuç'; id: number; trace: Trace; findings: Finding[] }
  | { kind: 'şema-hatası'; id: number; message: string }
  | { kind: 'açılamadı'; message: string };

const send = (reply: Reply): void => postMessage(reply);

/** Derlemede yerine konur: sıkıştırılmış dosya boyları. */
declare const SIZES: Record<string, number>;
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

async function open(): Promise<PGlite> {
  const [postgres, initdb, files] = await Promise.all([fetchGzip('pglite.wasm'), fetchGzip('initdb.wasm'), fetchGzip('pglite.data')]);
  const db = await PGlite.create({
    pgliteWasmModule: await WebAssembly.compile(postgres), initdbWasmModule: await WebAssembly.compile(initdb), fsBundle: new Blob([files]),
  });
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

const database = open();
database.catch((error: Error) => send({ kind: 'açılamadı', message: error.message }));

let queue: Promise<void> = Promise.resolve();
let newest = 0;

addEventListener('message', ({ data }: MessageEvent<Request>) => {
  newest = data.id;
  queue = queue.then(() => answer(data)).catch((error: Error) => send({ kind: 'şema-hatası', id: data.id, message: error.message }));
});

async function answer({ id, schema, sql, transactional }: Request): Promise<void> {
  const db = await database;
  // Yazarken biriken eski istekler atlanır.
  if (id !== newest) return;
  await db.exec(EMPTY);
  const tracer = new Tracer(db);
  await tracer.apply({ name: 'şema', sql: schema });
  await db.exec('reset all');
  const file = forward(sql);
  const trace = await tracer.trace({ name: 'taşıma', sql: file.sql, transactional: transactional && file.transactional });
  send({ kind: 'sonuç', id, trace, findings: judge(trace) });
}
