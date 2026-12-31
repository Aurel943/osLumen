/** « Tester mon ordinateur » : ce que valent les mesures, et le rapport à envoyer. Fonctions pures, testées. */
import type { Network, Radios } from '../../system/controls';
import type { Battery } from '../../system/info';
import type { Disque } from '../../system/materiel';
import type { EtatPilotes } from '../../system/pilotes';

/** Ce que le système sait du matériel (diagnostic.rs). */
export interface Materiel {
  modele: string; bios: string; portable: boolean; virtuel: string; processeur: string; noyau: string; uefi: boolean; version: number | null;
  pave: boolean; tactile: boolean; usb: { nom: string; genre: 'reseau' | 'bluetooth' | 'son' | 'camera' | 'autre' }[];
  rendu: boolean; batterie: number | null; veille: { possible: boolean; mode: string }; demarrage: string;
}
/** Tout ce qui se mesure sans la personne ; null : inconnu ici (sur le site surtout). */
export interface Faits {
  mat: Materiel | null; pilotes: EtatPilotes | null; radios: Radios | null; reseaux: Network[] | null; cable: boolean;
  disques: Disque[]; batterie: Battery | null; luminosite: number | null;
  /** « 1920 × 1080 ». */ ecran: string;
  /** Images par seconde pendant un mouvement. */ images: number | null;
  /** Nom de la carte donné par le navigateur ; vide : dessin sans carte graphique. */ carte: string | null;
  logiciel: boolean; cpu: string; memoire: string; essai: boolean;
}
/** `rien` : absent ou sans objet ; `faire` : attend la personne. */
export type Etat = 'ok' | 'avt' | 'ko' | 'rien' | 'faire' | 'cours';
export type Auto = 'pilotes' | 'carte' | 'ecran' | 'wifi' | 'bluetooth' | 'pave' | 'batterie' | 'disques';
export type Essai = 'son' | 'micro' | 'camera' | 'veille';
export interface Ligne { id: Auto | Essai; etat: Etat; detail: string }

export const NOMS: Record<Auto | Essai, string> = {
  pilotes: 'Pilotes', carte: 'Carte graphique', ecran: 'Écran', wifi: 'Wi-Fi', bluetooth: 'Bluetooth', pave: 'Pavé tactile', batterie: 'Batterie', disques: 'Disques',
  son: 'Son', micro: 'Micro', camera: 'Caméra', veille: 'Mise en veille'
};
export const ESSAIS: Essai[] = ['son', 'micro', 'camera', 'veille'];
/** En dessous, les mouvements saccadent ; un écran à 30 images par seconde n'est pas lent. */
const SACCADE = 26;

