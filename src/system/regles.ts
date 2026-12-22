/** Règles de temps, sans effet de bord : veille, batterie, mode nuit, sauvegarde automatique. */
const MIN = 60_000;

export interface EnergyState { screenOff: number; sleepAfter: number; locked: boolean; playing: boolean }
/** Ce qu'il faut faire après `idle` ms sans activité. Écran verrouillé : il s'éteint au bout d'une minute. */
export function energyDue(idle: number, s: EnergyState): { off: boolean; warn: boolean; sleep: boolean } {
  const off = s.screenOff ? Math.min(s.screenOff, s.locked ? 1 : Infinity) * MIN : Infinity;
  // Musique ou film dans Lumen : l'écran peut s'éteindre pour la musique, mais l'ordinateur reste allumé.
  const sleep = s.sleepAfter && !s.playing ? s.sleepAfter * MIN : Infinity;
  return { off: idle >= off, warn: idle >= sleep - MIN && idle < sleep, sleep: idle >= sleep };
}

/** Seuil de batterie à annoncer (20 puis 10 %), une seule fois par décharge ; `done` : plus bas seuil déjà annoncé. */
export function batteryDue(level: number, charging: boolean, done: number): { alert: 20 | 10 | null; done: number } {
  if (charging) return { alert: null, done: 100 };
  const t = level <= 10 ? 10 : level <= 20 ? 20 : 100;
  return t < done && t !== 100 ? { alert: t, done: t } : { alert: null, done };
}

/** L'heure t (« HH:MM ») est dans la plage [de, à[, qui peut passer minuit. */
export const inRange = (t: string, from: string, to: string): boolean => (from === to ? false : from < to ? t >= from && t < to : t >= from || t < to);

export type BackupEvery = 'off' | 'day' | 'week';
/** Une sauvegarde automatique est-elle due ? */
export const backupDue = (last: number, every: BackupEvery, now: number): boolean => every !== 'off' && now - last >= (every === 'day' ? 1 : 7) * 86_400_000 - 3_600_000;
