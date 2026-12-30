import './assistant.css';
import { $, esc } from '../../core/dom';
import { on } from '../../core/bus';
import { inTauri } from '../../core/env';
import { G } from '../../core/glyphs';
import { EXEMPLES } from '../../assistant/agir';
import { conversation } from '../../assistant/consignes';
import { accepter, bulles, defaire, echange, effacer, enCours, envoyer, refuser, type Bulle } from '../../assistant/dialogue';
import { lireDocument, lisible } from '../../assistant/document';
import type { Trouve } from '../../assistant/fichiers';
import { fs, showPath, type Path } from '../../fs';
import { errText } from '../../system/controls';
import { bytes } from '../../system/info';
import { DOWNLOAD_URL } from '../../system/download';
import { avance, CARTE, chaufferModele, compare, conseille, essayerCarte, lireCarte, lireModeles, memoireGo, MODELES, modelePret, quitterCarte, surCarte, suspendreModele, supprimerModele, taireModele, telechargerModele, tientSur, type Modele } from '../../system/modele';
import { S, saveS } from '../../settings/state';
import { toast } from '../../shell/toast';
import { ask } from '../../wm/dialog';
import { ico, type Win } from '../../wm/wm';
import { choisir } from '../choisir';
import { fileIco } from '../fileIcon';
import { getDragged } from '../files/echange';
import { openFile } from '../openFile';

const RANG: Record<string, number> = { premier: 1, premiere: 1, deuxieme: 2, second: 2, troisieme: 3, quatrieme: 4, dernier: -1 };

