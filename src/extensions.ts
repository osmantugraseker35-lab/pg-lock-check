import type { Extensions } from '@electric-sql/pglite';

import { split } from './split.ts';

/** SQL'de kurulan eklentilerin adları, bir kez. */
export function extensionNames(sql: string): string[] {
  const names = Array.from(sql.matchAll(/\bcreate\s+extension\s+(?:if\s+not\s+exists\s+)?"?([\w-]+)/gi), ([, name]) => name!.toLowerCase());
  return [...new Set(names)].filter((name) => name !== 'plpgsql');
}

/** Eklenti komutlarını boşlukla değiştirir, ötekilerin satır numarası kaymaz. */
export function withoutExtensions(sql: string, names: string[]): string {
  let result = sql;
  for (const { text, start } of split(sql)) {
    const name = /^(?:create|alter|comment\s+on)\s+extension\s+(?:if\s+not\s+exists\s+)?"?([\w-]+)/i.exec(text)?.[1]?.toLowerCase();
    if (name && names.includes(name)) result = result.slice(0, start) + text.replace(/[^\n]/g, ' ') + result.slice(start + text.length);
  }
  return result;
}

/** SQL'in istediği ve PGlite'ta bulunan eklentiler. */
export async function extensionsFor(sql: string): Promise<Extensions> {
  const found: Extensions = {};
  for (const name of extensionNames(sql)) {
    const key = name.replaceAll('-', '_');
    const module = (await import(`@electric-sql/pglite/contrib/${key}`).catch(() => null)) as Extensions | null;
    if (module?.[key]) found[key] = module[key];
  }
  return found;
}
