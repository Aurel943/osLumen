/**
 * Sélection à la souris dans les pages d'un PDF : chaque bout de texte est placé à part, et un pointeur passé entre deux lignes
 * étendrait la sélection jusqu'à la fin de la page. Un élément vide (`.fin`), glissé juste après le dernier texte pris
 * pendant le geste, l'en empêche (même méthode que le lecteur de pdf.js).
 */
export function suivreSelection(pages: HTMLElement): () => void {
  const ac = new AbortController(), o = { signal: ac.signal };
  let appui = false, avant: Range | null = null;
  // Chromium 148 et après n'en ont plus besoin.
  const simple = Number(/\bChrome\/(\d+)/.exec(navigator.userAgent)?.[1] ?? 0) >= 148;
  const couches = () => pages.querySelectorAll<HTMLElement>('.textLayer');
  const finDe = (c: Element) => c.querySelector<HTMLElement>('.fin');
  const ranger = (c: HTMLElement) => {
    if (!c.classList.contains('prise')) return;
    c.classList.remove('prise');
    const f = finDe(c); if (f) { f.style.cssText = ''; c.append(f); }
  };
  const lacher = () => { appui = false; avant = null; couches().forEach(ranger); };
  pages.addEventListener('pointerdown', e => { if (e.button) return; appui = true; (e.target as Element).closest('.textLayer')?.classList.add('prise'); }, o);
  document.addEventListener('pointerup', lacher, o);
  document.addEventListener('pointercancel', lacher, o);
  addEventListener('blur', lacher, o);
  document.addEventListener('selectionchange', () => {
    if (!appui) return;
    const s = getSelection(); if (!s?.rangeCount) return;
    const r = s.getRangeAt(0);
    couches().forEach(c => { if (r.intersectsNode(c)) c.classList.add('prise'); else ranger(c); });
    if (simple) return;
    // Quel bout bouge : le début ou la fin ?
    const debut = !!avant && (r.compareBoundaryPoints(Range.END_TO_END, avant) === 0 || r.compareBoundaryPoints(Range.START_TO_END, avant) === 0);
    avant = r.cloneRange();
    let n: Node | null = debut ? r.startContainer : r.endContainer;
    if (n.nodeType === Node.TEXT_NODE) n = n.parentNode;
    if (!debut && r.endOffset === 0) {
      do {
        while (n && !n.previousSibling) n = n.parentNode;
        n = n?.previousSibling ?? null;
      } while (n && !n.childNodes.length);
    }
    const c = n?.parentElement?.closest<HTMLElement>('.textLayer'), f = c && finDe(c);
    if (!n || !f || n === f || !pages.contains(c)) return;
    f.style.cssText = `width:${c.offsetWidth}px;height:${c.offsetHeight}px;-webkit-user-select:text;user-select:text`;
    n.parentElement!.insertBefore(f, debut ? n : n.nextSibling);
  }, o);
  return () => ac.abort();
}
