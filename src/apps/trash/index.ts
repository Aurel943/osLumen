import './trash.css';
import { $, $$, esc } from '../../core/dom';
import { ask } from '../../wm/dialog';
import type { Win } from '../../wm/types';
import { fs, type TrashItem } from '../../fs';
import { bytes } from '../../system/info';
import { fileIco } from '../fileIcon';
import { toast } from '../../shell/toast';
import { menu } from '../../shell/contextmenu';
import { lasso, mesures } from '../../shell/lasso';

const when = (t: number): string => t ? new Date(t).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
const n = (k: number): string => `${k} élément${k > 1 ? 's' : ''}`;
const msg = (e: unknown): string => (e as Error).message;

/** Corbeille : éléments supprimés, restauration à leur place d'origine, suppression définitive. */
export function initTrash(w: Win): void {
  const bin = fs().bin, sel = new Set<string>();
  let items: TrashItem[] = [];
  w.body.innerHTML = `<div class="tr"><div class="fbar"><button data-a="restore">Restaurer</button><button data-a="purge">Supprimer définitivement</button><span class="sp"></span><button data-a="empty">Vider la corbeille</button></div><div class="tl" tabindex="0"></div><div class="fstat" aria-live="polite"></div></div>`;
  const list = $('.tl', w.body), stat = $('.fstat', w.body);

  const paint = () => {
    $$<HTMLElement>('tbody tr', list).forEach(r => { const s = sel.has(r.dataset.id!); r.classList.toggle('on', s); r.setAttribute('aria-selected', String(s)); });
    stat.textContent = n(items.length) + (sel.size ? ` · ${sel.size} sélectionné${sel.size > 1 ? 's' : ''}` : '');
    $<HTMLButtonElement>('[data-a=restore]', w.body).disabled = $<HTMLButtonElement>('[data-a=purge]', w.body).disabled = !sel.size;
    $<HTMLButtonElement>('[data-a=empty]', w.body).disabled = !items.length;
  };
  const r = async () => {
    if (!(await bin.canList())) {
      items = [];
      list.innerHTML = '<p class="note">Les éléments supprimés sont dans la corbeille de votre système. Ouvrez-la depuis le Finder pour les restaurer.</p>';
      return paint();
    }
    try { items = (await bin.list()).sort((a, b) => b.deletedAt - a.deletedAt); } catch (e) { items = []; toast('Corbeille illisible', msg(e)); }
    for (const id of [...sel]) if (!items.some(i => i.id === id)) sel.delete(id);
    list.innerHTML = items.length
      ? `<table role="grid" aria-label="Éléments supprimés"><thead><tr><th>Nom</th><th>Emplacement d’origine</th><th>Supprimé le</th><th>Taille</th></tr></thead><tbody>${items.map(i => `<tr data-id="${esc(i.id)}" aria-selected="false"><td>${fileIco({ name: i.name, dir: i.dir, image: false }, 20)}<span>${esc(i.name)}</span></td><td>${esc(i.origin.join(' / ') || (fs().kind === 'tauri' ? 'Dossier personnel' : 'Racine'))}</td><td>${when(i.deletedAt)}</td><td>${i.dir ? '—' : bytes(i.size)}</td></tr>`).join('')}</tbody></table>`
      : '<p class="note">La corbeille est vide.</p>';
    w.title(items.length ? `Corbeille (${items.length})` : 'Corbeille');
    paint();
  };
  w.refresh = () => void r();

  let ancre = '';
  list.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch' || (e.target as Element).closest('tr[data-id]')) return;
    let garde: string[] = [];
    lasso(list, e, { viser: () => mesures(list, $$('tr[data-id]', list)), debut: a => { garde = a ? [...sel] : []; }, choisir: l => { sel.clear(); garde.forEach(x => sel.add(x)); l.forEach(x => sel.add(x.dataset.id!)); paint(); } });
  });
  list.oncontextmenu = e => {
    e.preventDefault();
    const id = (e.target as Element).closest<HTMLElement>('tr[data-id]')?.dataset.id;
    if (id && !sel.has(id)) { sel.clear(); sel.add(id); ancre = id; paint(); } else if (!id) { sel.clear(); paint(); }
    menu(e.clientX, e.clientY, id ? [['Restaurer', () => act('restore'), { k: 'Entrée' }], '-', ['Supprimer définitivement', () => act('purge'), { k: 'Suppr', rouge: true }]]
      : [['Tout sélectionner', () => { items.forEach(i => sel.add(i.id)); paint(); }, { k: 'Ctrl + A', off: !items.length }], '-', ['Vider la corbeille', () => act('empty'), { off: !items.length, rouge: true }]]);
  };
  list.onclick = e => {
    const row = (e.target as Element).closest<HTMLElement>('tr[data-id]');
    if (e.shiftKey && row && ancre) {
      const i = items.findIndex(x => x.id === ancre), j = items.findIndex(x => x.id === row.dataset.id);
      if (!e.ctrlKey) sel.clear();
      if (i >= 0 && j >= 0) { items.slice(Math.min(i, j), Math.max(i, j) + 1).forEach(x => sel.add(x.id)); paint(); return; }
    }
    if (!(e.ctrlKey || e.metaKey)) sel.clear();
    ancre = row?.dataset.id ?? '';
    if (row) { const id = row.dataset.id!; if (sel.has(id)) sel.delete(id); else sel.add(id); }
    paint();
  };
  list.ondblclick = e => {
    const row = (e.target as Element).closest<HTMLElement>('tr[data-id]');
    if (row) { sel.clear(); sel.add(row.dataset.id!); act('restore'); }
  };
  const act = (a: string) => {
    const ids = [...sel];
    if (a === 'restore' && ids.length) {
      bin.restore(ids).then(() => { toast('Restauré', n(ids.length)); sel.clear(); }, e => toast('Restauration impossible', msg(e))).finally(r);
    }
    if (a === 'purge' && ids.length) {
      ask(w.el, `Supprimer définitivement ${ids.length > 1 ? `ces ${ids.length} éléments` : 'cet élément'} ? Cette action est irréversible.`, null, () => {
        bin.purge(ids).then(() => sel.clear(), e => toast('Suppression impossible', msg(e))).finally(r);
      });
    }
    if (a === 'empty' && items.length) {
      ask(w.el, `Vider la corbeille (${n(items.length)}) ? Cette action est irréversible.`, null, () => {
        bin.empty().then(() => { sel.clear(); toast('Corbeille vidée', n(items.length)); }, e => toast('Impossible de vider la corbeille', msg(e))).finally(r);
      });
    }
  };
  $('.fbar', w.body).onclick = e => { const a = (e.target as Element).closest<HTMLElement>('[data-a]')?.dataset.a; if (a) act(a); };
  w.onkey = e => {
    if ($('.dlg', w.el) || (e.target as Element).closest?.('button')) return;
    if (e.key === 'Delete') act('purge');
    if (e.key === 'Enter') act('restore');
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); items.forEach(i => sel.add(i.id)); paint(); }
  };
  void r();
}
