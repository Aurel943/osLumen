import './notes.css';
import { $, esc } from '../../core/dom';
import { fs, onSystem, showPath, type Path } from '../../fs';
import { addRecent } from '../../fs/recent';
import { close, openApp, type Win } from '../../wm/wm';
import { ask, askSave } from '../../wm/dialog';
import { store } from '../../core/store';
import { decoderTexte, formeTexte, rendreForme, type Forme } from '../../fs/texte';
import { isTextName } from '../../fs/textNames';
import { choisir } from '../choisir';
import { toast } from '../../shell/toast';
import { printNode } from '../../system/print';
import { findAll, nextHit, replaceAll, type Hit } from './find';
import { adoptDraft, dropDraft, keepDraft, newDraftId, orphans, releaseDraft } from './drafts';

/** Au-delà, les occurrences ne sont plus surlignées une par une (la recherche marche toujours). */
const MARKS = 3000;

/** Bloc-notes : fichier texte, recherche et remplacement, impression ; le texte non enregistré survit à un plantage. */
export function initNotes(w: Win, path?: unknown): void {
  let p: Path | null = Array.isArray(path) ? [...path] : null, dirty = false;
  w.body.innerHTML = `<div class="nt"><div class="fbar"><button data-a="new" title="Ctrl + N">Nouveau</button><button data-a="open" title="Ctrl + O">Ouvrir…</button><button data-a="save" title="Ctrl + S">Enregistrer</button><button data-a="as">Enregistrer sous</button><button data-a="find" title="Ctrl + F">Rechercher</button><button data-a="print" title="Ctrl + P">Imprimer</button><span class="sp"></span><label><input type="checkbox" checked> Retour à la ligne</label></div>
<div class="nfind" role="search" hidden><div><input class="nq" placeholder="Rechercher" aria-label="Rechercher"><span class="nn" aria-live="polite"></span><button data-f="prev" title="Précédent (Maj + Entrée)" aria-label="Précédent">↑</button><button data-f="next" title="Suivant (Entrée)" aria-label="Suivant">↓</button><button data-f="case" title="Respecter les majuscules" aria-label="Respecter les majuscules" aria-pressed="false">Aa</button><button data-f="close" aria-label="Fermer la recherche">✕</button></div>
<div><input class="nr" placeholder="Remplacer par" aria-label="Remplacer par"><button data-f="one">Remplacer</button><button data-f="all">Tout remplacer</button></div></div>
<div class="nrec" hidden><span>Modifications non enregistrées retrouvées.</span><button data-a="drop">Abandonner</button><button data-a="ok">Garder</button></div>
<div class="nx"><div class="nhl" aria-hidden="true" hidden></div><textarea spellcheck="false" aria-label="Texte"></textarea></div><div class="fstat"></div></div>`;
  const ta = $<HTMLTextAreaElement>('textarea', w.body), st = $('.fstat', w.body), hl = $('.nhl', w.body), bar = $('.nfind', w.body), q = $<HTMLInputElement>('.nq', w.body), by = $<HTMLInputElement>('.nr', w.body), rec = $('.nrec', w.body);
  let absent = false;
  const old = adoptDraft(p), id = old?.[0] ?? newDraftId();

  /** Fichier système : à lire seulement. « Enregistrer » propose d'en garder une copie ailleurs. */
  const fige = () => !!p && onSystem(p);
  const upd = () => {
    ta.readOnly = absent || fige();
    w.title((dirty ? '• ' : '') + (p ? p.at(-1) : 'Sans titre') + ' – Bloc-notes');
    const v = ta.value, l = v.split('\n').length;
    st.textContent = `${fige() ? 'Lecture seule · ' : ''}${l} ligne${l > 1 ? 's' : ''} · ${v.length} caractère${v.length > 1 ? 's' : ''}${p ? ' · ' + showPath(p.slice(0, -1)) : ' · non enregistré'}`;
  };
  /** Le contenu du fichier n'est pas (encore) dans la fenêtre : rien ne s'écrit et rien n'est enregistré par-dessus. */
  let forme: Forme = old?.[1].forme ?? { fin: '\n', bom: false };
  const attendre = (oui: boolean) => { absent = oui; ta.readOnly = oui || fige(); };
  const read = (open: Path) => {
    attendre(true);
    return fs().readBytes(open).then(b => { if (p !== open) return; const t = decoderTexte(b); forme = formeTexte(b, t); attendre(false); if (!dirty) { ta.value = t; upd(); marks(); } }, e => {
      if (p !== open) return;
      // Fenêtre laissée sans fichier : « Enregistrer » demandera un nom, au lieu de vider celui qu'on n'a pas pu lire.
      p = null; w.arg = undefined; attendre(false); upd();
      toast('Lecture impossible', `${open.at(-1)} : ${(e as Error).message}`, 'error');
    });
  };

  // ---------------------------------------------------------------- Brouillon : écrit peu après chaque frappe, effacé à l'enregistrement
  let dt = 0;
  const keep = () => { clearTimeout(dt); dt = 0; if (dirty) keepDraft(id, { path: p, text: ta.value, at: Date.now(), forme }); };
  const onInput = () => { dirty = true; upd(); if (!bar.hidden) marks(); clearTimeout(dt); dt = window.setTimeout(keep, 700); };
  const clean = () => { clearTimeout(dt); dt = 0; dirty = false; dropDraft(id); rec.hidden = true; upd(); };
  const leaving = () => { if (dt) keep(); };
  addEventListener('pagehide', leaving);
  w.onclose = () => { removeEventListener('pagehide', leaving); releaseDraft(id); };
  ta.oninput = onInput;
  if (old) { ta.value = old[1].text; dirty = true; rec.hidden = false; }
  else if (p) read(p);

  const write = async (apres?: () => void): Promise<void> => {
    const target = p!, parent = await fs().stat(target.slice(0, -1)), text = ta.value;
    if (!parent || !parent.dir) { p = null; return save(true, apres); }
    try {
      await fs().writeText(target, rendreForme(text, forme));
      w.arg = target; addRecent(target);
      // Du texte tapé pendant l'enregistrement reste à enregistrer.
      if (ta.value === text) clean();
      toast('Enregistré', showPath(target), null);
      if (!dirty) apres?.();
    } catch (e) { toast('Enregistrement impossible', (e as Error).message, 'error'); }
  };
  const save = async (as?: boolean, apres?: () => void): Promise<void> => {
    if (absent) { toast('Pas encore prêt', 'Le fichier est en cours de lecture.'); return; }
    if (p && !as && !fige()) { void write(apres); return; }
    const c = await choisir(w.el, { titre: fige() ? 'Enregistrer une copie' : 'Enregistrer le texte', depart: fige() ? fs().special.documents : p?.slice(0, -1) ?? fs().special.documents, nom: p?.at(-1)?.replace(/^\.+/, '') || 'Note.txt', filtre: e => isTextName(e.name) });
    if (!c) return;
    let v = c.at(-1)!;
    if (!/\.\w+$/.test(v)) v += '.txt';
    const to = [...c.slice(0, -1), v], go = () => { p = to; void write(apres); };
      if (to.join('/') !== p?.join('/') && await fs().stat(to)) ask(w.el, `« ${v} » existe déjà. Remplacer son contenu ?`, null, go); else go();
  };
  /** Dans cette fenêtre si elle est vide, sinon dans une nouvelle : le texte en cours reste ouvert. */
  const ouvrir = async () => {
    const n = await choisir(w.el, { titre: 'Ouvrir un texte', depart: (fige() ? null : p?.slice(0, -1)) ?? fs().special.documents, filtre: e => isTextName(e.name), accept: 'text/*,.md,.csv,.json,.log' });
    if (!n) return;
    if (p || dirty || ta.value) { openApp('notes', n); return; }
    p = n; w.arg = n; addRecent(n); void read(n);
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
    if (ta.readOnly) return;
    ta.focus(); ta.setSelectionRange(a, b);
    if (!document.execCommand(t ? 'insertText' : 'delete', false, t)) ta.setRangeText(t, a, b, 'end');
    onInput();
  };
  bar.onclick = e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-f]'), f = b?.dataset.f;
    if (f === 'next') step(); if (f === 'prev') step(true); if (f === 'close') findClose();
    if (f === 'case') { cs = !cs; b!.classList.toggle('on', cs); b!.setAttribute('aria-pressed', String(cs)); cur = -1; marks(); }
    if (ta.readOnly && (f === 'one' || f === 'all')) { toast('Lecture seule', 'Enregistrez une copie pour modifier ce texte.'); return; }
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
    if (a === 'save') void save(); if (a === 'as') void save(true); if (a === 'new') openApp('notes'); if (a === 'open') void ouvrir();
    if (a === 'find') { if (bar.hidden) findOpen(); else findClose(); }
    if (a === 'print') print();
    if (a === 'ok') { rec.hidden = true; ta.focus(); }
    if (a === 'drop') ask(w.el, p ? 'Abandonner ces modifications et revenir au fichier enregistré ?' : 'Abandonner ce texte ?', null, () => { ta.value = ''; clean(); if (p) read(p); });
  });
  // Retour à la ligne et taille du texte : gardés pour la fois suivante.
  const vue = { retour: true, taille: 15, ...store.get<{ retour?: boolean; taille?: number }>('notes', {}) }, retour = $<HTMLInputElement>('.fbar input', w.body);
  const appliquer = (garder = true) => {
    ta.wrap = vue.retour ? 'soft' : 'off'; retour.checked = vue.retour; $('.nx', w.body).style.setProperty('--nt', vue.taille + 'px'); marks();
    if (garder) store.set('notes', vue);
  };
  const taille = (n: number) => { vue.taille = n ? Math.max(10, Math.min(40, vue.taille + n)) : 15; appliquer(); };
  retour.onchange = () => { vue.retour = retour.checked; appliquer(); };
  $('.nx', w.body).addEventListener('wheel', e => { if (e.ctrlKey) { e.preventDefault(); taille(e.deltaY < 0 ? 1 : -1); } }, { passive: false });
  appliquer(false);
  w.el.addEventListener('keydown', e => {
    if ($('.dlg', w.el)) return;
    const k = e.key.toLowerCase(), ctrl = (e.ctrlKey || e.metaKey) && !e.altKey;
    const run = ctrl && k === 's' ? () => void save(e.shiftKey) : ctrl && k === 'o' ? () => void ouvrir() : ctrl && k === 'n' ? () => { openApp('notes'); } : ctrl && (k === '+' || k === '=') ? () => taille(1) : ctrl && k === '-' ? () => taille(-1) : ctrl && (k === '0' || e.code === 'Digit0') ? () => taille(0) : ctrl && (k === 'f' || k === 'h') ? () => { findOpen(); if (k === 'h' && q.value) by.focus(); } : ctrl && k === 'p' ? print
      : e.key === 'F3' ? () => { if (bar.hidden) findOpen(); else step(e.shiftKey); } : null;
    if (run) { e.preventDefault(); e.stopPropagation(); run(); }
  });
  ta.onkeydown = e => {
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) {
      e.preventDefault(); if ($('.dlg', w.el)) return;
      const a = ta.selectionStart, b = ta.selectionEnd, v = ta.value, d = v.lastIndexOf('\n', a - 1) + 1;
      // Plusieurs lignes choisies : tout le bloc se décale ; Maj le ramène.
      if (e.shiftKey || v.slice(a, b).includes('\n')) {
        const bloc = v.slice(d, b), n = e.shiftKey ? bloc.replace(/^( {1,4}|\t)/gm, '') : bloc.replace(/^(?=.)/gm, '    ');
        if (n !== bloc) { put(d, b, n); if (a !== b) ta.setSelectionRange(d, d + n.length); }
      } else put(a, b, '    ');
    }
  };
  w.canClose = () => {
    if (!dirty) return true;
    askSave(w.el, `Enregistrer les modifications${p ? ` de « ${p.at(-1)} »` : ''} ?`, () => void save(false, () => close(w)), () => { clean(); close(w); });
    return false;
  };
  // Sauf si une question s'est déjà ouverte (Ctrl + S tapé aussitôt) : elle garde le clavier.
  upd(); setTimeout(() => { const a = document.activeElement; if (!$('.dlg', w.el) && (!a || a === document.body || w.el.contains(a))) ta.focus(); }, 60);
}

/** Après l'ouverture de la session : rouvre les textes non enregistrés qu'aucune fenêtre n'a repris. */
export function recoverNotes(): void {
  const l = orphans();
  for (const d of l.slice(0, 10)) openApp('notes', d.path ?? undefined);
  if (l.length) toast('Texte retrouvé', 'Le Bloc-notes n’avait pas été fermé normalement : vos modifications sont là, à enregistrer.');
}
