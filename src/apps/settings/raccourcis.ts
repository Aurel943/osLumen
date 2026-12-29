/** Paramètres › Clavier et langue : changer la touche des raccourcis de Lumen OS. */
import { esc } from '../../core/dom';
import { on } from '../../core/bus';
import { S, saveS } from '../../settings/state';
import { apply } from '../../settings/apply';
import { RACCOURCIS, change, donnerTouche, ecouter, libelle, lireTouche, nomTouche, origineDe, parTouche, toucheDe, type Raccourci } from '../../shell/raccourcis';
import { ask } from '../../wm/dialog';
import type { Win } from '../../wm/wm';
import { card, group } from './cartes';

/** Raccourci dont on attend la touche, et pourquoi la dernière tapée ne va pas. */
let attend: Raccourci | null = null, erreur = '', arreter: () => void = () => {};
const titre = (id: Raccourci): string => RACCOURCIS.find(r => r[0] === id)![2].replace(/ \(.*\)$/, '');

export function raccourcisSection(): string {
  return group('Raccourcis clavier',
    card('Changer un raccourci', 'Cliquez sur ses touches, puis appuyez sur la nouvelle. Alt + Tab, F11 et Impr. écran ne changent pas.', RACCOURCIS.some(r => change(r[0])) ? '<span class="btns"><button data-rac-tout>Tout remettre d’origine</button></span>' : '', 'touche clavier personnaliser'),
    ...RACCOURCIS.map(([id, , d]) => {
      const ici = attend === id, [, t, n] = /^(.*?)(?: \((.*)\))?$/.exec(d)!;
      return card(t, ici ? `<span role="status">${esc(erreur || 'Appuyez sur la nouvelle touche. Échap : ne rien changer.')}</span>` : n ? n[0].toUpperCase() + n.slice(1) : '',
        `<span class="btns racs">${ici && toucheDe(id) ? `<button data-rac-non="${id}">Aucun</button>` : ''}${change(id) ? `<button data-rac-or="${id}" title="Remettre Ctrl + Alt + ${esc(nomTouche(origineDe(id)))}">D’origine</button>` : ''}<button data-rac-ch="${id}" class="rac${ici ? ' on' : ''}" aria-label="${esc(t)} : ${esc(libelle(id) || 'aucun raccourci')}. Changer">${ici ? 'Ctrl + Alt + …' : esc(libelle(id) || 'Aucun')}</button></span>`, 'raccourci touche clavier ctrl alt');
    }));
}

function poser(w: Win, id: Raccourci, k: string): void {
  const autre = parTouche(k), faire = () => { donnerTouche(id, k); saveS(); apply(); w.refresh!(); };
  if (!autre || autre === id) { faire(); return; }
  const avant = libelle(id);
  ask(w.el, `Donner Ctrl + Alt + ${nomTouche(k)} à « ${titre(id)} » ? C’est aujourd’hui le raccourci de « ${titre(autre)} », qui ${avant ? `prendra ${avant}` : 'n’en aura plus'}.`, null, faire);
}

/** Attend une touche : tout ce qu'on tape vient ici, y compris les raccourcis pris dans toute la session. */
function attendre(w: Win, id: Raccourci): void {
  arreter();
  attend = id; erreur = '';
  const recu = (k: string) => { arreter(); w.refresh!(); poser(w, id, k); };
  const touche = (e: KeyboardEvent) => {
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.key === 'Escape') { arreter(); w.refresh!(); return; }
    const l = lireTouche(e); if (!l) return;
    if ('k' in l) recu(l.k); else { erreur = l.non; w.refresh!(); }
  };
  const ailleurs = (e: Event) => { if (!(e.target as Element).closest?.('.racs')) { arreter(); w.refresh!(); } };
  const verrou = on('lock', () => arreter()), avant = w.onclose;
  addEventListener('keydown', touche, true); document.addEventListener('pointerdown', ailleurs, true);
  // Raccourci déjà pris par la session : « ctrl+alt+t » arrive par bureau_x.rs, pas par la page.
  ecouter(recu);
  arreter = () => {
    attend = null; erreur = ''; arreter = () => {};
    removeEventListener('keydown', touche, true); document.removeEventListener('pointerdown', ailleurs, true); ecouter(null); verrou(); w.onclose = avant;
  };
  w.onclose = () => { arreter(); avant?.(); };
  w.refresh!();
}

export function racClick(w: Win, t: HTMLElement): boolean {
  const d = t.dataset;
  if (d.racCh) { if (attend === d.racCh) { arreter(); w.refresh!(); } else attendre(w, d.racCh as Raccourci); return true; }
  if (d.racNon) { arreter(); donnerTouche(d.racNon as Raccourci, ''); }
  else if (d.racOr) { arreter(); w.refresh!(); poser(w, d.racOr as Raccourci, origineDe(d.racOr as Raccourci)); return true; }
  else if ('racTout' in d) { arreter(); S.raccourcis = {}; }
  else return false;
  saveS(); apply(); w.refresh!();
  return true;
}
