import { styleText } from 'node:util';

import type { Finding, Level } from './judge.ts';
import type { Lang } from './language.ts';
import type { Trace } from './trace.ts';

export interface Checked {
  trace: Trace;
  findings: Finding[];
}

const STYLE: Record<Level, 'red' | 'yellow' | 'cyan'> = { dur: 'red', uyar: 'yellow', bilgi: 'cyan' };

const TEXT = {
  en: {
    label: { dur: 'STOP', uyar: 'WARN', bilgi: 'INFO' },
    instead: 'Instead, each in its own transaction:',
    suggestion: 'Suggestion:',
    summary: (files: number, stop: number, warn: number, info: number) => {
      const many = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
      return `${many(files, 'file')}: ${many(stop, 'blocker')}, ${many(warn, 'warning')}, ${many(info, 'note')}`;
    },
  },
  tr: {
    label: { dur: 'DUR', uyar: 'UYAR', bilgi: 'BİLGİ' },
    instead: 'Yerine, her biri ayrı işlemde:',
    suggestion: 'Öneri:',
    summary: (files: number, stop: number, warn: number, info: number) => `${files} dosya: ${stop} engel, ${warn} uyarı, ${info} bilgi`,
  },
};

export function asText(checked: Checked[], lang: Lang = 'en'): string {
  const text_ = TEXT[lang];
  const lines: string[] = [];
  for (const { trace, findings } of checked) {
    if (findings.length === 0) continue;
    lines.push(styleText('bold', trace.name));
    let last = -1;
    for (const { level, step, line, title, why, fix } of findings) {
      if (step !== last) lines.push('', `${String(line).padStart(4)}  ${styleText('dim', shorten(trace.steps[step]!.text))}`);
      last = step;
      lines.push(`      ${styleText(STYLE[level], text_.label[level].padEnd(5))} ${title}`);
      for (const text of wrap(why, 88)) lines.push(`            ${text}`);
      if (fix?.steps.length) lines.push(`            ${fix.replaces ? text_.instead : text_.suggestion}`, ...fix.steps.map((each) => `              ${each}`));
      if (fix?.note) for (const text of wrap(fix.note, 88)) lines.push(`            ${text}`);
    }
    lines.push('');
  }
  const count = (level: Level): number => checked.reduce((sum, { findings }) => sum + findings.filter((each) => each.level === level).length, 0);
  lines.push(text_.summary(checked.length, count('dur'), count('uyar'), count('bilgi')));
  return lines.join('\n');
}

/** GitHub Actions bunları değişen satırların yanında gösterir. */
export function asGithub(checked: Checked[]): string {
  const escape = (text: string): string => text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  const property = (text: string): string => escape(text).replaceAll(':', '%3A').replaceAll(',', '%2C');
  const command = { dur: 'error', uyar: 'warning', bilgi: 'notice' };
  return checked.flatMap(({ trace, findings }) => findings.map(({ level, line, title, why, fix }) => {
    const body = [why, ...(fix?.steps ?? []), fix?.note ?? ''].filter(Boolean).join('\n');
    return `::${command[level]} file=${property(trace.name)},line=${line},title=${property(title)}::${escape(body)}`;
  })).join('\n');
}

export function asJson(checked: Checked[]): string {
  return JSON.stringify(checked.map(({ trace, findings }) => ({
    file: trace.name,
    steps: trace.steps.map(({ line, text, transaction, held, work, error }) => ({
      line, sql: text, transaction, error,
      locks: held.map(({ table, mode, here }) => ({ table: table.name, mode, acquiredHere: here })),
      work: work.map(({ table, kind }) => ({ table: table.name, kind })),
    })),
    findings,
  })), null, 2);
}

function shorten(sql: string): string {
  const flat = sql.replace(/\s+/g, ' ');
  return flat.length > 96 ? `${flat.slice(0, 95)}…` : flat;
}

function wrap(text: string, width: number): string[] {
  const lines = [''];
  for (const word of text.split(' ')) {
    const last = lines.at(-1)!;
    if (last && last.length + word.length >= width) lines.push(word);
    else lines[lines.length - 1] = last ? `${last} ${word}` : word;
  }
  return lines;
}
