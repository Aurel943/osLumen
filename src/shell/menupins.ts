/** Applis épinglées à l'accueil du menu Démarrer : affichage, rangement à la souris et au clavier. */
import { on } from '../core/bus';
import { $, $$, avalerClic, esc } from '../core/dom';
import { estInstallee, existe, icoAppli, nomAppli } from './applis';
import { menuApps, placerMenu } from './epingles';
import { voisinEcran } from './fleches';

/** Contenu affiché, et appli tenue par la souris : la liste n'est pas refaite sous elle. */
let vu = '', tenue = false;
const idDe = (b: HTMLElement): string => b.dataset.app ?? 'x:' + b.dataset.inst;

export function renderPins(): void {
  if (tenue) return;
  const box = $('#pins'), html = menuApps().filter(existe).map(a => `<button class="pin" ${estInstallee(a) ? `data-inst="${esc(a.slice(2))}"` : `data-app="${a}"`}>${icoAppli(a, 36)}<span>${esc(nomAppli(a))}</span></button>`).join('')
    || '<p class="mempty">Aucune appli épinglée. Dans « Toutes les applis », un clic droit permet d’en ajouter.</p>';
  if (html === vu) return;
  vu = html;
  const ici = document.activeElement as HTMLElement | null, a = ici && box.contains(ici) ? idDe(ici) : '';
  box.innerHTML = html;
  // L'appli déplacée garde le clavier ; si elle est partie, il revient à la recherche.
  if (a) { const b = $$('.pin', box).find(x => idDe(x) === a) ?? $('#q'); b.focus(); b.scrollIntoView({ block: 'nearest' }); }
}

/** Ctrl + flèche sur une appli : elle change de place. Vrai si la touche a servi. */
export function rangerAuClavier(e: KeyboardEvent): boolean {
  const b = (e.target as Element).closest<HTMLElement>('.pin');
  if (!b || !e.ctrlKey || e.altKey || e.metaKey || !/^Arrow/.test(e.key)) return false;
  const l = $$('#pins .pin'), i = l.indexOf(b), n = voisinEcran(l, b, e.key);
  // Au bout d'une ligne, gauche et droite passent à la ligne voisine.
  const but = n ? l.indexOf(n) : e.key === 'ArrowLeft' ? i - 1 : e.key === 'ArrowRight' ? i + 1 : i;
  if (but !== i && but >= 0 && but < l.length) placerMenu(idDe(b), but);
  return true;
}

/** Glisser une appli : les autres s'écartent, et la liste défile près de ses bords. */
function glisser(box: HTMLElement, e: PointerEvent): void {
  // Au doigt, le geste fait défiler ; un appui long ouvre le menu, qui sait aussi ranger.
  const b = (e.target as Element).closest<HTMLElement>('.pin'); if (!b || e.button !== 0 || e.pointerType === 'touch') return;
  const cadre = box.scrollHeight > box.clientHeight + 1 && getComputedStyle(box).overflowY !== 'visible' ? box : $('#home');
  const depart = cadre.scrollTop, l = $$('.pin', box), i0 = l.indexOf(b), places = l.map(x => x.getBoundingClientRect()), r = places[i0];
  let x = e.clientX, y = e.clientY, actif = false, img = 0, but = i0;
  const dessiner = () => {
    const c = cadre.getBoundingClientRect(), pas = y < c.top + 30 ? -8 : y > c.bottom - 30 ? 8 : 0;
    if (pas) cadre.scrollTop += pas;
    const defile = cadre.scrollTop - depart, fin = places.at(-1)!, borne = (v: number, a: number, z: number) => Math.max(a, Math.min(z, v));
    const droite = Math.max(...places.map(p => p.left));
    const dx = borne(x - e.clientX, places[0].left - r.left, droite - r.left), dy = borne(y - e.clientY + defile, places[0].top - r.top, fin.top - r.top);
    b.style.transform = `translate(${dx}px,${dy}px)`;
    let d = Infinity;
    places.forEach((p, i) => { const n = Math.hypot(p.left - r.left - dx, p.top - r.top - dy); if (n < d) { d = n; but = i; } });
    l.forEach((v, i) => {
      if (v === b) return;
      const p = places[i > i0 && i <= but ? i - 1 : i < i0 && i >= but ? i + 1 : i];
      v.style.transform = p === places[i] ? '' : `translate(${p.left - places[i].left}px,${p.top - places[i].top}px)`;
    });
    img = pas ? requestAnimationFrame(dessiner) : 0;
  };
  const bouge = (ev: PointerEvent) => {
    x = ev.clientX; y = ev.clientY;
    if (!actif) {
      if (Math.hypot(x - e.clientX, y - e.clientY) < 7) return;
      actif = tenue = true; b.setPointerCapture(e.pointerId);
      box.classList.add('ordre'); b.classList.add('tire');
    }
    if (!img) img = requestAnimationFrame(dessiner);
  };
  const fin = (garder: boolean) => {
    removeEventListener('pointermove', bouge); removeEventListener('pointerup', lache); removeEventListener('pointercancel', annule);
    if (!actif) return;
    // Menu fermé pendant le geste (Échap) : rien ne change.
    garder &&= !$('#menu').hidden;
    if (garder) dessiner();
    cancelAnimationFrame(img); tenue = false;
    box.classList.remove('ordre'); b.classList.remove('tire'); l.forEach(v => { v.style.transform = ''; });
    avalerClic();
    if (garder && but !== i0) placerMenu(idDe(b), but); else renderPins();
  };
  const lache = (ev: PointerEvent) => { x = ev.clientX; y = ev.clientY; fin(true); }, annule = () => fin(false);
  addEventListener('pointermove', bouge); addEventListener('pointerup', lache); addEventListener('pointercancel', annule);
}

export function initPins(): void {
  const box = $('#pins');
  box.addEventListener('pointerdown', e => glisser(box, e));
  for (const ev of ['epingles', 'applis'] as const) on(ev, () => { if (!$('#menu').hidden) renderPins(); });
}
