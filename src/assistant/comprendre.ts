/**
 * Ce que l'assistant comprend sans aucun modèle : des demandes françaises courantes, traduites en une action précise
 * (fonction pure, testée). Une phrase qui ne correspond pas franchement donne null : mieux vaut ne rien faire que deviner.
 */
import { calculer } from '../core/calcul';
import { dayKey, addDays } from '../apps/calendar/events';
import { duree, heure, jour, NOMBRES, periode, Phrase, type Periode } from './mots';
import { tournure } from './tournures';

export type Genre = 'image' | 'video' | 'son' | 'pdf' | 'texte' | 'tableau' | 'presentation' | 'archive';
export type Demande =
  | { t: 'nuit'; on?: boolean; de?: string; a?: string }
  | { t: 'theme'; v: 'dark' | 'light' | 'auto' }
  | { t: 'volume' | 'lum'; v?: number; delta?: number; /** Multiplie le niveau actuel (« baisse de moitié »). */ fois?: number; muet?: boolean }
  | { t: 'bascule'; k: 'wifi' | 'bt' | 'air' | 'eco' | 'dnd'; on: boolean }
  | { t: 'ouvrir' | 'fermer' | 'espace'; nom: string }
  | { t: 'chercher'; mots: string[]; genre?: Genre; periode?: Periode }
  | { t: 'minuteur'; min: number }
  | { t: 'alarme'; heure: string; jours: number[]; nom: string; /** Un jour précis (« samedi », « demain »). */ date?: string }
  | { t: 'rappel'; titre: string; date: string; heure: string }
  | { t: 'agenda'; date: string }
  | { t: 'dire'; quoi: 'heure' | 'date' | 'batterie' | 'disque' | 'memoire' | 'reseau' }
  | { t: 'calcul'; v: number }
  | { t: 'alim'; a: 'shutdown' | 'reboot' | 'suspend' | 'lock' }
  | { t: 'capture' | 'filmer' | 'annuler' | 'aide' | 'bureau' }
  | { t: 'note' | 'web'; texte: string };

/** Verbes, ramenés à une seule forme (impératif, infinitif, vouvoiement). */
const VERBES: [string, RegExp][] = [
  ['redemarre', /^redemarre(r|z)?$/],
  ['active', /^(re)?(active|allume|branche|enclenche|connecte)(r|z)?$/], ['mets', /^(re)?(mets|mettre|mettez|met|passe|passer|passez|regle|regler|reglez|programme|programmer|programmez)$/],
  ['coupe', /^(desactive|deconnecte|coupe|enleve|retire|arrete|debranche|stoppe)(r|z)?$|^(eteins|eteindre|eteignez|eteint)$/],
  ['monte', /^(re)?(monte|augmente|hausse)(r|z)?$/], ['baisse', /^(re)?(baisse|diminue|reduis|reduire|reduisez|descends|descendre)(r|z)?$/],
  ['ouvre', /^(re)?(ouvre|ouvrir|ouvrez|ouvres|lance|lancer|lancez|demarre|demarrer|demarrez)$/], ['ferme', /^(ferme|quitte)(r|z)?$/],
  ['cherche', /^(re)?(cherche|trouve|trouves|cherches)(r|z)?$/], ['montre', /^(re)?(montre|affiche|liste)(r|z)?$/],
  ['ajoute', /^(ajoute|cree|note|inscris|inscrire|planifie|prevois|prevoir)(r|z)?$/], ['rappelle', /^(rappell?e|previen[st]|prevenir|prevenez|alerte)(r|z)?$/], ['reveille', /^reveille(r|z)?$/],
  ['verrouille', /^verrouille(r|z)?$/], ['annule', /^(annule|defais|defaire)(r|z)?$/], ['va', /^(va|aller|allez|bascule|basculer)$/],
  ['calcule', /^calcule(r|z)?$/], ['prends', /^(prends|prendre|prenez|fais|faire|faites)$/], ['filme', /^(filme|enregistre)(r|z)?$/]
];
const verbe = (m: string): string => { const s = m.replace(/-(moi|toi|le|la|les|nous)$/, ''); return VERBES.find(([, r]) => r.test(s))?.[0] ?? ''; };

