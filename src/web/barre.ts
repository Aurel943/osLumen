/**
 * Interface d'une fenêtre du Navigateur (appli de bureau) : onglets, barre d'adresse, barre des favoris,
 * recherche dans la page et pages de Lumen (Nouvel onglet, Historique, Favoris, Téléchargements).
 * Les pages web sont des vues à part, sans accès à Lumen OS.
 */
import './barre.css';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { adresse, afficherUrl, completer, frequents, jour, lisible, moteur, MOTEURS, site } from './moteurs';
import { classer, type Sugg } from './suggestions';
import { plier } from '../fs/texte';

interface Onglet { id: number; titre: string; url: string; interne: string | null; chargement: boolean; zoom: number; epingle: boolean; son: boolean; muet: boolean; cle: number | null; bloque: string }
interface Lien { url: string; titre: string }
interface Visite extends Lien { t: number }
interface Fichier { nom: string; url: string; t: number; ok: boolean; fichier: string | null; dossier: string | null }
interface Reglages { bloqueur: boolean; exceptions: string[]; suggestions: boolean; moteur: string | null; dev?: boolean; dangers?: boolean }
interface Donnees { favoris: Lien[]; historique: Visite[]; telechargements: Fichier[]; barre_favoris: boolean; reglages: Reglages; session: Lien[] }
interface Dl { etat: 'en_cours' | 'fini' | 'echec'; nom: string; url: string; fichier: string | null; dossier: string | null }

const R = (window as unknown as { __LUMEN_WEB?: { moteur?: string; accent?: string; theme?: string; prive?: boolean; bloqueur?: boolean; zoom?: number } }).__LUMEN_WEB ?? {};
document.documentElement.style.setProperty('--z', String(R.zoom ?? 1));
const root = document.documentElement;
if (R.accent && /^#[0-9a-f]{3,8}$/i.test(R.accent)) root.style.setProperty('--acc', R.accent);
if (R.theme === 'light' || R.theme === 'dark') root.dataset.theme = R.theme;
// Navigation privée : barre sombre et violette, quel que soit le thème.
if (R.prive) { root.dataset.theme = 'dark'; root.classList.add('prive'); }
const MAC = /Mac/.test(navigator.platform);

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string): string => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const moi = getCurrentWebview().label;

