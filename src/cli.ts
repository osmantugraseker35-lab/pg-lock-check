#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { PGlite } from '@electric-sql/pglite';

import { extensionsFor } from './extensions.ts';
import { changedSince, listFiles, readMigration } from './files.ts';
import { judge } from './judge.ts';
import { type Lang, LANGUAGES, translator } from './language.ts';
import { asGithub, asJson, asText, type Checked } from './report.ts';
import { Tracer } from './trace.ts';

const TEXTS = {
  en: {
    usage: `Usage: kilit <file or folder>... [options]

  Runs migration files in order against an in-memory Postgres and shows which table each one locks, and how.

  --schema <file>    load this schema first (output of pg_dump --schema-only)
  --since <branch>   check only files added after this branch, run the others first
  --last <number>    check only the last files, run the others first
  --strict           exit with 1 on warnings too
  --no-transaction   if the migration tool does not run a file in one transaction
  --format <name>    text, github or json (github by default inside GitHub Actions)
  --lang <en|tr>     language of the output (en)

  Exit code is 1 if a statement blocks a table for long or fails, 2 on wrong usage.`,
    missing: (path: string) => `not found: ${path}`,
    format: (name: string) => `unknown format: ${name}`,
    last: '--last needs a number of 1 or more',
    both: '--last and --since cannot be used together',
    none: 'no .sql file found',
  },
  tr: {
    usage: `Kullanım: kilit <dosya ya da klasör>... [seçenekler]

  Taşıma dosyalarını bellekteki bir Postgres'te sırayla çalıştırır, hangi tabloyu nasıl kilitlediklerini gösterir.

  --sema <dosya>   önce kurulacak şema (pg_dump --schema-only çıktısı)
  --yeni <dal>     yalnızca bu daldan sonra eklenen dosyaları denetle, ötekileri önce çalıştır
  --son <sayı>     yalnızca son dosyaları denetle, ötekileri önce çalıştır
  --siki           uyarılarda da çıkış kodu 1 döndür
  --islemsiz       taşıma aracı dosyayı tek işlemde çalıştırmıyorsa
  --bicim <ad>     metin, github ya da json (GitHub Actions içinde varsayılan github)
  --lang <en|tr>   yazıların dili (en)

  Tabloyu uzun süre kapatan ya da hata veren komut varsa çıkış kodu 1, yanlış kullanımda 2.`,
    missing: (path: string) => `bulunamadı: ${path}`,
    format: (name: string) => `bilinmeyen biçim: ${name}`,
    last: '--son 1 ya da daha büyük bir sayı ister',
    both: '--son ile --yeni birlikte kullanılmaz',
    none: '.sql dosyası bulunamadı',
  },
};

// Seçenekler hatalıysa da yardım istenen dilde çıksın diye ayrıştırmadan önce bakılır.
const wanted = process.argv.map((arg, i, all) => (/^--(lang|dil)$/.test(arg) ? all[i + 1] : /^--(?:lang|dil)=(.*)$/.exec(arg)?.[1])).find((value) => value !== undefined) ?? 'en';
const lang: Lang = wanted === 'tr' ? 'tr' : 'en';
const text = TEXTS[lang];

class Usage extends Error {}

const FORMATS = { metin: asText, text: asText, github: asGithub, json: asJson };

async function main(): Promise<void> {
  const parsed = parseArgs({
    allowPositionals: true,
    options: {
      strict: { type: 'boolean' }, siki: { type: 'boolean' }, schema: { type: 'string' }, sema: { type: 'string' }, since: { type: 'string' }, yeni: { type: 'string' },
      last: { type: 'string' }, son: { type: 'string' }, 'no-transaction': { type: 'boolean' }, islemsiz: { type: 'boolean' },
      format: { type: 'string' }, bicim: { type: 'string' }, lang: { type: 'string' }, dil: { type: 'string' }, help: { type: 'boolean', short: 'h' },
    },
  });
  const { positionals } = parsed;
  const given = parsed.values;
  // Türkçe adlar eskisi gibi çalışır.
  const values = {
    help: given.help,
    siki: given.strict ?? given.siki ?? false,
    sema: given.schema ?? given.sema,
    yeni: given.since ?? given.yeni,
    son: given.last ?? given.son,
    islemsiz: given['no-transaction'] ?? given.islemsiz ?? false,
    bicim: given.format ?? given.bicim ?? (process.env.GITHUB_ACTIONS === 'true' ? 'github' : 'metin'),
  };
  if (!(LANGUAGES as readonly string[]).includes(wanted)) throw new Usage(`${wanted}: tr, en`);
  if (values.help) return console.log(text.usage);
  if (positionals.length === 0) throw new Usage();
  for (const path of [...positionals, ...(values.sema ? [values.sema] : [])]) if (!existsSync(path)) throw new Usage(text.missing(path));
  if (!Object.hasOwn(FORMATS, values.bicim)) throw new Usage(text.format(values.bicim));
  if (values.son !== undefined && !/^[1-9]\d*$/.test(values.son)) throw new Usage(text.last);
  if (values.son !== undefined && values.yeni !== undefined) throw new Usage(text.both);

  const files = listFiles(positionals);
  if (files.length === 0) throw new Usage(text.none);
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
  const translate = translator(lang);
  const last = checking.lastIndexOf(true);
  for (const [i, migration] of migrations.slice(0, last + 1).entries()) {
    if (!checking[i]) {
      await tracer.apply(migration);
      continue;
    }
    const trace = await tracer.trace(migration);
    checked.push({ trace, findings: judge(trace, translate) });
    // Oturum ayarları sonraki dosyaya geçmesin.
    await db.exec('reset all');
    if (trace.steps.at(-1)?.error) break;
  }
  await db.close();
  const output = FORMATS[values.bicim as keyof typeof FORMATS](checked, lang);
  if (output) console.log(output);
  if (checked.some(({ findings }) => findings.some(({ level }) => level === 'dur' || (values.siki && level === 'uyar')))) process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  const wrong = error instanceof Usage || (error as { code?: string }).code?.startsWith('ERR_PARSE_ARGS');
  console.error([(error as Error).message, wrong ? text.usage : ''].filter(Boolean).join('\n\n'));
  process.exitCode = 2;
}
