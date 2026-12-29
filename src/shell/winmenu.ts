/** Menu de la barre de titre (clic droit) : réduire, agrandir, ancrer, changer de bureau, fermer. */
import { $ } from '../core/dom';
import { W, addDesk, close, curDesk, deskCount, minimize, moveToDesk, showLayouts, snapUser, toggleMax, unsnap, type Win } from '../wm/wm';
import { leBureau } from '../settings/espaces';
import { menu, type MenuItem } from './contextmenu';
import { libelle } from './raccourcis';

/** Envoi vers les autres bureaux virtuels, partagé avec la vue des tâches. */
export function deskItems(w: Win, apres: () => void = () => {}): MenuItem[] {
  const d = w.desk ?? 0, l: MenuItem[] = [];
  for (let i = 0; i < deskCount(); i++) if (i !== d) l.push([`Déplacer vers ${leBureau(i)}`, () => { moveToDesk(w, i); apres(); }]);
  if (deskCount() < 8) l.push(['Déplacer vers un nouveau bureau', () => { const ici = curDesk(); moveToDesk(w, addDesk()); if (ici !== curDesk()) return; apres(); }]);
  return l;
}

export function winMenu(w: Win, x: number, y: number): void {
  menu(x, y, [
    ['Restaurer', () => { if (w.max) toggleMax(w); else unsnap(w); }, { off: !w.max && !w.snap }],
    ['Réduire', () => minimize(w)],
    ['Agrandir', () => { if (!w.max) toggleMax(w); }, { off: w.max }],
    '-',
    ['Moitié gauche', () => snapUser(w, 'l'), { k: libelle('gauche'), off: w.snap === 'l' && !w.max }],
    ['Moitié droite', () => snapUser(w, 'r'), { k: libelle('droite'), off: w.snap === 'r' && !w.max }],
    ['Autres dispositions…', () => showLayouts(w), { k: libelle('dispositions') }],
    '-',
    ...deskItems(w),
    '-',
    ['Fermer', () => close(w), { k: libelle('fermer') }],
  ]);
}

export function initWinMenu(): void {
  $('#wins').addEventListener('contextmenu', e => {
    const tb = (e.target as Element).closest<HTMLElement>('.tb'), w = Object.values(W).find(v => v.el === tb?.parentElement);
    if (!w) return;
    e.preventDefault(); winMenu(w, e.clientX, e.clientY);
  });
}
