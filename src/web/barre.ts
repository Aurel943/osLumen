/**
 * Interface d'une fenêtre du Navigateur (appli de bureau) : onglets, barre d'adresse, barre des favoris,
 * recherche dans la page et pages de Lumen (Nouvel onglet, Historique, Favoris, Téléchargements).
 * Les pages web sont des vues à part, sans accès à Lumen OS.
 */
import './barre.css';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { adresse, completer, frequents, jour, lisible, moteur, site } from './moteurs';

interface Onglet { id: number; titre: string; url: string; interne: string | null; chargement: boolean; zoom: number }
interface Lien { url: string; titre: string }
interface Visite extends Lien { t: number }
interface Fichier { nom: string; url: string; t: number; ok: boolean; fichier: string | null; dossier: string | null }
interface Donnees { favoris: Lien[]; historique: Visite[]; telechargements: Fichier[]; barre_favoris: boolean }
interface Dl { etat: 'en_cours' | 'fini' | 'echec'; nom: string; url: string; fichier: string | null; dossier: string | null }

const R = (window as unknown as { __LUMEN_WEB?: { moteur?: string; accent?: string; theme?: string } }).__LUMEN_WEB ?? {};
const M = moteur(R.moteur);
const root = document.documentElement;
if (R.accent && /^#[0-9a-f]{3,8}$/i.test(R.accent)) root.style.setProperty('--acc', R.accent);
if (R.theme === 'light' || R.theme === 'dark') root.dataset.theme = R.theme;
const MAC = /Mac/.test(navigator.platform);

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string): string => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const moi = getCurrentWebview().label;

let onglets: Onglet[] = [], actif = 0;
let D: Donnees = { favoris: [], historique: [], telechargements: [], barre_favoris: false };
const courant = (): Onglet | undefined => onglets.find(o => o.id === actif);
const action = (a: string, extra: Record<string, unknown> = {}) => invoke('web_action', { action: a, ...extra }).catch(() => {});
const aller = (u: string) => invoke('web_go', { url: u }).catch(() => {});

// ---------- Icônes ----------

const SVG = {
  globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.3 3.6 5.1 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.1-3.6-8.5s1.2-6.2 3.6-8.5z"/></svg>',
  cadenas: '<svg viewBox="0 0 24 24"><rect x="6" y="10.5" width="12" height="9" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>',
  ouvert: '<svg viewBox="0 0 24 24"><rect x="6" y="10.5" width="12" height="9" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 6.8-1.2"/></svg>',
  loupe: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.3-4.3"/></svg>',
  accueil: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  historique: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.3-5.7M4 4v4.5h4.5"/><path d="M12 8v4.5l3 1.8"/></svg>',
  favoris: '<svg viewBox="0 0 24 24"><path d="M7 4h10v16l-5-3.5L7 20z"/></svg>',
  telechargements: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg>'
};
/** Icône d'un site : son favicon, ou un globe s'il n'en a pas. */
function favicon(u: string): string {
  const s = site(u);
  if (!s) return `<span class="fav">${SVG.globe}</span>`;
  const o = new URL(u).origin;
  return `<span class="fav"><img src="${esc(o)}/favicon.ico" alt="" loading="lazy" referrerpolicy="no-referrer" data-err>${SVG.globe}</span>`;
}
document.addEventListener('error', e => {
  const i = e.target as HTMLElement;
  if (i instanceof HTMLImageElement && 'err' in i.dataset) i.remove();
}, true);
document.addEventListener('load', e => {
  const i = e.target as HTMLElement;
  if (i instanceof HTMLImageElement && 'err' in i.dataset) i.parentElement?.classList.add('ok');
}, true);

// ---------- Onglets ----------

