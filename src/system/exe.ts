/** Prise en charge des programmes .exe sur processeur ARM : ajoutée ou retirée à la demande. */
import { toast } from '../shell/toast';
import { errText, exeSupportSet } from './controls';

export const TAILLE_EXE = 'Environ 500 Mo à télécharger et 6 Go sur le disque';
export const E: { enCours: '' | 'installer' | 'retirer' } = { enCours: '' };

/** Vrai si c'est fait. Les messages sont montrés ici. */
export async function changerExe(on: boolean): Promise<boolean> {
  if (E.enCours) { toast('Déjà en cours', 'Les programmes .exe sont en préparation : un message vous préviendra.'); return false; }
  E.enCours = on ? 'installer' : 'retirer';
  try {
    if (on) toast('Ajout des programmes .exe', 'Quelques minutes, selon votre connexion. Vous pouvez continuer à travailler.', null);
    await exeSupportSet(on);
    toast(on ? 'Programmes .exe prêts' : 'Programmes .exe retirés', on ? 'Double-cliquez sur un fichier .exe ou .msi pour l’installer ou le lancer.' : 'Vos programmes installés restent sur le disque, prêts si vous les ajoutez de nouveau.');
    return true;
  } catch (e) { toast(on ? 'Programmes .exe non ajoutés' : 'Programmes .exe non retirés', errText(e), 'error'); return false; }
  finally { E.enCours = ''; }
}
