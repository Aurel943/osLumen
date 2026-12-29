/** Carte « Pilotes » de Paramètres › Mises à jour. */
import { esc } from '../../core/dom';
import { P, changerPilote, effet, enPanne, lirePilotes, type ActionPilote } from '../../system/pilotes';
import type { Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { card, group } from './cartes';

export async function pilotesLoad(w: Win): Promise<void> { await lirePilotes(); if (w.el.isConnected) w.refresh!(); }

const bouton = (a: ActionPilote, t: string) => `<span class="btns"><button data-pil="${a}" ${P.enCours ? 'disabled' : ''}>${t}</button></span>`;
const attente = '<small class="mut">Installation… Laissez l’ordinateur allumé.</small>';
const ici = (a: ActionPilote, t: string) => (P.enCours === a ? attente : bouton(a, t));

function nvidia(): string {
  const e = P.etat!;
  if (e.nvidia === null || (!e.modifiable && !e.nvidia)) return '';
  const mots = 'nvidia geforce rtx gtx carte graphique jeux';
  if (e.nvidia === '' && e.recents) return card('Carte NVIDIA : pilote libre', 'Le pilote officiel ne marche pas encore avec les pilotes récents installés ici.', '', mots);
  if (e.nvidia === '') return card('Carte NVIDIA : pilote libre', 'Il suffit pour le bureau et les vidéos. Le pilote officiel est plus rapide dans les jeux ; s’il ne marche pas, Lumen revient au pilote libre.', ici('nvidia', 'Installer le pilote officiel'), mots);
  if (e.nvidia === 'cle') return card('Carte NVIDIA : une étape au redémarrage',
    P.code ? `Notez ce code : <b>${esc(P.code)}</b><br>Redémarrez. Sur l’écran bleu, choisissez « Enroll MOK », « Continue », « Yes », tapez le code avec la rangée de chiffres du haut, sans la touche Maj, puis « Reboot ». Si vous passez cette étape, le pilote libre reste utilisé.`
      : 'Le pilote officiel attend votre accord sur l’écran bleu du démarrage. En attendant, le pilote libre est utilisé. Demandez un nouveau code si vous n’avez plus l’ancien.',
    `${ici('nvidia', 'Nouveau code')}${ici('libre', 'Garder le pilote libre')}`, mots);
  if (e.nvidia === 'echec') return card('Carte NVIDIA : pilote officiel refusé', 'Il n’a pas démarré : Lumen utilise le pilote libre à sa place.', ici('libre', 'Retirer le pilote officiel'), mots);
  return card('Carte NVIDIA : pilote officiel', P.change ? 'Il servira au prochain redémarrage.' : 'Il se met à jour avec le système.', ici('libre', 'Revenir au pilote libre'), mots);
}

export function pilotesSection(): string {
  const e = P.etat;
  if (!e?.appareils.length) return '';
  const l = enPanne(e), officiel = !!e.nvidia;
  return group('Pilotes',
    ...l.map(a => card(esc(a.nom), `${a.pilote ? 'Son pilote ne démarre pas' : 'Aucun pilote trouvé'} : ${effet(a)}.${!e.recents && e.modifiable && !officiel ? ' Essayez les pilotes plus récents ci-dessous, avec un câble réseau ou le partage de connexion d’un téléphone par USB si le Wi-Fi manque.' : ''}`, '', 'pilote driver wifi carte')),
    l.length ? '' : card('Cartes réseau, graphique et son', 'Toutes ont leur pilote. Ils se mettent à jour avec le système.', '', 'pilote driver matériel'),
    nvidia(),
    e.recents ? card('Pilotes récents', e.redemarrer ? 'Installés. Redémarrez l’ordinateur pour les utiliser.' : 'Installés, ils se mettent à jour avec le système. L’ancien noyau reste dans les options avancées du menu de démarrage (Échap au démarrage).', '', 'noyau kernel')
      : e.modifiable && !officiel ? card('Pilotes plus récents', 'Pour un ordinateur sorti récemment dont un appareil n’est pas reconnu. Si tout marche, gardez les pilotes actuels, plus éprouvés.', ici('recents', 'Installer'), 'noyau kernel backports') : '',
    e.redemarrer && !e.recents ? card('Redémarrage conseillé', 'Une mise à jour des pilotes attend le prochain démarrage.', '', 'noyau kernel') : '');
}

const QUESTIONS: Record<ActionPilote, string> = {
  nvidia: 'Installer le pilote officiel NVIDIA ? Environ 400 Mo à télécharger, puis un redémarrage.',
  libre: 'Revenir au pilote libre ? Il servira au prochain redémarrage.',
  recents: 'Installer des pilotes plus récents ? Environ 400 Mo à télécharger, puis un redémarrage. L’ancien noyau reste disponible au démarrage.'
};
export function pilotesClick(w: Win, t: HTMLElement): boolean {
  const a = t.dataset.pil as ActionPilote | undefined;
  if (!a) return false;
  ask(w.el, QUESTIONS[a], null, () => { const p = changerPilote(a); w.refresh!(); void p.then(() => { if (w.el.isConnected) w.refresh!(); }); });
  return true;
}
