/** Dossiers système du site : un petit ordinateur imaginaire, en mémoire. */
import { emit } from '../core/bus';
import { FsError, mimeOf, type FileSystem, type Mesure, type Path } from './types';
import { copyName } from './tree';
import { placesSysteme, type Element, type Source } from './systeme';

type Noeud = string | Dossier | null;
interface Dossier { [nom: string]: Noeud }
/** null : réservé à l'administrateur. */
const DEMO: Dossier = {
  etc: {
    fstab: '# Disques ouverts au démarrage\nUUID=0000-demo  /      btrfs  subvol=@      0 0\nUUID=0000-demo  /home  btrfs  subvol=@home  0 0\n',
    hostname: 'lumen\n', hosts: '127.0.0.1  localhost\n127.0.1.1  lumen\n', 'os-release': 'NAME="Lumen OS"\nID=lumen\nID_LIKE=debian\n',
    default: { grub: 'GRUB_TIMEOUT=3\n' }, skel: { '.bashrc': '# Réglages du terminal\n' }, shadow: null
  },
  home: { moi: { '.config': { 'app.lumenos.desktop': { 'config.json': '{}\n' } } } },
  root: null,
  usr: { bin: { bash: '\u0000ELF' }, share: { applications: { 'lumen-os.desktop': '[Desktop Entry]\nName=Lumen OS\n' } } },
  var: { log: { 'lumen-maj.log': 'Aucune mise à jour en attente.\n' } }
};
const QUAND = Date.UTC(2026, 0, 1, 12);
const octets = (s: string) => new TextEncoder().encode(s);
const dossier = (n: Noeud | undefined): n is Dossier => typeof n === 'object' && n !== null;

export function sourceDemo(f: FileSystem): Source {
  const voir = (p: Path): Noeud | undefined => p.slice(1).reduce<Noeud | undefined>((n, s) => (dossier(n) && Object.hasOwn(n, s) ? n[s] : undefined), DEMO);
  const trouver = (p: Path): string | Dossier => {
    const n = voir(p);
    if (n === undefined) throw new FsError('not-found', p.at(-1));
    if (n === null) throw new FsError('denied', 'réservé à l’administrateur');
    return n;
  };
  const element = (nom: string, n: Noeud): Element => ({ nom, dossier: dossier(n) || nom === 'root', lien: false, taille: typeof n === 'string' ? octets(n).length : 0, modifie: QUAND });
  const lire = async (p: Path) => { const n = trouver(p); if (typeof n !== 'string') throw new FsError('denied', 'ce n’est pas un fichier'); return octets(n); };
  const copier = async (p: Path, vers: Path): Promise<void> => {
    const n = trouver(p);
    if (typeof n === 'string') return f.writeBytes(vers, octets(n));
    await f.mkdir(vers);
    for (const k of Object.keys(n)) await copier([...p, k], [...vers, k]);
  };
  return {
    places: placesSysteme('/home/moi'),
    lister: async p => { const n = trouver(p); if (typeof n === 'string') throw new FsError('not-dir', p.at(-1)); return Object.entries(n).map(([k, x]) => element(k, x)); },
    voir: async p => { const n = voir(p); return n === undefined ? null : element(p.length > 1 ? p.at(-1)! : '', n); },
    lire,
    mesurer: async p => {
      const m: Mesure = { taille: 0, fichiers: 0, dossiers: 0, cree: 0, modifie: QUAND, partiel: false };
      const compter = (n: Noeud) => { if (dossier(n)) Object.values(n).forEach(x => { if (dossier(x)) m.dossiers++; compter(x); }); else { m.fichiers++; m.taille += octets(n ?? '').length; } };
      compter(voir(p) ?? null);
      return m;
    },
    media: async p => URL.createObjectURL(new Blob([await lire(p) as BlobPart], { type: mimeOf(p.at(-1)!) })),
    copier: async (p, dir, o) => {
      const nom = copyName((await f.list(dir)).map(e => e.name), o.nom);
      await copier(p, [...dir, nom]); emit('fs:changed');
      return nom;
    }
  };
}