/** Assistant : des phrases en français, comprises sur l'ordinateur, sans rien envoyer. */
export function initAssistant(w: Win, arg?: unknown): void {
  w.body.innerHTML = `<div class="asst"><div class="asst-m" hidden></div><div class="asst-l" role="log" aria-label="Conversation" tabindex="0"></div><div class="asst-d" hidden></div>
<form class="asst-f"><button type="button" data-joindre title="Donner un document à lire" aria-label="Donner un document à lire" hidden><svg viewBox="0 0 24 24">${G.notes}</svg></button><input aria-label="Votre demande" placeholder="Demandez quelque chose…" maxlength="1500" autocomplete="off"><button class="pri" aria-label="Envoyer">Envoyer</button></form>
<footer class="asst-p"><span></span><button type="button" data-eff>Effacer</button><button type="button" data-modele aria-expanded="false">Modèle…</button></footer></div>`;
  const L = $('.asst-l', w.body), M = $('.asst-m', w.body), F = $<HTMLFormElement>('.asst-f', w.body), I = $<HTMLInputElement>('input', F), D = $('.asst-d', w.body), P = $('.asst-p span', w.body);
  let doc: { nom: string; texte: string; coupe: boolean } | null = null, histo = 0;

  const fichier = (t: Trouve, i: number) => `<button class="asst-r" data-ouvre="${esc(JSON.stringify(t.path))}">${fileIco({ name: t.path.at(-1)!, dir: false, image: false }, 28)}<span><b>${esc(t.path.at(-1))}</b><small>${esc(showPath(t.path.slice(0, -1)) || 'Dossier personnel')}${t.mtime ? ` · ${new Date(t.mtime).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}</small></span><i>${i + 1}</i></button>`;
  const bulle = (b: Bulle, i: number) => {
    if (b.moi) return `<div class="asst-b moi">${esc(b.texte)}</div>`;
    const act = b.action ? `<div class="asst-a">${ico(b.action.ico, 28)}<b>${esc(b.action.titre)}</b>${b.choix ? `<small>${b.choix === 'fait' ? 'Fait' : 'Laissé'}</small>` : `<span><button class="pri" data-oui="${i}">Faire</button><button data-non="${i}">Non</button></span>`}</div>` : '';
    return `<div class="asst-b ${b.erreur ? 'err' : ''}">${b.texte ? `<p>${esc(b.texte)}</p>` : b.encours ? `<p class="asst-w" role="status">${b.lent ? 'Le modèle se prépare : la première réponse demande un peu de patience…' : 'Je réfléchis…'}</p>` : ''}${act}${b.fichiers ? b.fichiers.map(fichier).join('') : ''}
${b.geste !== undefined ? `<button class="asst-x" data-defait="${i}" ${b.defait ? 'disabled' : ''}>${b.defait ? 'Annulé' : 'Annuler'}</button>` : ''}${b.exemples ? `<div class="asst-e">${EXEMPLES.map(x => `<button data-ex>${esc(x)}</button>`).join('')}</div>` : ''}${b.ia && !b.encours && b.texte ? '<small class="asst-ia">Écrit par le modèle : à vérifier</small>' : ''}</div>`;
  };
  const dessine = () => {
    const B = bulles();
    const bas = L.scrollHeight - L.scrollTop - L.clientHeight < 60;
    L.innerHTML = B.length ? B.map(bulle).join('') : `<div class="asst-v">${ico('assistant', 56)}<h2>Que puis-je faire ?</h2><p>Écrivez comme vous parlez. Tout est compris sur cet ordinateur, rien n’est envoyé.</p><div class="asst-e">${EXEMPLES.map(x => `<button data-ex>${esc(x)}</button>`).join('')}</div></div>`;
    if (bas || !B.length) L.scrollTop = L.scrollHeight;
  };
  const pied = () => {
    const m = modelePret();
    P.textContent = m ? `Phrases courantes et modèle ${m.nom}, sur cet ordinateur${surCarte() ? ' (carte graphique)' : ''}` : 'Phrases courantes, comprises sur cet ordinateur';
    $('[data-joindre]', w.body).hidden = !m; $('[data-eff]', w.body).hidden = !bulles().length;
    F.classList.toggle('occupe', enCours()); $('.pri', F).textContent = enCours() ? 'Arrêter' : 'Envoyer';
    D.hidden = !doc; D.innerHTML = doc ? `${fileIco({ name: doc.nom, dir: false, image: false }, 22)}<b>${esc(doc.nom)}</b><small>${doc.coupe ? 'Long : seul le début sera lu' : 'Posez une question, ou envoyez pour un résumé'}</small><button type="button" data-retire aria-label="Retirer le document">✕</button>` : '';
    I.placeholder = doc ? 'Que voulez-vous savoir ? (vide : un résumé)' : m ? 'Demandez quelque chose…' : 'Par exemple : retrouve ma facture de mars';
  };
  const carte = (): string => {
    const m = modelePret(), c = CARTE; if (!m || !c) return '';
    const tient = tientSur(m, c), sur = surCarte();
    return `<div class="asst-g"><span><b>Carte graphique</b><small>${esc(c.nom)}${c.integree ? ' (intégrée au processeur)' : ''} · ${bytes(c.memoire)}</small><small>${compare ? 'Mesure en cours, une à trois minutes : l’assistant ne répond pas pendant ce temps.' : sur ? 'Le modèle tourne sur elle. Si elle ne suit plus, le processeur reprend tout seul.' : tient ? 'Souvent plus rapide que le processeur, mais pas toujours : Lumen compare les deux ici, et ne garde la carte que si elle y gagne.' : `Pas assez de mémoire pour ${esc(m.nom)}, qui en demande ${bytes(m.taille * 1.1 + 6e8)}.`}</small>${compare ? '<progress aria-label="Mesure"></progress>' : ''}</span>
${compare ? '' : sur ? '<button data-cpu>Revenir au processeur</button>' : tient ? '<button data-carte>Comparer</button>' : ''}</div>`;
  };
  const panneau = () => {
    if (M.hidden) return;
    const e = MODELES;
    if (!inTauri()) { M.innerHTML = `<h3>Modèle de langue</h3><p>Dans <a href="${DOWNLOAD_URL}" target="_blank" rel="noopener">Lumen OS installé</a>, l’assistant peut aussi répondre à des questions, écrire un texte ou résumer un document, avec un modèle Qwen téléchargé une fois puis utilisé sans Internet. Sur le site, il comprend les phrases courantes.</p>`; return; }
    if (!e) { M.innerHTML = '<p>Lecture…</p>'; return; }
    const go = memoireGo(e), mieux = conseille(e)?.id;
    // Moteur en panne ou modèle remplacé : ce qui occupe le disque reste montré, et peut toujours être supprimé.
    const ligne = (m: Modele) => {
      const a = avance?.id === m.id ? avance : null, peu = go < m.ram, sert = !e.raison;
      const poids = m.present ? `${bytes(m.taille)} sur le disque` : m.recu ? `Téléchargement inachevé, ${bytes(m.recu)} sur le disque` : `${bytes(m.taille)} à télécharger une fois`;
      return `<div class="asst-g"><span><b>${esc(m.nom)}${sert && m.id === mieux ? ' <em>Conseillé ici</em>' : ''}</b><small>${esc(m.avis)}</small><small>${poids}${sert ? ` · ${m.ram} Go de mémoire conseillés, ${go} Go ici${peu ? ' : trop juste, il risque de tout ralentir' : ''}` : ''}</small>${a ? `<progress max="${a.total}" value="${a.recu}" aria-label="Téléchargement"></progress><small>${Math.floor(a.recu / a.total * 100)} % · ${bytes(a.recu)}</small>` : ''}</span>
${a ? '<button data-pause>Suspendre</button>' : `${!sert ? '' : m.present ? `<label><input type="checkbox" data-actif="${m.id}" ${S.modele === m.id ? 'checked' : ''}> Utiliser</label>` : m.ancien ? '' : `<button class="pri" data-tele="${m.id}">${m.recu ? `Reprendre (${Math.floor(m.recu / m.taille * 100)} %)` : 'Télécharger'}</button>`}${m.present || m.recu ? `<button data-suppr="${m.id}" aria-label="Supprimer ${esc(m.nom)}…">Supprimer…</button>` : ''}`}</div>`;
    };
    const vus = e.modeles.filter(m => !e.raison || m.present || m.recu > 0), anciens = vus.filter(m => m.ancien);
    M.innerHTML = `<h3>Modèle de langue</h3><p>Facultatif. Il répond à des questions, écrit de petits textes et résume un document. Il tourne sur cet ordinateur, enfermé sans accès à Internet ni à vos fichiers, et se trompe parfois : ce qu’il propose de faire demande toujours votre accord.</p>${e.raison ? `<p class="asst-n">${esc(e.raison)}</p>${vus.length ? '<p>Ces modèles occupent encore le disque :</p>' : ''}` : ''}${vus.filter(m => !m.ancien).map(ligne).join('')}${carte()}${anciens.length ? `<h4>Anciennes versions</h4><p>Remplacées par les modèles plus récents. Vous pouvez les supprimer pour libérer ${bytes(anciens.reduce((t, m) => t + (m.present ? m.taille : m.recu), 0))}.</p>${anciens.map(ligne).join('')}` : ''}`;
  };

  async function demander(texte: string): Promise<void> {
    const q = texte.trim(); if (enCours() || (!q && !doc)) return;
    I.value = ''; histo = 0; L.scrollTop = L.scrollHeight;
    if (doc) { const d = doc; doc = null; await envoyer(q, d); return; }
    // « Ouvre le deuxième » : dans la dernière liste donnée.
    const r = /^ouvre[rz]?(?:-moi)? (?:le |la )?(premi(?:er|ère)|deuxième|second|troisième|quatrième|dernier|\d{1,2})$/i.exec(q), der = bulles().findLast(b => b.fichiers)?.fichiers;
    if (r && der) { const n = RANG[r[1].toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')] ?? +r[1], t = der.at(n > 0 ? n - 1 : n); if (t) { echange(q, `J’ouvre ${t.path.at(-1)}.`); void openFile(t.path); return; } }
    await envoyer(q);
  }
  async function joindre(p: Path | null): Promise<void> {
    if (!p) return;
    if (!modelePret()) { toast('Lire un document', 'Il faut d’abord installer le modèle (bouton « Modèle… »).', null); return; }
    if (!lisible(p.at(-1)!)) { toast('Document non lisible', 'L’assistant lit les fichiers texte et les PDF.', 'error'); return; }
    try { doc = { nom: p.at(-1)!, ...await lireDocument(p) }; } catch (e) { toast('Document illisible', errText(e), 'error'); }
    pied(); I.focus();
  }

  F.onsubmit = e => { e.preventDefault(); if (enCours()) taireModele(); else void demander(I.value); };
  // Flèche haut : la demande d'avant, comme dans un terminal.
  I.onkeydown = e => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const l = bulles().filter(b => b.moi).map(b => b.texte); if (!l.length) return;
    e.preventDefault(); histo = Math.max(0, Math.min(l.length, histo + (e.key === 'ArrowUp' ? 1 : -1))); I.value = histo ? l[l.length - histo] : '';
  };
  w.body.addEventListener('click', async e => {
    const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return;
    const d = b.dataset;
    if ('ex' in d) { void demander(b.textContent!); I.focus(); }
    else if (d.ouvre) void openFile(JSON.parse(d.ouvre) as Path);
    else if (d.oui) await accepter(bulles()[+d.oui]);
    else if (d.non) { refuser(bulles()[+d.non]); I.focus(); }
    else if (d.defait) await defaire(bulles()[+d.defait]).catch(err => toast('Annulation impossible', errText(err), 'error'));
    else if ('joindre' in d) void choisir(w.body, { titre: 'Choisir un document', depart: fs().special.documents, filtre: x => lisible(x.name) }).then(joindre);
    else if ('retire' in d) { doc = null; pied(); }
    else if ('eff' in d) { effacer(); I.focus(); }
    else if ('modele' in d) { M.hidden = !M.hidden; b.setAttribute('aria-expanded', String(!M.hidden)); panneau(); void lireModeles().then(lireCarte); }
    else if (d.tele) telechargerModele(d.tele).then(() => { if (modelePret()) toast('Modèle installé', 'L’assistant répond maintenant aux questions, sans Internet.', 'notif', ['assistant']); }, err => { if (errText(err) !== 'annulé') toast('Téléchargement arrêté', errText(err), 'error'); });
    else if ('pause' in d) void suspendreModele();
    else if ('cpu' in d) quitterCarte();
    else if ('carte' in d) essayerCarte().then(g => (surCarte() ? toast('Carte graphique utilisée', `Réponses environ ${g.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} fois plus rapides ici.`) : toast('Le processeur reste employé', g ? 'La carte graphique ne fait pas gagner de temps ici.' : 'La carte graphique n’a pas réussi l’essai.', null)), err => toast('Mesure impossible', errText(err), 'error'));
    else if (d.suppr) { const id = d.suppr, m = MODELES?.modeles.find(x => x.id === id); if (m) ask(w.body, `Supprimer ${m.nom} ? ${bytes(m.present ? m.taille : m.recu)} seront libérés.${modelePret()?.id === id ? ' C’est le modèle utilisé : l’assistant ne comprendra plus que les phrases courantes.' : ''}${m.ancien ? ' Cette ancienne version n’est plus proposée au téléchargement.' : ' Il faudra le télécharger à nouveau pour s’en resservir.'}`, null, () => { supprimerModele(id).catch(err => toast('Suppression impossible', errText(err), 'error')); }, undefined, 'Supprimer'); }
  });
  M.addEventListener('change', e => { const c = e.target as HTMLInputElement; if (c.dataset.actif) { S.modele = c.checked ? c.dataset.actif : ''; saveS(); pied(); panneau(); chaufferModele(conversation([])); } });
  // Un document déposé depuis Fichiers ou le bureau.
  w.body.addEventListener('dragover', e => { if (getDragged()) { e.preventDefault(); w.body.firstElementChild!.classList.add('drop'); } });
  w.body.addEventListener('dragleave', () => w.body.firstElementChild!.classList.remove('drop'));
  w.body.addEventListener('drop', e => { const g = getDragged(); w.body.firstElementChild!.classList.remove('drop'); if (g) { e.preventDefault(); e.stopPropagation(); void joindre(g[0] ?? null); } });
  const off = [on('assistant', () => { panneau(); pied(); }), on('dialogue', () => { dessine(); pied(); })];
  w.onclose = () => off.forEach(f => f());
  const choix = () => { if (M.hidden) $('[data-modele]', w.body).click(); };
  const veut = (a: unknown): boolean => !!a && typeof a === 'object' && 'modele' in a;
  w.reopen = a => { if (veut(a)) choix(); else if (typeof a === 'string' && a) void demander(a); else I.focus(); };
  dessine(); pied(); void lireModeles().then(() => { if (!bulles().length && !arg) chaufferModele(conversation([])); });
  I.focus();
  if (veut(arg)) { w.arg = undefined; choix(); }
  if (typeof arg === 'string' && arg) { w.arg = undefined; void demander(arg); }
}
