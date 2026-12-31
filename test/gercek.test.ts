/**
 * Senaryoları gerçek bir Postgres'te iki bağlantıyla dener: biri komutu çalıştırıp işlemi açık bırakır, öteki
 * tabloları okumaya ve yazmaya çalışır. `PG_URL` verilmezse atlanır, CI'da birkaç sürümde çalışır.
 */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';

import pg from 'pg';

import { type Database, type Step, Tracer } from '../src/trace.ts';
import { closedIn, workIn } from './ortak.ts';
import { ROWS, SCENARIOS, SCHEMA } from './senaryolar.ts';

const url = process.env.PG_URL;
const LOCK_NOT_AVAILABLE = '55P03';
const TABLES = ['musteri', 'siparis', 'urun', 'olay_2026', 'ozet'];

test('gerçek Postgres', { skip: !url }, async (t) => {
  pg.types.setTypeParser(pg.types.builtins.INT8, Number);
  const clients = [new pg.Client({ connectionString: url }), new pg.Client({ connectionString: url })];
  const [migrating, application] = clients as [pg.Client, pg.Client];
  await Promise.all(clients.map((client) => client.connect()));
  after(() => Promise.all(clients.map((client) => client.end())));
  await migrating.query(`drop schema public cascade; create schema public; ${SCHEMA} ${ROWS} analyze;`);
  await application.query(`set lock_timeout = '150ms'`);

  const db: Database = { exec: (sql) => migrating.query(sql), query: async <T>(sql: string, params?: unknown[]) => ({ rows: (await migrating.query(sql, params)).rows as T[] }) };
  const inside = (sql: string): Promise<Step | null> => (new Tracer(db) as unknown as { inside(statement: object): Promise<Step | null> }).inside({ text: sql, line: 1, comment: '' });
  const waits = async (sql: string): Promise<boolean> => {
    try {
      await application.query(sql);
      return false;
    } catch (error) {
      if ((error as { code?: string }).code !== LOCK_NOT_AVAILABLE) throw error;
      return true;
    }
  };

  for (const { sql, closed, work = {} } of SCENARIOS) {
    await t.test(sql, async () => {
      await migrating.query('begin');
      try {
        const step = (await inside(sql))!;
        assert.equal(step.error, null);
        const seen: Record<string, string> = {};
        for (const table of TABLES) {
          const read = await waits(`select 1 from ${table} limit 1`);
          const write = table !== 'ozet' && (await waits(`delete from ${table} where false`));
          if (read) seen[table] = 'okuma-yazma';
          else if (write) seen[table] = 'yazma';
        }
        const { ozet, ...expected } = closed;
        assert.deepEqual(seen, ozet === 'okuma-yazma' ? { ...expected, ozet } : expected, 'öteki bağlantının gördüğü');
        const held = closedIn(step);
        if ('urunler' in held) [held.urun] = [held.urunler!, delete held.urunler];
        assert.deepEqual(held, closed, 'pg_locks');
        const did = workIn(step);
        if (closed.musteri && !work.musteri) delete did.musteri;
        assert.deepEqual(did, work, 'iş');
      } finally {
        await migrating.query('rollback');
      }
    });
  }
});
