/**
 * Espaces : bureaux virtuels nommés (settings/espaces.ts). Bouton à gauche de la barre des tâches, création et réglages,
 * et ce qui change quand on passe de l'un à l'autre : couleur, fond, barre, notifications, fichiers récents, VPN.
 */
import './espaces.css';
import { $, $$, esc, h } from '../core/dom';
import { emit, on } from '../core/bus';
import { noter } from '../core/historique';
import { inTauri } from '../core/env';
import { Q, WALLS, wallURL } from '../settings/state';
import { apply } from '../settings/apply';
import { aFond, fondCSS } from '../settings/image';
import { COULEURS, MODELES, bureauGarde, courant, espaceDe, espaces, insererBureau, leBureau, nomBureau, nouvelEspace, poserEspace, retirerBureau, setIci, type Espace } from '../settings/espaces';
import { suivreVpn, vpnListe } from '../system/vpn';
import { W, addDesk, curDesk, deskCount, ensureDesks, insertDesk, moveToDesk, refreshApp, removeDesk, switchDesk } from '../wm/wm';
import { ask, donnerClavier, poser } from '../wm/dialog';
import { EXT, extToDesk } from '../system/extwin';
import { pres } from '../settings/barre';
import { menu, type MenuItem } from './contextmenu';
import { emetteurs, toast } from './toast';
import { choisirCouleur, pastilles } from './nuancier';
import { pins } from './epingles';
import { renderQuick } from './quick';
import { renderMenu } from './startmenu';

/** Bureaux au plus. */
export const MAX = 8;

// ---------------------------------------------------------------- passer d'un espace à l'autre

let dnd: boolean | null = null, montre = '';
const signe = (): string => `${curDesk()}:${courant()?.id ?? ''}`;

/** Ne pas déranger : coupé ou remis comme il était en quittant un espace silencieux. */
function silence(): void {
  if (courant()?.silence) { if (dnd === null) { dnd = Q.dnd; Q.dnd = true; renderQuick(); } }
  else if (dnd !== null) { Q.dnd = dnd; dnd = null; renderQuick(); }
}
/** Horaires de Ne pas déranger : dans un espace silencieux, ils comptent pour le moment où on le quitte. */
export function poserDnd(v: boolean): void { if (dnd !== null) dnd = v; else Q.dnd = v; }
function appliquer(): void {
  apply(); silence(); bouton(); suivreVpn(); refreshApp('settings');
  if (!$('#menu').hidden) void renderMenu();
}
let pancarteT = 0;
/** Nom de l'espace, un instant au milieu de l'écran. */
function pancarte(): void {
  if (document.querySelector('#tview') || !$('#lock').classList.contains('up')) return;
  const o = document.querySelector<HTMLElement>('#deskn') ?? h('div'), e = courant();
  o.id = 'deskn'; o.setAttribute('role', 'status'); o.textContent = nomBureau(curDesk()); o.style.setProperty('--c', e?.couleur ?? 'transparent');
  if (!o.isConnected) document.body.append(o);
  clearTimeout(pancarteT); pancarteT = window.setTimeout(() => o.remove(), 900);
}
function changement(): void {
  setIci(curDesk());
  const s = signe(); if (s === montre) { bouton(); return; }
  montre = s; appliquer(); emit('espaces'); pancarte();
}

// ---------------------------------------------------------------- bouton de la barre

function bouton(): void {
  const b = $('#espb'), e = courant();
  b.hidden = !espaces().some(Boolean);
  b.innerHTML = `<i style="background:${e ? e.couleur : 'var(--mut)'}"></i><span>${esc(nomBureau(curDesk()))}</span>`;
  b.setAttribute('aria-label', `Espace affiché : ${nomBureau(curDesk())}. Changer d’espace`);
}
export function menuEspaces(): MenuItem[] {
  const n = curDesk(), e = espaceDe(n);
  return [
    ...Array.from({ length: deskCount() }, (_, i): MenuItem => [nomBureau(i), () => switchDesk(i), { on: i === n }]), '-',
    ['Nouvel espace…', () => void editer(null), { off: deskCount() >= MAX && !Array.from({ length: deskCount() }, (_, i) => i).some(i => !espaceDe(i)) }],
    [e ? `Modifier « ${e.nom} »…` : 'Donner un nom à ce bureau…', () => void editer(n)],
  ];
}

// ---------------------------------------------------------------- créer, modifier, supprimer

