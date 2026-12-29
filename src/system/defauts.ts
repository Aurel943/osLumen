/**
 * Applis par défaut (session Lumen OS) : choix partagés avec toutes les applis de l'ordinateur, et demandes
 * d'ouverture venues d'elles (« lumen-os --ouvrir », defaut_cmd.rs).
 */
import { inTauri } from '../core/env';
import { isMediaName, type Path } from '../fs';
import { isTextName } from '../fs/textNames';
import { toast } from '../shell/toast';
import { errText } from './controls';
import { openWeb } from './webwin';

export interface Choix { id: string; nom: string }
export interface Categorie { cle: string; /** « lumen », identifiant d'une autre appli, ou vide. */ actuel: string; applis: Choix[] }

export const NOMS: Record<string, [string, string]> = {
  web: ['Navigateur web', 'liens internet pages sites'], mail: ['Courriel', 'mail email messagerie'], dossier: ['Dossiers', 'gestionnaire fichiers'], pdf: ['PDF', 'documents'],
  image: ['Images', 'photos'], audio: ['Musique', 'son audio'], video: ['Vidéos', 'films'], texte: ['Texte', 'notes éditeur'], doc: ['Documents de bureau', 'word odt docx traitement de texte'],
  tableur: ['Tableurs', 'excel ods xlsx calcul'], agenda: ['Agendas (.ics)', 'calendrier']
};
/** Appli de Lumen qui ouvre chaque catégorie. */
export const LUMEN: Record<string, string> = { web: 'Navigateur', dossier: 'Fichiers', pdf: 'Lecteur PDF', image: 'Visionneuse', audio: 'Lecteur', video: 'Lecteur', texte: 'Bloc-notes', agenda: 'Calendrier' };

export let DEF: Categorie[] = [];

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}
export async function chargerDefauts(): Promise<Categorie[]> { if (inTauri()) DEF = await call<Categorie[]>('defauts_get').catch(() => DEF); return DEF; }
export async function choisirDefaut(cle: string, id: string): Promise<void> { await call('defaut_set', { cle, id }); await chargerDefauts(); }

/** Catégorie d'un fichier que Lumen sait ouvrir. */
export function categorie(nom: string, image: boolean): string | null {
  if (image) return 'image';
  if (/\.pdf$/i.test(nom)) return 'pdf';
  if (/\.ics$/i.test(nom)) return 'agenda';
  if (isMediaName(nom)) return /\.(mp4|m4v|webm|mkv|mov|avi|ogv|mpe?g)$/i.test(nom) ? 'video' : 'audio';
  return isTextName(nom) ? 'texte' : null;
}
/** Une autre appli que celle de Lumen a été choisie pour cette catégorie. */
export const autreAppli = (cle: string | null): boolean => { const a = DEF.find(c => c.cle === cle)?.actuel; return !!a && a !== 'lumen'; };

/** Ouvre une adresse avec le navigateur choisi ; faux si c'est celui de Lumen. */
export const webAilleurs = (url: string): Promise<boolean> => (inTauri() && autreAppli('web') ? call<boolean>('web_defaut_ouvre', { url }).catch(() => false) : Promise.resolve(false));

interface AvecListe { applis: Choix[]; actuel: string; connu: boolean }
export const listeAvec = (p: Path): Promise<AvecListe> => call('ouvrir_avec_liste', { path: p.join('/') });
export const ouvrirAvec = async (p: Path, id: string, toujours: boolean): Promise<void> => { await call('ouvrir_avec', { path: p.join('/'), id, toujours }); if (toujours) await chargerDefauts(); };

type Cible = { type: 'web' | 'ailleurs' | 'refus'; valeur: string } | { type: 'fichier'; valeur: string[] };

/** `ouvrir` : ouvre un fichier avec une appli de Lumen, jamais avec une autre (sinon les deux se le renverraient). */
export async function initDefauts(ouvrir: (p: Path) => void): Promise<void> {
  if (!inTauri()) return;
  void chargerDefauts();
  const { listen } = await import('@tauri-apps/api/event');
  await listen<Cible[]>('lumen:ouvrir', async e => {
    for (const c of e.payload) {
      if (c.type === 'web') openWeb(c.valeur);
      else if (c.type === 'fichier') ouvrir(c.valeur);
      else if (c.type === 'refus') toast('Ouverture refusée', 'Une autre appli a demandé d’ouvrir quelque chose qui n’est ni une page web, ni un document. Une appli à installer s’ouvre depuis Fichiers.', 'error');
      else {
        try { const p = await call<string[]>('rapatrier', { chemin: c.valeur }); toast('Copié dans Téléchargements', `« ${p.at(-1)} » était hors de votre dossier personnel.`); ouvrir(p); }
        catch (err) { toast('Ouverture impossible', errText(err), 'error'); }
      }
    }
  });
}
