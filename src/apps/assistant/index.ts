import './assistant.css';
import { $, esc } from '../../core/dom';
import { on } from '../../core/bus';
import { inTauri } from '../../core/env';
import { G } from '../../core/glyphs';
import { defaire } from '../../core/historique';
import { preparer, EXEMPLES, type Action, type Reponse } from '../../assistant/agir';
import { comprendre } from '../../assistant/comprendre';
import { actionDite, conversation, GRAMMAIRE, surDocument } from '../../assistant/consignes';
import { lireDocument, lisible } from '../../assistant/document';
import type { Trouve } from '../../assistant/fichiers';
import { fs, showPath, type Path } from '../../fs';
import { errText } from '../../system/controls';
import { bytes } from '../../system/info';
import { DOWNLOAD_URL } from '../../system/download';
import { avance, chaufferModele, conseille, demanderModele, lireModeles, memoireGo, MODELES, modelePret, suspendreModele, supprimerModele, taireModele, telechargerModele, type Message } from '../../system/modele';
import { S, saveS } from '../../settings/state';
import { toast } from '../../shell/toast';
import { ask } from '../../wm/dialog';
import { ico, openApp, type Win } from '../../wm/wm';
import { choisir } from '../choisir';
import { fileIco } from '../fileIcon';
import { getDragged } from '../files/echange';
import { openFile } from '../openFile';

interface Bulle { moi: boolean; texte: string; fichiers?: Trouve[]; geste?: number; defait?: boolean; erreur?: boolean; /** Action proposée par le modèle, à confirmer. */ action?: Action; choix?: 'fait' | 'non'; /** Vient du modèle : il peut se tromper. */ ia?: boolean; encours?: boolean; exemples?: boolean }
/** Conversation gardée tant que Lumen est ouvert, jamais écrite sur le disque. */
let B: Bulle[] = [];
const RANG: Record<string, number> = { premier: 1, premiere: 1, deuxieme: 2, second: 2, troisieme: 3, quatrieme: 4, dernier: -1 };

