/** Noms déjà pris à l'arrivée d'une copie ou d'un déplacement : tout est demandé avant de commencer. */
import { $, h } from '../../core/dom';
import { fs, onDisk, removalKind, sameOrInside, segLabel, type Detail, type Entry, type Path } from '../../fs';
import { copyName, uniqName } from '../../fs/tree';
import { bytes } from '../../system/info';
import { donnerClavier, poser } from '../../wm/dialog';

export type Reponse = 'remplacer' | 'garder' | 'ignorer';
/** Élément à transférer : son nom à l'arrivée, et l'ancien élément à remplacer s'il y en a un. */
export interface Prevu { p: Path; nom: string; ancien?: Path }

const DATE = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
const cle = (s: string): string => s.normalize('NFC');
const memeDossier = (p: Path, dir: Path): boolean => p.length === dir.length + 1 && sameOrInside(p, dir);

/** Nom libre : « nom - Copie » pour une copie, « nom (2) » pour un déplacement. */
export function nomLibre(pris: Iterable<string>, nom: string, cut: boolean, dossier: boolean): string {
  const l = [...pris, nom];
  if (!cut) return copyName(l, nom);
  const i = dossier ? -1 : nom.lastIndexOf('.');
  return uniqName(l, i > 0 ? nom.slice(0, i) : nom, i > 0 ? nom.slice(i) : '');
}

interface Question { nom: string; dir: Path; cut: boolean; ancien: { e: Entry; d?: Detail }; nouveau: { dir: boolean; d?: Detail }; /** L'élément à transférer est dans celui qu'il remplacerait. */ dedans: boolean; /** Autres noms déjà pris. */ autres: number }

/** Remplacer, garder les deux ou ignorer ; null : on ne fait rien du tout. */
function demander(q: Question): Promise<{ r: Reponse; tous: boolean } | null> {
  return new Promise(resolve => {
    const o = h('div', 'dlg', `<form class="cft"><p></p><dl><dt>Déjà là</dt><dd></dd><dt></dt><dd></dd></dl><small></small>${q.autres ? '<label><input type="checkbox"><span></span></label>' : ''}
<div><button type="button" class="ghost" data-non>${q.autres ? 'Tout annuler' : 'Annuler'}</button><span class="sp"></span><button type="button" class="ghost" data-r="ignorer">Ignorer</button><button type="button" class="ghost" data-r="remplacer">Remplacer</button><button class="pri" data-r="garder">Garder les deux</button></div></form>`);
    const dire = (dossier: boolean, d?: Detail) => [dossier ? 'dossier' : d ? bytes(d.size) : 'fichier', d?.mtime ? `modifié le ${DATE.format(d.mtime)}` : ''].filter(Boolean).join(', ');
    $('p', o).textContent = `« ${q.nom} » existe déjà dans « ${q.dir.length ? segLabel(q.dir.at(-1)!) : 'Dossier personnel'} ».`;
    const [a, b] = o.querySelectorAll('dd'); a.textContent = dire(q.ancien.e.dir, q.ancien.d); b.textContent = dire(q.nouveau.dir, q.nouveau.d);
    o.querySelectorAll('dt')[1].textContent = q.cut ? 'À déplacer' : 'À copier';
    $('small', o).textContent = q.dedans ? 'Impossible de remplacer un dossier par un élément qu’il contient.'
      : `Remplacer ${removalKind([...q.dir, q.nom]) === 'deleted' ? 'supprime définitivement l’ancien' : 'envoie l’ancien à la corbeille'}${q.ancien.e.dir ? ', avec tout ce qu’il contient' : ''}.`;
    $<HTMLButtonElement>('[data-r=remplacer]', o).disabled = q.dedans;
    if (q.autres) $('label span', o).textContent = q.autres === 1 ? 'Faire pareil pour l’autre nom déjà pris' : `Faire pareil pour les ${q.autres} autres noms déjà pris`;
    const fin = (r: Reponse | null) => { const tous = !!$<HTMLInputElement>('label input', o)?.checked; o.remove(); resolve(r && { r, tous }); };
    poser(o, document.body, () => fin(null));
    donnerClavier(() => $('.pri', o).focus());
    o.onclick = e => { const x = (e.target as Element).closest<HTMLElement>('button'); if (!x) return; e.preventDefault(); fin((x.dataset.r as Reponse | undefined) ?? null); };
    $('form', o).onsubmit = e => { e.preventDefault(); fin('garder'); };
  });
}

/** Prépare le transfert de `src` dans `dir` ; null si la personne annule. */
export async function prevoir(src: Path[], dir: Path, cut: boolean, question = demander): Promise<Prevu[] | null> {
  const la = await fs().list(dir), exact = new Map(la.map(e => [cle(e.name), e])), plie = new Map(la.map(e => [cle(e.name).toLowerCase(), e]));
  const pris = new Set(la.map(e => e.name)), out: Prevu[] = [], conflits: { p: Path; e: Entry }[] = [];
  for (const p of src) {
    const nom = p.at(-1)!;
    let e = exact.get(cle(nom));
    // Une clé USB ne distingue pas les majuscules : c'est elle qui dit si « A.txt » est déjà « a.txt ».
    if (!e && onDisk(dir)) { const x = plie.get(cle(nom).toLowerCase()); if (x && await fs().stat([...dir, nom])) e = x; }
    if (e && !memeDossier(p, dir)) { conflits.push({ p, e }); continue; }
    // Copie sur place, ou deux éléments du même nom venus de dossiers différents : le deuxième change de nom.
    const libre = pris.has(nom) ? nomLibre(pris, nom, cut, !!(await fs().stat(p))?.dir) : nom;
    pris.add(libre); out.push({ p, nom: libre });
  }
  if (!conflits.length) return out;
  const infos = new Map<string, Record<string, Detail>>();
  const detail = async (p: Path) => { const d = p.slice(0, -1), k = d.join('/'); if (!infos.has(k)) infos.set(k, await fs().details(d).catch(() => ({}))); return infos.get(k)![p.at(-1)!]; };
  let tous: Reponse | null = null;
  const remplaces = new Set<string>();
  for (const [i, { p, e }] of conflits.entries()) {
    const ancien = [...dir, e.name], dossier = !!(await fs().stat(p))?.dir, dedans = sameOrInside(p, ancien), autres = conflits.length - i - 1;
    let r: Reponse | null = tous;
    if (!r) {
      const a = await question({ nom: p.at(-1)!, dir, cut, ancien: { e, d: await detail(ancien) }, nouveau: { dir: dossier, d: await detail(p) }, dedans, autres });
      if (!a) return null;
      r = a.r; if (a.tous) tous = r;
    }
    if (r === 'ignorer') continue;
    // Déjà remplacé par un autre du même nom, ou impossible à remplacer : les deux sont gardés.
    if (r === 'remplacer' && !dedans && !remplaces.has(e.name)) { remplaces.add(e.name); out.push({ p, nom: p.at(-1)!, ancien }); continue; }
    const libre = nomLibre(pris, p.at(-1)!, cut, dossier); pris.add(libre); out.push({ p, nom: libre });
  }
  return out;
}
