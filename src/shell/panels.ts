import { $, $$ } from '../core/dom';
import { on } from '../core/bus';
import { closePanels } from './panelBase';
import { renderMenu } from './startmenu';
import { openQuick } from './quick';
import { openCal } from './calendar';
import { openWidgets } from './widgets';
import { closeMenu } from './contextmenu';
import { markRead } from './toast';

/** Ouvre ou ferme un panneau ; un seul est ouvert à la fois. */
export function togglePanel(id: string): void {
  const p = $('#' + id), was = !p.hidden;
  closePanels(); closeMenu();
  if (was) return;
  p.hidden = false;
  if (id === 'menu') { $<HTMLInputElement>('#q').value = ''; $('#all').hidden = true; void renderMenu(); $('#pins').scrollTop = $('#home').scrollTop = 0; setTimeout(() => $('#q').focus(), 30); }
  if (id === 'quick') openQuick();
  if (id === 'cal') { openCal(); markRead(); }
  if (id === 'wdg') openWidgets();
}

export function initPanels(): void {
  $$('[data-panel]').forEach(b => b.addEventListener('click', () => togglePanel(b.dataset.panel!)));
  // Un clic ailleurs ferme les panneaux et le menu contextuel.
  document.addEventListener('pointerdown', e => {
    const t = e.target as Element;
    if (!t.closest('.panel,[data-panel],#ctx')) closePanels();
    if (!t.closest('#ctx')) closeMenu();
  });
  on('wm:opening', closePanels);
}
