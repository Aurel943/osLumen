/**
 * Barre des tâches qui se masque : elle glisse hors de l'écran et revient quand la souris (ou le doigt) touche son bord,
 * quand un panneau s'ouvre ou quand le clavier y entre. Dans la session, le bord reste sensible par-dessus les autres
 * applis (`#bord`, montré par devant.ts), sauf derrière une vidéo ou un jeu en plein écran.
 */
import { $, $$, h } from '../core/dom';
import { on } from '../core/bus';
import { BORD, duBord, mesures, placeBarre } from '../settings/barre';
import { S } from '../settings/state';
import { deskExt, extHere } from '../system/extwin';

/** Temps passé au bord avant de montrer la barre, et loin d'elle avant de la masquer. */
const ENTREE = 90, SORTIE = 450;

let dedans = false, venir = 0, partir = 0;
const barre = () => $('#bar');
export const barreMasquee = (): boolean => barre().classList.contains('cache');

/** Ce qui garde la barre à l'écran : la souris, le clavier, ou quelque chose ouvert à partir d'elle. */
const retenue = (): boolean => dedans || !!barre().querySelector(':focus-visible') || !$('#ctx').hidden
  || !!document.querySelector('.panel:not([hidden]),#tview,#apv,#apps.ordre,body.glisse');

export function montrerBarre(): void {
  clearTimeout(venir); venir = 0;
  // Par-dessus une autre appli, un glissement montrerait un instant le fond d'écran : elle paraît d'un coup.
  barre().classList.toggle('direct', extHere() && deskExt().some(w => !w.hidden));
  barre().classList.remove('cache'); veiller();
}
/** Masque la barre dès que plus rien ne la retient. */
function veiller(delai = SORTIE): void {
  clearTimeout(partir); partir = 0;
  if (!S.barreAuto || barreMasquee()) return;
  partir = window.setTimeout(() => { if (retenue()) veiller(); else barre().classList.add('cache'); }, delai);
}

function souris(e: PointerEvent): void {
  if (!S.barreAuto) return;
  const d = duBord(placeBarre(), e.clientX, e.clientY, innerWidth, innerHeight), cachee = barreMasquee();
  dedans = d < (cachee ? BORD : mesures().barre + 4);
  if (!cachee) return;
  // Bouton tenu : on déplace une fenêtre ou on choisit du texte. Des icônes glissées, elles, peuvent viser la barre.
  const libre = dedans && (!e.buttons || e.pointerType === 'touch' || document.body.classList.contains('glisse'));
  if (!libre) { clearTimeout(venir); venir = 0; } else if (!venir) venir = window.setTimeout(montrerBarre, ENTREE);
}

export function initMasquer(): void {
  const b = h('div'); b.id = 'bord'; b.setAttribute('aria-hidden', 'true'); document.body.append(b);
  for (const ev of ['pointermove', 'pointerdown'] as const) document.addEventListener(ev, souris, { capture: true, passive: true });
  // La souris passe dans une autre appli, ou quitte la page : elle n'est plus sur la barre.
  document.documentElement.addEventListener('pointerleave', () => { dedans = false; clearTimeout(venir); venir = 0; });
  barre().addEventListener('focusin', () => { if (S.barreAuto && barre().querySelector(':focus-visible')) montrerBarre(); });
  // Panneau ouvert au clavier, par un raccourci ou par une autre appli : la barre l'accompagne.
  const mo = new MutationObserver(() => { if (S.barreAuto && document.querySelector('.panel:not([hidden]),#tview')) montrerBarre(); });
  mo.observe(document.body, { childList: true });
  $$('.panel').forEach(p => mo.observe(p, { attributes: true, attributeFilter: ['hidden'] }));
  const regler = () => { if (S.barreAuto) veiller(1500); else { clearTimeout(partir); barre().classList.remove('cache'); } };
  on('barre', regler); regler();
}
