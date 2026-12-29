/**
 * La conversation avec l'assistant, commune à son appli et au widget : ce qui est dit, ce qui est fait, ce que le modèle
 * répond. Gardée tant que Lumen est ouvert, jamais écrite sur le disque. Toute nouveauté est annoncée par « dialogue ».
 */
import { emit } from '../core/bus';
import { defaire as defaireGeste } from '../core/historique';
import { errText } from '../system/controls';
import { demanderModele, MODELES, modelePret, taireModele, type Message } from '../system/modele';
import { preparer, type Action, type Reponse } from './agir';
import { comprendre, type Demande } from './comprendre';
import { actionDite, conversation, GRAMMAIRE, surDocument } from './consignes';
import type { Trouve } from './fichiers';

export interface Bulle { moi: boolean; texte: string; fichiers?: Trouve[]; geste?: number; defait?: boolean; erreur?: boolean; /** Action proposée par le modèle, à confirmer. */ action?: Action; /** Cette action change ce qui est à l'écran. */ ecran?: boolean; choix?: 'fait' | 'non'; /** Vient du modèle : il peut se tromper. */ ia?: boolean; encours?: boolean; /** Le modèle tarde : il se charge. */ lent?: boolean; exemples?: boolean }
export interface Document { nom: string; texte: string }

let B: Bulle[] = [], occupe = false, rang = 0;
export const bulles = (): readonly Bulle[] => B;
/** Le modèle est en train de répondre. */
export const enCours = (): boolean => occupe;
/** Numéro de la dernière question : le widget montre ce qui la suit. */
export const derniereQuestion = (): number => rang;
const dit = (): void => emit('dialogue');

/** Demandes qui ouvrent, ferment ou montrent quelque chose : un panneau posé devant doit d'abord s'effacer. */
const ECRAN = new Set<Demande['t']>(['ouvrir', 'fermer', 'espace', 'alim', 'capture', 'filmer', 'bureau', 'web']);
export const changeEcran = (d: Demande): boolean => ECRAN.has(d.t);

export function dire(b: Omit<Bulle, 'moi'>): Bulle { const x = { moi: false, ...b }; B.push(x); if (B.length > 200) B = B.slice(-200); dit(); return x; }
export async function executer(a: Action, b?: Bulle): Promise<void> {
  let r: Reponse;
  try { r = await a.faire(); } catch (e) { r = { texte: errText(e), erreur: true }; }
  if (!b) { dire(r); return; }
  b.choix = 'fait'; b.geste = r.geste;
  if (r.fichiers || r.erreur || a.lire) dire(r); else { b.texte = r.texte; dit(); }
}
export async function accepter(b: Bulle): Promise<void> { if (b.action && !b.choix) { b.choix = 'fait'; dit(); await executer(b.action, b); } }
export function refuser(b: Bulle): void { b.choix = 'non'; b.texte = 'D’accord, je n’y touche pas.'; dit(); }
/** Annule ce qu'une réponse a fait ; lève l'erreur. */
export async function defaire(b: Bulle): Promise<void> { try { await defaireGeste(b.geste!); b.defait = true; } finally { dit(); } }
export function effacer(): void { if (occupe) taireModele(); B = []; dit(); }

async function parModele(msgs: Message[], libre: boolean): Promise<void> {
  const b = dire({ texte: '', ia: true, encours: true });
  occupe = true; dit();
  const lent = setTimeout(() => { if (b.encours && !b.texte) { b.lent = true; dit(); } }, 5000);
  try {
    const t = await demanderModele(msgs, x => { if (!libre || !/^\s*(>|$)/.test(x)) { b.texte = x; dit(); } }, 600, libre ? GRAMMAIRE : null);
    b.encours = false; b.texte = t;
    const dite = libre ? actionDite(t) : null;
    if (dite) {
      // Ce que dit le modèle repasse par la même lecture stricte ; rien ne se fait sans accord.
      const d = comprendre(dite), a = d && await preparer(d);
      if (a?.lire) { B = B.filter(x => x !== b); await executer(a); }
      else if (a) Object.assign(b, { texte: 'Voulez-vous que je fasse ceci ?', action: a, ecran: changeEcran(d!), ia: false });
      else Object.assign(b, { texte: 'Je n’ai pas bien compris. Dites-le autrement ?', erreur: true, ia: false });
    } else if (!t) Object.assign(b, { texte: 'Réponse arrêtée.', ia: false });
  } catch (e) { Object.assign(b, { texte: errText(e), erreur: true, encours: false, ia: false }); }
  clearTimeout(lent); occupe = false; dit();
}

/** Une phrase, ou une question sur un document : faite si elle est comprise, confiée au modèle sinon. */
export async function envoyer(texte: string, doc: Document | null = null): Promise<void> {
  const q = texte.trim(); if (occupe || (!q && !doc)) return;
  B.push({ moi: true, texte: q || `Résume « ${doc!.nom} »` }); rang++; dit();
  if (doc) { await parModele(surDocument(doc.nom, doc.texte, q), false); return; }
  const d = comprendre(q), a = d && await preparer(d);
  if (a) { await executer(a); return; }
  if (modelePret()) {
    const suite = B.filter(b => b.texte && !b.erreur && !b.encours).slice(-9).map((b): Message => ({ role: b.moi ? 'user' : 'assistant', content: b.texte }));
    await parModele(conversation(suite), true); return;
  }
  const nom = d && 'nom' in d ? d.nom : '';
  dire(nom ? { texte: `Je ne trouve pas « ${nom} » ici.`, erreur: true } : { texte: MODELES?.possible ? 'Je ne sais pas répondre à ça. Je comprends des demandes courantes ; pour les questions et les textes, installez le modèle (bouton « Modèle… »).' : 'Je ne sais pas faire ça. Voici ce que je comprends :', exemples: true });
}
/** Ajoute une question et sa réponse déjà connues (« ouvre le deuxième »). */
export function echange(question: string, texte: string): void { B.push({ moi: true, texte: question }); rang++; dire({ texte }); }