const GENRES: [Genre, RegExp][] = [
  ['image', /(?:photo|image|dessin|selfie)s?/], ['video', /(?:video|film)s?/], ['son', /(?:musique|chanson|enregistrement|son|morceau)s?|morceaux/], ['pdf', /pdfs?/],
  ['tableau', /tableaux?|tableurs?|feuilles? de calcul/], ['presentation', /presentations?|diaporamas?|diapos?/], ['archive', /archives?|zips?/]
];
const VIDES = /^(l|d|j|m|s|c|n|t|qu|le|la|les|un|une|des|de|du|mon|ma|mes|ton|ta|tes|son|sa|ses|notre|nos|votre|vos|ce|cet|cette|ces|que|qui|ou|est|sont|etait|se|trouve|trouvent|avec|dans|pour|sur|en|au|aux|a|et|ai|as|fichiers?|documents?|dossier|tous?|toutes?|moi|je|tu|appelle|nomme|nommee|enregistre|enregistree|enregistres|telecharge|telechargee|telecharges|recu|recue|recus|fait|faite|faits|pris|prise|prises|ecrit|ecrite|passee?s?|contenant|contient|parle|parlant|date|datant|bien|deja|avait|range|rangee|mis|mise)$/;

const pour = (f: Phrase): number | undefined => { const r = f.ote(/(?:a |de )?(\d{1,3}) ?(?:%|pour ?cents?|pour cent)?/); return r ? Math.min(100, +r[1]) : undefined; };

/** Une part dite en mots : « à la moitié », « aux trois quarts », « à cinquante ». */
const PARTS: [RegExp, number][] = [[/a (?:la )?moitie|a mi-(?:volume|puissance)|a demi/, 50], [/aux? (?:trois|3) quarts/, 75], [/aux? (?:deux|2) tiers/, 67], [/au quart/, 25], [/au tiers/, 33]];
const part = (f: Phrase): number | undefined => {
  const p = PARTS.find(([r]) => f.ote(r))?.[1]; if (p !== undefined) return p;
  const m = /(?:^| )a ([a-z-]+)$/.exec(f.plat)?.[1];
  return m && m in NOMBRES && m !== 'un' && m !== 'une' ? NOMBRES[m] : undefined;
};

/** Volume ou luminosité : une valeur, un peu plus ou un peu moins. */
function niveau(f: Phrase, v: string, t: 'volume' | 'lum'): Demande | null {
  if (t === 'volume') {
    if (v === 'coupe' || f.a(/\b(muet|sourdine|silence)\b/)) return { t, muet: v !== 'coupe' || !f.a(/\b(muet|sourdine|silence)\b/) };
    if (v === 'active' || f.a(/^remets (le|du) son$/)) return { t, muet: false };
  }
  if (f.a(/\b(a fond|au max|maximum|au maximum)\b/)) return { t, v: 100 };
  if (f.a(/\b(au min|minimum|au minimum)\b/)) return { t, v: t === 'lum' ? 20 : 5 };
  const relatif = v === 'monte' || f.a(/\bplus (fort|clair|lumineux)\b/) ? 1 : v === 'baisse' || f.a(/\bmoins (fort|clair|lumineux)\b|\bplus (doux|sombre|bas)\b/) ? -1 : 0;
  const moitie = f.a(/\bde (la )?moitie\b|\bdeux fois moins\b/) ? .5 : f.a(/\bdeux fois plus\b|^double\b/) ? 2 : 0;
  if (moitie) return { t, fois: moitie };
  const p = part(f); if (p !== undefined) return { t, v: p };
  const a = f.a(/\ba \d/), n = pour(f);
  if (relatif) return n !== undefined && a ? { t, v: n } : { t, delta: relatif * (n ?? (f.a(/\b(beaucoup|bien|nettement|a donf)\b/) ? 25 : 10)) };
  return n !== undefined ? { t, v: n } : null;
}

