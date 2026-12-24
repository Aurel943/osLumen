/** Propriétés d'un fichier, d'un dossier ou d'une sélection : type, emplacement, taille complète, dates. */
import './proprietes.css';
import { $, esc, h } from '../core/dom';
import { fs, onDisk, segLabel, showPath, type Mesure, type Path } from '../fs';
import { bytes } from '../system/info';
import { donnerClavier, poser } from '../wm/dialog';
import { fileIco } from './fileIcon';
import { kindOf } from './files/sort';

const date = (t: number): string => (t ? new Date(t).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' }) : 'inconnue');
const n = (x: number, mot: string): string => `${x.toLocaleString('fr-FR')} ${mot}${x > 1 ? 's' : ''}`;
/** Total d'une sélection ; les dates n'ont de sens que pour un seul élément. */
export function total(l: Mesure[]): Mesure {
  const s = (k: 'taille' | 'fichiers' | 'dossiers') => l.reduce((a, m) => a + m[k], 0);
  return { taille: s('taille'), fichiers: s('fichiers'), dossiers: s('dossiers'), cree: 0, modifie: 0, partiel: l.some(m => m.partiel) };
}
export const contenu = (m: Mesure): string => (!m.fichiers && !m.dossiers ? 'Vide' : [m.fichiers ? n(m.fichiers, 'fichier') : '', m.dossiers ? n(m.dossiers, 'dossier') : ''].filter(Boolean).join(', '));
export const taille = (m: Mesure): string => `${m.partiel ? 'Plus de ' : ''}${bytes(m.taille)}${m.taille >= 1000 ? ` (${m.taille.toLocaleString('fr-FR')} octets)` : ''}`;

export async function proprietes(host: HTMLElement, l: Path[]): Promise<void> {
  if (!l.length || $('.dlg', host)) return;
  const un = l.length === 1 ? l[0] : null, e = un && await fs().stat(un);
  if (un && !e) return;
  const nom = un ? segLabel(un.at(-1) ?? 'Dossier personnel') : `${l.length} éléments`;
  const lieux = new Set(l.map(p => p.slice(0, -1).join('/'))), d = l[0].slice(0, -1);
  const ou = lieux.size > 1 ? 'Plusieurs dossiers' : d.length ? showPath(d) : onDisk(l[0]) ? '' : 'Dossier personnel';
  const lignes: [string, string][] = [['Type', e ? kindOf(e) : 'Plusieurs éléments'], ...(ou && un?.length !== 0 ? [['Emplacement', ou] as [string, string]] : []), ['Taille', '']];
  if (!e || e.dir) lignes.push(['Contient', '']);
  if (e?.image) lignes.push(['Dimensions', '']);
  if (un) lignes.push(['Modifié', ''], ['Créé', '']);
  const o = h('div', 'dlg', `<form class="prop"><header>${e ? fileIco(e, 40) : ''}<p>${esc(nom)}</p></header><dl>${lignes.map(([k, v]) => `<dt>${k}</dt><dd data-k="${k}">${v ? esc(v) : '<i>Calcul…</i>'}</dd>`).join('')}</dl><div><button class="pri">Fermer</button></div></form>`);
  const fermer = () => o.remove();
  poser(o, host, fermer);
  $('form', o).onsubmit = ev => { ev.preventDefault(); fermer(); };
  donnerClavier(() => $('.pri', o).focus());
  const ecrire = (k: string, v: string) => { const x = o.querySelector(`[data-k="${k}"]`); if (x) x.textContent = v; };
  if (e?.image) void fs().readImage(un!).then(async u => { const i = new Image(); i.src = u; await i.decode(); ecrire('Dimensions', `${i.naturalWidth} × ${i.naturalHeight} pixels`); }).catch(() => ecrire('Dimensions', 'inconnues'));
  try {
    const m = await Promise.all(l.map(p => fs().measure(p))), t = un ? m[0] : total(m);
    ecrire('Taille', taille(t));
    // Le dossier lui-même n'est pas compté ; une sélection, si.
    ecrire('Contient', contenu(un ? t : { ...t, dossiers: t.dossiers + (await Promise.all(l.map(p => fs().stat(p)))).filter(x => x?.dir).length }));
    ecrire('Modifié', date(t.modifie)); ecrire('Créé', date(t.cree));
  } catch { ['Taille', 'Contient', 'Modifié', 'Créé'].forEach(k => ecrire(k, 'inconnu')); }
}