const liste = $('liste');
function rendreOnglets(): void {
  liste.innerHTML = onglets.map(o => {
    const ico = o.chargement ? '<span class="fav"><i class="roue"></i></span>' : o.interne ? `<span class="fav">${SVG[o.interne as keyof typeof SVG] ?? SVG.globe}</span>` : favicon(o.url);
    const t = o.titre || (o.url ? lisible(o.url) : 'Nouvel onglet');
    return `<div class="onglet${o.id === actif ? ' actif' : ''}" role="tab" aria-selected="${o.id === actif}" draggable="true" data-id="${o.id}" title="${esc(t)}">${ico}<span class="t">${esc(t)}</span><button type="button" class="petit ferme" data-ferme="${o.id}" aria-label="Fermer l’onglet">${SVG.x}</button></div>`;
  }).join('');
  liste.classList.toggle('serre', onglets.length > 8);
}
liste.onclick = e => {
  const t = e.target as Element;
  const f = t.closest<HTMLElement>('[data-ferme]');
  if (f) { action('fermer', { id: +f.dataset.ferme! }); return; }
  const o = t.closest<HTMLElement>('[data-id]');
  if (o && +o.dataset.id! !== actif) action('activer', { id: +o.dataset.id! });
};
liste.onauxclick = e => {
  const o = (e.target as Element).closest<HTMLElement>('[data-id]');
  if (o && e.button === 1) { e.preventDefault(); action('fermer', { id: +o.dataset.id! }); }
};
liste.oncontextmenu = e => {
  const o = (e.target as Element).closest<HTMLElement>('[data-id]'); if (!o) return;
  e.preventDefault();
  invoke('web_menu_onglet', { id: +o.dataset.id!, x: e.clientX, y: e.clientY }).catch(() => {});
};
// Glisser un onglet pour le déplacer.
let tire = 0;
liste.ondragstart = e => { tire = +((e.target as Element).closest<HTMLElement>('[data-id]')?.dataset.id ?? 0); e.dataTransfer?.setData('text/plain', String(tire)); };
liste.ondragover = e => { if (tire) e.preventDefault(); };
liste.ondrop = e => {
  e.preventDefault();
  const sur = (e.target as Element).closest<HTMLElement>('[data-id]');
  let avant = '';
  if (sur) {
    const r = sur.getBoundingClientRect(), id = +sur.dataset.id!;
    if (e.clientX < r.left + r.width / 2) avant = String(id);
    else avant = String(onglets[onglets.findIndex(o => o.id === id) + 1]?.id ?? '');
  }
  if (tire && avant !== String(tire)) action('deplacer', { id: tire, url: avant });
  tire = 0;
};
liste.ondragend = () => { tire = 0; };
$('plus').onclick = () => action('nouveau');
$('onglets').ondblclick = e => { if (e.target === $('onglets') || e.target === liste) action('nouveau'); };

// ---------- Barre d'adresse ----------

const form = $<HTMLFormElement>('barre');
const adr = $<HTMLInputElement>('adr');
const etoile = $('etoile');
let selection = false;

function rendreBarre(): void {
  const o = courant();
  const web = !!o && !o.interne;
  const url = web ? o!.url : '';
  if (document.activeElement !== adr) adr.value = url && !/^about:/.test(url) ? lisible(url) : '';
  adr.placeholder = `Rechercher avec ${M.n} ou saisir une adresse`;
  $('ico').innerHTML = !web || !url ? SVG.loupe : url.startsWith('https://') ? SVG.cadenas : SVG.ouvert;
  $('ico').title = !web || !url ? '' : url.startsWith('https://') ? 'Connexion sécurisée' : 'Connexion non sécurisée';
  $('ico').className = web && url && !url.startsWith('https://') ? 'risque' : '';
  form.classList.toggle('charge', !!o?.chargement);
  form.classList.toggle('web', web);
  const fav = web && D.favoris.some(f => f.url === url);
  etoile.classList.toggle('on', fav);
  etoile.hidden = !web || !site(url);
  etoile.title = fav ? 'Retirer des favoris' : 'Ajouter aux favoris';
  const z = $('zoom');
  z.hidden = !web || Math.abs((o?.zoom ?? 1) - 1) < 0.01;
  z.textContent = `${Math.round((o?.zoom ?? 1) * 100)} %`;
}