let onglets: Onglet[] = [], actif = 0;
/** Mode appareil : largeur et hauteur de l'écran simulé. */
let appareil: [number, number] | null = null;
let D: Donnees = { favoris: [], historique: [], telechargements: [], barre_favoris: false, reglages: { bloqueur: true, exceptions: [], suggestions: true, moteur: null }, session: [] };
/** Moteur de recherche : celui des réglages du Navigateur, sinon celui de Lumen OS. */
const idMoteur = (): string => D.reglages?.moteur || R.moteur || 'google';
const mot = () => moteur(idMoteur());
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
  x: '<svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg>',
  son: '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
  muet: '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>',
  onglet: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M3.5 9.5h17"/></svg>',
  etoile: '<svg viewBox="0 0 24 24"><path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z"/></svg>',
  reglages: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4 18 18M6 18l1.6-1.6M16.4 7.6 18 6"/></svg>',
  restaurer: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.3-5.7M4 4v4.5h4.5"/></svg>',
  masque: '<svg viewBox="0 0 24 24"><path d="M3.5 10c0-2 1.6-3.5 3.6-3.5 1.6 0 2.9.8 4.9.8s3.3-.8 4.9-.8c2 0 3.6 1.5 3.6 3.5 0 4.2-2.5 7.5-5.2 7.5-1.6 0-2.3-1.8-3.3-1.8s-1.7 1.8-3.3 1.8C6 17.5 3.5 14.2 3.5 10z"/><circle cx="8.5" cy="11" r="1.4"/><circle cx="15.5" cy="11" r="1.4"/></svg>'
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
    const son = o.son || o.muet ? `<button type="button" class="petit son${o.muet ? ' muet' : ''}" data-son="${o.id}" title="${o.muet ? 'Rétablir le son' : 'Couper le son'}" aria-label="${o.muet ? 'Rétablir le son' : 'Couper le son'}">${o.muet ? SVG.muet : SVG.son}</button>` : '';
    return `<div class="onglet${o.id === actif ? ' actif' : ''}${o.epingle ? ' epingle' : ''}" role="tab" aria-selected="${o.id === actif}" draggable="true" data-id="${o.id}" title="${esc(t)}">${ico}<span class="t">${esc(t)}</span>${son}<button type="button" class="petit ferme" data-ferme="${o.id}" aria-label="Fermer l’onglet">${SVG.x}</button></div>`;
  }).join('');
  liste.classList.toggle('serre', onglets.filter(o => !o.epingle).length > 8);
}
liste.onclick = e => {
  const t = e.target as Element;
  const f = t.closest<HTMLElement>('[data-ferme]');
  if (f) { action('fermer', { id: +f.dataset.ferme! }); return; }
  const so = t.closest<HTMLElement>('[data-son]');
  if (so) { action('muet', { id: +so.dataset.son! }); return; }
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
  adr.placeholder = `Rechercher avec ${mot().n} ou saisir une adresse`;
  $('ico').innerHTML = !web || !url ? SVG.loupe : url.startsWith('https://') ? SVG.cadenas : SVG.ouvert;
  $('ico').title = !web || !url ? '' : url.startsWith('https://') ? 'Connexion sécurisée' : 'Connexion non sécurisée';
  $('ico').className = web && url && !url.startsWith('https://') ? 'risque' : '';
  form.classList.toggle('charge', !!o?.chargement);
  form.classList.toggle('web', web);
  const fav = web && D.favoris.some(f => f.url === url);
  etoile.classList.toggle('on', fav);
  etoile.hidden = !web || !site(url);
  etoile.title = fav ? 'Retirer des favoris' : 'Ajouter aux favoris';
  $('lire').hidden = !web || !site(url);
  const bq = $('bouclier'), s = site(url);
  bq.hidden = !web || !s || !R.bloqueur;
  const protege = D.reglages.bloqueur && !D.reglages.exceptions.includes(s);
  bq.classList.toggle('off', !protege);
  bq.title = protege ? `Publicités et traqueurs bloqués sur ${s}` : D.reglages.bloqueur ? `Bloqueur désactivé sur ${s}` : 'Bloqueur désactivé';
  const cle = $('cle'), n = web ? o!.cle : null;
  cle.hidden = n === null;
  cle.classList.toggle('on', !!n);
  cle.title = n ? `${n} compte${n > 1 ? 's' : ''} enregistré${n > 1 ? 's' : ''} pour ${s}` : 'Mots de passe';
  $('dev').hidden = !D.reglages.dev;
  const z = $('zoom');
  z.hidden = !web || Math.abs((o?.zoom ?? 1) - 1) < 0.01;
  z.textContent = `${Math.round((o?.zoom ?? 1) * 100)} %`;
}

