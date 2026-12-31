import type { TestContext } from 'node:test';

import { PGlite } from '@electric-sql/pglite';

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

/** Denenip geri alınan tek komut. */
export async function attempt(db: Database, sql: string): Promise<Step> {
  const tracer = new Tracer(db);
  await db.exec('begin; savepoint once');
  try {
    // `trace` kendi işlemini açar, burada geri alabilmek için iç adım çağrılır.
    return (await (tracer as unknown as { inside(statement: object): Promise<Step | null> }).inside({ text: sql, line: 1, comment: '' }))!;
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
