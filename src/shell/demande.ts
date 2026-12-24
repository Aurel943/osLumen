/** Une phrase dite à l'assistant hors de sa fenêtre (menu Démarrer, widget) : faite sur place, ou confiée à l'appli. */
import { comprendre } from '../assistant/comprendre';
import { preparer, type Action } from '../assistant/agir';
import { defaire } from '../core/historique';
import { errText } from '../system/controls';
import { openApp } from '../wm/wm';
import { toast } from './toast';

export async function agir(a: Action, texte: string): Promise<void> {
  if (a.lire) { openApp('assistant', texte); return; }
  try {
    const r = await a.faire(), g = r.geste;
    toast(r.texte, g === undefined ? undefined : 'Cliquez pour annuler', r.erreur ? 'error' : null, g === undefined ? undefined : () => void defaire(g).catch(e => toast('Annulation impossible', errText(e), 'error')));
  } catch (e) { toast('Action impossible', errText(e), 'error'); }
}
/** Comprise : c'est fait. Sinon (question, texte à écrire) l'assistant s'ouvre avec elle. */
export async function demander(texte: string): Promise<void> {
  const d = comprendre(texte), a = d && await preparer(d);
  if (a) await agir(a, texte); else openApp('assistant', texte);
}
