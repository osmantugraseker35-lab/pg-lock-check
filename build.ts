import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { build } from 'esbuild';

rmSync('dist', { recursive: true, force: true });
await build({ entryPoints: { cli: 'src/cli.ts' }, outdir: 'dist', bundle: true, format: 'esm', platform: 'node', target: 'node22', packages: 'external' });

if (process.argv.includes('--sayfa')) {
  const output = 'dist/sayfa';
  await build({
    entryPoints: ['web/sayfa.ts', 'web/sayfa.css'], outdir: output, bundle: true, minify: true, format: 'esm', target: 'es2022', loader: { '.woff2': 'file', '.woff': 'empty' },
  });
  // GitHub Pages bu dosyaları sıkıştırmadan gönderiyor.
  const sizes = Object.fromEntries(['pglite.wasm', 'initdb.wasm', 'pglite.data'].map((name) => {
    const packed = gzipSync(readFileSync(fileURLToPath(import.meta.resolve(`@electric-sql/pglite/${name}`))), { level: 9 });
    writeFileSync(`${output}/${name}.gz`, packed);
    return [name, packed.length];
  }));
  // Eklentiler yalnızca şema isteyince iner.
  const release = fileURLToPath(new URL('.', import.meta.resolve('@electric-sql/pglite/pglite.wasm')));
  const extensions = readdirSync(release).filter((name) => name.endsWith('.tar.gz')).map((name) => name.slice(0, -'.tar.gz'.length));
  mkdirSync(`${output}/eklenti`);
  for (const name of extensions) copyFileSync(`${release}/${name}.tar.gz`, `${output}/eklenti/${name}.tar.gz`);
  await build({
    // PGlite'ın Node'a özgü parçaları ayrı dosyada kalmalı, tarayıcı onları hiç istemez.
    entryPoints: ['web/isci.ts'], outdir: output, bundle: true, splitting: true, chunkNames: 'parca-[hash]', minify: true, format: 'esm', target: 'es2022', platform: 'browser',
    external: ['node:*', 'fs', 'fs/promises', 'path', 'stream', 'stream/promises', 'util', 'zlib', 'crypto', 'url', 'module', 'ws'], define: { SIZES: JSON.stringify(sizes), EXTENSIONS: JSON.stringify(extensions) },
  });
  for (const file of ['index.html', 'metin.js']) copyFileSync(`web/${file}`, `${output}/${file}`);
}
