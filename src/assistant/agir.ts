/** Passe de la demande comprise à l'action : ce qui va se faire, en une phrase, puis le faire vraiment. */
import { dernier, defaire } from '../core/historique';
import { apply } from '../settings/apply';
import { espaces } from '../settings/espaces';
import { S, saveS } from '../settings/state';
import { fs, type Path } from '../fs';
import { arm, changeAlarms, daysText, loadAlarms } from '../apps/clock/alarms';
import { timer } from '../apps/clock/timer';
import { addDays, dayKey, eventsOn, newId, parseDay, skipPast } from '../apps/calendar/events';
import { changeEvents, loadEvents } from '../apps/calendar/store';
import { openFile } from '../apps/openFile';
import { nomAppli, appliDe, ouvrirAppli } from '../shell/applis';
import { changeVolume, regler, renderQuick } from '../shell/quick';
import { rang } from '../shell/rang';
import { REGLAGES } from '../shell/reglages';
import { doPower, lock } from '../shell/session';
import { showDesktop } from '../shell/taskbar';
import { ajouterNote } from '../shell/widgets';
import { setBrightness } from '../system/brightness';
import { basculer, depuis } from '../system/enregistrement';
import { deskExt, extAction } from '../system/extwin';
import { bytes } from '../system/info';
import { installedApps } from '../system/launcher';
import { lastInfo } from '../system/live';
import { checkNight } from '../system/nuit';
import { screenshot } from '../system/screenshot';
import { close, curDesk, deskWins, getApps, openApp, refreshApp, switchDesk, winsOf } from '../wm/wm';
import type { Demande } from './comprendre';
import { trouver, type Trouve } from './fichiers';
import { entre, libelle } from '../shell/raccourcis';

export interface Reponse { texte: string; fichiers?: Trouve[]; /** Geste qu'un bouton « Annuler » peut défaire. */ geste?: number; erreur?: boolean }
export interface Action {
  /** Ce qui va se faire (« Mode nuit chaque jour de 21 h à 7 h »). */ titre: string;
  /** Appli dont l'icône le représente. */ ico: string;
  /** Ferme quelque chose ou arrête l'ordinateur : demandé d'abord, si la phrase vient du modèle. */ grave?: boolean;
  /** Rend sa réponse dans la conversation (recherche, question), plutôt que d'agir. */ lire?: boolean;
  faire: () => Promise<Reponse>;
}

const h = (t: string): string => t.replace(/^0/, '').replace(':', ' h ').replace(/ 00$/, '');
const quand = (k: string): string => { const a = dayKey(new Date()); return k === a ? 'aujourd’hui' : k === addDays(a, 1) ? 'demain' : parseDay(k).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }); };
const borne = (v: number, min = 0): number => Math.max(min, Math.min(100, Math.round(v)));
const NOMS = { wifi: 'Wi-Fi', bt: 'Bluetooth', air: 'Mode avion', eco: 'Économiseur', dnd: 'Ne pas déranger' };
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

const GENRE = { image: 'images', video: 'vidéos', son: 'sons', pdf: 'PDF', texte: 'textes', tableau: 'tableaux', presentation: 'présentations', archive: 'archives' };
const objet = (d: Extract<Demande, { t: 'chercher' }>): string => [d.mots.length ? `« ${d.mots.join(' ')} »` : '', d.genre ? GENRE[d.genre] : d.mots.length ? '' : 'fichiers', d.periode ? `(${d.periode.nom})` : ''].filter(Boolean).join(' ');