form.onsubmit = e => {
  e.preventDefault();
  const t = adr.value.trim(); if (!t) return;
  adr.blur();
  aller(adresse(t, R.moteur));
};
form.onclick = e => {
  const b = (e.target as Element).closest<HTMLElement>('[data-a]'); if (!b) return;
  const a = b.dataset.a!;
  action(a === 'reload' && form.classList.contains('charge') ? 'stop' : a);
};
etoile.onclick = e => {
  e.preventDefault(); e.stopPropagation();
  const o = courant(); if (o && !o.interne) invoke('web_favori', { url: o.url, titre: o.titre }).catch(() => {});
};
$('zoom').onclick = e => { e.preventDefault(); action('zoom0'); };
$('menu').onclick = () => {
  const r = $('menu').getBoundingClientRect();
  invoke('web_menu', { x: Math.max(4, r.right - 280), y: r.bottom + 2 }).catch(() => {});
};
adr.onfocus = () => {
  const o = courant();
  adr.value = o && !o.interne && o.url && !/^about:/.test(o.url) ? o.url : '';
  adr.select(); selection = true;
};
adr.onmouseup = e => { if (selection) { e.preventDefault(); selection = false; } };
adr.onblur = () => rendreBarre();
adr.onkeydown = e => { if (e.key === 'Escape') { adr.blur(); } };
// Complétion avec l'historique et les favoris (sauf quand on efface).
adr.addEventListener('input', e => {
  if ((e as InputEvent).inputType?.startsWith('delete')) return;
  const s = adr.value, pos = adr.selectionStart ?? s.length;
  if (pos !== s.length) return;
  const c = completer(s, [...D.favoris.map(f => f.url), ...D.historique.map(v => v.url)]);
  if (c) { adr.value = s + c.slice(s.length); adr.setSelectionRange(s.length, c.length); }
});

// ---------- Barre des favoris ----------

function rendreFavoris(): void {
  const fb = $('favbar');
  fb.hidden = !D.barre_favoris;
  fb.innerHTML = D.favoris.length
    ? D.favoris.map(f => `<a href="${esc(f.url)}" data-lien title="${esc(f.titre)}\n${esc(lisible(f.url))}">${favicon(f.url)}<span>${esc(f.titre || lisible(f.url))}</span></a>`).join('')
    : '<span class="vide">Ajoutez des favoris avec l’étoile de la barre d’adresse.</span>';
}
/** Liens des pages de Lumen : ouverts dans l'onglet actuel, ou dans un nouvel onglet (Ctrl/Cmd ou clic du milieu). */
function ouvrirLien(e: MouseEvent): void {
  const a = (e.target as Element).closest<HTMLAnchorElement>('a[data-lien]'); if (!a) return;
  e.preventDefault();
  if (e.button === 1 || e.ctrlKey || e.metaKey) action('ouvrir', { url: a.href }); else aller(a.href);
}
document.addEventListener('click', ouvrirLien);
document.addEventListener('auxclick', e => { if (e.button === 1) ouvrirLien(e); });

// ---------- Rechercher dans la page ----------

const trouver = $('trouver'), tq = $<HTMLInputElement>('tq');
const chercher = (arriere = false) => invoke('web_chercher', { texte: tq.value, arriere }).catch(() => {});
function ouvrirRecherche(): void { trouver.hidden = false; hauteur(); tq.focus(); tq.select(); }
function fermerRecherche(): void { trouver.hidden = true; tq.value = ''; chercher(); hauteur(); }
let tdel = 0;
tq.oninput = () => { clearTimeout(tdel); tdel = window.setTimeout(() => { invoke('web_chercher', { texte: '', arriere: false }).finally(() => chercher()); }, 150); };
tq.onkeydown = e => {
  if (e.key === 'Enter') { e.preventDefault(); chercher(e.shiftKey); }
  if (e.key === 'Escape') fermerRecherche();
};
$('tPrec').onclick = () => chercher(true);
$('tSuiv').onclick = () => chercher(false);
$('tX').onclick = fermerRecherche;

// ---------- Téléchargement en cours (dans la barre) ----------