/** Assistant : des phrases en français, comprises sur l'ordinateur, sans rien envoyer. */
export function initAssistant(w: Win, arg?: unknown): void {
  w.body.innerHTML = `<div class="asst"><div class="asst-m" hidden></div><div class="asst-l" role="log" aria-label="Conversation" tabindex="0"></div><div class="asst-d" hidden></div>
<form class="asst-f"><button type="button" data-joindre title="Donner un document à lire" aria-label="Donner un document à lire" hidden><svg viewBox="0 0 24 24">${G.notes}</svg></button><input aria-label="Votre demande" placeholder="Demandez quelque chose…" maxlength="1500" autocomplete="off"><button class="pri" aria-label="Envoyer">Envoyer</button></form>
<footer class="asst-p"><span></span><button type="button" data-eff>Effacer</button><button type="button" data-modele aria-expanded="false">Modèle…</button></footer></div>`;
  const L = $('.asst-l', w.body), M = $('.asst-m', w.body), F = $<HTMLFormElement>('.asst-f', w.body), I = $<HTMLInputElement>('input', F), D = $('.asst-d', w.body), P = $('.asst-p span', w.body);
  let doc: { nom: string; texte: string; coupe: boolean } | null = null, occupe = false, histo = 0;

  const fichier = (t: Trouve, i: number) => `<button class="asst-r" data-ouvre="${esc(JSON.stringify(t.path))}">${fileIco({ name: t.path.at(-1)!, dir: false, image: false }, 28)}<span><b>${esc(t.path.at(-1))}</b><small>${esc(showPath(t.path.slice(0, -1)) || 'Dossier personnel')}${t.mtime ? ` · ${new Date(t.mtime).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}</small></span><i>${i + 1}</i></button>`;
  const bulle = (b: Bulle, i: number) => {
    if (b.moi) return `<div class="asst-b moi">${esc(b.texte)}</div>`;
    const act = b.action ? `<div class="asst-a">${ico(b.action.ico, 28)}<b>${esc(b.action.titre)}</b>${b.choix ? `<small>${b.choix === 'fait' ? 'Fait' : 'Laissé'}</small>` : `<span><button class="pri" data-oui="${i}">Faire</button><button data-non="${i}">Non</button></span>`}</div>` : '';
    return `<div class="asst-b ${b.erreur ? 'err' : ''}">${b.texte ? `<p>${esc(b.texte)}</p>` : b.encours ? '<p class="asst-w" role="status">Je réfléchis…</p>' : ''}${act}${b.fichiers ? b.fichiers.map(fichier).join('') : ''}
${b.geste !== undefined ? `<button class="asst-x" data-defait="${i}" ${b.defait ? 'disabled' : ''}>${b.defait ? 'Annulé' : 'Annuler'}</button>` : ''}${b.exemples ? `<div class="asst-e">${EXEMPLES.map(x => `<button data-ex>${esc(x)}</button>`).join('')}</div>` : ''}${b.ia && !b.encours && b.texte ? '<small class="asst-ia">Écrit par le modèle : à vérifier</small>' : ''}</div>`;
  };
  const dessine = () => {
    const bas = L.scrollHeight - L.scrollTop - L.clientHeight < 60;
    L.innerHTML = B.length ? B.map(bulle).join('') : `<div class="asst-v">${ico('assistant', 56)}<h2>Que puis-je faire ?</h2><p>Écrivez comme vous parlez. Tout est compris sur cet ordinateur, rien n’est envoyé.</p><div class="asst-e">${EXEMPLES.map(x => `<button data-ex>${esc(x)}</button>`).join('')}</div></div>`;
    if (bas || !B.length) L.scrollTop = L.scrollHeight;
  };
  const pied = () => {
    const m = modelePret();
    P.textContent = m ? `Phrases courantes et modèle ${m.nom}, sur cet ordinateur` : 'Phrases courantes, comprises sur cet ordinateur';
    $('[data-joindre]', w.body).hidden = !m; $('[data-eff]', w.body).hidden = !B.length;
    D.hidden = !doc; D.innerHTML = doc ? `${fileIco({ name: doc.nom, dir: false, image: false }, 22)}<b>${esc(doc.nom)}</b><small>${doc.coupe ? 'Long : seul le début sera lu' : 'Posez une question, ou envoyez pour un résumé'}</small><button type="button" data-retire aria-label="Retirer le document">✕</button>` : '';
    I.placeholder = doc ? 'Que voulez-vous savoir ? (vide : un résumé)' : m ? 'Demandez quelque chose…' : 'Par exemple : retrouve ma facture de mars';
  };
  const panneau = () => {
    if (M.hidden) return;
    const e = MODELES;
    if (!inTauri()) { M.innerHTML = `<h3>Modèle de langue</h3><p>Dans <a href="${DOWNLOAD_URL}" target="_blank" rel="noopener">Lumen OS installé</a>, l’assistant peut aussi répondre à des questions, écrire un texte ou résumer un document, avec un modèle Qwen téléchargé une fois puis utilisé sans Internet. Sur le site, il comprend les phrases courantes.</p>`; return; }
    if (!e) { M.innerHTML = '<p>Lecture…</p>'; return; }
    const go = memoireGo(e), mieux = conseille(e)?.id;
    M.innerHTML = `<h3>Modèle de langue</h3><p>Facultatif. Il répond à des questions, écrit de petits textes et résume un document. Il tourne sur cet ordinateur, enfermé sans accès à Internet ni à vos fichiers, et se trompe parfois : ce qu’il propose de faire demande toujours votre accord.</p>${e.raison ? `<p class="asst-n">${esc(e.raison)}</p>` : e.modeles.map(m => {
      const a = avance?.id === m.id ? avance : null, peu = go < m.ram;
      return `<div class="asst-g"><span><b>${esc(m.nom)}${m.id === mieux ? ' <em>Conseillé ici</em>' : ''}</b><small>${esc(m.avis)}</small><small>${bytes(m.taille)} à télécharger une fois · ${m.ram} Go de mémoire conseillés, ${go} Go ici${peu ? ' : trop juste, il risque de tout ralentir' : ''}</small>${a ? `<progress max="${a.total}" value="${a.recu}" aria-label="Téléchargement"></progress><small>${Math.floor(a.recu / a.total * 100)} % · ${bytes(a.recu)}</small>` : ''}</span>
${a ? '<button data-pause>Suspendre</button>' : m.present ? `<label><input type="checkbox" data-actif="${m.id}" ${S.modele === m.id ? 'checked' : ''}> Utiliser</label><button data-suppr="${m.id}">Supprimer…</button>` : `<button class="pri" data-tele="${m.id}">${m.recu ? `Reprendre (${Math.floor(m.recu / m.taille * 100)} %)` : 'Télécharger'}</button>`}</div>`;
    }).join('')}`;
  };

  const dis = (b: Omit<Bulle, 'moi'>): Bulle => { const x = { moi: false, ...b }; B.push(x); if (B.length > 200) B = B.slice(-200); dessine(); pied(); return x; };
  const executer = async (a: Action, b?: Bulle) => {
    let r: Reponse;
    try { r = await a.faire(); } catch (e) { r = { texte: errText(e), erreur: true }; }
    if (b) { b.choix = 'fait'; b.geste = r.geste; if (r.fichiers || r.erreur || a.lire) dis(r); else { b.texte = r.texte; dessine(); } } else dis(r);
  };

  async function parModele(msgs: Message[], libre: boolean): Promise<void> {
    const b = dis({ texte: '', ia: true, encours: true });
    occupe = true; F.classList.add('occupe'); $('.pri', F).textContent = 'Arrêter';
    try {
      const t = await demanderModele(msgs, x => { if (!libre || !/^\s*(>|$)/.test(x)) { b.texte = x; dessine(); } }, 600, libre ? GRAMMAIRE : null);
      b.encours = false; b.texte = t;
      const dite = libre ? actionDite(t) : null;
      if (dite) {
        // Ce que dit le modèle repasse par la même lecture stricte ; rien ne se fait sans accord.
        const d = comprendre(dite), a = d && await preparer(d);
        if (a?.lire) { B.splice(B.indexOf(b), 1); await executer(a); }
        else if (a) { b.texte = 'Voulez-vous que je fasse ceci ?'; b.action = a; b.ia = false; }
        else Object.assign(b, { texte: 'Je n’ai pas bien compris. Dites-le autrement ?', erreur: true, ia: false });
      } else if (!t) Object.assign(b, { texte: 'Réponse arrêtée.', ia: false });
    } catch (e) { Object.assign(b, { texte: errText(e), erreur: true, encours: false, ia: false }); }
    occupe = false; F.classList.remove('occupe'); $('.pri', F).textContent = 'Envoyer';
    dessine(); pied();
  }

  async function envoyer(texte: string): Promise<void> {
    const q = texte.trim(); if (occupe || (!q && !doc)) return;
    I.value = ''; histo = 0;
    B.push({ moi: true, texte: q || `Résume « ${doc!.nom} »` }); dessine(); L.scrollTop = L.scrollHeight;
    if (doc) { const d = doc; doc = null; pied(); await parModele(surDocument(d.nom, d.texte, q), false); return; }
    // « Ouvre le deuxième » : dans la dernière liste donnée.
    const r = /^ouvre[rz]?(?:-moi)? (?:le |la )?(premi(?:er|ère)|deuxième|second|troisième|quatrième|dernier|\d{1,2})$/i.exec(q), der = B.findLast(b => b.fichiers)?.fichiers;
    if (r && der) { const n = RANG[r[1].toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')] ?? +r[1], t = der.at(n > 0 ? n - 1 : n); if (t) { dis({ texte: `J’ouvre ${t.path.at(-1)}.` }); void openFile(t.path); return; } }
    const d = comprendre(q), a = d && await preparer(d);
    if (a) { await executer(a); return; }
    if (modelePret()) {
      const suite = B.filter(b => b.texte && !b.erreur && !b.encours).slice(-9).map((b): Message => ({ role: b.moi ? 'user' : 'assistant', content: b.texte }));
      await parModele(conversation(suite), true); return;
    }
    const nom = d && 'nom' in d ? d.nom : '';
    dis(nom ? { texte: `Je ne trouve pas « ${nom} » ici.`, erreur: true } : { texte: MODELES?.possible ? 'Je ne sais pas répondre à ça. Je comprends des demandes courantes ; pour les questions et les textes, installez le modèle (bouton « Modèle… »).' : 'Je ne sais pas faire ça. Voici ce que je comprends :', exemples: true });
  }
  async function joindre(p: Path | null): Promise<void> {
    if (!p) return;
    if (!modelePret()) { toast('Lire un document', 'Il faut d’abord installer le modèle (bouton « Modèle… »).', null); return; }
    if (!lisible(p.at(-1)!)) { toast('Document non lisible', 'L’assistant lit les fichiers texte et les PDF.', 'error'); return; }
    try { doc = { nom: p.at(-1)!, ...await lireDocument(p) }; } catch (e) { toast('Document illisible', errText(e), 'error'); }
    pied(); I.focus();
  }

  F.onsubmit = e => { e.preventDefault(); if (occupe) taireModele(); else void envoyer(I.value); };
  // Flèche haut : la demande d'avant, comme dans un terminal.
  I.onkeydown = e => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const l = B.filter(b => b.moi).map(b => b.texte); if (!l.length) return;
    e.preventDefault(); histo = Math.max(0, Math.min(l.length, histo + (e.key === 'ArrowUp' ? 1 : -1))); I.value = histo ? l[l.length - histo] : '';
  };
  w.body.addEventListener('click', async e => {
    const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return;
    const d = b.dataset;
    if ('ex' in d) { void envoyer(b.textContent!); I.focus(); }
    else if (d.ouvre) void openFile(JSON.parse(d.ouvre) as Path);
    else if (d.oui) { const x = B[+d.oui]; if (x.action && !x.choix) { x.choix = 'fait'; dessine(); await executer(x.action, x); } }
    else if (d.non) { const x = B[+d.non]; x.choix = 'non'; x.texte = 'D’accord, je n’y touche pas.'; dessine(); I.focus(); }
    else if (d.defait) { const x = B[+d.defait]; try { await defaire(x.geste!); x.defait = true; } catch (err) { toast('Annulation impossible', errText(err), 'error'); } dessine(); }
    else if ('joindre' in d) void choisir(w.body, { titre: 'Choisir un document', depart: fs().special.documents, filtre: x => lisible(x.name) }).then(joindre);
    else if ('retire' in d) { doc = null; pied(); }
    else if ('eff' in d) { if (occupe) taireModele(); B = []; dessine(); pied(); I.focus(); }
    else if ('modele' in d) { M.hidden = !M.hidden; b.setAttribute('aria-expanded', String(!M.hidden)); panneau(); void lireModeles(); }
    else if (d.tele) telechargerModele(d.tele).then(() => { if (modelePret()) toast('Modèle installé', 'L’assistant répond maintenant aux questions, sans Internet.', 'notif', () => openApp('assistant')); }, err => { if (errText(err) !== 'annulé') toast('Téléchargement arrêté', errText(err), 'error'); });
    else if ('pause' in d) void suspendreModele();
    else if (d.suppr) { const id = d.suppr; ask(w.body, 'Supprimer le modèle ? Il faudra le télécharger à nouveau pour s’en resservir.', null, () => { supprimerModele(id).catch(err => toast('Suppression impossible', errText(err), 'error')); }, undefined, 'Supprimer'); }
  });
  M.addEventListener('change', e => { const c = e.target as HTMLInputElement; if (c.dataset.actif) { S.modele = c.checked ? c.dataset.actif : ''; saveS(); pied(); panneau(); chaufferModele(conversation([])); } });
  // Un document déposé depuis Fichiers ou le bureau.
  w.body.addEventListener('dragover', e => { if (getDragged()) { e.preventDefault(); w.body.firstElementChild!.classList.add('drop'); } });
  w.body.addEventListener('dragleave', () => w.body.firstElementChild!.classList.remove('drop'));
  w.body.addEventListener('drop', e => { const g = getDragged(); w.body.firstElementChild!.classList.remove('drop'); if (g) { e.preventDefault(); e.stopPropagation(); void joindre(g[0] ?? null); } });
  const off = on('assistant', () => { panneau(); pied(); });
  w.onclose = off;
  w.reopen = a => { if (typeof a === 'string' && a) void envoyer(a); else I.focus(); };
  dessine(); pied(); void lireModeles().then(() => { if (!B.length && !arg) chaufferModele(conversation([])); });
  I.focus();
  if (typeof arg === 'string' && arg) { w.arg = undefined; void envoyer(arg); }
}
