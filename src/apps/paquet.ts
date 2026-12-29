/**
 * Applis Linux venues d'un fichier : .deb (tout l'ordinateur, mot de passe demandé) et .AppImage (la personne seule).
 * Un double-clic pose une question, puis installe ; un .AppImage déjà installé s'ouvre tout de suite.
 */
import { fs, type Path } from '../fs';
import { addRecent } from '../fs/recent';
import { ask } from '../wm/dialog';
import { toast } from '../shell/toast';
import { errText, paquetInstaller, paquetLire, type Paquet } from '../system/controls';
import { appliInstallee, forgetInstalled, installedApps, launchInstalled } from '../system/launcher';

/** Appli Linux à installer (.deb, .AppImage). */
export const isPackageName = (n: string): boolean => /\.(deb|appimage)$/i.test(n);

/** Question posée avant d'installer. */
export function questionPaquet(p: Paquet): string {
  const confiance = 'N’installez que des fichiers de confiance';
  if (p.genre === 'appimage') return `Installer « ${p.nom} » ? L’appli s’ajoutera au menu Démarrer, puis s’ouvrira. ${confiance}.`;
  const v = ` (version ${p.version})`;
  const debut = p.ordre === 'meme' ? `Réinstaller « ${p.nom} » ? Cette version (${p.version}) est déjà installée.`
    : p.ordre === 'plus' ? `Mettre à jour « ${p.nom} » ? La version ${p.version} remplacera la version ${p.installee}.`
      : p.ordre === 'moins' ? `Remplacer « ${p.nom} » par une version plus ancienne ? La version ${p.installee} est installée, ce fichier contient la version ${p.version}.`
        : `Installer « ${p.nom} »${v} ?`;
  return `${debut} Le mot de passe d’un administrateur sera demandé. ${confiance} : une appli .deb peut modifier tout l’ordinateur.`;
}

const enCours = new Set<string>();

export async function installerPaquet(p: Path): Promise<void> {
  const chemin = p.join('/'), fichier = p.at(-1)!;
  if (fs().kind !== 'tauri') return toast('Appli Linux', 'Les applis .deb et .AppImage s’installent dans Lumen OS installé sur un ordinateur ou une machine virtuelle, pas sur le site.');
  if (enCours.has(chemin)) return toast('Installation déjà en cours', fichier, null);
  let f: Paquet;
  try { f = await paquetLire(chemin); } catch (e) { return toast('Installation impossible', errText(e), 'error'); }
  if (f.refus) return toast('Installation impossible', f.refus, 'error');
  if (f.cle) { addRecent(p); return ouvrir(f.cle, f.nom); }
  ask(document.body, questionPaquet(f), null, async () => {
    if (enCours.has(chemin)) return;
    enCours.add(chemin);
    toast(`Installation de « ${f.nom} »…`, 'L’antivirus examine d’abord le fichier.', null);
    try {
      const i = await paquetInstaller(chemin);
      addRecent(p);
      forgetInstalled(); await installedApps();
      const cle = i.cle && appliInstallee(i.cle) ? i.cle : null, fait = i.maj ? 'Appli mise à jour' : 'Appli installée';
      if (!cle) toast(fait, `« ${i.nom} » n’ajoute rien au menu Démarrer : elle s’utilise dans le Terminal ou avec d’autres applis.`);
      else if (f.genre === 'appimage') { toast(fait, `« ${i.nom} » est dans le menu Démarrer. Le fichier téléchargé ne sert plus.`); await ouvrir(cle, i.nom); }
      else toast(fait, `« ${i.nom} » est dans le menu Démarrer : cliquez ici pour l’ouvrir.`, 'notif', () => void ouvrir(cle, i.nom));
    } catch (e) { toast('Installation impossible', errText(e), 'error'); }
    finally { enCours.delete(chemin); }
  }, undefined, f.ordre === 'plus' ? 'Mettre à jour' : undefined);
}

async function ouvrir(cle: string, nom: string): Promise<void> {
  try { await launchInstalled(cle); } catch (e) { toast(`« ${nom} » ne s’ouvre pas`, errText(e), 'error'); }
}
