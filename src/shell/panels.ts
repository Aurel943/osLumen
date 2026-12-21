import { $, $$ } from '../core/dom';
import { on } from '../core/bus';
import { closePanels } from './panelBase';
import { renderMenu } from './startmenu';
import { openQuick } from './quick';
import { openCal } from './calendar';
import { openWidgets } from './widgets';

/** Ouvre ou ferme un panneau ; un seul est ouvert à la fois. */
export function togglePanel(id: string): void {
  const p = $('#' + id), was = !p.hidden;
  closePanels(); $('#ctx').hidden = true;
  if (was) return;
  p.hidden = false;
  if (id === 'menu') { $<HTMLInputElement>('#q').value = ''; $('#all').hidden = true; renderMenu(); setTimeout(() => $('#q').focus(), 30); }
  if (id === 'quick') openQuick();
  if (id === 'cal') openCal();
  if (id === 'wdg') openWidgets();
}

export function initPanels(): void {
  $$('[data-panel]').forEach(b => b.addEventListener('click', () => togglePanel(b.dataset.panel!)));
  // Un clic ailleurs ferme les panneaux, le menu contextuel et la sélection des icônes du bureau.
  document.addEventListener('pointerdown', e => {
    const t = e.target as Element;
    if (!t.closest('.panel,[data-panel]')) closePanels();
    if (!t.closest('#ctx')) $('#ctx').hidden = true;
    if (!t.closest('.di')) $$('.di.on').forEach(d => d.classList.remove('on'));
  });
  on('wm:opening', closePanels);
}
