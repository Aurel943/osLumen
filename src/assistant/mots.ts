/** Lecture d'une phrase française : mots, nombres écrits en lettres, heures, jours et périodes (fonctions pures, testées). */
import { addDays, dayKey, parseDay } from '../apps/calendar/events';
import { plier } from '../fs/texte';

const UNITES = ['zero', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize'];
export const NOMBRES: Record<string, number> = { une: 1, quarante: 40, cinquante: 50, soixante: 60, cent: 100, 'dix-sept': 17, 'dix-huit': 18, 'dix-neuf': 19, vingt: 20, trente: 30 };
UNITES.forEach((m, i) => { NOMBRES[m] = i; });
for (const [d, v] of [['vingt', 20], ['trente', 30], ['quarante', 40], ['cinquante', 50]] as const) for (let i = 2; i < 10; i++) NOMBRES[`${d}-${UNITES[i]}`] = v + i;
export const MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const pad = (n: number): string => String(n).padStart(2, '0');

/**
 * Une phrase découpée en mots : `p` sans accents ni majuscules, pour reconnaître ; `m` tels qu'ils sont écrits, pour les
 * reprendre. Retirer un passage de l'un le retire de l'autre.
 */
export class Phrase {
  m: string[]; p: string[];
  constructor(texte: string) {
    this.m = texte.replace(/[’‘`]/g, '\'').replace(/'/g, '\' ').replace(/[?!…,;«»"]+|\.(?=\s|$)/g, ' ').trim().split(/\s+/).filter(Boolean);
    this.p = this.m.map(x => plier(x));
    // Un nombre en lettres ne compte comme nombre que devant une unité : « un rendez-vous » reste tel quel.
    this.p = this.p.map((x, i) => (x in NOMBRES && /^(h|heures?|min|minutes?|mn|secondes?|jours?|semaines?|pour|%)$/.test(this.p[i + 1] ?? '') ? String(NOMBRES[x]) : x));
  }
  get plat(): string { return this.p.join(' '); }
  /** Texte d'origine de ce qui reste. */
  get reste(): string { return this.m.join(' ').replace(/' /g, '\'').replace(/'/g, '’'); }
  a(re: RegExp): boolean { return re.test(this.plat); }
  /** Retire le premier passage qui correspond (mots entiers) et le renvoie. */
  ote(re: RegExp): RegExpExecArray | null {
    const r = new RegExp(`(?<= |^)(?:${re.source})(?= |$)`, re.flags).exec(this.plat);
    if (!r) return null;
    if (!r[0]) return r;
    const debut = r.index ? this.plat.slice(0, r.index).trimEnd().split(' ').length : 0, n = r[0].trim().split(' ').length;
    this.m.splice(debut, n); this.p.splice(debut, n);
    return r;
  }
}

/** Une heure de la journée (« à 21 h », « 7h30 », « huit heures et demie du soir », « midi »), en HH:MM ; retirée de la phrase. */
export function heure(f: Phrase, avant = 'a|vers|pour|des'): string | null {
  const suite = '(?: (et demie?|et quart|moins (?:le )?quart|moins \\d{1,2}))?(?: (du matin|du soir|de l\' apres-midi))?';
  let r = f.ote(new RegExp(`(?:(?:${avant}) )?(midi|minuit)${suite}`)), h: number, m = 0;
  if (r) h = r[1] === 'midi' ? 12 : 24;
  else {
    r = f.ote(new RegExp(`(?:(?:${avant}) )?(\\d{1,2}) ?(?:h|heures?|:) ?(?:\\d{2})?${suite}`));
    if (!r) return null;
    h = +r[1]; if (h > 24) return null;
    m = +(/(?:h|:|heures?) ?(\d{2})/.exec(r[0])?.[1] ?? 0);
  }
  const s = r[2] ?? '';
  if (s.includes('demi')) m = 30; else if (s === 'et quart') m = 15;
  else if (s.startsWith('moins')) { h--; m = 60 - (s.includes('quart') ? 15 : +s.split(' ').at(-1)!); }
  if (r[3] && r[3] !== 'du matin' && h < 12) h += 12;
  h %= 24;
  return m < 60 ? `${pad(h)}:${pad(m)}` : null;
}

/** Une durée en minutes (« 10 minutes », « une heure et demie », « un quart d'heure ») ; retirée de la phrase. */
export function duree(f: Phrase): number | null {
  const essais: [RegExp, (r: RegExpExecArray) => number][] = [
    [/(?:une )?demi-heure/, () => 30], [/trois quarts d' heure/, () => 45], [/(?:un )?quart d' heure/, () => 15],
    [/(\d{1,2}) ?(?:h|heures?) et demie/, r => +r[1] * 60 + 30], [/(\d{1,2}) ?(?:h|heures?) et quart/, r => +r[1] * 60 + 15],
    [/(\d{1,2}) ?(?:h|heures?)(?: ?(\d{1,2}))?(?: ?(?:min|minutes?|mn))?/, r => +r[1] * 60 + +(r[2] ?? 0)],
    [/(\d{1,3}) ?(?:min|minutes?|mn)/, r => +r[1]], [/(\d{1,4}) ?(?:s|sec|secondes?)/, r => +r[1] / 60]
  ];
  for (const [re, v] of essais) { const r = f.ote(re); if (r) return v(r); }
  return null;
}

const prochain = (now: Date, j: number): string => { const d = (j - (now.getDay() + 6) % 7 + 7) % 7; return addDays(dayKey(now), d || 7); };
const valide = (y: number, m: number, d: number): string | null => { const x = new Date(y, m, d); return x.getMonth() === m && d > 0 ? dayKey(x) : null; };

/** Un jour à venir (« demain », « mardi prochain », « le 3 mars », « dans 3 jours »), en AAAA-MM-JJ ; retiré de la phrase. */
export function jour(f: Phrase, now: Date): string | null {
  const auj = dayKey(now);
  if (f.ote(/(?:pour )?apres-demain/)) return addDays(auj, 2);
  if (f.ote(/(?:pour )?demain/)) return addDays(auj, 1);
  if (f.ote(/(?:pour )?aujourd' ?hui/) || f.a(/\bce (soir|matin|midi)\b|\bcet apres-midi\b/)) return auj;
  let r = f.ote(/dans (\d{1,3}) (jours?|semaines?)/);
  if (r) return addDays(auj, +r[1] * (r[2][0] === 's' ? 7 : 1));
  r = f.ote(new RegExp(`(?:(?:pour )?le |pour )?(?:(?:${JOURS.join('|')}) )?(\\d{1,2}|1er) (${MOIS.join('|')})(?: (20\\d\\d))?`));
  if (r) {
    const d = parseInt(r[1]), m = MOIS.indexOf(r[2]), k = valide(r[3] ? +r[3] : now.getFullYear(), m, d);
    return k && !r[3] && k < auj ? valide(now.getFullYear() + 1, m, d) : k;
  }
  r = f.ote(new RegExp(`(?:pour |ce )?(${JOURS.join('|')})(?: prochain)?`));
  if (r) return prochain(now, JOURS.indexOf(r[1]));
  r = f.ote(/(?:pour )?le (\d{1,2}|1er)/);
  if (r) {
    const d = parseInt(r[1]), k = valide(now.getFullYear(), now.getMonth(), d);
    return k && k >= auj ? k : valide(now.getFullYear(), now.getMonth() + 1, d);
  }
  return null;
}

export interface Periode { du: string; au: string; /** « mars 2026 » */ nom: string; /** Écritures dans un nom de fichier (« mars », « 2026-03 »…). */ mots: string[] }
const long = (k: string): string => parseDay(k).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

/** Une période passée (« de mars », « hier », « la semaine dernière », « en 2025 ») ; retirée de la phrase. */
export function periode(f: Phrase, now: Date): Periode | null {
  const auj = dayKey(now), y = now.getFullYear(), lundi = addDays(auj, -((now.getDay() + 6) % 7));
  const un = (k: string, nom: string): Periode => ({ du: k, au: k, nom, mots: [k, k.replace(/-/g, ''), k.split('-').reverse().join('-')] });
  const p = '(?:(?:de|d\'|du|depuis|en|datant de|au mois de|au mois d\') )?(?:l\' |la |le )?';
  const ote = (s: string) => f.ote(new RegExp(p + s));
  if (ote('avant-hier')) return un(addDays(auj, -2), 'avant-hier');
  if (ote('hier')) return un(addDays(auj, -1), 'hier');
  if (ote('aujourd\' ?hui')) return un(auj, 'aujourd’hui');
  if (ote('(?:cette semaine|semaine en cours)')) return { du: lundi, au: auj, nom: 'cette semaine', mots: [] };
  if (ote('semaine (?:derniere|passee)')) return { du: addDays(lundi, -7), au: addDays(lundi, -1), nom: 'la semaine dernière', mots: [] };
  const mois = (a: number, m: number, nom?: string): Periode => {
    const d = new Date(a, m, 1), yy = d.getFullYear(), mm = d.getMonth(), M = pad(mm + 1);
    return { du: dayKey(d), au: dayKey(new Date(yy, mm + 1, 0)), nom: nom ?? d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }), mots: [MOIS[mm], `${yy}-${M}`, `${yy}_${M}`, `${yy}${M}`, `${M}-${yy}`, `${M}_${yy}`] };
  };
  if (ote('ce mois(?:-ci)?')) return mois(y, now.getMonth(), 'ce mois-ci');
  if (ote('mois (?:dernier|passe)')) return mois(y, now.getMonth() - 1, 'le mois dernier');
  const an = (a: number): Periode => ({ du: `${a}-01-01`, au: `${a}-12-31`, nom: String(a), mots: [String(a)] });
  if (ote('(?:annee derniere|an dernier|annee passee)')) return an(y - 1);
  if (ote('cette annee')) return an(y);
  let r = ote(`(\\d{1,2}|1er) (${MOIS.join('|')})(?: (20\\d\\d))?`);
  if (r) {
    const m = MOIS.indexOf(r[2]), d = parseInt(r[1]); let k = valide(r[3] ? +r[3] : y, m, d);
    if (k && !r[3] && k > auj) k = valide(y - 1, m, d);
    return k ? un(k, long(k)) : null;
  }
  r = ote(`(${MOIS.join('|')})(?: (20\\d\\d)| (?:dernier|passe))?`);
  if (r) { const m = MOIS.indexOf(r[1]); return mois(r[2] ? +r[2] : m > now.getMonth() ? y - 1 : y, m); }
  r = ote(`(${JOURS.join('|')})(?: dernier| passe)?`);
  if (r) { const k = addDays(prochain(now, JOURS.indexOf(r[1])), -7); return un(k, long(k)); }
  r = ote('(20\\d\\d)');
  return r ? an(+r[1]) : null;
}