const dl = $('dl'), dlNom = $('dlNom'), dlBtns = $('dlBtns');
let dernier: Dl | null = null;
listen<Dl>('web:dl', e => {
  const d = dernier = e.payload;
  dl.hidden = false; dl.className = d.etat;
  const nom = esc(d.nom || 'Fichier');
  dlNom.innerHTML = `${nom} <small>· ${d.etat === 'en_cours' ? 'téléchargement…' : d.etat === 'fini' ? 'terminé' : 'échec'}</small>`;
  dl.title = d.etat === 'echec' ? 'Le téléchargement a échoué. Sur Mac, vérifiez que Lumen OS peut écrire dans Téléchargements (Réglages Système → Confidentialité et sécurité → Fichiers et dossiers), ou téléchargez avec le navigateur de l’ordinateur.' : d.nom;
  dlBtns.innerHTML = d.etat === 'fini' ? (d.fichier ? '<button type="button" data-dl="ouvrir">Ouvrir</button>' : '') + (d.dossier ? '<button type="button" data-dl="afficher">Afficher</button>' : '')
    : d.etat === 'echec' ? '<button type="button" data-dl="externe">Autre navigateur</button>' : '';
}, { target: moi });
dlBtns.onclick = e => {
  const a = (e.target as Element).closest<HTMLElement>('[data-dl]')?.dataset.dl, d = dernier; if (!a || !d) return;
  e.stopPropagation();
  if (a === 'ouvrir' && d.fichier) invoke('open_path', { path: d.fichier }).catch(() => {});
  if (a === 'afficher' && d.dossier) invoke('open_path', { path: d.dossier }).catch(() => {});
  if (a === 'externe') invoke('web_externe', { url: d.url }).catch(() => {});
};
dlNom.onclick = () => action('telechargements');
$('dlX').onclick = e => { e.stopPropagation(); dl.hidden = true; };

// ---------- Pages de Lumen ----------

const interne = $('interne');
let filtre = '';

function pageAccueil(): string {
  const fav = D.favoris.slice(0, 8);
  const freq = frequents(D.historique, 8 - Math.min(fav.length, 4), fav.map(f => f.url));
  const tuiles = [...fav.slice(0, 8 - freq.length), ...freq];
  const h = new Date().getHours();
  const salut = h < 6 ? 'Bonne nuit' : h < 18 ? 'Bonjour' : 'Bonsoir';
  return `<div class="accueil"><h1>${salut}</h1>
  <form id="cherche" class="grande"><span>${SVG.loupe}</span><input id="q" type="text" spellcheck="false" placeholder="Rechercher avec ${esc(M.n)} ou saisir une adresse" aria-label="Rechercher"></form>
  ${tuiles.length ? `<div class="tuiles">${tuiles.map(t => `<a href="${esc(t.url)}" data-lien class="tuile" title="${esc(lisible(t.url))}">${favicon(t.url)}<span>${esc(t.titre || site(t.url))}</span></a>`).join('')}</div>` : '<p class="mut">Les sites que vous visitez souvent apparaîtront ici.</p>'}
  <div class="raccourcis"><button type="button" data-a2="historique">${SVG.historique}Historique</button><button type="button" data-a2="favoris">${SVG.favoris}Favoris</button><button type="button" data-a2="telechargements">${SVG.telechargements}Téléchargements</button></div></div>`;
}

