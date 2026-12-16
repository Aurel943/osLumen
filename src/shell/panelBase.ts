import { $$ } from '../core/dom';

/** Ferme le menu Démarrer, les paramètres rapides et le calendrier. */
export function closePanels(): void { $$('.panel').forEach(p => p.hidden = true); }
