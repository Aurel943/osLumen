import { fs, isMediaName, onSystem, type Path } from '../fs';
import { addRecent } from '../fs/recent';
import { openApp } from '../wm/wm';
import { toast } from '../shell/toast';
import { ask } from '../wm/dialog';
import { autreAppli, categorie } from '../system/defauts';
import { installerPaquet, isPackageName } from './paquet';
import { errText, exeSupport, openExternal, runExe } from '../system/controls';
import { TAILLE_EXE, changerExe } from '../system/exe';

export { isTextName } from '../fs/textNames';
import { isTextName } from '../fs/textNames';

/** Programme à installer ou lancer (.exe, .msi). */
export const isProgramName = (n: string): boolean => /\.(exe|msi)$/i.test(n);

/** Lance un programme .exe / .msi, après confirmation. Sur le site, explique où il peut tourner. */
export async function runProgram(p: Path): Promise<void> {
  const name = p.at(-1)!;
  if (fs().kind !== 'tauri') return toast('Programme .exe', 'Les programmes .exe s’installent dans Lumen OS installé sur un ordinateur ou une machine virtuelle, pas sur le site.');
  const s = await exeSupport();
  if (s?.installable) {
    // Processeur ARM : la traduction s'ajoute au premier besoin, puis le programme est proposé.
    ask(document.body, `Ajouter les programmes .exe à Lumen OS ? ${TAILLE_EXE}. Ils sont traduits pour ce processeur : la plupart marchent, plus lentement.`, null, () => { void changerExe(true).then(ok => { if (ok) void runProgram(p); }); });
    return;
  }
  if (!s?.available) return toast('Programme impossible à lancer', s?.reason ?? 'Programmes .exe indisponibles ici.', 'error');
  ask(document.body, `${/\.msi$/i.test(name) ? 'Installer' : 'Lancer'} « ${name} » ? N’ouvrez que des programmes de confiance.`, null, async () => {
    // La première vérification charge les signatures : une dizaine de secondes, sauf si le fichier a été vu à son arrivée.
    if (s.firstRun) toast('Préparation des programmes .exe', 'Premier lancement : cela prend une minute environ, puis le programme s’ouvre.', null);
    const wait = setTimeout(() => toast(`Vérification de « ${name} »…`, 'L’antivirus l’examine avant de le lancer.', null), 800);
    try {
      await runExe(p.join('/'));
      addRecent(p);
      if (!s.firstRun) toast(`Lancement de « ${name} »`, s.native ? undefined : 'La plupart des programmes .exe fonctionnent ici, mais pas tous.', null);
    } catch (e) { toast('Lancement impossible', errText(e), 'error'); }
    finally { clearTimeout(wait); }
  });
}

/** Ouvre un fichier avec l'appli par défaut de l'ordinateur (appli de bureau seulement). */
export async function openWithSystem(p: Path): Promise<void> {
  try { await openExternal(p.join('/')); addRecent(p); }
  catch (e) { toast('Ouverture impossible', errText(e), 'error'); }
}

/** Extrait une archive .zip après confirmation, puis montre le dossier obtenu. */
export function unzipAsk(p: Path, host: HTMLElement = document.body): void {
  ask(host, `Extraire « ${p.at(-1)} » dans un nouveau dossier ?`, null, async () => {
    toast('Extraction en cours…', p.at(-1), null);
    try {
      const { extractZip } = await import('../fs/archive');
      let l = 0; const d = await extractZip(p, n => { l = n; });
      toast('Archive extraite', `Dans le dossier « ${d.at(-1)} »${l ? `, sans ${l} fichier${l > 1 ? 's' : ''} caché${l > 1 ? 's' : ''} ou au nom refusé` : ''}.`);
      openApp('files', d);
    } catch (e) { toast('Extraction impossible', errText(e), 'error'); }
  });
}

/** Ouvre un chemin : dossier dans Fichiers, image dans la Visionneuse, texte dans le Bloc-notes, sauf autre choix ; le reste avec l'appli de l'ordinateur. */
export async function openFile(p: Path): Promise<void> { return ouvrir(p, false); }
/** Le même, toujours avec une appli de Lumen (fichier confié par une autre appli). */
export const openInLumen = (p: Path): Promise<void> => ouvrir(p, true);

async function ouvrir(p: Path, lumen: boolean): Promise<void> {
  const e = await fs().stat(p);
  if (!e) return toast('Fichier introuvable', p.at(-1), 'error');
  if (e.dir) { openApp('files', p); return; }
  const name = p.at(-1)!;
  if (onSystem(p)) return ouvrirSysteme(p, e.image);
  if (/\.lumensav$/i.test(name)) { openApp('settings', 'donnees'); return; }
  if (isProgramName(name)) return runProgram(p);
  if (isPackageName(name)) return installerPaquet(p);
  // Une autre appli a été choisie pour ce type de fichier (Paramètres › Système).
  if (!lumen && autreAppli(categorie(name, e.image))) return openWithSystem(p);
  if (/\.zip$/i.test(name)) return unzipAsk(p);
  if (isMediaName(name)) { addRecent(p); openApp('media', p); return; }
  if (/\.pdf$/i.test(name)) { addRecent(p); openApp('pdf', p); return; }
  if (/\.ics$/i.test(name)) { openApp('calendar', p); return; }
  if (!e.image && fs().kind === 'tauri' && !isTextName(name)) return lumen ? toast('Ouverture impossible', `Lumen OS ne sait pas ouvrir « ${name} ».`, 'error') : openWithSystem(p);
  addRecent(p);
  openApp(e.image ? 'viewer' : 'notes', p);
}

/** Fichier système : montré par une appli de Lumen, jamais lancé, installé ni extrait. */
async function ouvrirSysteme(p: Path, image: boolean): Promise<void> {
  const name = p.at(-1)!, appli = image ? 'viewer' : isMediaName(name) ? 'media' : /\.pdf$/i.test(name) ? 'pdf' : 'notes';
  if (appli === 'notes') {
    try {
      // Un octet nul : programme, archive ou base de données. L'afficher ne donnerait que des signes sans suite.
      if ((await fs().readBytes(p)).subarray(0, 8000).includes(0)) return toast('Ce n’est pas un texte', `« ${name} » est un programme ou des données : il n’y a rien à lire.`);
    } catch (e) { return toast('Ouverture impossible', `${name} : ${(e as Error).message}`, 'error'); }
  }
  addRecent(p);
  openApp(appli, p);
}