function pageHistorique(): string {
  const f = filtre.toLowerCase();
  const v = D.historique.filter(x => !f || x.titre.toLowerCase().includes(f) || x.url.toLowerCase().includes(f)).slice(0, 500);
  let j = '', html = '';
  for (const x of v) {
    const k = jour(x.t);
    if (k !== j) { html += `<h3>${esc(k)}</h3>`; j = k; }
    const heure = new Date(x.t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    html += `<div class="ligne"><span class="heure">${heure}</span><a href="${esc(x.url)}" data-lien>${favicon(x.url)}<b>${esc(x.titre || lisible(x.url))}</b><small>${esc(site(x.url))}</small></a><button type="button" class="petit" data-oublier="${esc(x.url)}" title="Retirer de l’historique" aria-label="Retirer de l’historique">${SVG.x}</button></div>`;
  }
  return `<div class="page"><header><h1>Historique</h1><input id="filtre" type="search" placeholder="Rechercher dans l’historique" value="${esc(filtre)}" aria-label="Rechercher dans l’historique"><button type="button" class="danger" data-effacer="historique" ${D.historique.length ? '' : 'disabled'}>Effacer l’historique</button></header>
  ${html || `<p class="mut">${filtre ? 'Aucun résultat.' : 'Aucune page visitée pour l’instant.'}</p>`}</div>`;
}

function pageFavoris(): string {
  return `<div class="page"><header><h1>Favoris</h1><label class="case"><input type="checkbox" data-barre ${D.barre_favoris ? 'checked' : ''}> Afficher la barre des favoris</label></header>
  ${D.favoris.length ? D.favoris.map(x => `<div class="ligne"><a href="${esc(x.url)}" data-lien>${favicon(x.url)}<b>${esc(x.titre || lisible(x.url))}</b><small>${esc(lisible(x.url))}</small></a><button type="button" class="petit" data-defav="${esc(x.url)}" title="Retirer des favoris" aria-label="Retirer des favoris">${SVG.x}</button></div>`).join('')
    : `<p class="mut">Aucun favori. Cliquez sur l’étoile de la barre d’adresse (ou ${MAC ? 'Cmd' : 'Ctrl'} + D) pour garder une page.</p>`}</div>`;
}

function pageTelechargements(): string {
  return `<div class="page"><header><h1>Téléchargements</h1><button type="button" data-effacer="telechargements" ${D.telechargements.length ? '' : 'disabled'}>Effacer la liste</button></header>
  ${D.telechargements.length ? D.telechargements.map((x, i) => `<div class="ligne dlf${x.ok ? '' : ' rate'}"><span class="fav">${SVG.telechargements}</span><span class="nom"><b>${esc(x.nom || 'Fichier')}</b><small>${x.ok ? esc(new Date(x.t).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })) + ' · ' + esc(site(x.url)) : 'Échec'}</small></span>
  <span class="actions">${x.ok && x.fichier ? `<button type="button" data-fo="${i}">Ouvrir</button>` : ''}${x.dossier ? `<button type="button" data-fd="${i}">Afficher</button>` : ''}${x.ok ? '' : `<button type="button" data-fx="${i}">Autre navigateur</button>`}</span></div>`).join('')
    : '<p class="mut">Les fichiers téléchargés apparaîtront ici. Ils sont enregistrés dans le dossier Téléchargements.</p>'}</div>`;
}

function rendreInterne(force = false): void {
  const o = courant();
  const p = o?.interne ?? null;
  interne.hidden = !p;
  document.body.classList.toggle('plein', !!p);
  if (!p) { interne.dataset.page = ''; return; }
  const garde = interne.dataset.page === p && !force;
  if (garde && p === 'historique' && document.activeElement?.id === 'filtre') { majHistorique(); return; }
  if (p === 'accueil' && interne.dataset.page === p && (garde || ($<HTMLInputElement>('q')?.value ?? ''))) return;
  const y = interne.scrollTop, meme = interne.dataset.page === p;
  interne.dataset.page = p;
  interne.innerHTML = p === 'historique' ? pageHistorique() : p === 'favoris' ? pageFavoris() : p === 'telechargements' ? pageTelechargements() : pageAccueil();
  if (meme) interne.scrollTop = y;
  if (p === 'accueil' && !meme) setTimeout(() => $('q')?.focus(), 0);
}
function majHistorique(): void {
  const f = $<HTMLInputElement>('filtre'), pos = f.selectionStart;
  interne.innerHTML = pageHistorique();
  const n = $<HTMLInputElement>('filtre'); n.focus(); n.setSelectionRange(pos, pos);
}
interne.addEventListener('submit', e => {
  e.preventDefault();
  const q = $<HTMLInputElement>('q'); if (q?.value.trim()) aller(adresse(q.value, R.moteur));
});
interne.addEventListener('input', e => { if ((e.target as HTMLElement).id === 'filtre') { filtre = (e.target as HTMLInputElement).value; majHistorique(); } });
interne.addEventListener('change', e => { if ('barre' in (e.target as HTMLElement).dataset) action('barre_favoris'); });
interne.addEventListener('click', e => {
  const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return;
  const d = b.dataset;
  if (d.a2) action(d.a2);
  else if (d.oublier) invoke('web_oublier', { url: d.oublier }).catch(() => {});
  else if (d.defav) invoke('web_favori', { url: d.defav, titre: '' }).catch(() => {});
  else if (d.effacer) {
    if (d.effacer === 'historique' && !confirm('Effacer tout l’historique de navigation ?')) return;
    action(d.effacer === 'historique' ? 'effacer_historique' : 'effacer_telechargements');
  } else if (d.fo !== undefined) { const x = D.telechargements[+d.fo]; if (x?.fichier) invoke('open_path', { path: x.fichier }).catch(() => alert('Ce fichier a été déplacé ou supprimé.')); }
  else if (d.fd !== undefined) { const x = D.telechargements[+d.fd]; if (x?.dossier) invoke('open_path', { path: x.dossier }).catch(() => {}); }
  else if (d.fx !== undefined) { const x = D.telechargements[+d.fx]; if (x) invoke('web_externe', { url: x.url }).catch(() => {}); }
});

