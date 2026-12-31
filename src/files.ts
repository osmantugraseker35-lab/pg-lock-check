import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';

import { forward } from './split.ts';
import type { Migration } from './trace.ts';

/** Geri alma dosyaları: golang-migrate, Flyway ve elle yazılanlar. */
const BACKWARD = /(^|[._-])down\.sql$|^U[\d._]+__/i;
/** Flyway'in her seferinde en son çalıştırdıkları. */
const REPEATED = /^R__/;

function sqlFiles(path: string): string[] {
  if (statSync(path).isFile()) return [path];
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    const inside = join(path, entry.name);
    if (entry.isDirectory()) return sqlFiles(inside);
    return /\.sql$/i.test(entry.name) && !BACKWARD.test(entry.name) ? [inside] : [];
  });
}

/** Klasördeki dosyalar, çalışacakları sırayla. `V2`, `V10`'dan önce gelir. */
export function listFiles(paths: string[]): string[] {
  const order = new Intl.Collator('en', { numeric: true });
  return paths.flatMap((path) => sqlFiles(path).sort((a, b) => Number(REPEATED.test(basename(a))) - Number(REPEATED.test(basename(b))) || order.compare(a, b)));
}

export function readMigration(path: string, transactional: boolean): Migration {
  const file = forward(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  return { name: path.replaceAll('\\', '/'), sql: file.sql, transactional: transactional && file.transactional };
}

/** Dosya, verilen daldan ayrıldıktan sonra eklenmiş ya da değişmiş mi? */
export function changedSince(ref: string): (path: string) => boolean {
  const git = (...args: string[]): string => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const root = git('rev-parse', '--show-toplevel');
  const base = git('merge-base', '--end-of-options', ref, 'HEAD');
  const names = [git('diff', '--name-only', '-z', '--diff-filter=AMR', base), git('ls-files', '--others', '--exclude-standard', '--full-name', '-z', '--', root)];
  // Git bağlantıları ve Windows'un kısa adlarını (RUNNER~1) çözülmüş verir.
  const changed = new Set(names.join('\0').split('\0').filter(Boolean).map((name) => realpathSync.native(join(root, name))));
  return (path) => changed.has(realpathSync.native(path));
}
