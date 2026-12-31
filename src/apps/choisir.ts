/** Choisir un fichier à ouvrir, ou l'endroit et le nom d'un fichier à enregistrer : la même boîte dans toutes les applis. */
import './choisir.css';
import { $, $$, esc, h } from '../core/dom';
import { fs, onDisk, onSystem, segLabel, type Entry, type Path } from '../fs';
import { clean } from '../fs/tree';
import { nomRefuse, plier } from '../fs/texte';
import { donnerClavier, poser } from '../wm/dialog';
import { toast } from '../shell/toast';
import { fileIco } from './fileIcon';
import { importFiles } from './files/echange';
import { favoris } from './files/favoris';
import { sortItems } from './files/sort';

interface Choix {
  titre: string;
  /** Dossier montré d'abord. */
  depart: Path;
  /** Nom proposé : la boîte sert alors à enregistrer. */
  nom?: string;
  /** Fichiers montrés (les dossiers le sont toujours). */
  filtre?: (e: Entry) => boolean;
  /** Site : types acceptés pour un fichier de l'appareil. */
  accept?: string;
}

/** Chemin choisi, ou null si la personne annule. Pour enregistrer, c'est à l'appli de demander avant de remplacer un fichier. */
export function choisir(host: HTMLElement, o: Choix): Promise<Path | null> {
  const save = o.nom !== undefined, web = fs().kind === 'browser' && !save;
  return new Promise(resolve => {
    let cur: Path = [...o.depart], items: Entry[] = [], sel = '', token = 0;
    const d = h('div', 'dlg', `<form class="chx"><p>${esc(o.titre)}</p><nav class="chp" aria-label="Dossiers"></nav><div class="chc"></div><div class="plist" role="listbox" tabindex="0" aria-label="Fichiers"></div>
<input autocomplete="off" spellcheck="false" aria-label="${save ? 'Nom du fichier' : 'Filtrer'}" placeholder="${save ? 'Nom du fichier' : 'Filtrer par nom'}">
<div>${web ? `<label class="ghost" tabindex="0">Depuis cet appareil…<input type="file" ${o.accept ? `accept="${o.accept}"` : ''} hidden></label><span class="sp"></span>` : ''}<button type="button" class="ghost" data-non>Annuler</button><button class="pri">${save ? 'Enregistrer' : 'Ouvrir'}</button></div></form>`);
    const list = $('.plist', d), inp = $<HTMLInputElement>('form>input', d), pri = $<HTMLButtonElement>('.pri', d);
    const fin = (p: Path | null) => { d.remove(); resolve(p); };
    const montres = () => { const q = save ? '' : plier(inp.value.trim()); return items.filter(e => !q || plier(e.name).includes(q)); };
    const peindre = () => {
      const l = montres();
      if (!l.some(e => e.name === sel)) sel = save ? '' : l.find(e => !e.dir)?.name ?? l[0]?.name ?? '';
      list.innerHTML = l.map(e => `<button type="button" tabindex="-1" role="option" data-n="${esc(e.name)}" aria-selected="${e.name === sel}" class="${e.name === sel ? 'on' : ''}">${fileIco(e, 22)}<span>${esc(e.name)}</span></button>`).join('') || `<p>${save ? 'Ce dossier est vide.' : inp.value ? 'Aucun nom ne correspond.' : 'Rien à ouvrir dans ce dossier.'}</p>`;
      if (!save) pri.disabled = !sel;
      $('.on', list)?.scrollIntoView({ block: 'nearest' });
    };
    const aller = async (p: Path) => {
      const t = ++token;
      let l: Entry[];
      try { l = await fs().list(p); } catch (e) { toast('Dossier illisible', (e as Error).message, 'error'); return; }
      if (t !== token) return;
      cur = p; sel = ''; if (!save) inp.value = '';
      items = sortItems(l.filter(e => e.dir || !o.filtre || o.filtre(e)).map(e => ({ key: e.name, e, size: 0, mtime: 0, where: '' })), 'name', false).map(i => i.e);
      $('.chc', d).innerHTML = cur.map((s, i) => `<button type="button" tabindex="-1" data-i="${i}">${esc(segLabel(s))}</button>`).join('<span>›</span>') || `<span>${onDisk(cur) ? '' : 'Dossier personnel'}</span>`;
      list.scrollTop = 0; peindre();
      $$('.chp button', d).forEach(b => b.classList.toggle('on', b.dataset.p === JSON.stringify(cur)));
    };
    const valider = async () => {
      const e = items.find(x => x.name === sel);
      if (!save) { if (e) { if (e.dir) void aller([...cur, e.name]); else fin([...cur, e.name]); } return; }
      const v = clean(inp.value).normalize('NFC'), r = nomRefuse(v);
      if (!v) return;
      if (r) { toast('Nom non autorisé', r[0].toUpperCase() + r.slice(1), 'error'); return; }
      fin([...cur, v]);
    };
    const prendre = (n: string) => { sel = n; if (save && !items.find(e => e.name === n)?.dir) inp.value = n; $$('[data-n]', list).forEach(b => { const s = b.dataset.n === n; b.classList.toggle('on', s); b.setAttribute('aria-selected', String(s)); if (s) b.scrollIntoView({ block: 'nearest' }); }); if (!save) pri.disabled = !sel; };
    let dernier = '', quand = 0;
    list.onclick = e => {
      const n = (e.target as Element).closest<HTMLElement>('[data-n]')?.dataset.n; if (n === undefined) return;
      const x = items.find(i => i.name === n)!, deux = n === dernier && Date.now() - quand < 450;
      dernier = n; quand = Date.now();
      // Un dossier s'ouvre d'un clic, comme un fichier dans la boîte d'ouverture ; pour enregistrer, un fichier donne son nom.
      if (x.dir) void aller([...cur, n]); else { prendre(n); if (!save || deux) void valider(); }
    };
    $('.chc', d).onclick = e => { const i = (e.target as Element).closest<HTMLElement>('[data-i]')?.dataset.i; if (i) void aller(cur.slice(0, +i + 1)); };
    $('.chp', d).onclick = e => { const p = (e.target as Element).closest<HTMLElement>('[data-p]')?.dataset.p; if (p) void aller(JSON.parse(p) as Path); };
    inp.oninput = () => { if (!save) peindre(); };
    d.addEventListener('keydown', e => {
      if (e.key === 'Escape' || e.key === 'Tab') return;
      const l = montres(), i = l.findIndex(x => x.name === sel);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = l[Math.max(0, Math.min(l.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]; if (n) prendre(n.name); }
      else if (e.key === 'Backspace' && (e.target !== inp || (!save && !inp.value)) && cur.length > 1) { e.preventDefault(); void aller(cur.slice(0, -1)); }
      else if (e.key === 'Enter' && (e.target === list || (save && e.target === inp && sel && items.find(x => x.name === sel)?.dir))) { e.preventDefault(); const x = items.find(y => y.name === sel); if (x?.dir) void aller([...cur, sel]); else void valider(); }
      else if (e.key === 'Enter' && (e.target as Element).matches('label')) $('input', e.target as HTMLElement).click();
    });
    if (web) $<HTMLInputElement>('input[type=file]', d).onchange = async e => {
      const f = (e.target as HTMLInputElement).files; if (!f?.length) return;
      const made = await importFiles([...f], cur); if (made[0]) fin(made[0]);
    };
    $('[data-non]', d).onclick = () => fin(null);
    $('form', d).onsubmit = e => { e.preventDefault(); void valider(); };
    poser(d, host, () => fin(null));
    void Promise.all([fs().places(), Promise.all(favoris().filter(p => !onSystem(p)).map(async p => ((await fs().stat(p).catch(() => null))?.dir ? [{ path: p, label: segLabel(p.at(-1)!) }] : [])))]).then(([pl, fv]) => {
      const l = [...pl, ...fv.flat()];
      $('.chp', d).innerHTML = l.map(p => `<button type="button" tabindex="-1" data-p="${esc(JSON.stringify(p.path))}">${esc(p.label)}</button>`).join('');
      void aller(cur);
    });
    if (save) inp.value = o.nom!;
    donnerClavier(() => { inp.focus(); const p = inp.value.lastIndexOf('.'); if (save) inp.setSelectionRange(0, p > 0 ? p : inp.value.length); });
  });
}
