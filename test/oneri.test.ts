import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readCatalog } from '../src/catalog.ts';
import { judge } from '../src/judge.ts';
import { type Database, type Trace, Tracer } from '../src/trace.ts';
import { database } from './ortak.ts';
import { SCENARIOS } from './senaryolar.ts';

/** Numaralardan arındırılmış şema. */
async function schemaOf(db: Database): Promise<unknown> {
  const { relations, columns, constraints, indexes } = await readCatalog(db);
  const name = (oid: number | null): string | null => (oid === null ? null : relations.get(oid)!.name);
  return {
    relations: [...relations.values()].map((each) => `${each.kind} ${each.name}`).sort(),
    columns: [...columns.values()].map((each) => JSON.stringify({ ...each, table: name(each.table), number: 0 })).sort(),
    constraints: [...constraints.values()].map((each) => `${name(each.table)} ${each.name} ${each.valid} ${each.definition} ${name(each.index)}`).sort(),
    indexes: [...indexes.values()].map((each) => `${each.definition} ${each.valid}`).sort(),
  };
}

const run = async (db: Database, sql: string, transactional = true): Promise<Trace> => new Tracer(db).trace({ name: 'deneme.sql', sql, transactional });
const closing = (trace: Trace): string[] => judge(trace).filter(({ level }) => level === 'dur').map(({ title, line }) => `${line}: ${title}`);

test('yerine geçen her öneri aynı şemaya tabloyu kapatmadan varır', async (t) => {
  let tried = 0;
  const heavy = SCENARIOS.filter(({ first, closed, work }) => !first && work && Object.keys(closed).length > 0);
  await Promise.all([0, 1, 2].map(async (part) => {
    for (const { sql } of heavy.filter((_, i) => i % 3 === part)) {
      const direct = await database(t, true);
      const [finding] = judge(await run(direct, sql)).filter(({ code }) => code === 'uzun-kilit');
      if (finding?.fix?.replaces) {
        tried++;
        const careful = await database(t, true);
        const trace = await run(careful, finding.fix.steps.join('\n'), false);
        assert.deepEqual(trace.steps.filter(({ error }) => error !== null), [], sql);
        assert.deepEqual(closing(trace), [], sql);
        assert.deepEqual(await schemaOf(careful), await schemaOf(direct), sql);
      }
    }
  }));
  assert.equal(tried, 11);
});

test('kilit işlem bitene kadar sürer, komutlar ayrılınca kalkar', async (t) => {
  const sql = `alter table siparis add column kargo text;\nupdate siparis set kargo = 'yok';`;
  const db = await database(t);
  const [first, ...rest] = judge(await run(db, sql)).filter(({ level }) => level === 'dur');
  assert.equal(rest.length, 0);
  assert.equal(first!.line, 2);
  assert.match(first!.why, /^Kilidi 1\. satırdaki komut aldı/);
  assert.match(first!.fix!.note!, /ayrı bir işleme/);

  const apart = await database(t);
  assert.deepEqual(judge(await run(apart, sql, false)).map(({ code }) => code), ['bekleme', 'toplu-yazma']);
});

test('dosyanın kendi açtığı tablo sorun sayılmaz', async (t) => {
  const db = await database(t);
  const found = judge(await run(db, `
    create table fatura (id int, siparis_id bigint);
    create index on fatura (siparis_id);
    alter table fatura alter column id set not null;
    insert into fatura select id, id from siparis;
    alter table fatura add check (id > 0);`));
  assert.deepEqual(found, []);
});

test('lock_timeout varsa bekleme uyarısı çıkmaz, açıklamayla susturulan komut atlanır', async (t) => {
  const db = await database(t);
  assert.deepEqual(judge(await run(db, `set lock_timeout = '2s'; alter table siparis add column a int;`)), []);
  assert.deepEqual(judge(await run(db, `set lock_timeout = '2s';\n-- kilit: tamam, tablo küçük\nalter table urun alter column kod set not null;`)), []);
});