form.onsubmit = e => {
  e.preventDefault();
  const t = adr.value.trim(); if (!t) return;
  const c = ouverte && choix >= 0 ? sugg[choix] : null;
  fermerListe(); adr.blur();
  if (c) executer(c); else aller(adresse(t, idMoteur()));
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
$('lire').onclick = e => { e.preventDefault(); e.stopPropagation(); action('lecture'); };
$('bouclier').onclick = e => {
  e.preventDefault(); e.stopPropagation();
  const r = $('bouclier').getBoundingClientRect();
  invoke('web_menu_bouclier', { x: r.left, y: r.bottom + 4 }).catch(() => {});
};
$('cle').onclick = e => {
  e.preventDefault(); e.stopPropagation();
  const r = $('cle').getBoundingClientRect();
  invoke('web_menu_mdp', { x: r.left, y: r.bottom + 4 }).catch(() => {});
};
$('dev').onclick = () => {
  const r = $('dev').getBoundingClientRect();
  invoke('web_menu_dev', { x: Math.max(4, r.right - 300), y: r.bottom + 2 }).catch(() => {});
};
$('menu').onclick = () => {
  const r = $('menu').getBoundingClientRect();
  invoke('web_menu', { x: Math.max(4, r.right - 280), y: r.bottom + 2 }).catch(() => {});
};
let garderSaisie = false;
adr.onfocus = () => {
  if (garderSaisie) { garderSaisie = false; return; }
  const o = courant();
  adr.value = o && !o.interne && o.url && !/^about:/.test(o.url) ? afficherUrl(o.url) : '';
  adr.select(); selection = true;
};
adr.onmouseup = e => { if (selection) { e.preventDefault(); selection = false; } };
adr.onblur = () => { fermerListe(); rendreBarre(); };
adr.onkeydown = e => {
  if (e.key === 'Escape') { if (ouverte) { e.preventDefault(); fermerListe(); } else adr.blur(); }
  else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && ouverte) {
    e.preventDefault();
    const n = sugg.length; if (!n) return;
    if (e.key === 'ArrowDown') choix = choix >= n - 1 ? -1 : choix + 1;
    else choix = choix <= -1 ? n - 1 : choix - 1;
    // Comme les navigateurs habituels : la suggestion choisie s'affiche dans la barre.
    const c = sugg[choix];
    adr.value = !c ? tape : c.type === 'chercher' ? c.texte : c.url ? lisible(c.url) : c.texte;
    rendreListe();
  }
};
// Complétion avec l'historique et les favoris (sauf quand on efface), puis liste de suggestions.
adr.addEventListener('input', e => {
  const efface = (e as InputEvent).inputType?.startsWith('delete');
  const s = adr.value, pos = adr.selectionStart ?? s.length;
  tape = s;
  if (!efface && pos === s.length) {
    const c = completer(s, [...D.favoris.map(f => f.url), ...D.historique.map(v => v.url)]);
    if (c) { adr.value = s + c.slice(s.length); adr.setSelectionRange(s.length, c.length); }
  }
  suggerer();
});

// ---------- Liste de suggestions de la barre d'adresse ----------

const boite = $('sugg');
let sugg: Sugg[] = [], distantes: string[] = [], choix = -1, ouverte = false, tape = '', demande = 0, tsug = 0;