/** Ce qu'on peut dire sans la personne. Ce qui est inconnu ici n'a pas de ligne. */
export function juger(f: Faits): Ligne[] {
  const l: Ligne[] = [], m = f.mat, vm = !!m?.virtuel, dire = (id: Auto, etat: Etat, detail: string) => { l.push({ id, etat, detail }); };
  if (m) {
    const pannes = f.pilotes?.appareils.filter(a => !a.marche).map(a => a.nom) ?? [], usb = m.usb.filter(u => u.genre !== 'autre').map(u => u.nom), autres = m.usb.filter(u => u.genre === 'autre').map(u => u.nom);
    const sans = [...pannes, ...usb], note = autres.length ? ` Sans pilote, ce qui peut être normal : ${autres.join(', ')}.` : '';
    dire('pilotes', sans.length ? 'ko' : 'ok', (sans.length ? `Sans pilote : ${sans.join(', ')}.` : 'Tous les appareils importants ont le leur.') + note);
  }
  const cartes = f.pilotes?.appareils.filter(a => a.genre === 'affichage').map(a => a.nom).join(', ') || f.carte || '', nom = cartes ? cartes + '. ' : '';
  const vite = f.images === null ? '' : ` ${f.images} images par seconde.`;
  if (vm) dire('carte', 'rien', `${nom}Machine virtuelle : la vraie carte graphique ne peut pas être testée ici.${vite}`);
  else if (m ? !m.rendu || f.logiciel : f.carte === '') dire('carte', m ? 'ko' : 'avt', `${nom}La carte graphique ne sert pas : le processeur dessine tout seul.${vite}`);
  else if (f.images !== null && f.images < SACCADE) dire('carte', 'avt', `${nom}Les mouvements saccadent :${vite}`);
  else dire('carte', 'ok', `${nom}Mouvements fluides.${vite}`.trim());
  if (m?.portable && !vm && f.luminosite === null) dire('ecran', 'avt', `${f.ecran}. La luminosité ne se règle pas.`);
  else dire('ecran', 'ok', `${f.ecran}.${f.luminosite === null ? '' : ' Luminosité réglable.'}`);
  if (m && f.radios) {
    const r = f.radios, vus = f.reseaux?.length ?? 0, actif = f.reseaux?.find(n => n.active);
    if (r.wifi === null) dire('wifi', m.portable && !vm ? 'ko' : 'rien', vm ? 'Une machine virtuelle n’a pas de Wi-Fi.' : m.portable ? 'Aucune carte Wi-Fi reconnue.' : 'Pas de carte Wi-Fi.');
    else if (!r.wifi) dire('wifi', 'faire', 'Éteint : allumez-le, puis revérifiez.');
    else if (!vus) dire('wifi', 'avt', 'Allumé, mais aucun réseau trouvé.');
    else dire('wifi', actif || r.ssid ? 'ok' : 'faire', `${vus} réseau${vus > 1 ? 'x trouvés' : ' trouvé'}. ${actif || r.ssid ? `Connecté${actif ? `, signal à ${actif.signal} %` : ''}.` : 'Connectez-vous à l’un d’eux, puis revérifiez.'}`);
    if (r.bluetooth === null) dire('bluetooth', m.portable && !vm ? 'avt' : 'rien', 'Aucun Bluetooth reconnu.');
    else dire('bluetooth', r.bluetooth ? 'ok' : 'faire', r.bluetooth ? 'Reconnu et allumé.' : 'Reconnu, mais éteint : allumez-le, puis revérifiez.');
  }
  if (m?.portable && !vm) dire('pave', m.pave ? 'ok' : 'avt', m.pave ? 'Reconnu.' : m.tactile ? 'Pas reconnu ; l’écran tactile l’est.' : 'Pas reconnu.');
  if (f.batterie) {
    const u = m?.batterie ?? null, faible = u !== null && u < 60;
    dire('batterie', faible ? 'avt' : 'ok', `${f.batterie.level} %, ${f.batterie.charging ? 'en charge' : 'sur batterie'}.${u === null ? '' : ` Il lui reste ${u} % de sa capacité d’origine.`}`);
  } else if (m?.portable && !vm) dire('batterie', 'avt', 'Pas reconnue.');
  const connus = f.disques.filter(d => d.etat !== 'inconnu'), pire = connus.find(d => d.etat === 'danger') ?? connus.find(d => d.etat === 'usure');
  if (connus.length) dire('disques', pire ? pire.etat === 'danger' ? 'ko' : 'avt' : 'ok', pire ? `${pire.nom} : ${pire.detail}.` : connus.length > 1 ? 'Tous en bon état.' : 'En bon état.');
  return l;
}

/** Volumes relevés pendant l'écoute (0 à 1) : le micro a-t-il entendu quelqu'un ? */
export function entendu(v: readonly number[]): 'oui' | 'faible' | 'silence' {
  // Les premières mesures portent le bruit de l'ouverture du micro.
  const u = v.slice(3); if (!u.length) return 'silence';
  const tri = [...u].sort((a, b) => a - b), fond = tri[Math.floor(tri.length / 4)], fort = tri[Math.max(0, tri.length - 3)];
  if (tri.at(-1)! < .02) return 'silence';
  return fort >= .35 && fort - fond >= .15 ? 'oui' : 'faible';
}

/** Ce qui marchait avant la veille, relu au réveil. */
export interface Avant { wifi: boolean; sorties: number; cameras: number }
export const revenu = (a: Avant, b: Avant): boolean => (!a.wifi || b.wifi) && b.sorties >= a.sorties && b.cameras >= a.cameras;
export function jugerVeille(s: { duree: number; profond: boolean | null }, a: Avant, b: Avant): Ligne {
  const perdus = [a.wifi && !b.wifi ? 'le Wi-Fi' : '', b.sorties < a.sorties ? 'le son' : '', b.cameras < a.cameras ? 'la caméra' : ''].filter(Boolean);
  // Une sieste trop courte n'atteint pas toujours le repos profond : rien à en conclure.
  const leger = s.profond === false && s.duree >= 20;
  return { id: 'veille', etat: perdus.length || leger ? 'avt' : 'ok',
    detail: `Endormi ${s.duree} s, puis réveillé. ${perdus.length ? `Pas revenu : ${perdus.join(', ')}.` : 'Tout est revenu.'}${leger ? ' Le processeur ne se repose pas vraiment : la batterie peut se vider pendant la veille.' : ''}` };
}

