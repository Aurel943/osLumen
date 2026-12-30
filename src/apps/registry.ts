import { G } from '../core/glyphs';
import type { AppDef } from '../wm/types';
import { initFiles } from './files';
import { initNotes } from './notes';
import { initCalc } from './calc';
import { initPaint } from './paint';
import { initTerm } from './term';
import { initClock } from './clock';
import { initTTT } from './ttt';
import { initSettings } from './settings';
import { initAbout } from './about';
import { initViewer } from './viewer';
import { initMonitor } from './monitor';
import { initStore } from './store';
import { initMedia } from './media';
import { initPdf } from './pdf';
import { initShot } from './shot';
import { initWeb, launchWeb } from './web';
import { initCal } from './calendar';
import { initTrash } from './trash';
import { initSecurity } from './security';
import { initNetwork } from './network';
import { initScan } from './scan';
import { initPasswords } from './passwords';
import { initPrivacy } from './privacy';
import { initPhotos } from './photos';
import { initAssistant } from './assistant';
import { initVersions } from './versions';
import { initTelephone } from './telephone';
import { initCamera } from './camera';
import { initHistorique } from './historique';
import { initDicta } from './dicta';
import { initTestpc } from './testpc';

/** Catalogue des applis intégrées. L'ordre est celui du menu Démarrer. */
export const APPS: Record<string, AppDef> = {
  assistant: { n: 'Assistant', k: 'aide demander question intelligence artificielle ia modele hors ligne resumer commande', c: '#7c5cd6', g: G.assist, w: 560, h: 640, single: true, init: initAssistant },
  files: { n: 'Fichiers', c: '#f2b33d', g: G.dir, w: 780, h: 480, init: initFiles },
  web: { n: 'Navigateur', c: '#3d8bfd', g: G.web, w: 760, h: 460, launch: launchWeb, init: initWeb },
  notes: { n: 'Bloc-notes', c: '#4aa3df', g: G.notes, w: 660, h: 440, init: initNotes },
  calc: { n: 'Calculatrice', c: '#5f6e7d', g: G.calc, w: 320, h: 470, single: true, init: initCalc },
  paint: { n: 'Dessin', c: '#e0607e', g: G.paint, w: 760, h: 520, init: initPaint },
  photos: { n: 'Photos', k: 'image galerie album telephone recadrer importer', c: '#c2557a', g: G.photos, w: 860, h: 580, single: true, init: initPhotos },
  telephone: { n: 'Téléphone', k: 'iphone android mobile smartphone qr code envoyer recevoir photos partage wifi', c: '#3f7d58', g: G.phone, w: 780, h: 560, single: true, init: initTelephone },
  camera: { n: 'Caméra', k: 'webcam photo selfie video filmer', c: '#4b5563', g: G.cam, w: 760, h: 560, single: true, init: initCamera },
  dicta: { n: 'Dictaphone', k: 'micro enregistrer voix memo vocal son', c: '#d9534f', g: G.micro, w: 460, h: 560, single: true, init: initDicta },
  term: { n: 'Terminal', c: '#2b2f36', g: G.term, w: 640, h: 400, init: initTerm },
  store: { n: 'Boutique', c: '#ff7a59', g: G.store, w: 820, h: 560, single: true, init: initStore },
  trash: { n: 'Corbeille', c: '#6c7a89', g: G.trash, w: 720, h: 440, single: true, init: initTrash },
  monitor: { n: 'Moniteur système', c: '#7c5cd6', g: G.monitor, w: 720, h: 560, single: true, init: initMonitor },
  testpc: { n: 'Tester mon ordinateur', k: 'materiel diagnostic verifier compatible wifi son micro camera carte graphique veille rapport panne pc', c: '#3f8f6b', g: G.testpc, w: 760, h: 640, single: true, init: initTestpc },
  privacy: { n: 'Confidentialité', k: 'caméra micro internet espion surveillance vie privée journal couper autorisations permissions', c: '#3a6ea5', g: G.oeil, w: 760, h: 640, single: true, init: initPrivacy },
  security: { n: 'Sécurité', k: 'antivirus malware quarantaine pare-feu protection', c: '#2a9d8f', g: G.admin, w: 780, h: 620, single: true, init: initSecurity },
  network: { n: 'Partages réseau', k: 'nas smb serveur dossier partagé samba ordinateur réseau', c: '#3d8f9e', g: G.net, w: 560, h: 520, single: true, init: initNetwork },
  scan: { n: 'Numérisation', k: 'scanner numériser papier pdf imprimante multifonction', c: '#4f7f8f', g: G.scan, w: 760, h: 540, single: true, init: initScan },
  passwords: { n: 'Mots de passe', k: 'coffre identifiant connexion gestionnaire password clé', c: '#5a6fd6', g: G.key, w: 760, h: 560, single: true, init: initPasswords },
  historique: { n: 'Annuler', k: 'historique retour defaire gestes ctrl z erreur recuperer fenetre fermee', c: '#8a6d3b', g: G.undo, w: 480, h: 560, single: true, init: initHistorique },
  shot: { n: 'Capture d’écran', c: '#3d8bfd', g: G.shot, w: 400, h: 480, single: true, init: initShot },
  calendar: { n: 'Calendrier', c: '#d9a400', g: G.cal, w: 820, h: 560, single: true, init: initCal },
  clock: { n: 'Horloge', c: '#2a9d8f', g: G.clock, w: 440, h: 620, single: true, init: initClock },
  ttt: { n: 'Morpion', c: '#5b8c3a', g: G.ttt, w: 360, h: 470, single: true, init: initTTT },
  settings: { n: 'Paramètres', c: '#6c7a89', g: G.settings, w: 860, h: 600, single: true, init: initSettings },
  about: { n: 'À propos', c: '#3d8bfd', g: G.info, w: 440, h: 560, single: true, init: initAbout },
  media: { n: 'Lecteur', k: 'musique video film chanson audio son', c: '#7c5cd6', g: G.media, w: 760, h: 480, init: initMedia },
  pdf: { n: 'Lecteur PDF', c: '#d93f3f', g: G.pdf, w: 720, h: 600, init: initPdf },
  versions: { n: 'Versions précédentes', c: '#8a6d3b', g: G.clock, w: 700, h: 560, hidden: true, init: initVersions },
  viewer: { n: 'Visionneuse', c: '#e07a5f', g: G.img, w: 640, h: 480, hidden: true, init: initViewer }
};