function ouvrirListe(): void {
  if (ouverte) return;
  ouverte = true; boite.hidden = false; adr.setAttribute('aria-expanded', 'true');
  document.body.classList.add('liste');
  invoke('web_liste', { ouverte: true }).catch(() => {});
}
function fermerListe(): void {
  if (!ouverte) return;
  ouverte = false; boite.hidden = true; choix = -1; adr.setAttribute('aria-expanded', 'false');
  document.body.classList.remove('liste');
  invoke('web_liste', { ouverte: false }).catch(() => {});
}
function executer(c: Sugg): void {
  if (c.type === 'onglet' && c.id) action('activer', { id: c.id });
  else if (c.url) aller(c.url);
}
function suggerer(): void {
  const t = tape.trim();
  if (!t) { distantes = []; fermerListe(); return; }
  calculer(); ouvrirListe();
  clearTimeout(tsug);
  const n = ++demande;
  if (R.prive || !D.reglages.suggestions) return;
  tsug = window.setTimeout(() => {
    invoke<string[]>('web_suggestions', { texte: t }).then(l => {
      if (n !== demande || !ouverte) return;
      distantes = l; calculer();
    }).catch(() => {});
  }, 120);
}
function calculer(): void {
  const t = tape.trim();
  sugg = classer(t, {
    moteur: mot(), idMoteur: idMoteur(), distantes, actif,
    onglets: onglets.filter(o => !o.interne).map(o => ({ id: o.id, titre: o.titre, url: o.url })),
    favoris: D.favoris, historique: R.prive ? [] : D.historique
  });
  if (choix >= sugg.length) choix = -1;
  rendreListe();
}
function marquer(texte: string, q: string): string {
  const i = q ? texte.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return esc(texte);
  return esc(texte.slice(0, i)) + '<b>' + esc(texte.slice(i, i + q.length)) + '</b>' + esc(texte.slice(i + q.length));
}
function rendreListe(): void {
  const c = document.querySelector('.champ')!.getBoundingClientRect();
  boite.style.left = `${Math.max(8, c.left)}px`;
  boite.style.top = `${c.bottom + 6}px`;
  boite.style.width = `${Math.max(360, c.width)}px`;
  const q = tape.trim();
  boite.innerHTML = sugg.map((x, i) => {
    const ico = x.type === 'chercher' ? `<span class="fav">${SVG.loupe}</span>` : x.type === 'onglet' ? `<span class="fav">${SVG.onglet}</span>` : favicon(x.url ?? '');
    const sous = x.type === 'onglet' ? 'Passer à l’onglet' : x.sous ?? '';
    return `<div class="s${i === choix ? ' choisi' : ''}${x.favori ? ' fv' : ''}" role="option" aria-selected="${i === choix}" data-i="${i}">${ico}<span class="st">${marquer(x.texte, q)}</span>${sous ? `<small>${esc(sous)}</small>` : ''}${x.favori ? `<span class="mfav" title="Favori">${SVG.etoile}</span>` : ''}</div>`;
  }).join('');
}
boite.onmousedown = e => e.preventDefault();
boite.onclick = e => {
  const d = (e.target as Element).closest<HTMLElement>('[data-i]'); if (!d) return;
  const c = sugg[+d.dataset.i!]; if (!c) return;
  fermerListe(); adr.blur();
  if ((e.ctrlKey || e.metaKey) && c.url && c.type !== 'onglet') action('ouvrir', { url: c.url }); else executer(c);
};
boite.onmousemove = e => {
  const d = (e.target as Element).closest<HTMLElement>('[data-i]');
  if (d && +d.dataset.i! !== choix) { choix = +d.dataset.i!; rendreListe(); }
};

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

// ---------- Enregistrer un mot de passe ? ----------

const mdp = $('mdp');
listen<{ site: string; user: string; maj: boolean }>('web:mdp', e => {
  const { site: s, user, maj } = e.payload;
  $('mdpT').innerHTML = `${maj ? 'Mettre à jour' : 'Enregistrer'} le mot de passe de <b>${esc(user || s)}</b>${user ? ` pour ${esc(s)}` : ''} ?`;
  mdp.querySelector('.oui')!.textContent = maj ? 'Mettre à jour' : 'Enregistrer';
  mdp.hidden = false; hauteur();
}, { target: moi });
mdp.onclick = e => {
  const choix = (e.target as Element).closest<HTMLElement>('[data-mdp]')?.dataset.mdp; if (!choix) return;
  mdp.hidden = true; hauteur();
  invoke('web_mdp', { choix }).catch(x => alert(`Mot de passe non enregistré : ${x}.`));
};

// ---------- Ouvrir un lien dans son appli ? ----------