test('dolu tabloda patlayacak sütun, bozulan ad ve indekssiz yabancı anahtar', async (t) => {
  const db = await database(t);
  const codes = async (sql: string): Promise<string[]> => judge(await run(db, `set lock_timeout = 1000; ${sql}`)).map(({ code }) => code);
  assert.deepEqual(await codes('alter table siparis add column zorunlu int not null'), ['boş-sütun']);
  assert.deepEqual(await codes('alter table siparis rename column adres to teslimat'), ['eski-sürüm']);
  assert.deepEqual(await codes('alter table siparis add column urun_id bigint; alter table siparis add foreign key (urun_id) references musteri (id) not valid'), ['anahtar-indeksi']);
  assert.deepEqual(await codes('alter table siparis add foreign key (musteri_id) references musteri (id) not valid'), []);
  assert.deepEqual(await codes('drop table urun'), ['eski-sürüm']);
});

test('işlem içinde çalışamayan komut', async (t) => {
  const db = await database(t);
  const trace = await run(db, 'create index concurrently t on siparis (tutar); alter table siparis add constraint t2 check (tutar > 0) not valid; alter table siparis validate constraint t2;');
  assert.equal(trace.forcedOutside, true);
  assert.equal(new Set(trace.steps.map(({ transaction }) => transaction)).size, 3);
  assert.deepEqual(judge(trace).map(({ code }) => code), ['işlem-dışı', 'bekleme']);
  const [failed] = judge(await run(db, 'begin; create index concurrently t3 on siparis (tutar); commit;'));
  assert.equal(failed!.code, 'hata');
  assert.match(failed!.why, /işlem içinde çalışamaz/);
});

test('hatalı dosya geri alınır, sonraki dosya etkilenmez', async (t) => {
  const db = await database(t);
  const trace = await run(db, 'alter table siparis add column a int;\nalter table yok add column b int;\nselect 1;');
  assert.equal(trace.steps.length, 2);
  assert.match(trace.steps[1]!.error!, /yok/);
  assert.deepEqual(closing(await run(db, 'alter table siparis add column a int;')), []);
  await assert.rejects(new Tracer(db).apply({ name: 'eski.sql', sql: 'select 1;\nselect bozuk;' }), /^Error: eski\.sql:2: /);
});

test('şemada adı geçen roller oluşturulur', async (t) => {
  const db = await database(t);
  await new Tracer(db).apply({ name: 'sema.sql', sql: 'alter table siparis owner to "Uygulama"; grant select on siparis to okuyan;' });
  const trace = await run(db, 'grant select on musteri to yeni_rol;');
  assert.equal(trace.steps[0]!.error, null);
});

test('öneri, kilidi komutun kendisi mi yoksa öncekiler mi istedi diye ayırır', async (t) => {
  const db = await database(t);
  const found = judge(await run(db, `
    set lock_timeout = '2s';
    alter table musteri add column a int;
    alter table urun add column a int;
    alter table siparis add column a int;
    delete from siparis where adres is null;
    cluster siparis using siparis_musteri;`)).filter(({ code }) => code === 'uzun-kilit');
  assert.deepEqual(found.map(({ title }) => title), Array(2).fill('siparis, musteri ve urun okunamaz ve yazılamaz'));
  assert.match(found[0]!.fix!.note!, /ayrı bir dosyaya al\.$/);
  assert.match(found[1]!.fix!.note!, /REPACK \(CONCURRENTLY\)/);
});

test('REPACK (CONCURRENTLY) işlem dışına alınır, sonrası denetlenir', async (t) => {
  const db = await database(t);
  const trace = await run(db, 'repack (concurrently) siparis; alter table urun alter column kod set not null;');
  assert.deepEqual(trace.steps.map(({ outside, error }) => [outside, error]), [[true, null], [false, null]]);
  assert.deepEqual(judge(trace).map(({ code }) => code), ['işlem-dışı', 'uzun-kilit', 'bekleme']);
});