const SANS_VEILLE = 'Aucun mode de veille annoncé.', VEILLE_VM = 'Une machine virtuelle ne se réveillerait pas : « Mettre en veille » y verrouille et éteint seulement l’écran.';
/** Ce qu'on sait de la veille à l'ouverture. `nuit` : démarrage pendant lequel un essai a commencé sans finir ; vide : aucun. */
export function veilleConnue(m: Materiel | null, nuit: string, avant: Ligne | undefined): Ligne | undefined {
  if (!m) return avant;
  if (m.virtuel) return { id: 'veille', etat: 'rien', detail: VEILLE_VM };
  if (!m.veille.possible) return { id: 'veille', etat: 'ko', detail: SANS_VEILLE };
  // Même démarrage : c'est Lumen qui a été relancé, on ne sait pas comment l'essai s'est fini.
  if (nuit) return nuit === m.demarrage ? undefined : { id: 'veille', etat: 'ko', detail: 'L’ordinateur ne s’est pas réveillé : il a fallu le redémarrer.' };
  return avant && [SANS_VEILLE, VEILLE_VM].includes(avant.detail) ? undefined : avant;
}

export function resume(l: readonly Ligne[]): { etat: 'ok' | 'avt' | 'ko' | 'cours'; titre: string } {
  const n = (...e: Etat[]) => l.filter(x => e.includes(x.etat)).length, pb = n('ko', 'avt'), faire = n('faire'), s = (x: number) => (x > 1 ? 's' : '');
  if (pb) return { etat: n('ko') ? 'ko' : 'avt', titre: `${pb} point${s(pb)} à regarder` };
  if (faire) return { etat: 'cours', titre: `Encore ${faire} essai${s(faire)} à faire` };
  return { etat: 'ok', titre: 'Tout ce qui a été testé marche' };
}

const MOT: Record<Etat, string> = { ok: 'OK', avt: 'À VOIR', ko: 'PANNE', rien: 'SANS OBJET', faire: 'PAS TESTÉ', cours: 'PAS TESTÉ' };
/** Rapport lisible par tous : ni nom, ni réseau, ni numéro de série. */
export function rapport(f: Faits, l: readonly Ligne[], remarques: string, date: Date): string {
  const m = f.mat, tete = [
    `Lumen OS : test de l’ordinateur, ${date.toLocaleDateString('fr-FR')}`,
    `Lumen OS ${m?.version ? `version ${m.version}` : 'de développement'}, ${m ? f.essai ? 'en mode essai (clé USB)' : 'installé' : 'sur le site'}`,
    ...(m ? [`Ordinateur : ${m.modele || 'modèle inconnu'}${m.portable ? ' (portable)' : ''}${m.virtuel ? ` (machine virtuelle ${m.virtuel})` : ''}`,
      `Processeur : ${f.cpu || 'inconnu'} (${m.processeur}), mémoire : ${f.memoire}`, `Noyau ${m.noyau}, ${m.uefi ? 'UEFI' : 'BIOS classique'}${m.bios ? `, carte mère ${m.bios}` : ''}, veille ${m.veille.mode || (m.veille.possible ? 'inconnue' : 'impossible')}`,
      ...(f.pilotes?.appareils.length ? [`Cartes : ${f.pilotes.appareils.map(a => `${a.nom} [${a.pilote || 'sans pilote'}${a.pilote && !a.marche ? ', en panne' : ''}]`).join(' ; ')}`] : [])] : [])];
  const r = remarques.trim();
  return [...tete, '', ...l.map(x => `[${MOT[x.etat]}] ${NOMS[x.id]} : ${x.detail || '-'}`), ...(r ? ['', `Remarques : ${r}`] : [])].join('\n');
}

/** Au-delà, un QR code devient trop fin pour l'appareil photo d'un téléphone. */
export const QR_MAX = 1500;
const simple = (t: string): string => t.replace(/[’‘]/g, "'").replace(/œ/g, 'oe').replace(/×/g, 'x').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\n\x20-\x7e]/g, ' ').replace(/ +/g, ' ');
/** Lien qui ouvre un e-mail déjà écrit sur le téléphone, sans destinataire : c'est à la personne de l'envoyer. */
export function courriel(texte: string): string {
  const mail = (t: string) => `mailto:?subject=${encodeURIComponent('Test Lumen OS')}&body=${encodeURIComponent(t)}`;
  const l = simple(texte).split('\n').filter(Boolean);
  let t = l.join('\n');
  if (mail(t).length <= QR_MAX) return mail(t);
  // Trop long : chaque ligne est raccourcie, les pannes gardent le plus de place ; à la fin, le texte est coupé.
  for (const max of [160, 110, 80, 60]) {
    t = l.map(x => { const n = /^\[(PANNE|A VOIR)\]|^Remarques/.test(x) ? max * 2 : max; return x.length > n ? x.slice(0, n - 3) + '...' : x; }).join('\n');
    if (mail(t).length <= QR_MAX) return mail(t);
  }
  while (mail(t).length > QR_MAX) t = t.slice(0, -20);
  return mail(t);
}
