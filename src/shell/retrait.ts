/** Désinstaller une appli de l'ordinateur : dit d'abord d'où elle vient et ce qui partirait avec elle. */
import { appliInstallee, forgetInstalled } from '../system/launcher';
import { appliOrigine, appliRetirer, errText, type Origine } from '../system/controls';
import { ask } from '../wm/dialog';
import { toast } from './toast';

/** Question posée avant de retirer, ou raison de ne pas le faire. */
export function question(nom: string, o: Origine): { q: string } | { non: string } {
  const n = o.avec.length, liste = o.avec.slice(0, 5).join(', ') + (n > 5 ? ` et ${n - 5} autre${n > 6 ? 's' : ''}` : '');
  if (o.genre === 'vital') return { non: `Lumen OS a besoin de « ${nom} » : elle reste installée.` };
  if (o.genre === 'inconnue') return { non: `« ${nom} » n’a pas été installée par le système : elle se retire là d’où elle vient.` };
  if (o.genre === 'exe') return { q: `Désinstaller « ${nom} » ? La liste des programmes .exe va s’ouvrir : choisissez-le, puis « Supprimer ».` };
  return { q: `Désinstaller « ${nom} » ? Vos documents ne sont pas touchés.${n ? ` ${n > 1 ? 'Ces éléments partiront aussi' : 'Cet élément partira aussi'} : ${liste}.` : ''}${o.genre === 'paquet' ? ' Le mot de passe d’un administrateur sera demandé.' : ''}` };
}

export async function desinstaller(cle: string): Promise<void> {
  const nom = appliInstallee(cle)?.name ?? cle;
  let o: Origine;
  try { o = await appliOrigine(cle); } catch (e) { toast('Désinstallation impossible', errText(e), 'error'); return; }
  const r = question(nom, o);
  if ('non' in r) { toast('Désinstallation impossible', r.non); return; }
  ask(document.body, r.q, null, async () => {
    if (o.genre !== 'exe') toast(`« ${nom} » : désinstallation en cours…`, undefined, null);
    try { await appliRetirer(cle); if (o.genre !== 'exe') toast('Appli désinstallée', nom); } catch (e) { toast('Désinstallation impossible', errText(e), 'error'); }
    forgetInstalled();
  });
}