/** Ce que désigne un nom : appli de Lumen ou de l'ordinateur, dossier, réglage, fichier. Null si rien ne convient vraiment. */
async function cible(nom: string): Promise<{ titre: string; ico: string; app?: string; ouvrir: () => void } | null> {
  const APPS = getApps(), n = nom.replace(/^(dossier|fichier|document)s?\s+(de |des |du )?/i, ''), dossier = /^dossier/i.test(nom);
  const reg = /^(?:les |le |la )?(?:param[eè]tres?|r[eé]glages?)(?: (?:de la |de l’|du |des |de |d’))(.+)$/i.exec(nom);
  const f = fs(), l: [number, Awaited<ReturnType<typeof cible>>][] = [];
  if (!dossier) {
    for (const [a, d] of Object.entries(APPS)) if (!d.hidden) l.push([rang(nom, d.n, d.k), { titre: d.n, ico: a, app: a, ouvrir: () => openApp(a) }]);
    for (const i of await installedApps()) l.push([rang(nom, i.name) + .2, { titre: i.name, ico: 'store', app: 'x:' + i.cle, ouvrir: () => ouvrirAppli('x:' + i.cle) }]);
    for (const [t, c, k] of REGLAGES) { const r = rang(reg?.[1] ?? nom, t, k); l.push([reg ? r - 10 : r + 1.5, { titre: `Paramètres › ${t}`, ico: 'settings', ouvrir: () => openApp('settings', `${c}#${t}`) }]); }
  }
  for (const p of await f.places().catch(() => [])) if (p.path.length) l.push([rang(n, p.label) + (dossier ? 0 : .5), { titre: p.label, ico: 'files', ouvrir: () => openApp('files', p.path) }]);
  // Un mot trouvé au milieu d'un nom, ou par ses mots-clés, ne suffit pas à ouvrir quelque chose.
  l.sort((a, b) => a[0] - b[0]);
  if (l[0] && l[0][0] < 3) return l[0][1];
  if (n.length < 3) return null;
  const e = (await f.search(n, 20).catch(() => [])).map(p => [rang(n, p.at(-1)!), p] as [number, Path]).filter(x => x[0] < 3).sort((a, b) => a[0] - b[0])[0];
  if (e) { const s = await f.stat(e[1]); if (s) return { titre: s.name, ico: 'files', ouvrir: () => (s.dir ? openApp('files', e[1]) : void openFile(e[1])) }; }
  if (l[0] && l[0][0] <= 4.2) return l[0][1];
  // « Un logiciel de dessin » : à défaut du nom entier, une appli de Lumen nommée par l'un des mots.
  for (const m of n.split(/\s+/).filter(x => x.length > 4)) { const a = Object.keys(APPS).find(k => !APPS[k].hidden && rang(m, APPS[k].n) <= 1); if (a && !dossier) return { titre: APPS[a].n, ico: a, app: a, ouvrir: () => openApp(a) }; }
  return null;
}

/** Fait un réglage, et propose de l'annuler s'il est entré dans l'historique. */
async function fait(texte: string, f: () => unknown): Promise<Reponse> {
  const avant = dernier()?.id;
  const r = await f();
  if (typeof r === 'string') return { texte: r, erreur: true };
  const g = dernier();
  return { texte, geste: g && g.id !== avant ? g.id : undefined };
}

