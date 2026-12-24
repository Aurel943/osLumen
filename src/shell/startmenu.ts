import { $, $$, esc, h } from '../core/dom';
import { G, tile } from '../core/glyphs';
import { defaire } from '../core/historique';
import { comprendre } from '../assistant/comprendre';
import { preparer, type Action } from '../assistant/agir';
import { trouver } from '../assistant/fichiers';
import { errText } from '../system/controls';
import { modelePret } from '../system/modele';
import { calculer } from '../core/calcul';
import { fs, showPath, type Entry, type Path } from '../fs';
import { getRecent, removeRecent } from '../fs/recent';
import { espaces } from '../settings/espaces';
import { curDesk, getApps, ico, openApp, switchDesk } from '../wm/wm';
import { openFile } from '../apps/openFile';
import { fileIco } from '../apps/fileIcon';
import { closePanels } from './panelBase';
import { doPower, lock, powerMenu } from './session';
import { installedApps, type Installed } from '../system/launcher';
import { icoAppli, ouvrirAppli } from './applis';
import { desinstaller } from './retrait';
import { auDemarrage, setDemarrage } from './demarrage';
import { on } from '../core/bus';
import { toast } from './toast';
import { menu, type MenuItem } from './contextmenu';
import { pinItems } from './epingles';
import { inTauri } from '../core/env';
import { plier } from '../fs/texte';
import { S } from '../settings/state';
import { rang } from './rang';
import { REGLAGES } from './reglages';
import { voisinEcran } from './fleches';

const ligne = (attrs: string, icone: string, titre: string, sous: string) => `<button class="row1" ${attrs}>${icone}<span><b>${titre}</b><small>${sous}</small></span></button>`;
const appRow = (a: string, APPS = getApps()) => ligne(`data-app="${a}"`, ico(a, 32), APPS[a].n, 'Appli Lumen');
const instRow = (i: Installed) => ligne(`data-inst="${esc(i.cle)}"`, icoAppli('x:' + i.cle, 32), esc(i.name), 'Appli de l’ordinateur');
const row = (p: Path, e: Entry, where: string) => ligne(`data-p="${esc(JSON.stringify(p))}"`, fileIco(e, 32), esc(p.at(-1)), esc(where));
/** Chemins existants, avec leur description. */
const withStat = async (ps: Path[]): Promise<[Path, Entry][]> =>
  (await Promise.all(ps.map(async p => [p, await fs().stat(p)] as const))).filter((x): x is [Path, Entry] => !!x[1]);

/** Actions proposées par la recherche. */
const ACTIONS: [string, string, () => void][] = [
  ['Verrouiller', 'écran session lock', lock],
  ['Éteindre', 'arrêter ordinateur arrêt', () => void doPower('shutdown')],
  ['Redémarrer', 'ordinateur relancer', () => void doPower('reboot')],
  ['Mettre en veille', 'ordinateur sommeil suspendre', () => void doPower('suspend')],
];

/** Phrase tapée et comprise par l'assistant (« mode nuit à 21 h »). */
let phrase: Action | null = null;
async function agir(a: Action, texte: string): Promise<void> {
  if (a.lire) { openApp('assistant', texte); return; }
  try {
    const r = await a.faire(), g = r.geste;
    toast(r.texte, g === undefined ? undefined : 'Cliquez pour annuler', r.erreur ? 'error' : null, g === undefined ? undefined : () => void defaire(g).catch(e => toast('Annulation impossible', errText(e), 'error')));
  } catch (e) { toast('Action impossible', errText(e), 'error'); }
}

let token = 0;
/** Fichiers trouvés à la frappe précédente : ils restent affichés tant que les nouveaux ne sont pas là. */
let fichiers: [Path, Entry][] = [];
let installees: Installed[] = [];
/** Entrée tapée avant l'arrivée des fichiers, alors que rien d'autre ne correspond : on attend le résultat. */
let attente = false, choisi = false;

