/**
 * Ce qu'on dit sans donner d'ordre (« c'est trop fort », « je n'y vois rien », « je me suis trompé »), traduit en une
 * demande (fonction pure, testée). Chaque tournure doit couvrir toute la phrase : un mot de plus, et elle ne vaut plus.
 */
import type { Demande } from './comprendre';

/** Mots qui ne changent rien au sens. */
const VIDES = /(?<= |^)(vraiment|franchement|encore|maintenant|tout de suite|du tout|desormais|enfin|oh|oula|houla|ouh|aie|bon|alors|ah|euh|oups|mince|zut|stop|car|parce que)(?= |$)/g;
const ECRAN = '(?:l\' |mon |cet |le |l\' affichage de l\' )?(?:ecran|affichage)';
const PC = '(?:mon |l\' |le |cet |ce )?(?:ordinateur|ordi|pc|lumen)';
const JE_VOIS_MAL = '(?:(?:je|on) (?:n\' y |ne |n\' )?vois?t? (?:mal|rien|pas(?: (?:bien|grand-chose|assez))?|plus rien)|(?:je|on) (?:distingue|lis) mal)';
const LIEU = `(?: (?:sur |a |de )?${ECRAN})`;

const L: [string, Demande][] = [
  // Son.
  ['(?:beaucoup |bien )?trop (?:forte?|bruyante?)', { t: 'volume', delta: -20 }],
  ['(?:c\' est|le (?:son|volume) est|la musique est|ca (?:joue|sonne)) (?:beaucoup |bien |un peu )?trop (?:forte?|bruyante?|haut|eleve)', { t: 'volume', delta: -20 }],
  ['(?:ca|il) fait trop de bruit|ca hurle|fais moins de bruit|moins de bruit|(?:mets|mettre) moins fort', { t: 'volume', delta: -20 }],
  ['(?:c\' est|le (?:son|volume) est|la musique est) (?:beaucoup |bien |un peu )?(?:trop (?:bas|faible|doux)|pas assez forte?)|pas assez fort|(?:mets|mettre) plus fort', { t: 'volume', delta: 20 }],
  ['(?:je|on) (?:n\' |ne l\' )?entends?t? (?:mal|rien|pas(?: (?:bien|assez|grand-chose|le son|la musique|la video))?|presque rien)', { t: 'volume', delta: 20 }],
  ['chut|silence|(?:chut )?(?:plus|pas) (?:de|un|aucun) bruit|(?:chut )?plus un (?:son|bruit)|(?:je ne veux|ne veux) plus (?:rien entendre|de (?:bruit|son|musique))|rends(?: l\' ordinateur)? muet|tais-toi', { t: 'volume', muet: true }],
  ['(?:il n\' y a|j\' ai|je n\' ai) (?:plus|pas) (?:de|le) son|(?:mets|mettre|remets) (?:le|du) son', { t: 'volume', muet: false }],
  // Écran.
  [`(?:il fait (?:trop |tres |tout )?(?:sombre|noir) (?:(?:et|ici) )?)?${JE_VOIS_MAL}(?: (?:rien|bien))?${LIEU}|${ECRAN} est (?:beaucoup |bien |un peu )?(?:trop (?:sombre|noir|fonce)|pas assez (?:clair|lumineux))|c' est trop sombre|(?:je|on) n' y vois?t? rien`, { t: 'lum', delta: 20 }],
  [`${ECRAN} (?:m' eblouit|eblouit|eclaire trop|brille trop|(?:est|c' est) (?:beaucoup |bien |un peu )?trop (?:clair|lumineux|brillant|fort))|(?:c' est|trop) (?:trop )?(?:lumineux|eblouissant)|ca (?:m' )?eblouit`, { t: 'lum', delta: -20 }],
  [`(?:j' ai|ca me fait|${ECRAN} me fait) mal aux yeux(?: (?:le soir|la nuit|ce soir))?|(?:j' ai )?(?:les|mes) yeux (?:qui |me )?(?:fatiguent|piquent|brulent|sont fatigues|fatigues)|(?:protege|repose|menage)r? (?:mes|les) yeux`, { t: 'nuit', on: true }],
  ['(?:c\' est|l\' ecran est|tout est) trop blanc|(?:le|ce) (?:fond )?blanc (?:me fatigue|me gene|fatigue)(?: les yeux)?', { t: 'theme', v: 'dark' }],
  // Énergie, tranquillité, départ.
  ['(?:ma|la) batterie (?:se (?:vide|decharge) (?:trop |tres )?(?:vite|rapidement)|ne tient (?:pas|plus)|est (?:presque |bientot )?(?:vide|faible|a plat))|(?:il )?(?:je n\' ai|j\' ai|il n\' y a|il ne (?:me )?reste|il me reste|il reste) (?:presque |bientot )?(?:plus|peu) (?:beaucoup |assez )?de batterie|(?:economise|economiser|menage|fais durer|faire durer) (?:la |ma )?batterie|economise (?:de )?l\' energie', { t: 'bascule', k: 'eco', on: true }],
  ['(?:ne )?me derangez? (?:pas|plus)|(?:je )?ne veux (?:pas|plus) etre derangee?s?|laisse-moi (?:tranquille|travailler|me concentrer)|(?:il y a )?trop de notifications|(?:je ne veux )?plus (?:de|aucune) notifications?', { t: 'bascule', k: 'dnd', on: true }],
  ['je (?:prends|monte dans|suis dans) l\' avion(?: coupe tout(?: ce qui est sans fil)?)?|coupe tout ce qui est sans fil', { t: 'bascule', k: 'air', on: true }],
  [`je m' absente(?: (?:un|quelques|\\d+|cinq|dix) (?:moments?|instants?|minutes?|peu))?|je m' eloigne(?: un (?:moment|instant|peu))?|(?:protege|bloque|garde)r? ${PC} (?:pendant que je suis (?:parti|partie|absent|absente)|pendant mon absence|en mon absence)|bloque(?:r)? ${PC}`, { t: 'alim', a: 'lock' }],
  // Revenir en arrière.
  ['(?:je me suis trompee?|c\' etait une erreur|j\' ai fait une (?:erreur|betise))(?: (?:reviens|retour|revenir) en arriere| annule)?|(?:reviens|revenir|retour) en arriere|(?:remets|remettre|remet)(?: tout)? comme avant|je n\' aurais pas du', { t: 'annuler' }],
  // Écran et images.
  [`(?:garde|prends|prendre|fais|enregistre) (?:une )?(?:image|photo|copie) de (?:ce que je vois|${ECRAN})|(?:prends|prendre) ${ECRAN} en photo|photographie ${ECRAN}|(?:fais |prends )?(?:un )?screen(?:shot)?`, { t: 'capture' }],
  ['(?:prends|prendre|fais|faire)(?:-moi)? (?:une photo|un selfie|en photo|une photo de moi)', { t: 'ouvrir', nom: 'Caméra' }],
  // Envies et tâches : l'appli qui convient.
  ['(?:faire (?:un |du )?dessin|dessiner)(?: un peu| quelque chose)?', { t: 'ouvrir', nom: 'Dessin' }],
  ['(?:faire )?(?:un |des |quelques )?(?:calculs?|additions?|comptes)|calculer(?: quelque chose)?|compter', { t: 'ouvrir', nom: 'Calculatrice' }],
  ['ecrire (?:un (?:texte|document)|quelque chose)|prendre des notes', { t: 'ouvrir', nom: 'Bloc-notes' }],
  ['jouer(?: un peu| a un jeu| a quelque chose)?', { t: 'ouvrir', nom: 'Morpion' }],
  ['(?:aller|naviguer|surfer) sur (?:internet|le web|le net)', { t: 'ouvrir', nom: 'Navigateur' }],
  ['(?:regarder|voir) (?:mes|les) photos', { t: 'ouvrir', nom: 'Photos' }],
  ['(?:enregistrer?|enregistre) (?:ma voix|un (?:vocal|memo|message vocal|memo vocal))', { t: 'ouvrir', nom: 'Dictaphone' }],
  ['(?:scanner?|numeriser?)(?: (?:un|une|des|le|mes|mon) (?:documents?|papiers?|feuilles?|pages?))?', { t: 'ouvrir', nom: 'Numérisation' }],
  ['(?:vide|vider) (?:la |ma )?corbeille|(?:recuperer|retrouver) un fichier (?:supprime|efface)|j\' ai (?:supprime|efface) (?:un fichier|quelque chose) par erreur', { t: 'ouvrir', nom: 'Corbeille' }],
  [`${PC} (?:rame|ralentit|est (?:tres |trop |devenu )?lent|chauffe)|(?:qu' est-ce qui|quoi) (?:ralentit|fait ramer) ${PC}`, { t: 'ouvrir', nom: 'Moniteur système' }],
  [`(?:ai-je|j' ai|est-ce que j' ai|j' ai peut-etre)(?: attrape)? un virus|(?:cherche|chercher|analyse|verifie)r?(?: (?:les|des|s' il y a des|s' il y a un))? virus|(?:analyse|analyser|scanne) ${PC}`, { t: 'ouvrir', nom: 'Sécurité' }],
  [`(?:fais|faire|cherche|chercher|installe|installer) (?:les |des |la )?mises? a jour|(?:mets|mettre) ${PC} a jour`, { t: 'ouvrir', nom: 'réglages des mises à jour' }],
  [`(?:change|changer|modifie|modifier)(?: (?:le|de|mon|l' image de))? (?:fond d' ecran|image de fond)`, { t: 'ouvrir', nom: 'réglages du fond d’écran' }],
  [`(?:c' est|tout est|les textes sont|le texte est|c' est ecrit) (?:beaucoup |bien |un peu )?trop petit|(?:agrandir?|grossir?|agrandis|grossis) (?:le texte|les textes|l' affichage|tout)`, { t: 'ouvrir', nom: 'réglages de la taille de l’affichage' }],
  ['(?:connecte|connecter|relie|relier|branche|brancher|envoyer une photo depuis) (?:mon |le )?(?:telephone|smartphone|iphone|portable)', { t: 'ouvrir', nom: 'Téléphone' }],
  ['(?:mets|mettre|joue|jouer|ecouter|lance)(?:-moi)? (?:de la |ma |un peu de |la )musique', { t: 'chercher', mots: [], genre: 'son' }]
];
const TOURNURES = L.map(([s, d]): [RegExp, Demande] => [new RegExp(`^(?:${s})$`), d]);

/** `plat` : la phrase sans accents, majuscules ni ponctuation. */
export function tournure(plat: string): Demande | null {
  const s = plat.replace(VIDES, '').replace(/\s+/g, ' ').replace(/ la$/, '').trim();
  return s ? TOURNURES.find(([r]) => r.test(s))?.[1] ?? null : null;
}