// ---------- Hauteur, raccourcis, état ----------

let hauteurEnvoyee = 0;
function hauteur(): void {
  const h = Math.ceil($('haut').getBoundingClientRect().height);
  if (h && h !== hauteurEnvoyee) { hauteurEnvoyee = h; invoke('web_hauteur', { haut: h }).catch(() => {}); }
}

document.addEventListener('keydown', e => {
  const m = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  let a: string | null = null;
  if (m && !e.altKey) {
    if (k === 't') a = e.shiftKey ? 'rouvrir' : 'nouveau';
    else if (k === 'w') a = 'fermer';
    else if (k === 'l') { e.preventDefault(); adr.focus(); return; }
    else if (k === 'f') { e.preventDefault(); if (courant() && !courant()!.interne) ouvrirRecherche(); return; }
    else if (k === 'd') a = 'favori';
    else if (k === '+' || k === '=') a = 'zoom+';
    else if (k === '-') a = 'zoom-';
    else if (k === '0') a = 'zoom0';
    else if (k === 'r') a = 'reload';
    else if (k === 'tab') a = e.shiftKey ? 'precedent' : 'suivant';
    else if (k === 'n') a = 'fenetre';
    else if (k === 'y' || k === 'h') a = 'historique';
    else if (k === 'j') a = 'telechargements';
    else if (/^[1-9]$/.test(k)) { e.preventDefault(); const o = k === '9' ? onglets.at(-1) : onglets[+k - 1]; if (o) action('activer', { id: o.id }); return; }
  } else if (e.altKey && k === 'arrowleft') a = 'back';
  else if (e.altKey && k === 'arrowright') a = 'forward';
  else if (k === 'f5') a = 'reload';
  if (a) { e.preventDefault(); action(a); }
});

function tout(): void {
  rendreOnglets(); rendreBarre(); rendreFavoris(); rendreInterne();
  requestAnimationFrame(hauteur);
}

listen<{ onglets: Onglet[]; actif: number }>('web:onglets', e => {
  const change = e.payload.actif !== actif;
  onglets = e.payload.onglets; actif = e.payload.actif;
  if (change && !trouver.hidden) fermerRecherche();
  tout();
}, { target: moi });
listen<Donnees>('web:donnees', e => {
  D = e.payload;
  rendreBarre(); rendreFavoris(); rendreInterne(true);
  requestAnimationFrame(hauteur);
}, { target: moi });
listen('web:focus-adresse', () => { if (courant()?.interne === 'accueil') $('q')?.focus(); else adr.focus(); }, { target: moi });
listen('web:chercher', ouvrirRecherche, { target: moi });

invoke<{ fenetre: { onglets: Onglet[]; actif: number }; donnees: Donnees }>('web_etat').then(r => {
  onglets = r.fenetre.onglets; actif = r.fenetre.actif; D = r.donnees;
  tout();
}).catch(() => {});
addEventListener('resize', () => requestAnimationFrame(hauteur));