/** Lignes de résultats, la meilleure d'abord : calcul, applis, actions et réglages, fichiers, web. */
function resultats(brut: string): string {
  const q = plier(brut), APPS = getApps(), l: [number, string][] = [];
  const ajoute = (r: number, html: string) => { if (r < Infinity) l.push([r, html]); };
  for (const a of Object.keys(APPS)) if (!APPS[a].hidden) ajoute(rang(brut, APPS[a].n, APPS[a].k), appRow(a, APPS));
  let n = 0;
  for (const i of installees) { const r = rang(brut, i.name); if (r < Infinity && n++ < 8) ajoute(r + 0.2, instRow(i)); }
  if (q.length > 1) espaces().forEach((e, i) => { if (e) ajoute(rang(brut, e.nom, 'espace bureau passer') + 0.3, ligne(`data-esp="${i}"`, tile(e.couleur, G.apps, 32), `Espace ${esc(e.nom)}`, i === curDesk() ? 'Affiché' : 'Passer à cet espace')); });
  ACTIONS.forEach(([t, k], i) => ajoute(rang(brut, t, k) + 0.4, ligne(`data-act="${i}"`, tile('#5f6e7d', G.lock, 32), t, 'Action')));
  if (q.length > 1) REGLAGES.map(([t, c, k]) => [rang(brut, t, k) + 0.5, t, c] as const).filter(x => x[0] < Infinity).sort((a, b) => a[0] - b[0]).slice(0, 4)
    .forEach(([r, t, c]) => ajoute(r, ligne(`data-app="settings" data-arg="${esc(`${c}#${t}`)}"`, ico('settings', 32), esc(t), 'Paramètres')));
  l.sort((a, b) => a[0] - b[0]);
  const v = calculer(brut), res = v === null ? '' : v.toLocaleString('fr-FR', { maximumFractionDigits: 10 });
  const mots = brut.split(/\s+/).length;
  return (phrase ? ligne(`data-phrase="${esc(brut)}"`, ico(phrase.ico, 32), esc(phrase.titre), 'Assistant : Entrée pour le faire') : '') + (v === null ? '' : ligne(`data-calc="${esc(String(v).replace('.', ','))}"`, ico('calc', 32), `= ${esc(res)}`, 'Entrée pour copier le résultat'))
    + l.map(x => x[1]).join('')
    + fichiers.map(([p, e]) => row(p, e, showPath(p.slice(0, -1)) || 'Ce PC')).join('')
    + (!phrase && mots > 2 && modelePret() ? ligne(`data-app="assistant" data-arg="${esc(brut)}"`, ico('assistant', 32), esc(brut), 'Demander à l’assistant') : '')
    + ligne(`data-app="web" data-arg="${esc(brut)}"`, ico('web', 32), esc(brut), 'Rechercher sur le web');
}

const lignes = () => $$('#res .row1');
const cle = (b?: Element | null) => (b ? JSON.stringify({ ...(b as HTMLElement).dataset }) : '');
/** Met en avant un résultat : c'est lui qu'Entrée ouvre. */
function viser(b: HTMLElement | undefined): void {
  lignes().forEach((x, i) => { x.id = 'mr' + i; x.classList.toggle('sel', x === b); });
  const q = $('#q');
  if (b) { q.setAttribute('aria-activedescendant', b.id); b.scrollIntoView({ block: 'nearest' }); } else q.removeAttribute('aria-activedescendant');
}
function poser(brut: string): void {
  const avant = choisi ? cle($('#res .sel')) : '';
  $('#mres').innerHTML = resultats(brut);
  const l = lignes();
  viser(l.find(x => avant && cle(x) === avant) ?? l[0]);
}

/** Menu Démarrer : applis épinglées et fichiers récents, ou résultats de recherche quand on tape. */
export async function renderMenu(): Promise<void> {
  const t = ++token, APPS = getApps();
  const brut = $<HTMLInputElement>('#q').value.trim(), q = plier(brut);
  const all = !q && !$('#all').hidden;
  attente = false; choisi = false;
  $('#home').hidden = !!q || all; $('#res').hidden = !q;
  const vis = Object.keys(APPS).filter(a => !APPS[a].hidden);
  if (all) {
    const lumen = [...vis].sort((a, b) => APPS[a].n.localeCompare(APPS[b].n, 'fr')).map(a => appRow(a, APPS)).join('');
    $('#alist').innerHTML = `<p class="sec">Lumen OS</p>${lumen}` + (inTauri() ? '<p class="sec">Ordinateur</p><p class="mempty">Recherche des applis installées…</p>' : '');
    const inst = await installedApps();
    if (t !== token || !inTauri()) return;
    $('#alist').innerHTML = `<p class="sec">Lumen OS</p>${lumen}<p class="sec">Ordinateur · ${inst.length}</p>` + (inst.map(instRow).join('') || '<p class="mempty">Aucune appli trouvée.</p>');
    return;
  }
  if (!q) {
    fichiers = [];
    $('#pins').innerHTML = vis.map(a => `<button class="pin" data-app="${a}">${ico(a, 36)}<span>${APPS[a].n}</span></button>`).join('');
    const rs = await withStat(getRecent());
    if (t !== token) return;
    $('#recent').innerHTML = rs.length
      ? rs.map(([p, e]) => row(p, e, showPath(p.slice(0, -1)))).join('')
      : '<p class="mempty">Les fichiers que vous ouvrez apparaîtront ici.</p>';
    return;
  }
  const docs = $('#mdocs');
  // Un seul mot est une recherche, jamais une demande.
  const d = brut.includes(' ') ? comprendre(brut) : null;
  phrase = null;
  if (d && d.t !== 'ouvrir' && d.t !== 'fermer' && d.t !== 'calcul') { const a = await preparer(d); if (t !== token) return; phrase = a; }
  // Applis, réglages et calculs tout de suite ; les fichiers dès qu'ils sont trouvés.
  fichiers = fichiers.filter(([p]) => plier(p.at(-1)!).includes(q));
  docs.innerHTML = '';
  poser(brut);
  const [found, inst] = await Promise.all([(d?.t === 'chercher' ? trouver(d, 8).then(r => r.l.map(x => x.path)) : fs().search(brut, 12)).catch(() => []).then(withStat), installedApps()]);
  if (t !== token) return;
  fichiers = found; installees = inst;
  if (d?.t === 'ouvrir' || d?.t === 'fermer') { const a = await preparer(d); if (t !== token) return; phrase = a; }
  poser(brut);
  if (attente) { attente = false; lignes()[0]?.click(); return; }
  if (!S.contenu || q.length < 3) return;
  // Une frappe rapide ne lance qu'une recherche.
  await new Promise(r => setTimeout(r, 180));
  if (t !== token) return;
  const noms = new Set(found.map(([p]) => p.join('/')));
  const hits = (await fs().searchText(brut, 10).catch(() => [])).filter(x => !noms.has(x.path.join('/'))).slice(0, 6);
  if (t !== token) return;
  docs.innerHTML = hits.length ? '<h4>Dans vos documents</h4>' + hits.map(x => ligne(`data-p="${esc(JSON.stringify(x.path))}"`, fileIco({ name: x.path.at(-1)!, dir: false, image: false }, 32), esc(x.path.at(-1)), `${esc(x.before)}<mark>${esc(x.hit)}</mark>${esc(x.after)}`)).join('') : '';
  viser($('#res .sel') ?? undefined);
}

/** Boutons du menu qu'on parcourt aux flèches, hors recherche. */
const parcours = () => $$('#menu .pin,#menu .row1,#menu .hb,#menu footer button').filter(b => b.offsetParent);

/** Menu ouvert : ce qu'on tape va à la recherche, même si le clavier est ailleurs. Vrai si le menu est ouvert. */
export function typeInMenu(e: KeyboardEvent): boolean {
  if ($('#menu').hidden) return false;
  const q = $<HTMLInputElement>('#q');
  if (document.activeElement !== q && !e.ctrlKey && !e.altKey && !e.metaKey && (e.key === 'Backspace' || (e.key.length === 1 && e.key !== ' '))) q.focus();
  return true;
}

function clavier(e: KeyboardEvent): void {
  const q = $<HTMLInputElement>('#q'), dansQ = e.target === q, l = lignes();
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (dansQ && !$('#res').hidden) {
    const i = l.findIndex(x => x.classList.contains('sel'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { choisi = true; viser(l[(i + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length]); }
    else if (e.key === 'Enter') {
      // Seule la recherche sur le web correspond : les fichiers ne sont peut-être pas encore arrivés.
      if (l.length === 1 && !choisi && !fini) { attente = true; } else (l[i] ?? l[0])?.click();
    } else return;
    e.preventDefault(); return;
  }
  if (!/^Arrow/.test(e.key)) return;
  const tous = parcours(), ici = document.activeElement as HTMLElement;
  if (dansQ) { if (e.key !== 'ArrowDown') return; (tous.find(b => b.matches('.pin,.row1')) ?? tous[0])?.focus(); }
  else if (tous.includes(ici)) { const n = voisinEcran(tous, ici, e.key); if (n) { n.focus(); n.scrollIntoView({ block: 'nearest' }); } else if (e.key === 'ArrowUp') q.focus(); }
  else return;
  e.preventDefault();
}
/** La recherche en cours est terminée. */
let fini = true;

const demarre = (a: string): MenuItem => ['Ouvrir au démarrage', () => setDemarrage(a, !auDemarrage(a)), { on: auDemarrage(a) }];
function contexte(e: MouseEvent): void {
  const b = (e.target as Element).closest<HTMLElement>('[data-app],[data-p],[data-inst]');
  e.preventDefault(); if (!b) return;
  const it: MenuItem[] = [['Ouvrir', () => b.click()]], a = b.dataset.app;
  if (a && !b.dataset.arg) it.push('-', ...pinItems(a), demarre(a));
  if (b.dataset.inst) { const c = b.dataset.inst; it.push('-', ...pinItems('x:' + c), demarre('x:' + c), '-', ['Désinstaller…', () => { closePanels(); void desinstaller(c); }, { rouge: true }]); }
  if (b.dataset.p) {
    const p = JSON.parse(b.dataset.p) as Path;
    it.push(['Ouvrir l’emplacement', () => openApp('files', p.slice(0, -1))]);
    if (b.closest('#recent')) it.push('-', ['Retirer des récents', () => { removeRecent(p); void renderMenu(); }]);
  }
  menu(e.clientX, e.clientY, it);
}

export function initStartMenu(): void {
  const q = $<HTMLInputElement>('#q');
  const chercher = () => { fini = false; const p = renderMenu(), t = token; void p.finally(() => { if (t === token) fini = true; }); };
  q.oninput = () => { $('#all').hidden = true; $('#res').scrollTop = 0; chercher(); };
  $('#menu').addEventListener('keydown', clavier);
  $('#menu').addEventListener('contextmenu', contexte);
  $('#res').addEventListener('pointermove', e => { const b = (e.target as Element).closest<HTMLElement>('.row1'); if (b && !b.classList.contains('sel')) { choisi = true; lignes().forEach(x => x.classList.toggle('sel', x === b)); q.setAttribute('aria-activedescendant', b.id); } });
  $('#allB').onclick = () => { $('#all').hidden = false; void renderMenu(); };
  $('#allX').onclick = () => { $('#all').hidden = true; void renderMenu(); };
  $('#menu').addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-app],[data-p],[data-inst],[data-act],[data-calc],[data-esp],[data-phrase]'); if (!b) return;
    closePanels();
    const d = b.dataset;
    if (d.phrase) { if (phrase) void agir(phrase, d.phrase); }
    else if (d.app) openApp(d.app, d.arg);
    else if (d.esp) switchDesk(+d.esp);
    else if (d.act) ACTIONS[+d.act][2]();
    else if (d.calc) navigator.clipboard?.writeText(d.calc).then(() => toast('Résultat copié', d.calc, null), () => toast('Copie impossible', d.calc, 'error'));
    else if (d.inst) ouvrirAppli('x:' + d.inst);
    else void openFile(JSON.parse(d.p!));
  });
  // Les vraies icônes remplacent les initiales dès qu'elles sont lues, sans refaire la liste.
  on('applis', () => $$('#menu [data-inst]').forEach(b => { const v = h('div', '', icoAppli('x:' + b.dataset.inst, 32)).firstElementChild!, a = b.firstElementChild!; if (a.outerHTML !== v.outerHTML) a.replaceWith(v); }));
  $('#usr').onclick = () => openApp('settings', 'compte');
  $('#pw').onclick = e => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    void powerMenu(r.left - 150, r.top - 6);
  };
}
