#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { PGlite } from '@electric-sql/pglite';

import { extensionsFor } from './extensions.ts';
import { changedSince, listFiles, readMigration } from './files.ts';
import { judge } from './judge.ts';
import { asGithub, asJson, asText, type Checked } from './report.ts';
import { Tracer } from './trace.ts';

const USAGE = `Kullanım: kilit <dosya ya da klasör>... [seçenekler]

  Taşıma dosyalarını bellekteki bir Postgres'te sırayla çalıştırır, hangi tabloyu nasıl kilitlediklerini gösterir.

  --sema <dosya>   önce kurulacak şema (pg_dump --schema-only çıktısı)
  --yeni <dal>     yalnızca bu daldan sonra eklenen dosyaları denetle, ötekileri önce çalıştır
  --son <sayı>     yalnızca son dosyaları denetle, ötekileri önce çalıştır
  --siki           uyarılarda da çıkış kodu 1 döndür
  --islemsiz       taşıma aracı dosyayı tek işlemde çalıştırmıyorsa
  --bicim <ad>     metin, github ya da json (GitHub Actions içinde varsayılan github)

  Tabloyu uzun süre kapatan ya da hata veren komut varsa çıkış kodu 1, yanlış kullanımda 2.`;

class Usage extends Error {}

const FORMATS = { metin: asText, github: asGithub, json: asJson };

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      siki: { type: 'boolean', default: false }, sema: { type: 'string' }, yeni: { type: 'string' }, son: { type: 'string' }, islemsiz: { type: 'boolean', default: false },
      bicim: { type: 'string', default: process.env.GITHUB_ACTIONS === 'true' ? 'github' : 'metin' }, help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) return console.log(USAGE);
  if (positionals.length === 0) throw new Usage();
  for (const path of [...positionals, ...(values.sema ? [values.sema] : [])]) if (!existsSync(path)) throw new Usage(`bulunamadı: ${path}`);
  if (!Object.hasOwn(FORMATS, values.bicim)) throw new Usage(`bilinmeyen biçim: ${values.bicim}`);
  if (values.son !== undefined && !/^[1-9]\d*$/.test(values.son)) throw new Usage('--son 1 ya da daha büyük bir sayı ister');
  if (values.son !== undefined && values.yeni !== undefined) throw new Usage('--son ile --yeni birlikte kullanılmaz');

  const files = listFiles(positionals);
  if (files.length === 0) throw new Usage('.sql dosyası bulunamadı');
  const changed = values.yeni === undefined ? null : changedSince(values.yeni);
  const from = values.son === undefined ? 0 : files.length - Number(values.son);
  const checking = files.map((path, i) => (changed ? changed(path) : i >= from));

  const migrations = files.map((path) => readMigration(path, !values.islemsiz));
  const schema = values.sema ? { name: values.sema, sql: readFileSync(values.sema, 'utf8') } : null;
  const db = await PGlite.create({ extensions: await extensionsFor([schema?.sql ?? '', ...migrations.map(({ sql }) => sql)].join('\n')) });
  const tracer = new Tracer(db);
  if (schema) {
    await tracer.apply(schema);
    // pg_dump arama yolunu boşaltır.
    await db.exec('reset all');
  }

  const checked: Checked[] = [];
  const last = checking.lastIndexOf(true);
  for (const [i, migration] of migrations.slice(0, last + 1).entries()) {
    if (!checking[i]) {
      await tracer.apply(migration);
      continue;
    }
    const trace = await tracer.trace(migration);
    checked.push({ trace, findings: judge(trace) });
    // Oturum ayarları sonraki dosyaya geçmesin.
    await db.exec('reset all');
    if (trace.steps.at(-1)?.error) break;
  }
  await db.close();
  const output = FORMATS[values.bicim as keyof typeof FORMATS](checked);
  if (output) console.log(output);
  if (checked.some(({ findings }) => findings.some(({ level }) => level === 'dur' || (values.siki && level === 'uyar')))) process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  const wrong = error instanceof Usage || (error as { code?: string }).code?.startsWith('ERR_PARSE_ARGS');
  console.error([(error as Error).message, wrong ? USAGE : ''].filter(Boolean).join('\n\n'));
  process.exitCode = 2;
}