function chercher(f: Phrase, now: Date, sur: boolean): Demande | null {
  const p = periode(f, now);
  let genre: Genre | undefined;
  for (const [g, r] of GENRES) if (f.ote(r)) { genre = g; break; }
  const mots = f.m.filter((_, i) => !VIDES.test(f.p[i].replace(/'$/, '')) && f.p[i].length > 1).map(x => x.replace(/'$/, ''));
  if (!mots.length && !genre && !p) return null;
  return sur || genre || p ? { t: 'chercher', mots, genre, periode: p ?? undefined } : null;
}

const JOURS_SEM = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
/** Jours d'une alarme : « tous les jours », « en semaine », « le week-end », « tous les lundis ». */
function repetition(f: Phrase): number[] {
  if (f.ote(/tous les jours|chaque jour|tous les matins|chaque matin/)) return [0, 1, 2, 3, 4, 5, 6];
  if (f.ote(/(?:tous les jours )?(?:en|de la) semaine|du lundi au vendredi/)) return [0, 1, 2, 3, 4];
  if (f.ote(/(?:le|les|tous les) week-ends?/)) return [5, 6];
  const l: number[] = [];
  JOURS_SEM.forEach((j, i) => { if (f.ote(new RegExp(`(?:et )?(?:(?:tous )?les ${j}s|chaque ${j})`))) l.push(i); });
  return l;
}

/** Jour et heure d'un rappel ; sans jour, le prochain passage de cette heure. */
function moment(f: Phrase, now: Date): { date: string; heure: string } | null {
  if (f.a(/\bdans (une |un |trois |\d+ ?)(demi|quart|h\b|heures?|min|mn)/)) {
    f.ote(/dans(?= (?:une|un|trois|\d))/);
    const n = duree(f); if (!n) return null;
    const d = new Date(now.getTime() + n * 60_000);
    return { date: dayKey(d), heure: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` };
  }
  const j = jour(f, now);
  let h = heure(f);
  const r = f.ote(/(?:demain )?(?:ce |au |le )?(matin|midi|soir)|(?:cet |l' )?apres-midi/);
  if (r) { if (!h) h = r[1] === 'matin' ? '09:00' : r[1] === 'midi' ? '12:00' : r[1] === 'soir' ? '19:00' : '15:00'; else if (r[1] === 'soir' && +h.slice(0, 2) < 12) h = `${+h.slice(0, 2) + 12}${h.slice(2)}`; }
  if (!j && !h) return null;
  const ici = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return { date: j ?? (h! > ici ? dayKey(now) : addDays(dayKey(now), 1)), heure: h ?? '' };
}

const titre = (f: Phrase): string => {
  f.ote(/^(?:un|une|le|la|l')(?= )/); f.ote(/^(?:rappel|evenement|rendez-vous(?= (?:pour|de|d')))(?= |$)/);
  while (f.ote(/^(?:de|d'|que|pour|a|dans|sur|mon|l')(?= \S)/) || f.ote(/(?:a|le|pour|de|dans|au|mon|agenda|calendrier)$/)) { /* mots de liaison en trop */ }
  const s = f.reste.trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export function comprendre(texte: string, now = new Date()): Demande | null {
  const f = new Phrase(texte.slice(0, 300));
  while (f.ote(/^(?:ok |dis |hey |bonjour |salut )?(?:lumen|bonjour|salut)(?= )/) || f.ote(/s' il (?:te|vous) plait|stp|svp|merci(?: d' avance)?/) || f.ote(/^(?:est-ce que )?(?:peux-tu|pourrais-tu|tu peux|tu pourrais|pouvez-vous|je voudrais|j' aimerais|je veux|il faut|merci de)(?: me| m')?(?= )/)) { /* politesses */ }
  // « Pense à me dire de… », « il faut que je pense à… » : un rappel.
  if (f.ote(/^(?:(?:pense[rz]?|songe) a|n' oublie[rz]? pas de|fais-moi)(?: me)? (?:dire|rappeler|prevenir|penser)(?: de| d'| a)?(?= )/) || f.ote(/^(?:que je |je dois |je devrais |faire )(?:pense|penser|songer|ne pas oublier)(?: a| de| d')(?= )/)) return comprendre(`rappelle-moi de ${f.reste}`, now);
  if (!f.p.length) return null;
  const c = calculer(texte.replace(/^\s*(combien (font|fait|vaut)|calcule[rz]?|c(’|')est combien)\s+/i, '').replace(/\s+fois\s+/gi, '*').replace(/\s+plus\s+/gi, '+').replace(/\s+moins\s+/gi, '-').replace(/\s+divisé[e]? par\s+/gi, '/').replace(/\s*\?\s*$/, ''));
  if (c !== null) return { t: 'calcul', v: c };

  const plat = f.plat, v = verbe(f.p[0]);
  const dit = tournure(plat); if (dit) return dit;
  // Questions.
  if (/^(aide|que (sais|peux)-tu faire|qu' est-ce que tu (sais|peux) faire|comment (tu marches|ca marche)|tu (sais|peux) faire quoi)$/.test(plat)) return { t: 'aide' };
  if (/^(quelle heure|il est quelle heure|donne(-moi)? l' heure|(tu as|t' as|as-tu) l' heure)\b/.test(plat)) return { t: 'dire', quoi: 'heure' };
  if (/^(quel jour|on est quel jour|quelle est la date|on est le combien|quelle date)\b/.test(plat)) return { t: 'dire', quoi: 'date' };
  // « Quelle est la batterie la plus solide ? » n'est pas une question sur cet ordinateur : « quel » demande une mesure.
  const mesure = /^quel\S* .*\b(niveau|pourcentage|etat|charge|autonomie|reste|restante?|libre|dispo\S*|utilisee?|taux)\b/.test(plat);
  if (/\bbatterie\b/.test(plat) && (mesure || /^(combien|il reste|reste|est-ce que (la|ma|il))/.test(plat))) return { t: 'dire', quoi: 'batterie' };
  if (/\b(disque|stockage|espace libre|place)\b/.test(plat) && (mesure || /^(combien (de|il|me|reste|ai)|il (me )?reste|reste|est-ce qu' il (me )?reste)/.test(plat))) return { t: 'dire', quoi: 'disque' };
  if (/\b(memoire|ram)\b/.test(plat) && (mesure || /^(combien|il reste)/.test(plat))) return { t: 'dire', quoi: 'memoire' };
  if (/^(suis-je|est-ce que je suis|je suis) (connecte|en ligne|relie)|^internet (marche|fonctionne)/.test(plat)) return { t: 'dire', quoi: 'reseau' };
  if (/^(qu' (est-ce que j' )?ai(-je| je)?( de)? prevu|qu' est-ce que j' ai|qu' ai-je|quel est mon programme|mon (agenda|programme|planning)|quels sont mes rendez-vous|j' ai quoi)/.test(plat) && (/\b(prevu|programme|agenda|planning|rendez-vous|faire)\b/.test(plat) || jour(new Phrase(texte), now))) return { t: 'agenda', date: jour(f, now) ?? dayKey(now) };

  if (/^((c' est quoi|quel est|donne(-moi)?|montre(-moi)?|dis-moi|affiche) (mon|le) (programme|planning|agenda|emploi du temps)|je fais quoi|(est-ce que )?(j' ai|ai-je) (quelque chose|un truc|des choses|rien)( de)?( prevue?s?| a faire)?|(suis-je|est-ce que je suis|je suis) (libre|occupee?|dispo(nible)?))\b/.test(plat) && (/\b(programme|planning|agenda|emploi du temps|prevue?s?)\b/.test(plat) || jour(new Phrase(texte), now))) return { t: 'agenda', date: jour(f, now) ?? dayKey(now) };

  // Réglages.
  const nuit = f.ote(/(?:le |du |en )?(?:mode nuit|filtre (?:de )?lumiere bleue|filtre bleu|lumiere bleue)/);
  if (nuit) {
    if (v === 'coupe') return { t: 'nuit', on: false };
    const plage = f.ote(/(?:de|entre|des) (?=\d|midi|minuit)/), h = heure(f, 'a|vers|des|pour|et|jusqu\' a'), fin = h && heure(f, 'a|et|jusqu\' a|au');
    if (h) return /jusqu/.test(plat) && !plage && !fin ? { t: 'nuit', a: h } : { t: 'nuit', de: h, ...(fin ? { a: fin } : {}) };
    return v === 'active' || v === 'mets' || v === 'ouvre' ? { t: 'nuit', on: true } : null;
  }
  const th = /\b(?:(?:mode|theme) (?:en )?|en )(sombre|noir|clair|automatique|auto)\b/.exec(plat);
  if (th && (v || /^theme/.test(plat))) return { t: 'theme', v: v === 'coupe' ? (th[1] === 'clair' ? 'dark' : 'light') : th[1] === 'clair' ? 'light' : th[1].startsWith('auto') ? 'auto' : 'dark' };
  if (/\b(volume|son|sourdine|muet)\b/.test(plat) && (/^(monte|baisse|coupe|active|mets|)$/.test(v)) && !/\b(photo|fichier|musique)/.test(plat)) { const d = niveau(f, v, 'volume'); if (d) return d; }
  if (/^(plus|moins) fort$/.test(plat)) return niveau(f, '', 'volume');
  if (/\bluminosite\b|\becran (plus|moins) (clair|sombre|lumineux)\b/.test(plat)) { const d = niveau(f, v, 'lum'); if (d) return d; }
  const on = v === 'active' || v === 'mets' ? true : v === 'coupe' ? false : null;
  if (on !== null) {
    const k = /\bwi-?fi\b/.test(plat) ? 'wifi' : /\bbluetooth\b/.test(plat) ? 'bt' : /\bmode avion\b/.test(plat) ? 'air' : /\b(economiseur|mode econom\w*|economie d' energie)\b/.test(plat) ? 'eco' : /\b(ne pas deranger|notifications)\b/.test(plat) ? 'dnd' : null;
    if (k) return { t: 'bascule', k, on: /\bnotifications\b/.test(plat) ? !on : on };
  }

  // Temps : minuteur, alarmes, rappels.
  if (/^(chronometre|previens|alerte|sonne|bipe|compte)(-moi)?\b/.test(plat) || /\b(previens|alerte|sonne|bipe)(-moi)?$/.test(plat)) {
    const g = new Phrase(texte), m = duree(g), reste = g.plat.replace(/\b(chronometre|previens|alerte|sonne|bipe|compte)(-moi)?\b/, '').replace(/\b(dans|pendant|apres|quand c' est (fini|bon|pret))\b/g, '').trim();
    if (m && (!reste || /\b(previens|alerte|sonne|bipe)(-moi)?$/.test(plat))) return { t: 'minuteur', min: m };
  }
  if (/\bminuteur\b|\bcompte a rebours\b|\bchrono(metre)? de\b/.test(plat)) { if (v === 'coupe') return { t: 'minuteur', min: 0 }; const m = duree(f); if (m) return { t: 'minuteur', min: m }; }
  const lever = /\b(me|m') (lever|reveiller|leve|reveille)\b/.test(plat);
  if (v === 'reveille' || lever || /\b(alarme|reveil)\b/.test(plat)) {
    // « Réveille-moi dans 8 heures » : une durée, pas huit heures du matin.
    const dans = /\bdans (une |un |trois |\d+ ?)(demi|quart|h\b|heures?|min|mn)/.test(plat) ? moment(f, now) : null;
    if (dans?.heure && v !== 'coupe') return { t: 'alarme', heure: dans.heure, jours: [], nom: v === 'reveille' || lever || /\breveil\b/.test(plat) ? 'Réveil' : 'Alarme', date: dans.date };
    const jours = repetition(f), h = heure(f), date = jours.length ? undefined : jour(f, now) ?? undefined;
    if (h && v !== 'coupe') return { t: 'alarme', heure: h, jours, nom: v === 'reveille' || lever || /\breveil\b/.test(plat) ? 'Réveil' : 'Alarme', ...(date && { date }) };
  }
  const rdv = /\b(rendez-vous|rdv|reunion|evenement|rappel|agenda|calendrier)\b/.test(plat);
  if (v === 'rappelle' || (rdv && (v === 'ajoute' || v === 'mets')) || /^(rendez-vous|rdv|reunion)\b/.test(plat)) {
    const m = moment(f, now); if (!m) return null;
    if (v) { f.m.shift(); f.p.shift(); }
    f.ote(/(?:a|dans|sur) (?:mon |l' )?(?:agenda|calendrier)/);
    const s = titre(f);
    return s ? { t: 'rappel', titre: s, ...m } : null;
  }

  // Session, écran.
  if (v === 'verrouille') return { t: 'alim', a: 'lock' };
  const machine = '(?: (?:l\' |le |la |mon |ma |cet )?(?:ordinateur|ordi|pc|machine|systeme|tout))';
  if (new RegExp(`^(eteins|eteindre|eteignez|arrete|arreter|coupe)${machine}$`).test(plat) || plat === 'eteindre') return { t: 'alim', a: 'shutdown' };
  if (v === 'redemarre' && new RegExp(`^\\S+${machine}?$`).test(plat)) return { t: 'alim', a: 'reboot' };
  if (/\ben veille$/.test(plat) && v === 'mets') return { t: 'alim', a: 'suspend' };
  if (/\bcaptures? d' ecran\b/.test(plat) && /^(prends|capture|)$/.test(v) && !periode(new Phrase(texte), now)) return { t: 'capture' };
  if ((v === 'filme' || v === 'prends') && /\becran\b/.test(plat)) return { t: 'filmer' };
  if (v === 'annule' && /^\S+( ca| (?:la |ma |le |mon )?(?:derniere? )?(action|geste|operation))?$/.test(plat)) return { t: 'annuler' };
  if (/^(montre|affiche|va|voir)\S* (?:sur )?(?:le |au )?bureau$/.test(plat)) return { t: 'bureau' };
  const esp = f.ote(/(?:a |sur |dans |vers )?(?:l' |mon )?espace/);
  if (esp && (v === 'mets' || v === 'va' || v === 'ouvre' || v === 'montre')) { f.m.shift(); f.p.shift(); const nom = f.reste.trim(); return nom ? { t: 'espace', nom } : null; }

  // Web, notes, fichiers, applis.
  const web = f.ote(/sur (?:internet|le web|le net|google|la toile)/);
  if (web && v) { f.m.shift(); f.p.shift(); return f.p.length ? { t: 'web', texte: f.reste } : null; }
  const nt = /^\s*(?:note[rz]?|prends? (?:en )?note)\s*(?::|que|de|d['’])?\s*(.{2,})$/i.exec(texte);
  if (nt) return { t: 'note', texte: nt[1].charAt(0).toUpperCase() + nt[1].slice(1) };
  if (v) { f.m.shift(); f.p.shift(); }
  if (v === 'cherche') return chercher(f, now, true);
  if (f.ote(/^(?:ou (?:est|sont) passee?s?|je ne (?:re)?trouve (?:plus|pas)|je n' arrive (?:pas|plus) a (?:re)?trouver)(?= )/)) return chercher(f, now, true);
  if (/^(mes|les) (photos|videos|images|films|documents|fichiers|pdfs?)\b/.test(plat) && periode(new Phrase(texte), now)) return chercher(f, now, false);
  if (/^(ou (est|sont|se trouve|se trouvent|j' ai (mis|range))|je cherche)\b/.test(plat)) { f.ote(/^je cherche/); f.ote(/^ou j' ai (?:mis|range)/); return chercher(f, now, true); }
  if (v === 'montre') { const nom = f.reste.replace(/^(le |la |les |l’|mon |ma |mes )/i, ''); return chercher(f, now, false) ?? { t: 'ouvrir', nom }; }
  if (v === 'ouvre' || v === 'ferme') {
    f.ote(/^(?:l' |les |le |la )?(?:appli(?:cation)?|logiciel|programme|fenetre)(?: de)?(?= )/); f.ote(/^(?:le|la|les|l'|un|une|mon|ma|mes|moi)(?= )/);
    const nom = f.reste.trim(); return nom ? { t: v === 'ouvre' ? 'ouvrir' : 'fermer', nom } : null;
  }
  return null;
}
