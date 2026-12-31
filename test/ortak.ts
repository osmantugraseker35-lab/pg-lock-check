import type { TestContext } from 'node:test';

import { PGlite } from '@electric-sql/pglite';

import { type Catalog, readCatalog } from '../src/catalog.ts';
import { blocked, type Blocked } from '../src/locks.ts';
import { type Database, type Step, Tracer } from '../src/trace.ts';
import { ROWS, SCHEMA } from './senaryolar.ts';

const ready: Promise<File | Blob>[] = [];

/** Şeması kurulmuş boş ya da dolu veritabanı, test bitince kapanır. Kurulum bir kez yapılır, sonrakiler kopyadır. */
export async function database(t: TestContext, filled = false): Promise<PGlite> {
  ready[Number(filled)] ??= (async () => {
    const db = await PGlite.create();
    await db.exec(SCHEMA + (filled ? ROWS : ''));
    const dump = await db.dumpDataDir('none');
    await db.close();
    return dump;
  })();
  const db = await PGlite.create({ loadDataDir: await ready[Number(filled)]! });
  t.after(() => db.close());
  return db;
}

/** Komutları açık işlemde sırayla çalıştırır, sonuncunun izini verir. `trace` işlemi kapattığı için iç adım çağrılır. */
export async function lastStep(db: Database, statements: string[]): Promise<Step> {
  const tracer = new Tracer(db) as unknown as { committed: Catalog; inside(statement: object): Promise<Step | null> };
  tracer.committed = await readCatalog(db);
  let step: Step | null = null;
  for (const text of statements) step = await tracer.inside({ text, line: 1, comment: '' });
  return step!;
}

/** Denenip geri alınan komutlar. */
export async function attempt(db: Database, statements: string[]): Promise<Step> {
  await db.exec('begin');
  try {
    return await lastStep(db, statements);
  } finally {
    await db.exec('rollback');
  }
}

export function closedIn({ held }: Step): Record<string, Exclude<Blocked, null>> {
  return Object.fromEntries(held.flatMap(({ table, mode }) => (blocked(mode) ? [[table.name, blocked(mode)!]] : [])));
}

export function workIn({ work }: Step): Record<string, string> {
  return Object.fromEntries(work.map(({ table, kind }) => [table.name, kind]));
}
