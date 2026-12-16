import './notes.css';
import { $ } from '../../core/dom';
import { node, fsChanged } from '../../fs/state';
import { addRecent } from '../../fs/recent';
import { txt, type Path } from '../../fs/tree';
import { close, openApp, type Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { toast } from '../../shell/toast';

/** Bloc-notes : édition d'un fichier texte, Ctrl+S, confirmation avant de fermer sans enregistrer. */
export function initNotes(w: Win, path?: unknown): void {
  let p: Path | null = Array.isArray(path) ? [...path] : null, dirty = false;
  w.body.innerHTML = `<div class="nt"><div class="fbar"><button data-a="new">Nouveau</button><button data-a="save">Enregistrer</button><button data-a="as">Enregistrer sous</button><span class="sp"></span><label><input type="checkbox" checked> Retour à la ligne</label></div><textarea spellcheck="false" aria-label="Texte"></textarea><div class="fstat"></div></div>`;
  const ta = $<HTMLTextAreaElement>('textarea', w.body), st = $('.fstat', w.body);
  const n = p && node(p); ta.value = n && n.t === 'txt' ? n.c : '';
  const upd = () => {
    w.title((dirty ? '• ' : '') + (p ? p.at(-1) : 'Sans titre') + ' – Bloc-notes');
    const v = ta.value, l = v.split('\n').length;
    st.textContent = `${l} ligne${l > 1 ? 's' : ''} · ${v.length} caractère${v.length > 1 ? 's' : ''}${p ? ' · ' + p.slice(0, -1).join(' / ') : ' · non enregistré'}`;
  };
  const onInput = () => { if (!dirty) dirty = true; upd(); };
  ta.oninput = onInput;
  const write = (): void => {
    const d = node(p!.slice(0, -1));
    if (!d || d.t !== 'dir') { p = null; return save(true); }
    const name = p!.at(-1)!, ex = d.c[name];
    if (ex && ex.t === 'txt') ex.c = ta.value; else d.c[name] = txt(ta.value);
    dirty = false; fsChanged(); addRecent(p!); upd(); toast('Enregistré', p!.join(' / '));
  };
  const save = (as?: boolean): void => {
    if (p && !as) return write();
    ask(w.el, 'Enregistrer dans Documents sous le nom', p ? p.at(-1)! : 'Note.txt', v => {
      if (!/\.\w+$/.test(v)) v += '.txt';
      p = [...(p ? p.slice(0, -1) : ['Documents']), v]; write();
    });
  };
  $('.fbar', w.body).onclick = e => {
    const a = (e.target as Element).closest<HTMLElement>('[data-a]')?.dataset.a;
    if (a === 'save') save(); if (a === 'as') save(true); if (a === 'new') openApp('notes');
  };
  $<HTMLInputElement>('input', w.body).onchange = e => { ta.wrap = (e.target as HTMLInputElement).checked ? 'soft' : 'off'; };
  ta.onkeydown = e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
    if (e.key === 'Tab') { e.preventDefault(); ta.setRangeText('    ', ta.selectionStart, ta.selectionEnd, 'end'); onInput(); }
  };
  w.canClose = () => {
    if (!dirty) return true;
    ask(w.el, 'Fermer sans enregistrer les modifications ?', null, () => { dirty = false; close(w); });
    return false;
  };
  upd(); setTimeout(() => ta.focus(), 60);
}