const lien = $('lien');
let lienFin = 0;
const cacherLien = () => { clearTimeout(lienFin); lien.hidden = true; hauteur(); };
listen<{ site: string; appli: string | null; protocole: string }>('web:lien', e => {
  const { site: s, appli, protocole: p } = e.payload, oui = lien.querySelector<HTMLElement>('.oui')!;
  $('lienT').innerHTML = appli ? `${s ? `<b>${esc(s)}</b>` : 'Cette page'} veut ouvrir <b>${esc(appli)}</b>.`
    : p === 'mailto' ? 'Aucune appli de courriel n’est installée. La Boutique en propose.' : `Aucune appli installée n’ouvre ce lien (« ${esc(p)} »).`;
  oui.hidden = !appli; oui.textContent = `Ouvrir ${appli ?? ''}`;
  lien.querySelector('[data-lien=non]')!.textContent = appli ? 'Non' : 'Fermer';
  lien.hidden = false; hauteur();
  clearTimeout(lienFin); if (!appli) lienFin = window.setTimeout(cacherLien, 8000);
}, { target: moi });
lien.onclick = e => {
  const c = (e.target as Element).closest<HTMLElement>('[data-lien]')?.dataset.lien; if (!c) return;
  cacherLien();
  invoke('web_lien', { oui: c === 'oui' }).catch(x => alert(`Ouverture impossible : ${x}.`));
};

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
  const recherche = `<form id="cherche" class="grande"><span>${SVG.loupe}</span><input id="q" type="text" spellcheck="false" placeholder="Rechercher avec ${esc(mot().n)} ou saisir une adresse" aria-label="Rechercher"></form>`;
  if (R.prive) {
    return `<div class="accueil prive"><span class="masque">${SVG.masque}</span><h1>Navigation privée</h1>${recherche}
    <p class="explication">Les pages visitées dans cette fenêtre ne sont pas ajoutées à l’historique, et leurs cookies et données de site sont effacés quand vous la fermez. Les fichiers téléchargés et les favoris ajoutés restent sur l’ordinateur. Votre fournisseur d’accès et les sites visités peuvent toujours voir votre activité.</p></div>`;
  }
  const fav = D.favoris.slice(0, 8);
  const freq = frequents(D.historique, 8 - Math.min(fav.length, 4), fav.map(f => f.url));
  const tuiles = [...fav.slice(0, 8 - freq.length), ...freq];
  const h = new Date().getHours();
  const salut = h < 6 ? 'Bonne nuit' : h < 18 ? 'Bonjour' : 'Bonsoir';
  const restaurer = D.session.length && onglets.length === 1
    ? `<button type="button" class="restaurer" data-a2="restaurer">${SVG.restaurer}Restaurer la session précédente (${D.session.length} onglet${D.session.length > 1 ? 's' : ''})</button>` : '';
  return `<div class="accueil"><h1>${salut}</h1>
  ${recherche}${restaurer}
  ${tuiles.length ? `<div class="tuiles">${tuiles.map(t => `<a href="${esc(t.url)}" data-lien class="tuile" title="${esc(lisible(t.url))}">${favicon(t.url)}<span>${esc(t.titre || site(t.url))}</span></a>`).join('')}</div>` : '<p class="mut">Les sites que vous visitez souvent apparaîtront ici.</p>'}
  <div class="raccourcis"><button type="button" data-a2="historique">${SVG.historique}Historique</button><button type="button" data-a2="favoris">${SVG.favoris}Favoris</button><button type="button" data-a2="telechargements">${SVG.telechargements}Téléchargements</button><button type="button" data-a2="reglages">${SVG.reglages}Réglages</button></div></div>`;
}

