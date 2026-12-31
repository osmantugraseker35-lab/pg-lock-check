import type { Extensions } from '@electric-sql/pglite';

/** SQL'in istediği ve PGlite'ta bulunan eklentiler. */
export async function extensionsFor(sql: string): Promise<Extensions> {
  const found: Extensions = {};
  for (const [, name] of sql.matchAll(/\bcreate\s+extension\s+(?:if\s+not\s+exists\s+)?"?([\w-]+)/gi)) {
    const key = name!.toLowerCase().replaceAll('-', '_');
    if (key in found || key === 'plpgsql') continue;
    const module = (await import(`@electric-sql/pglite/contrib/${key}`).catch(() => null)) as Extensions | null;
    if (module?.[key]) found[key] = module[key];
  }
  return found;
}
