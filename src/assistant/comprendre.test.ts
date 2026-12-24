import { describe, expect, it } from 'vitest';
import { comprendre } from './comprendre';

// Mercredi 11 novembre 2026, 14 h 20.
const N = new Date(2026, 10, 11, 14, 20), c = (s: string) => comprendre(s, N);

describe('assistant sans modèle', () => {
  it.each([
    ['Mets le mode nuit à 21 h', { t: 'nuit', de: '21:00' }],
    ['active le mode nuit de 21h30 à 7 heures', { t: 'nuit', de: '21:30', a: '07:00' }],
    ['Désactive le mode nuit', { t: 'nuit', on: false }],
    ['peux-tu activer le mode nuit s’il te plaît ?', { t: 'nuit', on: true }],
    ['passe en mode sombre', { t: 'theme', v: 'dark' }], ['mets le thème clair', { t: 'theme', v: 'light' }],
    ['mets le son à 40 %', { t: 'volume', v: 40 }], ['volume 25', { t: 'volume', v: 25 }], ['baisse le son', { t: 'volume', delta: -10 }], ['monte le volume de 20', { t: 'volume', delta: 20 }], ['baisse le volume à 15', { t: 'volume', v: 15 }],
    ['coupe le son', { t: 'volume', muet: true }], ['remets le son', { t: 'volume', muet: false }], ['active le son', { t: 'volume', muet: false }], ['moins fort', { t: 'volume', delta: -10 }],
    ['luminosité à 70 %', { t: 'lum', v: 70 }], ['baisse la luminosité', { t: 'lum', delta: -10 }], ['mets la luminosité au maximum', { t: 'lum', v: 100 }],
    ['coupe le wifi', { t: 'bascule', k: 'wifi', on: false }], ['Active le Bluetooth', { t: 'bascule', k: 'bt', on: true }], ['coupe les notifications', { t: 'bascule', k: 'dnd', on: true }], ['active ne pas déranger', { t: 'bascule', k: 'dnd', on: true }]
  ])('réglage : %s', (s, r) => expect(c(s)).toEqual(r));

  it.each([
    ['minuteur de 10 minutes', { t: 'minuteur', min: 10 }], ['lance un minuteur d’une heure et demie', { t: 'minuteur', min: 90 }], ['mets un minuteur d’un quart d’heure', { t: 'minuteur', min: 15 }], ['arrête le minuteur', { t: 'minuteur', min: 0 }],
    ['réveille-moi à 7 h', { t: 'alarme', heure: '07:00', jours: [], nom: 'Réveil' }],
    ['mets une alarme à sept heures et quart tous les jours', { t: 'alarme', heure: '07:15', jours: [0, 1, 2, 3, 4, 5, 6], nom: 'Alarme' }],
    ['réveil à 6h45 en semaine', { t: 'alarme', heure: '06:45', jours: [0, 1, 2, 3, 4], nom: 'Réveil' }],
    ['rappelle-moi d’appeler Léa demain à 18 h', { t: 'rappel', titre: 'Appeler Léa', date: '2026-11-12', heure: '18:00' }],
    ['rappelle-moi de sortir le gâteau dans 20 minutes', { t: 'rappel', titre: 'Sortir le gâteau', date: '2026-11-11', heure: '14:40' }],
    ['rappelle-moi dans une demi-heure de payer le loyer', { t: 'rappel', titre: 'Payer le loyer', date: '2026-11-11', heure: '14:50' }],
    ['Rappelle-moi de prendre le pain à midi', { t: 'rappel', titre: 'Prendre le pain', date: '2026-11-12', heure: '12:00' }],
    ['ajoute un rendez-vous chez le dentiste mardi à 14h30', { t: 'rappel', titre: 'Rendez-vous chez le dentiste', date: '2026-11-17', heure: '14:30' }],
    ['ajoute dentiste le 3 mars à 9 h dans mon agenda', { t: 'rappel', titre: 'Dentiste', date: '2027-03-03', heure: '09:00' }],
    ['réunion projet vendredi à 10 h', { t: 'rappel', titre: 'Réunion projet', date: '2026-11-13', heure: '10:00' }],
    ['qu’est-ce que j’ai demain ?', { t: 'agenda', date: '2026-11-12' }], ['quels sont mes rendez-vous vendredi', { t: 'agenda', date: '2026-11-13' }], ['Qu’ai-je prévu aujourd’hui ?', { t: 'agenda', date: '2026-11-11' }]
  ])('temps : %s', (s, r) => expect(c(s)).toEqual(r));

  it.each([
    ['retrouve ma facture de mars', ['facture'], undefined, '2026-03-01', '2026-03-31'],
    ['cherche les photos de la semaine dernière', [], 'image', '2026-11-02', '2026-11-08'],
    ['où est mon CV ?', ['CV'], undefined, undefined, undefined],
    ['trouve-moi le contrat de location en décembre', ['contrat', 'location'], undefined, '2025-12-01', '2025-12-31'],
    ['montre-moi les photos d’hier', [], 'image', '2026-11-10', '2026-11-10'],
    ['cherche le pdf impôts 2025', ['impôts'], 'pdf', '2025-01-01', '2025-12-31'],
    ['où j’ai mis l’attestation d’assurance', ['attestation', 'assurance'], undefined, undefined, undefined]
  ])('fichiers : %s', (s, mots, genre, du, au) => {
    const d = c(s); expect(d).toMatchObject({ t: 'chercher', mots });
    if (d?.t !== 'chercher') return;
    expect([d.genre, d.periode?.du, d.periode?.au]).toEqual([genre, du, au]);
  });

  it.each([
    ['ouvre Firefox', { t: 'ouvrir', nom: 'Firefox' }], ['lance l’application Calculatrice', { t: 'ouvrir', nom: 'Calculatrice' }], ['ferme le bloc-notes', { t: 'fermer', nom: 'bloc-notes' }], ['ouvre le dossier Documents', { t: 'ouvrir', nom: 'dossier Documents' }],
    ['passe à l’espace Travail', { t: 'espace', nom: 'Travail' }], ['éteins l’ordinateur', { t: 'alim', a: 'shutdown' }], ['redémarre', { t: 'alim', a: 'reboot' }], ['mets l’ordinateur en veille', { t: 'alim', a: 'suspend' }], ['verrouille l’écran', { t: 'alim', a: 'lock' }],
    ['fais une capture d’écran', { t: 'capture' }], ['filme l’écran', { t: 'filmer' }], ['annule', { t: 'annuler' }], ['annule la dernière action', { t: 'annuler' }],
    ['cherche sur internet recette de crêpes', { t: 'web', texte: 'recette de crêpes' }], ['note : acheter du pain', { t: 'note', texte: 'Acheter du pain' }],
    ['combien font 12 fois 8 ?', { t: 'calcul', v: 96 }], ['20 % de 80', { t: 'calcul', v: 16 }],
    ['quelle heure est-il ?', { t: 'dire', quoi: 'heure' }], ['combien il reste de batterie', { t: 'dire', quoi: 'batterie' }], ['combien de place reste-t-il sur le disque ?', { t: 'dire', quoi: 'disque' }], ['Que sais-tu faire ?', { t: 'aide' }]
  ])('le reste : %s', (s, r) => expect(c(s)).toEqual(r));

  it.each(['mode nuit', 'volume', 'facture', 'éteins la lumière du salon', 'raconte une histoire', 'pourquoi le ciel est bleu ?', 'mars', 'écris un mail à mon patron', 'annule mon abonnement', 'rappelle-moi', 'lun', ''])('ne devine pas : %s', s => expect(c(s)).toBeNull());
});