/** Prépare l'action d'une demande ; null si elle n'a pas de sens ici (appli inconnue, espace inexistant). */
export async function preparer(d: Demande): Promise<Action | null> {
  switch (d.t) {
    case 'nuit': {
      if (d.on !== undefined) {
        const on = d.on;
        return { titre: on ? 'Activer le mode nuit' : 'Couper le mode nuit', ico: 'settings', faire: () => fait(on ? 'Mode nuit activé.' : S.nightAuto ? `Mode nuit coupé, jusqu’à ${h(S.nightFrom)}.` : 'Mode nuit coupé.', () => regler('night', on)) };
      }
      const de = d.de ?? S.nightFrom, a = d.a ?? S.nightTo;
      if (de === a) return null;
      return { titre: `Mode nuit chaque jour de ${h(de)} à ${h(a)}`, ico: 'settings', faire: () => fait(`Le mode nuit s’activera chaque jour à ${h(de)} et se coupera à ${h(a)}.`, () => {
        Object.assign(S, { nightAuto: true, nightFrom: de, nightTo: a }); saveS(); checkNight(apply); renderQuick(); refreshApp('settings');
      }) };
    }
    case 'theme': { const n = { dark: 'sombre', light: 'clair', auto: 'automatique' }[d.v]; return { titre: `Mode ${n}`, ico: 'settings', faire: () => fait(`Mode ${n} activé.`, () => { S.theme = d.v; saveS(); apply(); refreshApp('settings'); }) }; }
    case 'volume': {
      if (d.muet !== undefined) { const m = d.muet; return { titre: m ? 'Couper le son' : 'Remettre le son', ico: 'settings', faire: () => fait(m ? 'Son coupé.' : 'Son remis.', () => regler('mute', m)) }; }
      const v = borne(d.v ?? S.vol * (d.fois ?? 1) + (d.delta ?? 0));
      return { titre: `Volume à ${v} %`, ico: 'settings', faire: () => fait(`Volume à ${v} %.`, () => { changeVolume(v); saveS(); renderQuick(); }) };
    }
    case 'lum': { const v = borne(d.v ?? S.bright * (d.fois ?? 1) + (d.delta ?? 0), 30); return { titre: `Luminosité à ${v} %`, ico: 'settings', faire: () => fait(`Luminosité à ${v} %.`, () => { setBrightness(v); apply(); renderQuick(); }) }; }
    case 'bascule': { const { k, on } = d; return { titre: `${NOMS[k]} : ${on ? 'activer' : 'couper'}`, ico: 'settings', faire: () => fait(`${NOMS[k]} : ${on ? 'activé' : 'coupé'}.`, () => regler(k, on)) }; }
    case 'ouvrir': {
      if (/^[\w-]+(\.[\w-]+)*\.(fr|com|org|net|eu|be|ch|ca|io|info)(\/\S*)?$/i.test(d.nom)) return { titre: `Ouvrir ${d.nom}`, ico: 'web', faire: async () => { openApp('web', d.nom); return { texte: `J’ouvre ${d.nom}.` }; } };
      const c = await cible(d.nom); return c && { titre: `Ouvrir ${c.titre}`, ico: c.ico, faire: async () => { c.ouvrir(); return { texte: `J’ouvre ${c.titre}.` }; } };
    }
    case 'fermer': {
      if (/^tout(es)?( les fen[eê]tres)?$/i.test(d.nom)) return { titre: 'Fermer toutes les fenêtres de ce bureau', ico: 'files', grave: true, faire: async () => { deskWins().filter(w => w.app !== 'assistant').forEach(close); deskExt().forEach(w => extAction(w, 'close')); return { texte: 'Fenêtres fermées. Un document modifié demande d’abord s’il faut l’enregistrer.' }; } };
      const c = await cible(d.nom), a = c?.app; if (!a) return null;
      const lumen = winsOf(a), ext = deskExt().filter(w => appliDe(w) === a);
      if (!lumen.length && !ext.length) return { titre: `${c.titre} n’est pas ouvert`, ico: c.ico, faire: async () => ({ texte: `${c.titre} n’est pas ouvert.` }) };
      return { titre: `Fermer ${c.titre}`, ico: c.ico, grave: true, faire: async () => { lumen.forEach(close); ext.forEach(w => extAction(w, 'close')); return { texte: `${nomAppli(a) || c.titre} : fermé.` }; } };
    }
    case 'espace': {
      const l = espaces(), num = /^(?:bureau )?(\d)$/.exec(d.nom)?.[1];
      const i = l.map((e, i) => [e ? rang(d.nom, e.nom) : Infinity, i]).sort((a, b) => a[0] - b[0])[0], n = i && i[0] < 3 ? i[1] : num ? +num - 1 : -1;
      if (n < 0) return null;
      const nom = l[n]?.nom ?? `Bureau ${n + 1}`;
      return { titre: `Passer à ${nom}`, ico: 'settings', faire: async () => { switchDesk(n); return curDesk() === n ? { texte: `Vous êtes dans ${nom}.` } : { texte: `${nom} n’existe pas.`, erreur: true }; } };
    }
    case 'chercher': return { titre: `Chercher ${objet(d)}`, ico: 'files', lire: true, faire: async () => {
      const { l, large } = await trouver(d);
      if (!l.length) return { texte: `Aucun fichier trouvé : ${objet(d)}.`, erreur: true };
      return { texte: large ? `Rien ne correspond exactement à ${objet(d)}. Ce qui s’en approche :` : `${l.length > 1 ? `${l.length} résultats` : 'Trouvé'} pour ${objet(d)} :`, fichiers: l };
    } };
    case 'minuteur': {
      if (!d.min) return { titre: 'Arrêter le minuteur', ico: 'clock', faire: async () => { const m = timer.end; timer.end = 0; return { texte: m ? 'Minuteur arrêté.' : 'Aucun minuteur en cours.' }; } };
      const m = Math.min(d.min, 1440), n = m < 1 ? `${Math.round(m * 60)} s` : m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${Math.round(m % 60)}` : ''}` : `${Math.round(m)} min`;
      return { titre: `Minuteur de ${n}`, ico: 'clock', faire: async () => { timer.end = Date.now() + m * 60_000; return { texte: `C’est parti pour ${n}. Le minuteur sonnera même si l’Horloge est fermée.` }; } };
    }
    case 'alarme': return { titre: `${d.nom} à ${h(d.heure)}${d.jours.length ? `, ${daysText(d.jours).toLowerCase()}` : d.date ? `, ${quand(d.date)}` : ''}`, ico: 'clock', faire: () => {
      const a = arm({ id: newId(), time: d.heure, days: d.jours, label: d.nom, on: true, date: d.date });
      return fait(`${d.nom} réglé${d.nom === 'Alarme' ? 'e' : ''} à ${h(d.heure)}${d.jours.length ? `, ${daysText(d.jours).toLowerCase()}` : a.date ? `, ${quand(a.date)}` : a.last ? ', demain' : ', aujourd’hui'}. L’ordinateur doit être allumé et pas en veille.`, () => { changeAlarms([...loadAlarms(), a], `Alarme ajoutée : ${h(d.heure)}`); refreshApp('clock'); });
    } };
    case 'rappel': {
      const q = `${quand(d.date)}${d.heure ? ` à ${h(d.heure)}` : ''}`, avant = d.heure && /\b(rendez-vous|rdv|r[eé]union)\b/i.test(d.titre) ? 15 : 0;
      return { titre: `${d.titre}, ${q}`, ico: 'calendar', faire: () => fait(`Noté dans le calendrier : « ${d.titre} », ${q}. ${avant ? 'Je vous préviendrai 15 minutes avant.' : d.heure ? 'Je vous préviendrai à l’heure.' : 'Je vous préviendrai à 9 h.'}`, () => {
        changeEvents([...loadEvents(), skipPast({ id: newId(), date: d.date, time: d.heure, title: d.titre, remind: avant })], `Événement ajouté : ${d.titre}`); refreshApp('calendar');
      }) };
    }
    case 'agenda': return { titre: `Agenda : ${quand(d.date)}`, ico: 'calendar', lire: true, faire: async () => {
      const l = eventsOn(loadEvents(), d.date);
      return { texte: l.length ? `${cap(quand(d.date))} :\n${l.map(e => `• ${e.time ? h(e.time) + ' : ' : ''}${e.title}`).join('\n')}` : `Rien de prévu ${quand(d.date)}.` };
    } };
    case 'dire': return { titre: { heure: 'Heure', date: 'Date', batterie: 'Batterie', disque: 'Place sur le disque', memoire: 'Mémoire', reseau: 'Connexion' }[d.quoi], ico: d.quoi === 'heure' || d.quoi === 'date' ? 'clock' : 'monitor', lire: true, faire: async () => ({ texte: dire(d.quoi) }) };
    case 'calcul': { const r = d.v.toLocaleString('fr-FR', { maximumFractionDigits: 10 }); return { titre: `= ${r}`, ico: 'calc', lire: true, faire: async () => ({ texte: `= ${r}` }) }; }
    case 'alim': {
      const n = { shutdown: 'Éteindre l’ordinateur', reboot: 'Redémarrer l’ordinateur', suspend: 'Mettre en veille', lock: 'Verrouiller' }[d.a];
      return { titre: n, ico: 'settings', grave: true, faire: async () => { if (d.a === 'lock') void lock(); else void doPower(d.a); return { texte: `${n}…` }; } };
    }
    case 'capture': return { titre: 'Capturer l’écran', ico: 'shot', faire: async () => { const p = await screenshot(openFile); return p ? { texte: `Capture enregistrée : ${p.at(-1)}.` } : { texte: 'Capture annulée.' }; } };
    case 'filmer': return { titre: depuis ? 'Arrêter l’enregistrement' : 'Filmer l’écran', ico: 'shot', faire: async () => { const s = !!depuis; basculer(); return { texte: s ? 'Enregistrement arrêté.' : `Je filme l’écran. ${libelle('filmer') || 'La pastille rouge de la barre'} pour arrêter.` }; } };
    case 'annuler': { const g = dernier(); return { titre: g ? `Annuler : ${g.texte}` : 'Rien à annuler', ico: 'historique', faire: async () => { if (!g) return { texte: 'Il n’y a rien à annuler.' }; await defaire(g.id); return { texte: `Annulé : ${g.texte}.` }; } }; }
    case 'bureau': return { titre: 'Afficher le bureau', ico: 'settings', faire: async () => { showDesktop(); return { texte: 'Voilà le bureau.' }; } };
    case 'note': return { titre: `Noter : ${d.texte}`, ico: 'notes', faire: () => fait(`Ajouté à la note rapide${entre('widgets')}.`, () => ajouterNote(d.texte)) };
    case 'web': return { titre: `Chercher « ${d.texte} » sur le web`, ico: 'web', faire: async () => { openApp('web', d.texte); return { texte: `Je cherche « ${d.texte} » sur le web.` }; } };
    case 'aide': return { titre: 'Ce que je sais faire', ico: 'assistant', lire: true, faire: async () => ({ texte: AIDE }) };
  }
}

