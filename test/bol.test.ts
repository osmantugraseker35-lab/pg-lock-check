import assert from 'node:assert/strict';
import { test } from 'node:test';

import { extensionNames, withoutExtensions } from '../src/extensions.ts';
import { forward, split } from '../src/split.ts';
import { database } from './ortak.ts';

const PIECES = [
  `select ';'`, `select 'it''s; ok'`, `select E'\\';' || ';'`, `select ";" from (select 1 as ";") t`, 'select $$;$$', `select $a$ $$;$$ ' $a$`,
  'select 1 -- ;\n + 1', 'select /* ; /* ; */ ; */ 2', 'select $1$2 from (select 1) t'.replace('$1$2', 'a$b') .replace('(select 1)', '(select 1 as a$b)'),
  `do $x$ begin perform 1; if true then perform 2; end if; end $x$`,
  'create or replace function f() returns int language sql begin atomic select 1; select case when true then 2 end; end',
  `create or replace function g() returns int as 'select 1;' language sql`,
  'create or replace rule kural as on insert to t do also (select 1; select 2)',
  `select U&'\\0061;'`, 'select 1 as "a""; b"', `select e'\\\\'`, 'begin', 'commit',
];

test('Postgres kaç komut görüyorsa o kadar komut', async (t) => {
  const db = await database(t);
  await db.exec('create table t (a int)');
  let seed = 5;
  const pick = (limit: number): number => (seed = (seed * 48271) % 2147483647) % limit;
  const gaps = ['\n', ' ', '\n-- açıklama; burada\n', '/* ; */', ';;', ' ; \n'];
  for (let round = 0; round < 150; round++) {
    const pieces = Array.from({ length: 1 + pick(8) }, () => PIECES[pick(PIECES.length)]!);
    const sql = pieces.map((piece) => gaps[pick(gaps.length)]! + piece).join(';') + (pick(2) ? ';' : '');
    const found = split(sql).map(({ text }) => text);
    assert.deepEqual(found, pieces, sql);
    const results = await db.exec(sql);
    assert.equal(found.length, results.length, sql);
    await db.exec('rollback');
  }
});

test('satır numarası ve önündeki açıklama', () => {
  const [first, second] = split(`-- kilit: tamam\n-- çünkü küçük\nalter table a\n  add b int;\n\n\\connect x\n\n  /* not */ select 1`);
  assert.deepEqual({ line: first!.line, comment: first!.comment }, { line: 3, comment: 'kilit: tamam\nçünkü küçük\n' });
  assert.deepEqual({ line: second!.line, text: second!.text, comment: second!.comment.trim() }, { line: 8, text: 'select 1', comment: 'not' });
});

test('COPY verisi ve kapanmamış tırnak', () => {
  assert.deepEqual(split('copy t (a) from stdin;\n1;\n2\n\\.\nselect 1;').map(({ text }) => text), ['select 1']);
  assert.deepEqual(split(`select 'açık; kaldı`).map(({ text }) => text), [`select 'açık; kaldı`]);
  assert.deepEqual(split(' -- yalnızca açıklama'), []);
});

test('dbmate ve goose dosyalarının ileri kısmı', () => {
  assert.deepEqual(forward('-- migrate:up\nselect 1;\n-- migrate:down\nselect 2;'), { sql: '-- migrate:up\nselect 1;\n', transactional: true });
  assert.equal(forward('-- migrate:up transaction:false\nselect 1;').transactional, false);
  assert.deepEqual(forward('-- +goose NO TRANSACTION\n-- +goose Up\nselect 1;\n-- +goose Down\nselect 2;'), { sql: '-- +goose NO TRANSACTION\n-- +goose Up\nselect 1;\n', transactional: false });
});

test('bulunmayan eklentinin komutları satırlar kaymadan çıkarılır', () => {
  const sql = 'create extension if not exists "uuid-ossp";\nCREATE EXTENSION postgis\n  WITH SCHEMA public;\ncomment on extension postgis is \'x\';\nselect 1;';
  assert.deepEqual(extensionNames(sql), ['uuid-ossp', 'postgis']);
  const left = split(withoutExtensions(sql, ['postgis'])).filter(({ text }) => text);
  assert.deepEqual(left.map(({ text, line }) => [text, line]), [['create extension if not exists "uuid-ossp"', 1], ['select 1', 5]]);
});
