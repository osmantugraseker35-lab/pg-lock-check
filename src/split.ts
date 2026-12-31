export interface Statement {
  text: string;
  /** Metindeki yeri. */
  start: number;
  /** Dosyadaki satırı, 1'den başlar. */
  line: number;
  /** Hemen önündeki açıklama satırları. */
  comment: string;
}

const WORD = /[\p{L}_][\p{L}\p{N}_$]*/uy;
const DOLLAR = /\$(?:[\p{L}_][\p{L}\p{N}_]*)?\$/uy;

/** SQL metnini komutlara böler. Tırnak, `$$` gövde, iç içe açıklama ve `BEGIN ATOMIC` içindeki noktalı virgül bölmez. */
export function split(sql: string): Statement[] {
  const statements: Statement[] = [];
  let at = 0;
  let line = 1;
  let counted = 0;
  const lineAt = (offset: number): number => {
    for (; counted < offset; counted++) if (sql[counted] === '\n') line++;
    return line;
  };
  let start = -1;
  let end = -1;
  let comment = '';
  let parens = 0;
  /** `BEGIN ATOMIC` gövdesinde kapanmamış BEGIN ve CASE sayısı. */
  let blocks = 0;
  let heads: string[] = [];

  const finish = (): void => {
    if (start >= 0) statements.push({ text: sql.slice(start, end), start, line: lineAt(start), comment });
    [start, end, comment, parens, blocks, heads] = [-1, -1, '', 0, 0, []];
  };
  const take = (length: number): void => {
    if (start < 0) start = at;
    at += length;
    end = at;
  };
  const upTo = (index: number, extra: number): number => (index < 0 ? sql.length : index + extra) - at;

  while (at < sql.length) {
    const letter = sql[at]!;
    const pair = sql.slice(at, at + 2);
    if (/\s/.test(letter)) {
      at++;
    } else if (pair === '--') {
      const length = upTo(sql.indexOf('\n', at), 0);
      if (start < 0) comment += `${sql.slice(at + 2, at + length).trim()}\n`;
      at += length;
    } else if (pair === '/*') {
      const length = blockComment(sql, at);
      if (start < 0) comment += `${sql.slice(at + 2, at + length - 2).trim()}\n`;
      at += length;
    } else if (letter === '\\' && start < 0) {
      // psql komutu, sunucuya gitmez
      at += upTo(sql.indexOf('\n', at), 0);
    } else if (letter === "'") {
      take(quoted(sql, at, /[eE]/.test(sql[at - 1] ?? '') && !/[\p{L}\p{N}_$]/u.test(sql[at - 2] ?? '')));
    } else if (letter === '"') {
      take(upTo(sql.indexOf('"', at + 1), 1));
    } else if (letter === '$' && (DOLLAR.lastIndex = at, DOLLAR.test(sql))) {
      const tag = sql.slice(at, DOLLAR.lastIndex);
      take(upTo(sql.indexOf(tag, at + tag.length), tag.length));
    } else if ((WORD.lastIndex = at, WORD.test(sql))) {
      const word = sql.slice(at, WORD.lastIndex).toLowerCase();
      take(WORD.lastIndex - at);
      if (heads.length < 4) heads.push(word);
      if (/^create (or replace )?(function|procedure)/.test(heads.join(' '))) {
        if (blocks === 0 ? word === 'begin' : word === 'begin' || word === 'case') blocks++;
        else if (word === 'end' && blocks > 0) blocks--;
      }
    } else if (letter === ';' && parens === 0 && blocks === 0) {
      const copy = start >= 0 && /^copy\b[^;]*\bfrom\s+stdin\b/i.test(sql.slice(start, end));
      if (copy) {
        // Veri satırları `\.` ile biter, burada işe yaramazlar.
        const stop = /^\\\.\r?$/m.exec(sql.slice(at));
        at = stop ? at + stop.index + stop[0].length : sql.length;
        start = -1;
      }
      finish();
      if (!copy) at++;
    } else {
      if (letter === '(') parens++;
      else if (letter === ')') parens = Math.max(0, parens - 1);
      take(1);
    }
  }
  finish();
  return statements;
}

function quoted(sql: string, from: number, escapes: boolean): number {
  let at = from + 1;
  while (at < sql.length) {
    if (escapes && sql[at] === '\\') at += 2;
    else if (sql[at] !== "'") at++;
    else if (sql[at + 1] === "'") at += 2;
    else return at + 1 - from;
  }
  return sql.length - from;
}

function blockComment(sql: string, from: number): number {
  let depth = 0;
  for (let at = from; at < sql.length; at++) {
    const pair = sql.slice(at, at + 2);
    if (pair === '/*') depth++;
    else if (pair === '*/') depth--;
    else continue;
    at++;
    if (depth === 0) return at + 1 - from;
  }
  return sql.length - from;
}

/** İleri ve geri adımı aynı dosyada tutan araçların (dbmate, goose) ileri kısmı. */
export function forward(sql: string): { sql: string; transactional: boolean } {
  const down = /^--\s*(?:migrate:down|\+goose\s+down)\b/im.exec(sql);
  const kept = down ? sql.slice(0, down.index) : sql;
  return { sql: kept, transactional: !/^--\s*(?:migrate:up\b.*\btransaction:\s*false|\+goose\s+no\s+transaction)\b/im.test(kept) };
}
