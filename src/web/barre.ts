/** Barre d'adresse d'une fenêtre du Navigateur (appli de bureau). La page web est une vue à part, sans accès à Lumen OS. */
import './barre.css';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { adresse, moteur } from './moteurs';

const R = (window as unknown as { __LUMEN_WEB?: { moteur?: string; accent?: string } }).__LUMEN_WEB ?? {};
const M = R.moteur;
if (R.accent && /^#[0-9a-f]{3,8}$/i.test(R.accent)) document.documentElement.style.setProperty('--acc', R.accent);

const form = document.getElementById('barre') as HTMLFormElement;
const adr = document.getElementById('adr') as HTMLInputElement;
const cadenas = document.getElementById('cadenas')!;
let actuelle = '';

/** Adresse lisible : sans « https:// » ni la barre finale d'une page d'accueil. */
const lisible = (u: string): string => u.replace(/^https:\/\//, '').replace(/^([^/?#]+)\/$/, '$1');

function afficher(url: string): void {
  actuelle = url;
  if (document.activeElement !== adr) adr.value = /^about:blank/.test(url) ? '' : lisible(url);
  cadenas.classList.toggle('non', !url.startsWith('https://'));
}

const aller = (url: string) => invoke('web_go', { url }).catch(() => { /* fenêtre en cours de fermeture */ });

form.onsubmit = e => {
  e.preventDefault();
  const u = adresse(adr.value, M);
  adr.blur(); afficher(u); aller(u);
};
form.onclick = e => {
  const b = (e.target as Element).closest<HTMLButtonElement>('[data-a]'); if (!b) return;
  const a = b.dataset.a!;
  if (a === 'home') { aller(moteur(M).home); return; }
  invoke('web_cmd', { action: a === 'reload' && form.classList.contains('charge') ? 'stop' : a }).catch(() => {});
};
// Un clic dans le champ sélectionne toute l'adresse, prête à être remplacée.
let selection = false;
adr.onfocus = () => { adr.value = actuelle && !/^about:blank/.test(actuelle) ? actuelle : ''; adr.select(); selection = true; };
adr.onmouseup = e => { if (selection) { e.preventDefault(); selection = false; } };
adr.onblur = () => afficher(actuelle);
adr.onkeydown = e => { if (e.key === 'Escape') { adr.value = actuelle; adr.blur(); } };

listen<{ url: string; chargement: boolean }>('web:etat', e => {
  afficher(e.payload.url);
  form.classList.toggle('charge', e.payload.chargement);
}, { target: getCurrentWebview().label });

invoke<string | null>('web_url_actuelle').then(u => { if (u) afficher(u); }).catch(() => {});

// Téléchargements lancés dans cette fenêtre : état, puis « Ouvrir » (ex. installer une appli) ou « Afficher ».
interface Dl { etat: 'en_cours' | 'fini' | 'echec'; nom: string; url: string; fichier: string | null; dossier: string | null }
const dl = document.getElementById('dl')!, dlNom = document.getElementById('dlNom')!, dlBtns = document.getElementById('dlBtns')!;
let courant: Dl | null = null;
const txt = (s: string): string => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
listen<Dl>('web:dl', e => {
  const d = courant = e.payload;
  dl.hidden = false; dl.className = d.etat;
  const nom = txt(d.nom || 'Fichier');
  dlNom.innerHTML = d.etat === 'en_cours' ? `${nom} <small>· téléchargement…</small>`
    : d.etat === 'fini' ? `${nom} <small>· terminé</small>` : `${nom} <small>· échec</small>`;
  dl.title = d.etat === 'echec' ? 'Le téléchargement a échoué. Sur Mac, vérifiez que Lumen OS peut écrire dans Téléchargements (Réglages Système → Confidentialité et sécurité → Fichiers et dossiers), ou téléchargez avec le navigateur de l’ordinateur.' : d.nom;
  dlBtns.innerHTML = d.etat === 'fini' ? (d.fichier ? '<button type="button" data-dl="ouvrir">Ouvrir</button>' : '') + (d.dossier ? '<button type="button" data-dl="afficher">Afficher</button>' : '')
    : d.etat === 'echec' ? '<button type="button" data-dl="externe">Autre navigateur</button>' : '';
}, { target: getCurrentWebview().label });
dlBtns.onclick = e => {
  const a = (e.target as Element).closest<HTMLElement>('[data-dl]')?.dataset.dl, d = courant; if (!a || !d) return;
  e.stopPropagation();
  if (a === 'ouvrir' && d.fichier) invoke('open_path', { path: d.fichier }).catch(() => {});
  if (a === 'afficher' && d.dossier) invoke('open_path', { path: d.dossier }).catch(() => {});
  if (a === 'externe') invoke('web_externe', { url: d.url }).catch(() => {});
};
document.getElementById('dlX')!.onclick = e => { e.stopPropagation(); dl.hidden = true; };
