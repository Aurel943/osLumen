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

/**
 * Place libre à signaler : 1, presque plein (moins de 5 %, 5 Go au plus) ; 2, plein (moins de 500 Mo). Chaque niveau est
 * annoncé une fois ; il peut l'être de nouveau quand la place est vraiment revenue (moitié plus que le seuil).
 */
export function placeDue(libre: number, total: number, dit: number): { alert: 1 | 2 | null; dit: number } {
  const seuils = [Math.min(5e9, total * .05), Math.min(5e8, total * .02)];
  const niveau = (marge: number) => (libre < seuils[1] * marge ? 2 : libre < seuils[0] * marge ? 1 : 0);
  const n = niveau(1);
  return n > dit ? { alert: n as 1 | 2, dit: n } : { alert: null, dit: Math.min(dit, niveau(1.5)) };
}

/** L'heure t (« HH:MM ») est dans la plage [de, à[, qui peut passer minuit. */
export const inRange = (t: string, from: string, to: string): boolean => (from === to ? false : from < to ? t >= from && t < to : t >= from || t < to);

export type BackupEvery = 'off' | 'day' | 'week';
/** Une sauvegarde automatique est-elle due ? */
export const backupDue = (last: number, every: BackupEvery, now: number): boolean => every !== 'off' && now - last >= (every === 'day' ? 1 : 7) * 86_400_000 - 3_600_000;

/** Durée en « 0:07 », « 12:30 » ou « 1:02:05 ». */
export function horodate(ms: number): string {
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, p = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(s % 60)}` : `${m}:${p(s % 60)}`;
}

// ---------------------------------------------------------------- Matériel

export type ModeEnergie = 'power-saver' | 'balanced' | 'performance';
/** Mode de l'ordinateur : l'économiseur passe avant le choix « Performances ». */
export const modeVoulu = (eco: boolean, perf: boolean, modes: ModeEnergie[]): ModeEnergie => (eco ? 'power-saver' : perf && modes.includes('performance') ? 'performance' : 'balanced');
/**
 * Économiseur automatique : vrai pour l'activer (20 % ou moins, sur batterie), faux pour le couper (de nouveau branché, et
 * seulement s'il a été activé tout seul : `seul`), null pour ne rien changer.
 */
export function ecoDue(level: number, charging: boolean, eco: boolean, seul: boolean, permis: boolean): boolean | null {
  if (charging) return eco && seul ? false : null;
  return permis && !eco && level <= 20 ? true : null;
}

export type EtatDisque = 'bon' | 'usure' | 'danger' | 'inconnu';
/** Disques à signaler : un danger tous les 2 jours, une usure tous les 60 jours. `vu` : dernière alerte de chaque disque. */
export const alerteDisques = <T extends { id: string; etat: EtatDisque }>(l: T[], vu: Record<string, number>, now: number): T[] => {
  const pause = { danger: 2, usure: 60 } as Record<EtatDisque, number>;
  return l.filter(d => pause[d.etat] && now - (vu[d.id] ?? 0) >= pause[d.etat] * 86_400_000);
};
