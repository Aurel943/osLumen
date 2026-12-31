/**
 * Dossiers système (« systeme:/etc/fstab ») : ajoutés à n'importe quel système de fichiers, en lecture seule.
 * Toute écriture est refusée ici, une fois pour toutes ; l'appli de bureau la refuse aussi côté Rust (systeme.rs).
 */
import { decoderTexte, plier } from './texte';
import { SYS, onSystem } from './disks';
import { FsError, bytesToB64, isImageName, mimeOf, type Detail, type Entry, type FileSystem, type Mesure, type Options, type Path, type Place } from './types';

export interface Element { nom: string; dossier: boolean; /** Raccourci : montré, mais pas suivi par la recherche. */ lien: boolean; taille: number; modifie: number }
/** D'où viennent les dossiers système : l'ordinateur, ou la démo du site. */
export interface Source {
  /** Dossiers utiles, proposés dans la colonne de Fichiers. */
  places: Place[];
  lister(p: Path): Promise<Element[]>;
  voir(p: Path): Promise<Element | null>;
  lire(p: Path): Promise<Uint8Array>;
  mesurer(p: Path): Promise<Mesure>;
  media(p: Path): Promise<string>;
  /** Copie dans un dossier ordinaire ; renvoie le nom obtenu. */
  copier(p: Path, dir: Path, o: Options & { nom: string }): Promise<string>;
}

export const RACINE: Path = [SYS];
/** Chemin tel que le Terminal l'attend : « /etc/fstab ». */
export const vraiChemin = (p: Path): string => '/' + p.slice(1).join('/');
export const placesSysteme = (perso: string | null): Place[] => [
  { path: [SYS], label: 'Tout l’ordinateur' }, { path: [SYS, 'etc'], label: 'Réglages (etc)' }, { path: [SYS, 'usr'], label: 'Programmes (usr)' }, { path: [SYS, 'var', 'log'], label: 'Journaux (log)' },
  ...(perso ? [{ path: [SYS, ...perso.split('/').filter(Boolean), '.config'], label: 'Réglages d’applis' }] : [])
];
/** Dossiers sans intérêt pour une recherche : des milliers de faux fichiers écrits par le noyau. */
const SANS = new Set(['proc', 'sys', 'dev']);
const entree = (e: Element): Entry => ({ name: e.nom, dir: e.dossier, image: !e.dossier && isImageName(e.nom) });

export function avecSysteme(f: FileSystem, s: Source): FileSystem {
  const refus = (...l: Path[]) => { if (l.some(onSystem)) throw new FsError('denied', 'dossier système, en lecture seule'); };
  return {
    ...f,
    systeme: s.places,
    stat: async p => { if (!onSystem(p)) return f.stat(p); const e = await s.voir(p).catch(() => null); return e && entree(e); },
    list: async p => (onSystem(p) ? (await s.lister(p)).map(entree) : f.list(p)),
    details: async p => (onSystem(p) ? Object.fromEntries((await s.lister(p)).map((e): [string, Detail] => [e.nom, { size: e.taille, mtime: e.modifie }])) : f.details(p)),
    measure: p => (onSystem(p) ? s.mesurer(p) : f.measure(p)),
    readText: async p => (onSystem(p) ? decoderTexte(await s.lire(p)) : f.readText(p)),
    readImage: async p => (onSystem(p) ? `data:${mimeOf(p.at(-1)!)};base64,${bytesToB64(await s.lire(p))}` : f.readImage(p)),
    readBytes: p => (onSystem(p) ? s.lire(p) : f.readBytes(p)),
    mediaURL: p => (onSystem(p) ? s.media(p) : f.mediaURL(p)),
    writeText: async (p, t) => { refus(p); return f.writeText(p, t); },
    writeImage: async (p, u) => { refus(p); return f.writeImage(p, u); },
    writeBytes: async (p, d) => { refus(p); return f.writeBytes(p, d); },
    mkdir: async p => { refus(p); return f.mkdir(p); },
    rename: async (p, n) => { refus(p); return f.rename(p, n); },
    move: async (p, d, o) => { refus(p, d); return f.move(p, d, o); },
    remove: async p => { refus(p); return f.remove(p); },
    ...(f.removeForGood ? { removeForGood: async (p: Path) => { refus(p); return f.removeForGood!(p); } } : {}),
    copy: async (p, d, o) => {
      refus(d);
      if (!onSystem(p)) return f.copy(p, d, o);
      if (p.length < 2) throw new FsError('denied', 'trop de fichiers');
      // Un nom caché (« .bashrc ») perd son point : la copie serait invisible dans le dossier personnel.
      return s.copier(p, d, { ...o, nom: (o?.nom ?? p.at(-1)!).replace(/^\.+/, '') || 'copie' });
    },
    async search(q, limit, from) {
      if (!from || !onSystem(from)) return f.search(q, limit, from);
      const x = plier(q), out: Path[] = [], file: Path[] = [from];
      for (let lus = 0; file.length && out.length < limit && lus < 1500; lus++) {
        const d = file.shift()!;
        for (const e of await s.lister(d).catch(() => [])) {
          const p = [...d, e.nom];
          if (plier(e.nom).includes(x)) { out.push(p); if (out.length >= limit) break; }
          if (e.dossier && !e.lien && !(d.length === 1 && SANS.has(e.nom))) file.push(p);
        }
      }
      return out;
    }
  };
}
