import './notes.css';
import { $, esc } from '../../core/dom';
import { fs, showPath, type Path } from '../../fs';
import { addRecent } from '../../fs/recent';
import { close, openApp, type Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { toast } from '../../shell/toast';
import { printNode } from '../../system/print';
import { findAll, nextHit, replaceAll, type Hit } from './find';
import { adoptDraft, dropDraft, keepDraft, newDraftId, orphans, releaseDraft } from './drafts';

/** Au-delà, les occurrences ne sont plus surlignées une par une (la recherche marche toujours). */
const MARKS = 3000;

/** Bloc-notes : fichier texte, recherche et remplacement, impression ; le texte non enregistré survit à un plantage. */
export function initNotes(w: Win, path?: unknown): void {
  let p: Path | null = Array.isArray(path) ? [...path] : null, dirty = false;
  w.body.innerHTML = `<div class="nt"><div class="fbar"><button data-a="new">Nouveau</button><button data-a="save">Enregistrer</button><button data-a="as">Enregistrer sous</button><button data-a="find" title="Ctrl + F">Rechercher</button><button data-a="print" title="Ctrl + P">Imprimer</button><span class="sp"></span><label><input type="checkbox" checked> Retour à la ligne</label></div>
<div class="nfind" role="search" hidden><div><input class="nq" placeholder="Rechercher" aria-label="Rechercher"><span class="nn" aria-live="polite"></span><button data-f="prev" title="Précédent (Maj + Entrée)" aria-label="Précédent">↑</button><button data-f="next" title="Suivant (Entrée)" aria-label="Suivant">↓</button><button data-f="case" title="Respecter les majuscules" aria-label="Respecter les majuscules" aria-pressed="false">Aa</button><button data-f="close" aria-label="Fermer la recherche">✕</button></div>
<div><input class="nr" placeholder="Remplacer par" aria-label="Remplacer par"><button data-f="one">Remplacer</button><button data-f="all">Tout remplacer</button></div></div>
<div class="nrec" hidden><span>Modifications non enregistrées retrouvées.</span><button data-a="drop">Abandonner</button><button data-a="ok">Garder</button></div>
<div class="nx"><div class="nhl" aria-hidden="true" hidden></div><textarea spellcheck="false" aria-label="Texte"></textarea></div><div class="fstat"></div></div>`;
  const ta = $<HTMLTextAreaElement>('textarea', w.body), st = $('.fstat', w.body), hl = $('.nhl', w.body), bar = $('.nfind', w.body), q = $<HTMLInputElement>('.nq', w.body), by = $<HTMLInputElement>('.nr', w.body), rec = $('.nrec', w.body);
  const old = adoptDraft(p), id = old?.[0] ?? newDraftId();

  const upd = () => {
    w.title((dirty ? '• ' : '') + (p ? p.at(-1) : 'Sans titre') + ' – Bloc-notes');
    const v = ta.value, l = v.split('\n').length;
    st.textContent = `${l} ligne${l > 1 ? 's' : ''} · ${v.length} caractère${v.length > 1 ? 's' : ''}${p ? ' · ' + showPath(p.slice(0, -1)) : ' · non enregistré'}`;
  };
  const read = (open: Path) => fs().readText(open).then(t => { if (!dirty && p === open) { ta.value = t; upd(); marks(); } }, e => toast('Lecture impossible', `${open.at(-1)} : ${(e as Error).message}`));

  // ---------------------------------------------------------------- Brouillon : écrit peu après chaque frappe, effacé à l'enregistrement
  let dt = 0;
  const keep = () => { clearTimeout(dt); dt = 0; if (dirty) keepDraft(id, { path: p, text: ta.value, at: Date.now() }); };
  const onInput = () => { dirty = true; upd(); if (!bar.hidden) marks(); clearTimeout(dt); dt = window.setTimeout(keep, 700); };
  const clean = () => { clearTimeout(dt); dt = 0; dirty = false; dropDraft(id); rec.hidden = true; upd(); };
  const leaving = () => { if (dt) keep(); };
  addEventListener('pagehide', leaving);
  w.onclose = () => { removeEventListener('pagehide', leaving); releaseDraft(id); };
  ta.oninput = onInput;
  if (old) { ta.value = old[1].text; dirty = true; rec.hidden = false; }
  else if (p) read(p);

  const write = async (): Promise<void> => {
    const target = p!, parent = await fs().stat(target.slice(0, -1)), text = ta.value;
    if (!parent || !parent.dir) { p = null; return save(true); }
    try {
      await fs().writeText(target, text);
      w.arg = target; addRecent(target);
      // Du texte tapé pendant l'enregistrement reste à enregistrer.
      if (ta.value === text) clean();
      toast('Enregistré', showPath(target));
    } catch (e) { toast('Enregistrement impossible', (e as Error).message); }
  };
  const save = (as?: boolean): void => {
    if (p && !as) { write(); return; }
    ask(w.el, 'Enregistrer dans Documents sous le nom', p ? p.at(-1)! : 'Note.txt', async v => {
      if (!/\.\w+$/.test(v)) v += '.txt';
      const to = [...(p ? p.slice(0, -1) : fs().special.documents), v];
      const go = () => { p = to; void write(); };
      if (to.join('/') !== p?.join('/') && await fs().stat(to)) ask(w.el, `« ${v} » existe déjà. Remplacer son contenu ?`, null, go); else go();
    });
  };
  const print = () => {
    const d = document.createElement('pre'); d.textContent = ta.value;
    printNode(d).catch(e => toast('Impression impossible', String(e), 'error'));
  };

  // ---------------------------------------------------------------- Recherche
  let hits: Hit[] = [], cur = -1, cs = false;
  /** Surligne les occurrences dans un calque placé sous le texte, avec la même mise en page. */
  const marks = () => {
    if (bar.hidden) return;
    const v = ta.value;
    hits = findAll(v, q.value, cs);
    if (cur >= hits.length) cur = hits.length - 1;
    $('.nn', bar).textContent = !q.value ? '' : hits.length ? `${cur + 1 || '–'}/${hits.length}` : 'Aucun';
    bar.querySelectorAll<HTMLButtonElement>('[data-f=prev],[data-f=next],[data-f=one],[data-f=all]').forEach(b => { b.disabled = !hits.length; });
    const from = hits.length > MARKS ? Math.max(0, Math.min(hits.length - MARKS, cur - MARKS / 2)) : 0;
    let out = '', at = 0;
    hits.slice(from, from + MARKS).forEach((h, i) => { out += esc(v.slice(at, h.a)) + `<mark${from + i === cur ? ' class="on"' : ''}>${esc(v.slice(h.a, h.b))}</mark>`; at = h.b; });
    hl.innerHTML = out + esc(v.slice(at)) + '\n';
    hl.style.width = ta.clientWidth + 'px';
    hl.style.whiteSpace = ta.wrap === 'off' ? 'pre' : '';
    hl.scrollTop = ta.scrollTop; hl.scrollLeft = ta.scrollLeft;
  };
  const go = (i: number) => {
    cur = i; marks();
    const m = hl.querySelector<HTMLElement>('mark.on'), h = hits[i]; if (!m || !h) return;
    ta.setSelectionRange(h.a, h.b);
    if (m.offsetTop < ta.scrollTop + 10 || m.offsetTop + m.offsetHeight > ta.scrollTop + ta.clientHeight - 10) ta.scrollTop = m.offsetTop - ta.clientHeight / 3;
    if (m.offsetLeft < ta.scrollLeft || m.offsetLeft + m.offsetWidth > ta.scrollLeft + ta.clientWidth) ta.scrollLeft = m.offsetLeft - ta.clientWidth / 3;
    hl.scrollTop = ta.scrollTop; hl.scrollLeft = ta.scrollLeft;
  };
  const step = (back = false) => { if (hits.length) go(cur >= 0 ? (cur + (back ? -1 : 1) + hits.length) % hits.length : nextHit(hits, ta.selectionStart, back)); };
  const findOpen = () => {
    const s = ta.value.slice(ta.selectionStart, ta.selectionEnd);
    bar.hidden = hl.hidden = false;
    if (s && s.length < 200 && !s.includes('\n')) q.value = s;
    cur = -1; marks();
    if (hits.length) go(nextHit(hits, ta.selectionStart));
    q.focus(); q.select();
  };
  const findClose = () => { bar.hidden = hl.hidden = true; ta.focus(); };
  /** Remplace une partie du texte en gardant l'annulation (Ctrl + Z) quand la vue web le permet. */
  const put = (a: number, b: number, t: string) => {
    ta.focus(); ta.setSelectionRange(a, b);
    if (!document.execCommand(t ? 'insertText' : 'delete', false, t)) ta.setRangeText(t, a, b, 'end');
    onInput();
  };
  bar.onclick = e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-f]'), f = b?.dataset.f;
    if (f === 'next') step(); if (f === 'prev') step(true); if (f === 'close') findClose();
    if (f === 'case') { cs = !cs; b!.classList.toggle('on', cs); b!.setAttribute('aria-pressed', String(cs)); cur = -1; marks(); }
    if (f === 'one' && hits.length) {
      if (cur < 0) return step();
      const h = hits[cur]; put(h.a, h.b, by.value);
      const n = nextHit(hits, h.a + by.value.length);
      if (hits.length) go(n);
      (hits.length ? b! : q).focus();
    }
    if (f === 'all' && hits.length) {
      const n = hits.length; put(0, ta.value.length, replaceAll(ta.value, hits, by.value));
      cur = -1; marks(); q.focus();
      toast(`${n} remplacement${n > 1 ? 's' : ''}`, 'Ctrl + Z dans le texte pour annuler.', null);
    }
  };
  q.oninput = () => { cur = -1; marks(); if (hits.length) go(nextHit(hits, ta.selectionStart)); };
  bar.onkeydown = e => {
    if (e.key === 'Escape') { e.stopPropagation(); findClose(); }
    if (e.key === 'Enter' && e.target === q) { e.preventDefault(); step(e.shiftKey); }
    if (e.key === 'Enter' && e.target === by) { e.preventDefault(); $('[data-f=one]', bar).click(); by.focus(); }
  };
  ta.onscroll = () => { hl.scrollTop = ta.scrollTop; hl.scrollLeft = ta.scrollLeft; };
  w.onresize = marks;

  $('.nt', w.body).addEventListener('click', e => {
    const a = (e.target as Element).closest<HTMLElement>('[data-a]')?.dataset.a;
    if (a === 'save') save(); if (a === 'as') save(true); if (a === 'new') openApp('notes');
    if (a === 'find') { if (bar.hidden) findOpen(); else findClose(); }
    if (a === 'print') print();
    if (a === 'ok') { rec.hidden = true; ta.focus(); }
    if (a === 'drop') ask(w.el, p ? 'Abandonner ces modifications et revenir au fichier enregistré ?' : 'Abandonner ce texte ?', null, () => { ta.value = ''; clean(); if (p) read(p); });
  });
  $<HTMLInputElement>('.fbar input', w.body).onchange = e => { ta.wrap = (e.target as HTMLInputElement).checked ? 'soft' : 'off'; marks(); };
  $('.nt', w.body).addEventListener('keydown', e => {
    const k = e.key.toLowerCase(), ctrl = (e.ctrlKey || e.metaKey) && !e.altKey;
    const run = ctrl && k === 's' ? () => save(e.shiftKey) : ctrl && (k === 'f' || k === 'h') ? () => { findOpen(); if (k === 'h' && q.value) by.focus(); } : ctrl && k === 'p' ? print
      : e.key === 'F3' ? () => { if (bar.hidden) findOpen(); else step(e.shiftKey); } : null;
    if (run) { e.preventDefault(); e.stopPropagation(); run(); }
  });
  ta.onkeydown = e => {
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) { e.preventDefault(); ta.setRangeText('    ', ta.selectionStart, ta.selectionEnd, 'end'); onInput(); }
  };
  w.canClose = () => {
    if (!dirty) return true;
    ask(w.el, 'Fermer sans enregistrer les modifications ?', null, () => { clean(); close(w); });
    return false;
  };
  upd(); setTimeout(() => ta.focus(), 60);
}

/** Après l'ouverture de la session : rouvre les textes non enregistrés qu'aucune fenêtre n'a repris. */
export function recoverNotes(): void {
  const l = orphans();
  for (const d of l.slice(0, 10)) openApp('notes', d.path ?? undefined);
  if (l.length) toast('Texte retrouvé', 'Le Bloc-notes n’avait pas été fermé normalement : vos modifications sont là, à enregistrer.');
}
