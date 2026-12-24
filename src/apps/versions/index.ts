import './versions.css';
import { $, esc, h } from '../../core/dom';
import { emit, on } from '../../core/bus';
import { fs, isImageName, mimeOf, onDisk, showPath, type Path } from '../../fs';
import { isTextName } from '../../fs/textNames';
import { decoderTexte } from '../../fs/texte';
import { errText } from '../../system/controls';
import { bytes } from '../../system/info';
import { copier, disparus, lire, lister, oublierVersions, revenir, texteDe, type Liste } from '../../system/versions';
import { toast } from '../../shell/toast';
import { openApp, type Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { fileIco } from '../fileIcon';
import { openFile } from '../openFile';
import { pushUndo, undo, undoCreate, undoLabel } from '../undo';
import { dernier } from '../../core/historique';
import { lignes } from './lignes';

const JOUR = 86_400_000;
/** Dossiers dont les fichiers gardent leurs versions. */
export const aVersions = (p: Path): boolean => {
  if (!p.length || onDisk(p) || (fs().trash && p[0] === fs().trash![0])) return false;
  if (fs().kind === 'browser') return true;
  const s = fs().special; return [s.documents, s.desktop, s.pictures].some(d => d.length > 0 && d.every((x, i) => p[i] === x));
};
/** « Aujourd'hui à 14:32 », « Hier à 9:05 », « Mardi à 18:00 », « 3 mars 2026 à 10:15 ». */
export function quand(t: number, n = Date.now()): string {
  const d = new Date(t), minuit = new Date(n).setHours(0, 0, 0, 0), j = Math.round((minuit - new Date(t).setHours(0, 0, 0, 0)) / JOUR);
  const jour = j <= 0 ? 'Aujourd’hui' : j === 1 ? 'Hier' : j < 7 ? d.toLocaleDateString('fr-FR', { weekday: 'long' }) : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date(n).getFullYear() ? { year: 'numeric' } : {}) });
  return `${jour[0].toUpperCase()}${jour.slice(1)} à ${d.toLocaleTimeString('fr-FR', { hour: 'numeric', minute: '2-digit' })}`;
}
/** « lettre (3 mars 10 h 15).txt ». */
export function nomCopie(nom: string, t: number): string {
  const d = new Date(t), i = nom.lastIndexOf('.'), m = `${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })} ${d.getHours()} h ${String(d.getMinutes()).padStart(2, '0')}`;
  return i > 0 ? `${nom.slice(0, i)} (${m})${nom.slice(i)}` : `${nom} (${m})`;
}

/** Versions d'un fichier : un curseur, du plus ancien état à aujourd'hui. Pour un dossier : ses fichiers disparus. */
export function initVersions(w: Win, arg?: unknown): void {
  const p: Path = Array.isArray(arg) ? arg as Path : [];
  void fs().stat(p).then(e => { if (e?.dir || !p.length) perdus(w, p); else fichier(w, p); });
}

function perdus(w: Win, d: Path): void {
  w.title('Fichiers disparus');
  let vu = '';
  const voir = async () => {
    const l = await disparus(d).catch(e => { toast('Liste indisponible', errText(e), 'error'); return []; });
    const n = JSON.stringify(l);
    if (!w.el.isConnected || n === vu) return;
    vu = n;
    w.body.innerHTML = `<div class="ver"><header><b>Fichiers disparus</b><small class="mut">${esc(d.length ? showPath(d) : 'Partout')} · supprimés, ou déplacés hors des dossiers suivis, depuis moins de 30 jours</small></header>
<ul class="ver-l">${l.map((x, i) => { const n = x.chemin.split('/'); return `<li>${fileIco({ name: n.at(-1)!, dir: false, image: isImageName(n.at(-1)!) }, 30)}<span class="nf"><b>${esc(n.at(-1))}</b><small>${esc(showPath(n.slice(0, -1)))} · ${quand(x.version.id)} · ${bytes(x.version.taille)}</small></span><button data-v="${i}">Versions…</button><button class="pri" data-r="${i}">Récupérer</button></li>`; }).join('') || '<p class="ver-v">Aucun fichier disparu ici.</p>'}</ul></div>`;
    w.body.onclick = async e => {
      const b = (e.target as Element).closest<HTMLElement>('[data-r],[data-v]'); if (!b) return;
      const x = l[+(b.dataset.r ?? b.dataset.v!)], q = x.chemin.split('/');
      if (b.dataset.v) { openApp('versions', q); return; }
      try { await revenir(q, x.version.id); emit('fs:changed'); undoCreate([q], 'récupération'); toast('Fichier récupéré', showPath(q), null, () => void openFile(q)); } catch (err) { toast('Récupération impossible', errText(err), 'error'); }
    };
  };
  // Une autre appli peut aussi supprimer un fichier : la liste est relue tant que la fenêtre est ouverte.
  const fin = on('fs:changed', () => void voir()), t = setInterval(() => void voir(), 4000);
  w.onclose = () => { fin(); clearInterval(t); }; void voir();
}

