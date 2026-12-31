import { rmSync } from 'node:fs';

import { build } from 'esbuild';

rmSync('dist', { recursive: true, force: true });
await build({ entryPoints: { cli: 'src/cli.ts' }, outdir: 'dist', bundle: true, format: 'esm', platform: 'node', target: 'node22', packages: 'external' });
