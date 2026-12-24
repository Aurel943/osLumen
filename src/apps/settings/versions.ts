/** Paramètres › Sauvegarde : versions précédentes des documents. */
import { S, saveS } from '../../settings/state';
import { errText, isSession } from '../../system/controls';
import { bytes } from '../../system/info';
import { inTauri } from '../../core/env';
import { etat, oublierVersions, reglerVersions, type Etat } from '../../system/versions';
import { toast } from '../../shell/toast';
import { ask } from '../../wm/dialog';
import type { Win } from '../../wm/wm';
import { card, group, select, toggle } from './cartes';

const nb = (n: number, mot: string): string => `${n.toLocaleString('fr-FR')} ${mot}${n > 1 ? 's' : ''}`;
let e: Etat | null = null, ici = !inTauri();
export function versionsSection(): string {
  if (!ici) return '';
  const place = e && e.versions ? `${nb(e.versions, 'version')} de ${nb(e.fichiers, 'document')}${e.partage ? `, dont seules les différences prennent de la place (${bytes(e.place)} au plus)` : `, ${bytes(e.place)}`}` : 'Rien pour l’instant';
  return group('Versions des documents',
    toggle('versions', S.versions, 'Garder les versions précédentes', inTauri() ? 'Documents et Bureau : clic droit sur un fichier, puis « Versions précédentes ». Sur le même disque : cela ne remplace pas une sauvegarde.' : 'Clic droit sur un fichier, puis « Versions précédentes »', 'historique ancienne revenir récupérer effacé'),
    S.versions && inTauri() ? card('Place maximale', 'Au-delà, les plus anciennes sont oubliées', select('vgo', 'Place maximale', [2, 5, 10, 25, 50, 100].map((g): [string, string] => [String(g), `${g} Go`]), String(S.versionsGo))) : '',
    card('Versions gardées', `${place}. Un fichier supprimé garde les siennes 30 jours.`, e?.versions ? '<button class="danger" data-vx>Tout effacer</button>' : '', 'confidentialité effacer'));
}
export async function versionsLoad(w: Win): Promise<void> { ici = !inTauri() || await isSession(); e = await etat(); if (w.el.isConnected) w.refresh!(); }
export function versionsClick(w: Win, t: HTMLElement): boolean {
  if (t.dataset.tg === 'versions') {
    S.versions = !S.versions; saveS();
    void reglerVersions().then(() => versionsLoad(w), x => { toast('Versions indisponibles', errText(x), 'error'); });
    w.refresh!(); return true;
  }
  if ('vx' in t.dataset) { ask(w.el, 'Effacer toutes les versions gardées ? Vos fichiers actuels ne changent pas. C’est définitif.', null, () => void oublierVersions().then(() => { toast('Versions effacées'); return versionsLoad(w); }, x => toast('Effacement impossible', errText(x), 'error')), undefined, 'Effacer'); return true; }
  return false;
}
