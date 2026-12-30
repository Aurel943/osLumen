/** Sélection de la Boutique : applis Linux populaires de Flathub, avec un résumé en français. */
/** site : page officielle de téléchargement, pour l'appli Lumen OS sur Windows et macOS (sans la Boutique). */
export interface Pick {
  id: string; name: string; summary: string; cat: string; site?: string;
  /** N'existe que pour les processeurs Intel et AMD (vérifié sur Flathub le 30 décembre 2026) ; `sinon` : quoi faire sur ARM. */
  pc?: Sinon;
  /** Autres identifiants de la même appli sur Flathub. */
  aussi?: string[];
}
/** Sur ARM : le site de l'appli, une autre appli de la Boutique, une appli de Lumen, ou rien. */
export interface Sinon { texte: string; web?: true; appli?: string; nom?: string; lumen?: string }

export const CATS = ['Bureautique', 'Internet', 'Multimédia', 'Création', 'Jeux', 'Outils'] as const;

export const PICKS: Pick[] = [
  { id: 'com.google.Chrome', name: 'Google Chrome', summary: 'Le navigateur web de Google, avec la synchronisation de votre compte.', cat: 'Internet', site: 'https://www.google.com/intl/fr/chrome/' },
  { id: 'org.mozilla.firefox', name: 'Firefox', summary: 'Navigateur web libre, rapide et respectueux de la vie privée.', cat: 'Internet', site: 'https://www.mozilla.org/fr/firefox/new/' },
  { id: 'org.chromium.Chromium', name: 'Chromium', summary: 'La version libre de Chrome, sans les services de Google.', cat: 'Internet' },
  { id: 'com.brave.Browser', name: 'Brave', summary: 'Navigateur qui bloque les publicités et les pisteurs.', cat: 'Internet', site: 'https://brave.com/fr/download/' },
  { id: 'com.microsoft.Edge', name: 'Microsoft Edge', summary: 'Le navigateur de Microsoft, avec la synchronisation de votre compte.', cat: 'Internet', pc: { texte: '' } },
  { id: 'org.libreoffice.LibreOffice', name: 'LibreOffice', summary: 'Traitement de texte, tableur et présentations, compatible avec les fichiers .docx et .xlsx.', cat: 'Bureautique' },
  { id: 'org.onlyoffice.desktopeditors', name: 'ONLYOFFICE', summary: 'Suite bureautique à l’apparence moderne, très fidèle aux documents .docx.', cat: 'Bureautique' },
  { id: 'org.mozilla.thunderbird', name: 'Thunderbird', summary: 'Messagerie électronique, agenda et carnet d’adresses.', cat: 'Bureautique', aussi: ['org.mozilla.thunderbird_esr', 'org.mozilla.Thunderbird'], pc: { texte: 'Betterbird, sa variante, fait la même chose.', appli: 'eu.betterbird.Betterbird', nom: 'Betterbird' } },
  { id: 'org.keepassxc.KeePassXC', name: 'KeePassXC', summary: 'Coffre-fort pour tous vos mots de passe.', cat: 'Outils' },
  { id: 'com.discordapp.Discord', name: 'Discord', summary: 'Discussions vocales et écrites entre amis ou en communauté.', cat: 'Internet', pc: { texte: 'Son site fait la même chose.', web: true } },
  { id: 'org.telegram.desktop', name: 'Telegram', summary: 'Messagerie rapide, groupes et canaux.', cat: 'Internet' },
  { id: 'org.signal.Signal', name: 'Signal', summary: 'Messagerie chiffrée de bout en bout.', cat: 'Internet' },
  { id: 'us.zoom.Zoom', name: 'Zoom', summary: 'Visioconférences et réunions en ligne.', cat: 'Internet', pc: { texte: 'Son site permet de rejoindre une réunion.', web: true } },
  { id: 'org.videolan.VLC', name: 'VLC', summary: 'Lit toutes les vidéos et musiques, DVD compris.', cat: 'Multimédia' },
  { id: 'com.spotify.Client', name: 'Spotify', summary: 'Musique et podcasts en streaming.', cat: 'Multimédia', pc: { texte: 'Son site fait la même chose.', web: true } },
  { id: 'com.obsproject.Studio', name: 'OBS Studio', summary: 'Enregistrer l’écran et diffuser en direct.', cat: 'Multimédia', pc: { texte: 'Lumen enregistre aussi l’écran.', lumen: 'shot', nom: 'Capture d’écran' } },
  { id: 'org.audacityteam.Audacity', name: 'Audacity', summary: 'Enregistrement et montage audio.', cat: 'Multimédia' },
  { id: 'org.kde.kdenlive', name: 'Kdenlive', summary: 'Montage vidéo complet.', cat: 'Création' },
  { id: 'org.gimp.GIMP', name: 'GIMP', summary: 'Retouche photo et création d’images.', cat: 'Création' },
  { id: 'org.kde.krita', name: 'Krita', summary: 'Peinture et illustration numériques.', cat: 'Création' },
  { id: 'org.inkscape.Inkscape', name: 'Inkscape', summary: 'Dessin vectoriel : logos, affiches, schémas.', cat: 'Création' },
  { id: 'org.blender.Blender', name: 'Blender', summary: '3D, animation et effets spéciaux.', cat: 'Création', pc: { texte: '' } },
  { id: 'com.valvesoftware.Steam', name: 'Steam', summary: 'Boutique et bibliothèque de jeux vidéo.', cat: 'Jeux', pc: { texte: '' } },
  { id: 'net.lutris.Lutris', name: 'Lutris', summary: 'Réunit vos jeux, y compris les jeux .exe.', cat: 'Jeux', pc: { texte: '' } },
  { id: 'org.supertuxproject.SuperTux', name: 'SuperTux', summary: 'Jeu de plateformes gratuit, pour tous les âges.', cat: 'Jeux' },
  { id: 'org.qbittorrent.qBittorrent', name: 'qBittorrent', summary: 'Téléchargement de fichiers en pair à pair.', cat: 'Outils' },
  { id: 'com.github.tchx84.Flatseal', name: 'Flatseal', summary: 'Choisir ce que chaque appli de la Boutique peut voir.', cat: 'Outils' }
];

/** Icône d'une appli de Flathub, d'après son identifiant. */
export const iconURL = (id: string): string => `https://dl.flathub.org/repo/appstream/x86_64/icons/128x128/${id}.png`;

/** Ce processeur n'est ni Intel ni AMD 64 bits : les applis `pc` ne s'y installent pas. */
export const manque = (p: Pick, arch: string | undefined): boolean => !!p.pc && !!arch && arch !== 'x86_64';
/** Sélection à montrer : ce qui s'installe ici d'abord, le reste à la fin, dans le même ordre. */
export const selection = (cat: string, arch: string | undefined): Pick[] =>
  PICKS.filter(p => !cat || p.cat === cat).sort((a, b) => +manque(a, arch) - +manque(b, arch));
/** Identifiant sous lequel l'appli est installée, ou undefined : Flathub renomme parfois une appli. */
export const installeeSous = (id: string, installees: ReadonlyMap<string, unknown>): string | undefined =>
  [id, ...(PICKS.find(p => p.id === id)?.aussi ?? [])].find(i => installees.has(i));
