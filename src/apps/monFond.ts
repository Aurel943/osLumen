/** « Utiliser comme fond d'écran » et photo de profil, depuis un fichier. */
import { fs, mimeOf, type Path } from '../fs';
import { S, saveS } from '../settings/state';
import { choisirFondEcran } from '../settings/espaces';
import { apply, fondChange } from '../settings/apply';
import { choisirFond, faireAvatar } from '../settings/image';
import { refreshApp } from '../wm/wm';
import { toast } from '../shell/toast';
import { errText } from '../system/controls';
import { choisir } from './choisir';

const lire = async (p: Path): Promise<Blob> => new Blob([await fs().readBytes(p) as BlobPart], { type: mimeOf(p.at(-1)!) });
const image = (host: HTMLElement, titre: string) => choisir(host, { titre, depart: fs().special.pictures, filtre: e => e.image && !/\.svg$/i.test(e.name), accept: 'image/png,image/jpeg,image/webp,image/gif,image/bmp' });

export async function mettreEnFond(p: Path): Promise<void> {
  try { await choisirFond(await lire(p)); choisirFondEcran(-1); fondChange(); apply(); refreshApp('settings'); toast('Fond d’écran changé', p.at(-1), null); }
  catch (e) { toast('Image impossible à utiliser', errText(e), 'error'); }
}
export async function parcourirFond(host: HTMLElement): Promise<void> { const p = await image(host, 'Choisir un fond d’écran'); if (p) await mettreEnFond(p); }
export async function parcourirAvatar(host: HTMLElement): Promise<void> {
  const p = await image(host, 'Choisir votre photo'); if (!p) return;
  try { S.avatar = await faireAvatar(await lire(p)); saveS(); apply(); refreshApp('settings'); } catch (e) { toast('Image impossible à utiliser', errText(e), 'error'); }
}