function fichier(w: Win, p: Path): void {
  const nom = p.at(-1)!, texte = isTextName(nom) && !isImageName(nom);
  w.title(`Versions de « ${nom} »`);
  w.body.innerHTML = `<div class="ver"><header><b class="ver-q" aria-live="polite">Lecture…</b><small class="mut"></small></header><div class="ver-a" tabindex="0" aria-label="Aperçu"></div>
<div class="ver-c"><button data-p aria-label="Version précédente" title="Version précédente">‹</button><div><input type="range" min="0" max="0" value="0" aria-label="Remonter le temps"><div class="ver-t" aria-hidden="true"></div></div><button data-s aria-label="Version suivante" title="Version suivante">›</button></div>
<footer>${texte ? '<label><input type="checkbox" checked data-d> Montrer ce qui a changé</label>' : ''}<span class="sp"></span><button data-x>Effacer ces versions…</button><button data-c>En faire une copie</button><button class="pri" data-r>Revenir à cette version</button></footer></div>`;
  const Q = $('.ver-q', w.body), sous = $('header small', w.body), A = $('.ver-a', w.body), R = $<HTMLInputElement>('input[type=range]', w.body), T = $('.ver-t', w.body), diff = w.body.querySelector<HTMLInputElement>('[data-d]');
  const b = { r: $<HTMLButtonElement>('[data-r]', w.body), c: $<HTMLButtonElement>('[data-c]', w.body), p: $<HTMLButtonElement>('[data-p]', w.body), s: $<HTMLButtonElement>('[data-s]', w.body), x: $<HTMLButtonElement>('[data-x]', w.body) };
  let L: Liste = { versions: [], present: false }, tour = 0, url = '', occupe = false;
  const cache = new Map<number, Promise<Uint8Array>>();
  const contenu = (id: number) => { let c = cache.get(id); if (!c) { c = lire(p, id); cache.set(id, c); if (cache.size > 12) cache.delete(cache.keys().next().value!); } return c; };

  const apercu = async () => {
    const i = +R.value, v = L.versions[i], t = ++tour, actuel = L.present && i === L.versions.length - 1; if (!v) return;
    Q.textContent = actuel ? `Maintenant · ${quand(v.id).toLowerCase()}` : quand(v.id);
    R.setAttribute('aria-valuetext', Q.textContent);
    sous.textContent = `${bytes(v.taille)} · ${i + 1} sur ${L.versions.length}`;
    b.r.disabled = actuel; b.r.textContent = L.present ? 'Revenir à cette version' : 'Récupérer cette version'; b.c.disabled = !L.present; b.p.disabled = !i; b.s.disabled = i === L.versions.length - 1;
    let el: HTMLElement;
    try {
      if (isImageName(nom)) {
        const img = h('img'), u = URL.createObjectURL(new Blob([await contenu(v.id) as BlobPart], { type: mimeOf(nom) }));
        img.alt = nom; img.src = u; await img.decode(); if (t !== tour) { URL.revokeObjectURL(u); return; }
        if (url) URL.revokeObjectURL(url); url = u; el = img;
      } else {
        const s = texte ? decoderTexte(await contenu(v.id)) : await texteDe(p, v.id);
        const n = !actuel && texte && diff?.checked && L.present ? decoderTexte(await contenu(L.versions.at(-1)!.id)) : null, l = n === null || s === null ? null : lignes(s, n);
        if (t !== tour) return;
        el = h('pre');
        if (l) el.innerHTML = l.slice(0, 5000).map(x => `<div${x.t === '=' ? '' : ` class="${x.t === '-' ? 'alors' : 'depuis'}"`}>${esc(x.l) || ' '}</div>`).join('');
        else if (s !== null) el.textContent = s.slice(0, 400_000);
        else { el = h('div', 'ver-v', `${fileIco({ name: nom, dir: false, image: false }, 54)}<p>Pas d’aperçu pour ce type de fichier. « En faire une copie » permet de l’ouvrir sans rien remplacer.</p>`); }
        if (l && l.some(x => x.t !== '=')) el.prepend(h('div', 'ver-n', '<span class="alors">Ce qui n’y est plus</span> <span class="depuis">Ajouté depuis</span>'));
        else if (l) el.prepend(h('div', 'ver-n', 'Identique à aujourd’hui'));
      }
    } catch (e) { if (t !== tour) return; el = h('div', 'ver-v', `<p>Aperçu impossible : ${esc(errText(e))}</p>`); }
    const y = A.scrollTop; A.replaceChildren(el); A.scrollTop = y;
  };
  const charger = async (fin = false) => {
    const garde = L.versions[+R.value]?.id;
    fin ||= +R.value === L.versions.length - 1;
    try { L = await lister(p); } catch (e) { Q.textContent = 'Versions indisponibles'; sous.textContent = errText(e); [b.r, b.c, b.p, b.s, b.x].forEach(x => { x.disabled = true; }); return; }
    if (!w.el.isConnected) return;
    const n = L.versions.length, i = fin || garde === undefined ? n - 1 : Math.max(0, L.versions.findIndex(v => v.id === garde));
    R.max = String(Math.max(0, n - 1)); R.value = String(i); R.disabled = n < 2; b.x.disabled = !n;
    T.innerHTML = n > 1 && n <= 40 ? L.versions.map(() => '<i></i>').join('') : '';
    if (!n) { Q.textContent = 'Aucune version'; sous.textContent = 'Les versions apparaissent ici au fil des enregistrements.'; [b.r, b.c, b.p, b.s].forEach(x => { x.disabled = true; }); A.innerHTML = ''; return; }
    if (n === 1 && L.present) { await apercu(); sous.textContent = 'Une seule version pour l’instant : les suivantes apparaîtront ici au fil des enregistrements.'; return; }
    await apercu();
  };
  const bouger = (d: number) => { R.value = String(+R.value + d); void apercu(); };
  R.oninput = () => void apercu();
  if (diff) diff.onchange = () => void apercu();
  b.p.onclick = () => bouger(-1); b.s.onclick = () => bouger(1);
  b.c.onclick = async () => { const v = L.versions[+R.value]; try { const q = await copier(p, v.id, nomCopie(nom, v.id)); emit('fs:changed'); undoCreate([q], 'copie'); toast('Copie faite', `${q.at(-1)} · cliquez pour l’ouvrir`, null, () => void openFile(q)); } catch (e) { toast('Copie impossible', errText(e), 'error'); } };
  // Rien n'est perdu : l'état d'aujourd'hui devient une version de plus, et le geste s'annule.
  b.r.onclick = async () => {
    const v = L.versions[+R.value]; if (occupe || !v) return; occupe = true;
    try {
      const avant = await revenir(p, v.id);
      cache.clear(); emit('fs:changed');
      if (avant === null) undoCreate([p], 'récupération'); else pushUndo(`retour de « ${nom} » à une version précédente`, async () => { await revenir(p, avant); emit('fs:changed'); });
      const id = dernier('fichier')?.id;
      toast(avant === null ? 'Fichier récupéré' : 'Version remise en place', `${nom} · ${quand(v.id).toLowerCase()} · cliquez pour annuler`, null, () => { if (undoLabel()) void undo(id); });
      await charger(true);
    } catch (e) { toast('Retour impossible', errText(e), 'error'); }
    occupe = false;
  };
  b.x.onclick = () => ask(w.el, `Effacer les versions gardées de « ${nom} » ? Le fichier actuel ne change pas. C’est définitif.`, null, async () => { await oublierVersions(p).catch(e => toast('Effacement impossible', errText(e), 'error')); cache.clear(); await charger(true); }, undefined, 'Effacer');
  let t = 0;
  const fin = on('fs:changed', () => { clearTimeout(t); t = window.setTimeout(() => { if (!occupe && w.el.isConnected) { cache.clear(); void charger(); } }, 400); });
  const suivre = setInterval(async () => { const n = await lister(p).catch(() => null); if (n && !occupe && w.el.isConnected && JSON.stringify(n) !== JSON.stringify(L)) { cache.clear(); void charger(); } }, 4000);
  w.onclose = () => { fin(); clearTimeout(t); clearInterval(suivre); if (url) URL.revokeObjectURL(url); };
  void charger(true).then(() => R.focus());
}
