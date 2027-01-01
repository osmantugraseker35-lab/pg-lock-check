import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { listFiles } from '../src/files.ts';

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));

function folder(t: TestContext, files: Record<string, string>): string {
  const path = mkdtempSync(join(tmpdir(), 'kilit-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(path, name)), { recursive: true });
    writeFileSync(join(path, name), text);
  }
  return path;
}

function run(cwd: string, ...args: string[]): { status: number | null; stdout: string; stderr: string } {
  // Var olan denetimler Türkçe çıktıya bakıyor.
  return spawnSync(process.execPath, [CLI, '--lang', 'tr', ...args], { cwd, encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '', NO_COLOR: '1' } });
}

const FILES = {
  'm/V1__ilk.sql': 'create table a (id bigint primary key, n int);',
  'm/V2__zorunlu.sql': 'alter table a alter column n set not null;',
  'm/V10__indeks.sql': 'create index concurrently a_n on a (n);',
};

test('dosyalar çalışacakları sırayla dizilir, geri alma dosyaları girmez', (t) => {
  const path = folder(t, { ...FILES, 'm/R__view.sql': '', 'm/U2__geri.sql': '', 'm/3_x.down.sql': '', 'm/not.txt': '', 'm/V3__alt/migration.sql': '' });
  assert.deepEqual(listFiles([join(path, 'm')]).map((name) => name.slice(path.length + 3)), ['V1__ilk.sql', 'V2__zorunlu.sql', join('V3__alt', 'migration.sql'), 'V10__indeks.sql', 'R__view.sql']);
});

test('klasörün tamamı, yalnızca sonuncusu, json', async (t) => {
  const path = folder(t, FILES);
  const all = run(path, 'm');
  assert.equal(all.status, 1, all.stderr);
  assert.match(all.stdout, /V2__zorunlu\.sql[^]*DUR +a okunamaz ve yazılamaz[^]*3 dosya: 1 engel, 1 uyarı, 1 bilgi/);
  const last = run(path, 'm', '--son', '1', '--bicim', 'json');
  assert.equal(last.status, 0, last.stderr);
  assert.deepEqual((JSON.parse(last.stdout) as { file: string }[]).map(({ file }) => file), ['m/V10__indeks.sql']);
});

test('yalnızca daldan sonra eklenenler', (t) => {
  const path = folder(t, { 'm/V1__ilk.sql': FILES['m/V1__ilk.sql'], 'm/V2__zorunlu.sql': FILES['m/V2__zorunlu.sql'] });
  const git = (...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@ornek.test', ...args], { cwd: path, encoding: 'utf8' });
  git('init', '-qb', 'ana');
  git('add', '.');
  git('commit', '-qm', 'ilk');
  assert.match(run(path, 'm', '--yeni', 'ana').stdout, /^0 dosya/);
  git('switch', '-qc', 'yeni');
  writeFileSync(join(path, 'm/V3__a.sql'), 'alter table a add column b int not null;');
  git('add', '.');
  git('commit', '-qm', 'iki');
  writeFileSync(join(path, 'm/V4__b.sql'), 'select 1;');
  const result = run(path, 'm', '--yeni', 'ana', '--bicim', 'github');
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /^::error file=m\/V3__a\.sql,line=1,title=a\.b doldurulamaz::/m);
  assert.doesNotMatch(result.stdout, /V2__/);
  const link = join(folder(t, {}), 'baglanti');
  symlinkSync(path, link, 'junction');
  assert.equal(run(link, 'm', '--yeni', 'ana', '--bicim', 'github').stdout, result.stdout);
});

test('pg_dump şeması ve eklenti', (t) => {
  const path = folder(t, {
    'sema.sql': `\\restrict abc\nset search_path = '';\ncreate extension if not exists "uuid-ossp" with schema public;\ncreate table public.a (id uuid default public.uuid_generate_v4() not null, n int);\nalter table public.a owner to uygulama;\n\\unrestrict abc\n`,
    'yeni.sql': `set lock_timeout = '1s';\nalter table a add constraint n_arti check (n > 0) not valid;`,
  });
  const result = run(path, 'yeni.sql', '--sema', 'sema.sql');
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.match(result.stdout, /1 dosya: 0 engel, 0 uyarı, 0 bilgi/);
});

test('yanlış kullanım ve bozuk eski dosya', (t) => {
  const path = folder(t, { 'm/1.sql': 'select bozuk;', 'm/2.sql': 'select 1;' });
  assert.equal(run(path).status, 2);
  assert.equal(run(path, 'yok').status, 2);
  assert.equal(run(path, 'm', '--son', '0').status, 2);
  assert.equal(run(path, 'm', '--bicim', 'xml').status, 2);
  const broken = run(path, 'm', '--son', '1');
  assert.equal(broken.status, 2);
  assert.match(broken.stderr, /m\/1\.sql:1: /);
});


test('sıkı kip yalnız uyarı varsa da başarısız olur', (t) => {
  const path = folder(t, { '1.sql': FILES['m/V1__ilk.sql'], '2.sql': 'update a set n = 5;' });
  const normal = run(path, '.', '--son', '1');
  assert.equal(normal.status, 0, normal.stderr);
  assert.match(normal.stdout, /UYAR/);
  const strict = run(path, '.', '--son', '1', '--siki');
  assert.equal(strict.status, 1);
  assert.equal(strict.stdout, normal.stdout);
  assert.equal(run(path, '1.sql', '--siki').status, 0);
});

test('dil: varsayılan İngilizce', (t) => {
  const path = folder(t, FILES);
  const plain = (...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { cwd: path, encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '', NO_COLOR: '1' } });
  const english = plain('m');
  assert.equal(english.status, 1, english.stderr);
  assert.match(english.stdout, /STOP +a: reads and writes blocked[^]*3 files: 1 blocker, 1 warning, 1 note/);
  assert.doesNotMatch(english.stdout, /[çğışÇĞİŞ]/);
  assert.match(plain('m', '--dil=tr').stdout, /3 dosya: 1 engel/);
  assert.match(plain().stderr, /^Usage: kilit/);
  assert.match(plain('--lang', 'tr').stderr, /^Kullanım: kilit/);
  assert.equal(plain('m', '--lang', 'de').status, 2);
  assert.deepEqual(Object.keys(JSON.parse(plain('m', '--bicim', 'json').stdout)[0]), ['file', 'steps', 'findings']);
});

test('İngilizce seçenek adları, eskileriyle aynı', (t) => {
  const path = folder(t, { ...FILES, 'sema.sql': 'create table z (id int);' });
  const plain = (...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { cwd: path, encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '', NO_COLOR: '1' } });
  const english = plain('m', '--schema', 'sema.sql', '--last', '1', '--strict', '--no-transaction', '--format', 'text');
  assert.equal(english.stderr, '');
  assert.equal(english.stdout, plain('m', '--sema', 'sema.sql', '--son', '1', '--siki', '--islemsiz', '--bicim', 'metin').stdout);
  assert.match(plain('m', '--last', '0').stderr, /^--last needs/);
  const help = plain('--help').stdout;
  for (const name of ['--schema', '--since', '--last', '--strict', '--no-transaction', '--format']) assert.ok(help.includes(name), name);
  assert.doesNotMatch(help, /--(sema|yeni|son|siki|islemsiz|bicim)\b/);
  assert.match(plain('--help', '--lang', 'tr').stdout, /--sema[^]*--bicim/);
});