function dire(q: Extract<Demande, { t: 'dire' }>['quoi']): string {
  const d = new Date(), i = lastInfo(), non = 'Cette mesure n’est pas disponible ici.';
  if (q === 'heure') return `Il est ${h(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`)}.`;
  if (q === 'date') return `Nous sommes le ${d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.`;
  if (q === 'reseau') return i?.online ?? navigator.onLine ? 'Oui, l’ordinateur est relié à Internet.' : 'Non, l’ordinateur est hors ligne.';
  if (q === 'batterie') return i?.battery ? `La batterie est à ${i.battery.level} %${i.battery.charging ? ', en charge' : ''}.` : 'Cet ordinateur n’a pas de batterie, ou ne la montre pas.';
  if (q === 'disque') return i?.diskFree != null ? `Il reste ${bytes(i.diskFree)} libres${i.diskTotal ? ` sur ${bytes(i.diskTotal)}` : ''}.` : non;
  return i?.memTotal && i.memUsed != null && i.source === 'système' ? `${bytes(i.memUsed)} de mémoire utilisés sur ${bytes(i.memTotal)}.` : non;
}

export const EXEMPLES = ['Retrouve ma facture de mars', 'Mets le mode nuit à 21 h', 'Minuteur de 10 minutes', 'Rappelle-moi d’appeler Léa demain à 18 h', 'Baisse le son', 'Qu’ai-je prévu demain ?'];
const AIDE = `Je comprends les demandes courantes, sans Internet :
• fichiers : « retrouve ma facture de mars », « les photos de la semaine dernière »
• réglages : « mode nuit à 21 h », « volume à 30 % », « coupe le Wi-Fi », « mode sombre »
• temps : « minuteur de 10 minutes », « réveille-moi à 7 h », « rappelle-moi de… demain à 18 h », « qu’ai-je prévu vendredi ? »
• applis : « ouvre la calculatrice », « ferme le bloc-notes », « passe à l’espace Travail »
• le reste : « capture d’écran », « note : acheter du pain », « combien font 12 fois 8 », « annule »`;