function pageReglages(): string {
  const g = D.reglages, lumen = moteur(R.moteur).n;
  const opts = `<option value="">Comme Lumen OS (${esc(lumen)})</option>` + Object.entries(MOTEURS).map(([id, m]) => `<option value="${id}" ${g.moteur === id ? 'selected' : ''}>${esc(m.n)}</option>`).join('');
  const exc = g.exceptions.length
    ? g.exceptions.map(x => `<div class="ligne"><span class="fav">${SVG.globe}</span><b>${esc(x)}</b><span class="vide"></span><button type="button" class="petit" data-exc="${esc(x)}" title="Bloquer de nouveau sur ce site" aria-label="Bloquer de nouveau sur ce site">${SVG.x}</button></div>`).join('')
    : '<p class="mut">Aucun. Désactivez le bloqueur sur un site avec le bouclier de la barre d’adresse.</p>';
  return `<div class="page reglages"><header><h1>Réglages du navigateur</h1></header>
  <h2>Recherche</h2>
  <label class="opt"><span>Moteur de recherche<small>Utilisé par la barre d’adresse et la page Nouvel onglet.</small></span><select data-reg="moteur">${opts}</select></label>
  <label class="opt"><span>Suggestions de recherche<small>Le texte tapé dans la barre d’adresse est envoyé au moteur pour proposer des recherches. Jamais en navigation privée.</small></span><input type="checkbox" data-reg="suggestions" ${g.suggestions ? 'checked' : ''}></label>
  <h2>Confidentialité</h2>
  <label class="opt"><span>Bloquer les publicités et les traqueurs<small>${R.bloqueur ? 'Les régies publicitaires et outils de suivi connus ne se chargent plus, ce qui rend aussi les pages plus rapides.' : 'Pas encore disponible sur Windows.'}</small></span><input type="checkbox" data-reg="bloqueur" ${g.bloqueur ? 'checked' : ''} ${R.bloqueur ? '' : 'disabled'}></label>
  <label class="opt"><span>Bloquer les sites dangereux<small>Hameçonnage, fausses boutiques, logiciels malveillants : listes publiques téléchargées chaque jour et consultées sur cet ordinateur. Aucune adresse visitée n’est envoyée.</small></span><input type="checkbox" data-reg="dangers" ${g.dangers === false ? '' : 'checked'}></label>
  <div class="boutons"><button type="button" data-a2="mots_de_passe">Gérer les mots de passe</button></div>
  <h3>Sites où le bloqueur est désactivé</h3>${exc}
  <div class="boutons"><button type="button" data-a2="prive">${SVG.masque}Nouvelle fenêtre de navigation privée</button><button type="button" class="danger" data-effacer="historique" ${D.historique.length ? '' : 'disabled'}>Effacer l’historique</button><button type="button" data-effacer="telechargements" ${D.telechargements.length ? '' : 'disabled'}>Effacer la liste des téléchargements</button></div>
  <h2>Développement</h2>
  <label class="opt"><span>Mode développeur<small>Affiche le bouton &lt;/&gt; dans la barre et capture la console de chaque page dès son chargement. Sans ce mode, les outils restent accessibles avec F12.</small></span><input type="checkbox" data-reg="dev" ${g.dev ? 'checked' : ''}></label>
  <h2>Apparence</h2>
  <label class="opt"><span>Barre des favoris</span><input type="checkbox" data-barre ${D.barre_favoris ? 'checked' : ''}></label>
  <h2>Raccourcis clavier</h2>
  <dl class="touches">${[['T', 'Nouvel onglet'], ['Maj + T', 'Rouvrir l’onglet fermé'], ['W', 'Fermer l’onglet'], ['N', 'Nouvelle fenêtre'], ['Maj + N', 'Navigation privée'], ['L', 'Barre d’adresse'], ['F', 'Rechercher dans la page'], ['D', 'Ajouter aux favoris'], ['H', 'Historique'], ['J', 'Téléchargements'], ['+ / − / 0', 'Zoom'], ['Tab', 'Onglet suivant'], ['1 … 9', 'Aller à l’onglet']].map(([k, t]) => `<dt>${MAC ? '⌘' : 'Ctrl'} + ${k}</dt><dd>${t}</dd>`).join('')}<dt>F9</dt><dd>Mode lecture</dd><dt>F12</dt><dd>Outils de développement</dd>${[['Maj + I', 'Inspecteur web avancé'], ['Maj + C', 'Sélectionner un élément'], ['Maj + J', 'Console JavaScript'], ['Maj + M', 'Mode appareil'], ['U', 'Code source']].map(([k, t]) => `<dt>${MAC ? '⌘' : 'Ctrl'} + ${k}</dt><dd>${t}</dd>`).join('')}</dl>
  <p class="mut">Les favoris, l’historique et les réglages restent sur cet ordinateur.</p></div>`;
}

/** Avertissement à la place d'un site signalé comme dangereux. */
function pageDanger(): string {
  const u = courant()?.bloque ?? '';
  return `<div class="danger-page"><svg viewBox="0 0 24 24"><path d="M12 3.6 21.4 20H2.6z"/><path d="M12 10v4.5M12 17.2v.1"/></svg><h1>Site dangereux bloqué</h1>
  <p><b>${esc(site(u) || u)}</b> est signalé comme dangereux : il peut chercher à voler vos mots de passe ou votre argent, ou à installer un programme malveillant. La page n’a pas été ouverte.</p>
  <div class="boutons"><button type="button" class="sur" data-a2="danger_retour">Revenir en lieu sûr</button><button type="button" data-a2="danger_continuer">Continuer malgré tout</button></div>
  <p class="mut">Vous pensez que c’est une erreur ? Tapez vous-même l’adresse du site officiel dans la barre d’adresse, sans passer par un lien reçu. La vérification se fait sur cet ordinateur : l’adresse n’est envoyée à personne.</p></div>`;
}