/** Boîte de réglages d'un espace. `n` : bureau concerné, null pour un nouvel espace. */
export async function editer(n: number | null): Promise<void> {
  if (document.querySelector('.dlg .esp')) return;
  const avant = n === null ? null : espaceDe(n), nouveau = !avant;
  const pris = espaces().filter(Boolean).map(e => e!.nom.toLowerCase());
  const e: Espace = avant ? { ...avant } : nouvelEspace('', COULEURS.find(c => !espaces().some(x => x?.couleur === c)) ?? COULEURS[0]);
  const vpns = await vpnListe(), app = inTauri();
  const o = h('div', 'dlg', `<form class="esp"><h3>${n !== null && !avant ? `Donner un nom au bureau ${n + 1}` : nouveau ? 'Nouvel espace' : `Espace « ${esc(avant!.nom)} »`}</h3>
<label class="es-n"><span>Nom</span><input name="nom" maxlength="24" value="${esc(e.nom)}" required autocomplete="off" spellcheck="false" placeholder="Travail, Études, Perso…"></label>
${nouveau ? `<div class="es-m">${MODELES.filter(([m]) => !pris.includes(m.toLowerCase())).map(([m, c]) => `<button type="button" data-mo="${m}" data-c="${c}">${m}</button>`).join('')}</div>` : ''}
<div class="es-l"><span>Couleur</span><div class="acc"></div></div>
<div class="es-l"><span>Fond d’écran</span><div class="es-w"><button type="button" data-wa="" title="Le même que partout">Commun</button>${WALLS.map((w, i) => `<button type="button" data-wa="${i}" title="${w.n}" aria-label="${w.n}" style="background-image:${wallURL(i).replace(/"/g, "'")}"></button>`).join('')}${aFond() ? `<button type="button" data-wa="-1" title="Ma photo" aria-label="Ma photo" style="background-image:${fondCSS(-1).replace(/"/g, "'")}"></button>` : ''}</div></div>
<label class="es-c"><input type="checkbox" name="silence" ${e.silence ? 'checked' : ''}><span>Ne pas déranger<small>Tant que cet espace est affiché</small></span></label>
<label class="es-c"><input type="checkbox" name="barre" ${e.barre ? 'checked' : ''}><span>Barre des tâches à part<small>Ses propres applis épinglées, au départ celles d’aujourd’hui</small></span></label>
<details ${e.muets.length ? 'open' : ''}><summary>Applis muettes ici${e.muets.length ? ` (${e.muets.length})` : ''}</summary><div class="es-a">${emetteurs().map(a => `<label><input type="checkbox" name="muet" value="${esc(a)}" ${e.muets.includes(a) ? 'checked' : ''}>${esc(a)}</label>`).join('')}</div></details>
${app ? `<label class="es-n"><span>VPN</span><select name="vpn"><option value="">Aucun</option>${vpns.map(v => `<option value="${esc(v.id)}" ${v.id === e.vpn ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label><small class="mut">${vpns.length ? 'Connecté quand l’espace s’affiche, coupé quand on le quitte. Il vaut pour tout l’ordinateur pendant ce temps.' : 'Ajoutez d’abord un VPN dans Paramètres › Réseau.'}</small>` : ''}
<div class="es-b">${avant ? '<button type="button" class="ghost" data-simple>Simple bureau</button>' : ''}<span class="sp"></span><button type="button" class="ghost" data-non>Annuler</button><button class="pri">${nouveau ? 'Créer' : 'Enregistrer'}</button></div></form>`);
  const f = $<HTMLFormElement>('form', o), nom = $<HTMLInputElement>('[name=nom]', o), fermer = () => o.remove();
  const choix = () => {
    $$('[data-wa]', o).forEach(b => { const s = b.dataset.wa === (e.wall === null ? '' : String(e.wall)); b.classList.toggle('on', s); b.setAttribute('aria-pressed', String(s)); });
  };
  const couleurs = () => { $('.acc', o).innerHTML = pastilles(COULEURS, e.couleur, c => `data-co="${c}"`); };
  choix(); couleurs();
  poser(o, document.body, fermer);
  donnerClavier(() => { nom.focus(); nom.select(); });
  o.onclick = ev => {
    const d = (ev.target as Element).closest<HTMLElement>('button')?.dataset; if (!d) return;
    if ('non' in d) fermer();
    else if (d.co) { e.couleur = d.co; couleurs(); $(`[data-co="${d.co}"]`, o).focus(); }
    else if ('autrec' in d) void choisirCouleur(document.body, e.couleur, COULEURS).then(c => { if (c) { e.couleur = c; couleurs(); } $('[data-autrec]', o).focus(); });
    else if (d.wa !== undefined) { e.wall = d.wa === '' ? null : +d.wa; choix(); }
    else if (d.mo) { nom.value = d.mo; e.couleur = d.c!; couleurs(); nom.focus(); }
    else if ('simple' in d) { fermer(); changer(n!, null, `Espace « ${avant!.nom} » redevenu un simple bureau`); }
  };
  f.onsubmit = ev => {
    ev.preventDefault();
    e.nom = nom.value.trim().replace(/\s+/g, ' '); if (!e.nom) { nom.focus(); return; }
    const v = (k: string) => (f.elements.namedItem(k) as HTMLInputElement | null);
    e.silence = v('silence')!.checked; e.barre = v('barre')!.checked ? e.barre ?? pins() : null;
    e.muets = $$<HTMLInputElement>('[name=muet]:checked', o).map(i => i.value); if (v('vpn')) e.vpn = v('vpn')!.value;
    fermer();
    if (n !== null) { changer(n, e, avant ? `Espace « ${e.nom} » modifié` : `Bureau ${n + 1} nommé « ${e.nom} »`); return; }
    creer(e);
  };
}
function changer(n: number, x: Espace | null, texte: string): void {
  const avant = espaceDe(n), id = avant?.id ?? x?.id;
  poserEspace(n, x); suite();
  // Le bureau a pu changer de place entre-temps : on le retrouve par son identifiant.
  noter('espace', texte, () => { const i = espaces().findIndex(e => e?.id === id); poserEspace(i >= 0 ? i : n, avant); suite(); });
}
const suite = (): void => { montre = signe(); appliquer(); };
/** Crée l'espace sur un bureau vide sans nom s'il y en a un, sinon sur un nouveau, et l'affiche. */
export function creer(e: Espace): void {
  const n = deskCount();
  let i = Array.from({ length: n }, (_, k) => k).find(k => k !== 0 && !espaceDe(k) && !Object.values(W).some(w => (w.desk ?? 0) === k) && !EXT.some(w => w.desk === k)) ?? -1;
  if (i < 0) { if (n >= MAX) { toast('Trop d’espaces', `${MAX} au plus : supprimez-en un d’abord.`, 'error'); return; } i = addDesk(); }
  poserEspace(i, e);
  if (curDesk() === i) suite(); else switchDesk(i);
  noter('espace', `Espace « ${e.nom} » créé`, () => { const k = espaces().findIndex(x => x?.id === e.id); if (k > 0) removeDesk(k); });
  toast(`Espace « ${e.nom} » prêt`, 'Ses fenêtres, ses fichiers récents et ses réglages lui sont propres.', null);
}
/** Supprime un bureau ou un espace ; ses fenêtres passent sur le voisin. */
export function supprimer(n: number, apres: () => void = () => {}): void {
  if (deskCount() <= 1) return;
  const e = espaceDe(n), wins = Object.values(W).filter(w => (w.desk ?? 0) === n).map(w => w.id), exts = EXT.filter(w => w.desk === n).map(w => w.id), ici = curDesk();
  const faire = () => {
    removeDesk(n); apres();
    if (e || wins.length || exts.length) noter('espace', e ? `Espace « ${e.nom} » supprimé` : `Bureau ${n + 1} fermé`, () => {
      const k = Math.min(n, deskCount()); insererBureau(k, e); insertDesk(k);
      wins.forEach(id => { if (W[id]) moveToDesk(W[id], k); }); exts.forEach(id => { if (EXT.some(w => w.id === id)) extToDesk({ id }, k); });
      if (ici === n) switchDesk(k);
    });
  };
  if (!e) { faire(); return; }
  ask(document.body, `Supprimer l’espace « ${e.nom} » ? ${wins.length + exts.length ? 'Ses fenêtres passent sur le bureau voisin. ' : ''}Ses réglages sont oubliés.`, null, faire);
}

export function initEspaces(): void {
  ensureDesks(espaces().length); switchDesk(Math.min(bureauGarde(), deskCount() - 1)); setIci(curDesk());
  montre = signe(); silence(); bouton();
  on('desk:removed', n => { retirerBureau(n); });
  on('desk', changement);
  on('espaces', bouton);
  // Le coffre des mots de passe s'ouvre avec la session : pas de VPN avant.
  on('session', suivreVpn);
  $('#espb').onclick = () => { const p = pres($('#espb').getBoundingClientRect()); menu(p.x, p.y, menuEspaces(), p.dessus); };
  $('#espb').oncontextmenu = e => { e.preventDefault(); e.stopPropagation(); if (espaceDe(curDesk())) void editer(curDesk()); };
}
export { leBureau, nomBureau };
