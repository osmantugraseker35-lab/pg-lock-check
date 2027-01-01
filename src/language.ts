import { readFileSync } from 'node:fs';

import type { Translate } from './judge.ts';

export const LANGUAGES = ['en', 'tr'] as const;
export type Lang = (typeof LANGUAGES)[number];

/** Bulguların yazıları Türkçe anahtarlıdır; İngilizcesi için sayfanın sözlüğü kullanılır. */
export function translator(lang: Lang): Translate | undefined {
  if (lang === 'tr') return undefined;
  const scope: { t?: Translate } = {};
  const none = (): null => null;
  const document = { documentElement: {}, body: {}, querySelector: none, querySelectorAll: () => [], createTreeWalker: () => ({ nextNode: () => false }), title: '' };
  // Hem src/ hem dist/ altından aynı yol tutar.
  const source = readFileSync(new URL('../web/metin.js', import.meta.url), 'utf8');
  new Function('document', 'location', 'localStorage', 'NodeFilter', 'globalThis', source)(document, { href: 'http://x/?lang=en' }, { setItem() {} }, {}, scope);
  return scope.t;
}