function pageHistorique(): string {
  const f = plier(filtre);
  const v = D.historique.filter(x => !f || plier(x.titre).includes(f) || plier(afficherUrl(x.url)).includes(f)).slice(0, 500);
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
  interne.innerHTML = p === 'historique' ? pageHistorique() : p === 'favoris' ? pageFavoris() : p === 'telechargements' ? pageTelechargements() : p === 'danger' ? pageDanger() : p === 'reglages' ? pageReglages() : pageAccueil();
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
  const q = $<HTMLInputElement>('q'); if (q?.value.trim()) aller(adresse(q.value, idMoteur()));
});
interne.addEventListener('input', e => {
  // Page Nouvel onglet : la saisie continue dans la barre d'adresse, qui propose les suggestions.
  const q = e.target as HTMLInputElement;
  if (q.id === 'q' && q.value) {
    garderSaisie = true; adr.value = q.value; q.value = '';
    adr.focus(); adr.setSelectionRange(adr.value.length, adr.value.length);
    tape = adr.value; suggerer();
    return;
  }
  if ((e.target as HTMLElement).id === 'filtre') { filtre = (e.target as HTMLInputElement).value; majHistorique(); } });
interne.addEventListener('change', e => {
  const el = e.target as HTMLInputElement;
  if ('barre' in el.dataset) action('barre_favoris');
  else if (el.dataset.reg) invoke('web_reglage', { cle: el.dataset.reg, valeur: el.type === 'checkbox' ? el.checked : el.value }).catch(() => {});
});
interne.addEventListener('click', e => {
  const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return;
  const d = b.dataset;
  if (d.a2) action(d.a2);
  else if (d.oublier) invoke('web_oublier', { url: d.oublier }).catch(() => {});
  else if (d.defav) invoke('web_favori', { url: d.defav, titre: '' }).catch(() => {});
  else if (d.exc) invoke('web_reglage', { cle: 'exception', valeur: d.exc }).catch(() => {});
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
  // Outils de développement : F12 (panneau), Ctrl+Maj+I (Inspecteur web), Ctrl+Maj+M (appareil), Ctrl+U (source).
  const c = e.code, macAlt = e.metaKey && e.altKey;
  if (e.key === 'F12') a = 'dev:panneau';
  else if (m && ((e.shiftKey && c === 'KeyI') || (macAlt && c === 'KeyI'))) a = 'inspecter';
  else if (m && ((e.shiftKey && (c === 'KeyM' || e.key.toLowerCase() === 'm')) || (macAlt && c === 'KeyM'))) a = 'appareil';
  else if (m && (((e.shiftKey || e.altKey) && c === 'KeyJ') || (e.altKey && c === 'KeyC'))) a = 'dev:console';
  else if (m && e.shiftKey && c === 'KeyC') a = 'dev:viser';
  else if (m && !e.shiftKey && c === 'KeyU') a = 'dev:source';
  if (a) { e.preventDefault(); action(a); return; }
  if (m && !e.altKey) {
    if (k === 't') a = e.shiftKey ? 'rouvrir' : 'nouveau';
    else if (k === 'w') a = 'fermer';
    else if (k === 'l') { e.preventDefault(); adr.focus(); return; }
    else if (k === 'f') { e.preventDefault(); if (courant() && !courant()!.interne) ouvrirRecherche(); return; }
    else if (k === 'd') a = 'favori';
    else if (k === '+' || k === '=') a = 'zoom+';
    else if (k === '-') a = 'zoom-';
    else if (k === '0' || e.code === 'Digit0') a = 'zoom0';
    else if (k === 'r') a = 'reload';
    else if (k === 'tab') a = e.shiftKey ? 'precedent' : 'suivant';
    else if (k === 'n') a = e.shiftKey ? 'prive' : 'fenetre';
    else if (k === 'p') a = 'imprimer';
    else if (k === 'y' || k === 'h') a = 'historique';
    else if (k === 'j') a = 'telechargements';
    else if (/^[1-9]$/.test(k)) { e.preventDefault(); const o = k === '9' ? onglets.at(-1) : onglets[+k - 1]; if (o) action('activer', { id: o.id }); return; }
  } else if (e.altKey && k === 'arrowleft') a = 'back';
  else if (e.altKey && k === 'arrowright') a = 'forward';
  else if (k === 'f5') a = 'reload';
  else if (k === 'f9') a = 'lecture';
  if (m && e.altKey && e.code === 'KeyR') a = 'lecture';
  if (a) { e.preventDefault(); action(a); }
});

