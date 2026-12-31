/** Tablo kilitleri, zayıftan güçlüye. */
export const MODES = [
  'AccessShareLock', 'RowShareLock', 'RowExclusiveLock', 'ShareUpdateExclusiveLock',
  'ShareLock', 'ShareRowExclusiveLock', 'ExclusiveLock', 'AccessExclusiveLock',
] as const;

export type Mode = (typeof MODES)[number];

/** Kilit tutulurken uygulamanın yapamadığı işler. */
export type Blocked = 'okuma-yazma' | 'yazma' | null;

export function blocked(mode: Mode): Blocked {
  if (mode === 'AccessExclusiveLock') return 'okuma-yazma';
  // INSERT, UPDATE ve DELETE RowExclusiveLock ister, o da ShareLock ve üstüyle çakışır.
  return MODES.indexOf(mode) >= MODES.indexOf('ShareLock') ? 'yazma' : null;
}

export function stronger(a: Mode, b: Mode): Mode {
  return MODES.indexOf(a) >= MODES.indexOf(b) ? a : b;
}

/** `AccessExclusiveLock` → `ACCESS EXCLUSIVE` */
export function sqlName(mode: Mode): string {
  return mode.replace(/Lock$/, '').replace(/(?<=[a-z])(?=[A-Z])/g, ' ').toUpperCase();
}