// ---------- Mode appareil ----------

const APPAREILS: [string, number, number][] = [['Téléphone compact', 360, 640], ['Téléphone', 390, 844], ['Téléphone grand format', 430, 932], ['Tablette', 768, 1024],
  ['Tablette grand format', 1024, 1366], ['Ordinateur portable', 1280, 800], ['Écran large', 1920, 1080]];
const apTaille = $<HTMLSelectElement>('apTaille'), apL = $<HTMLInputElement>('apL'), apH = $<HTMLInputElement>('apH');
apTaille.innerHTML = APPAREILS.map(([n, l, h], i) => `<option value="${i}">${n} · ${l} × ${h}</option>`).join('') + '<option value="perso">Taille personnalisée</option>';
const regler = (l: number, h: number) => invoke('web_appareil', { largeur: l, hauteur: h }).catch(() => {});
apTaille.onchange = () => { const x = APPAREILS[+apTaille.value]; if (x) regler(x[1], x[2]); };
apL.onchange = apH.onchange = () => { if (+apL.value >= 200 && +apH.value >= 200) regler(+apL.value, +apH.value); };
$('apTourner').onclick = () => { if (appareil) regler(appareil[1], appareil[0]); };
$('apX').onclick = () => invoke('web_appareil', {}).catch(() => {});
function rendreAppareil(): void {
  const o = courant(), on = !!appareil && !!o && !o.interne;
  $('appareil').hidden = !on;
  document.body.classList.toggle('appareil', on);
  if (!on || !appareil) return;
  const [l, h] = appareil;
  const i = APPAREILS.findIndex(x => (x[1] === l && x[2] === h) || (x[1] === h && x[2] === l));
  apTaille.value = i >= 0 ? String(i) : 'perso';
  if (document.activeElement !== apL) apL.value = String(l);
  if (document.activeElement !== apH) apH.value = String(h);
  // Même calcul que le Navigateur : l'écran simulé est réduit s'il ne tient pas dans la fenêtre.
  const haut = Math.ceil($('haut').getBoundingClientRect().height);
  const z = Math.min(1, (innerWidth - 32) / l, (innerHeight - haut - 32) / h);
  $('apEchelle').textContent = z < 0.995 ? `Affiché à ${Math.round(z * 100)} %` : '';
}

function tout(): void {
  rendreOnglets(); rendreBarre(); rendreFavoris(); rendreInterne(); rendreAppareil();
  requestAnimationFrame(hauteur);
}

listen<{ onglets: Onglet[]; actif: number; appareil?: [number, number] | null }>('web:onglets', e => {
  const change = e.payload.actif !== actif;
  onglets = e.payload.onglets; actif = e.payload.actif; appareil = e.payload.appareil ?? null;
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

invoke<{ fenetre: { onglets: Onglet[]; actif: number; appareil?: [number, number] | null }; donnees: Donnees }>('web_etat').then(r => {
  onglets = r.fenetre.onglets; actif = r.fenetre.actif; D = r.donnees; appareil = r.fenetre.appareil ?? null;
  tout();
}).catch(() => {});
addEventListener('resize', () => requestAnimationFrame(() => { hauteur(); rendreAppareil(); }));
