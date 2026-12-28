/**
 * Widgets (bouton à gauche de la barre des tâches, Ctrl + Alt + G) : assistant, météo de la ville choisie, agenda du jour
 * et du lendemain (appli Calendrier), note rapide et état de l'ordinateur.
 */
import './widgets.css';
import { $, esc } from '../../core/dom';
import { on } from '../../core/bus';
import { noter } from '../../core/historique';
import { store } from '../../core/store';
import { ico as icoAppli, openApp } from '../../wm/wm';
import { EXEMPLES } from '../../assistant/agir';
import { comprendre } from '../../assistant/comprendre';
import { accepter, bulles, changeEcran, defaire, enCours, envoyer, refuser } from '../../assistant/dialogue';
import { fileIco } from '../../apps/fileIcon';
import { openFile } from '../../apps/openFile';
import { MODELES, taireModele } from '../../system/modele';
import { errText } from '../../system/controls';
import { toast } from '../toast';
import { demander } from '../demande';
import { closePanels } from '../panelBase';
import { loadEvents } from '../../apps/calendar/store';
import { dayKey, eventsOn } from '../../apps/calendar/events';
import { lastInfo } from '../../system/live';
import { bytes } from '../../system/info';
import { chercherVilles, decrire, derniere, getVille, meteo, setVille, type Meteo, type Ville } from './meteo';

const NOTE = 'widget.note';
/** Ajoute une ligne à la note rapide. */
export function ajouterNote(t: string): void {
  const avant = store.get<string>(NOTE, ''); store.set(NOTE, avant.trim() ? `${avant.replace(/\s+$/, '')}\n${t}` : t);
  noter('agenda', `Note ajoutée : ${t}`, () => { store.set(NOTE, avant); if (ouvert()) render(); });
  if (ouvert()) render();
}
let choix = false, villes: Ville[] = [], cherche = '', erreurVille = '', chargement = false;

const panel = () => $('#wdg');
const ouvert = () => !panel().hidden;
const jourCourt = (iso: string) => new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '');
const ilYa = (t: number) => { const m = Math.round((Date.now() - t) / 60_000); return m < 1 ? 'à l’instant' : m < 60 ? `il y a ${m} min` : `il y a ${Math.round(m / 60)} h`; };

function meteoHTML(m: Meteo | null): string {
  const v = getVille();
  if (!v || choix) {
    return `<h4>Météo</h4><form class="wg-ville" data-ville><input name="q" placeholder="Votre ville" aria-label="Ville pour la météo" value="${esc(cherche)}" autocomplete="off"><button class="pri">Chercher</button></form>
      ${erreurVille ? `<p class="wg-mut">${esc(erreurVille)}</p>` : ''}
      ${villes.length ? `<div class="wg-villes">${villes.map((x, i) => `<button data-v="${i}"><b>${esc(x.name)}</b> <small>${esc(x.region)}</small></button>`).join('')}</div>` : ''}
      ${v ? '<button class="wg-lien" data-annule>Annuler</button>' : '<p class="wg-mut">Seules les coordonnées de la ville sont envoyées au service météo libre Open-Meteo.</p>'}`;
  }
  if (!m) return `<h4>Météo · ${esc(v.name)}</h4><p class="wg-mut">${chargement ? 'Chargement…' : 'Prévisions indisponibles pour le moment (hors ligne ?).'}</p><button class="wg-lien" data-maj>Réessayer</button>`;
  const [txt, ico] = decrire(m.code);
  const vieux = Date.now() - m.t > 2 * 3600_000;
  return `<h4>Météo · ${esc(v.name)}</h4>
    <div class="wg-now"><span class="wg-ico" aria-hidden="true">${ico}</span><b>${m.temp}°</b><span>${txt}${m.jours[0] ? `<br><small>${m.jours[0].min}° / ${m.jours[0].max}°</small>` : ''}</span></div>
    <div class="wg-jours">${m.jours.slice(1, 4).map(j => `<div><small>${jourCourt(j.date)}</small><span aria-hidden="true">${decrire(j.code)[1]}</span><small>${j.min}° / ${j.max}°</small></div>`).join('')}</div>
    <p class="wg-mut ${vieux ? 'vieux' : ''}">Mis à jour ${ilYa(m.t)} · <button class="wg-lien" data-maj>Actualiser</button> · <button class="wg-lien" data-change>Changer de ville</button></p>`;
}

/** La réponse s'affiche ici si la question a été posée d'ici, depuis l'ouverture du panneau. */
let posee = false;
const iaHTML = (): string => `<h4>Assistant IA</h4><form class="wg-ia" data-ia>${icoAppli('assistant', 30)}<input name="q" maxlength="1500" autocomplete="off" placeholder="Demandez-moi…" aria-label="Demander à l’assistant"><button class="pri">Demander</button></form>
    <div class="wg-rep" aria-live="polite"></div>`;
/** Ce que l'assistant a répondu à la dernière question ; des exemples tant qu'il n'y en a pas. */
function reponse(): void {
  const z = panel().querySelector<HTMLElement>('.wg-rep'); if (!z) return;
  const B = bulles(), der = B.at(-1), q = B.findLastIndex(b => b.moi), bout = z.querySelector('.wg-dit'), bas = bout ? bout.scrollHeight - bout.scrollTop - bout.clientHeight < 30 : true;
  panel().querySelector('[data-ia] .pri')!.textContent = posee && enCours() ? 'Arrêter' : 'Demander';
  if (!posee || q < 0) { z.innerHTML = `<div class="wg-ex">${EXEMPLES.slice(0, 3).map(x => `<button data-ex>${esc(x)}</button>`).join('')}</div><button class="wg-lien" data-asst>Ouvrir l’assistant</button>`; return; }
  z.innerHTML = `<p class="wg-q">${esc(B[q].texte)}</p>${B.slice(q + 1).map((b, k) => {
    const i = q + 1 + k, l = b.fichiers ?? [];
    return `<div class="wg-dit ${b.erreur ? 'err' : ''}">${b.texte ? esc(b.exemples ? MODELES?.possible ? 'Pour répondre à ça, il me faut le modèle de langue (facultatif, sans Internet).' : 'Je ne sais pas faire ça.' : b.texte) : `<span class="wg-mut" role="status">${b.lent ? 'Le modèle se prépare : la première réponse demande un peu de patience…' : 'Je réfléchis…'}</span>`}</div>
      ${b.action ? `<div class="wg-act">${icoAppli(b.action.ico, 24)}<b>${esc(b.action.titre)}</b>${b.choix ? `<small>${b.choix === 'fait' ? 'Fait' : 'Laissé'}</small>` : `<button class="pri" data-oui="${i}">Faire</button><button data-non="${i}">Non</button>`}</div>` : ''}
      ${l.length ? `<div class="wg-villes">${l.slice(0, 4).map(t => `<button data-ouvre="${esc(JSON.stringify(t.path))}">${fileIco({ name: t.path.at(-1)!, dir: false, image: false }, 20)}<span>${esc(t.path.at(-1))}</span></button>`).join('')}</div>` : ''}
      ${b.geste !== undefined ? `<button class="wg-lien" data-defait="${i}" ${b.defait ? 'disabled' : ''}>${b.defait ? 'Annulé' : 'Annuler'}</button>` : ''}
      ${b.ia && !b.encours && b.texte ? '<p class="wg-mut">Écrit par le modèle : à vérifier</p>' : ''}`;
  }).join('')}${der?.exemples && MODELES?.possible ? '<button class="wg-lien" data-modele>Choisir un modèle</button>' : `<button class="wg-lien" data-asst>${(der?.fichiers?.length ?? 0) > 4 ? 'Voir tous les résultats' : der?.exemples ? 'Voir ce que l’assistant comprend' : 'Continuer dans l’assistant'}</button>`}`;
  const d = z.querySelector('.wg-dit'); if (d && bas) d.scrollTop = d.scrollHeight;
}

function agendaHTML(): string {
  const evs = loadEvents(), auj = new Date(), dem = new Date(Date.now() + 86_400_000);
  const ligne = (e: { time: string; title: string }) => `<li><span>${e.time || 'Journée'}</span>${esc(e.title)}</li>`;
  const a = eventsOn(evs, dayKey(auj)), d = eventsOn(evs, dayKey(dem));
  return `<h4>Agenda</h4>
    ${a.length ? `<ul>${a.map(ligne).join('')}</ul>` : '<p class="wg-mut">Rien de prévu aujourd’hui.</p>'}
    ${d.length ? `<h5>Demain</h5><ul>${d.map(ligne).join('')}</ul>` : ''}
    <button class="wg-lien" data-cal>Ouvrir le calendrier</button>`;
}

function sysHTML(): string {
  const i = lastInfo();
  if (!i) return '<h4>Ordinateur</h4><p class="wg-mut">Mesure en cours…</p>';
  const barre = (p: number | null) => `<i style="width:${p === null ? 0 : Math.max(0, Math.min(100, p)).toFixed(0)}%"></i>`;
  const mem = i.memTotal && i.memUsed !== null && i.source === 'système' ? i.memUsed / i.memTotal * 100 : null;
  return `<h4>Ordinateur</h4><div class="wg-sys">
    ${i.cpu !== null ? `<span>Processeur</span><div class="wg-bar">${barre(i.cpu)}</div><small>${Math.round(i.cpu)} %</small>` : ''}
    ${mem !== null ? `<span>Mémoire</span><div class="wg-bar">${barre(mem)}</div><small>${bytes(i.memUsed)}</small>` : ''}
    ${i.battery ? `<span>Batterie</span><div class="wg-bar">${barre(i.battery.level)}</div><small>${i.battery.level} %${i.battery.charging ? ' ⚡' : ''}</small>` : ''}
    <span>Réseau</span><div></div><small>${i.online ? 'En ligne' : 'Hors ligne'}</small>
  </div>`;
}

function render(m: Meteo | null = derniere()): void {
  const p = panel();
  const note = p.querySelector<HTMLTextAreaElement>('[data-note]');
  // La note en cours de frappe n'est pas redessinée (curseur et sélection gardés).
  const tape = note && document.activeElement === note;
  // De même pour la demande : la météo peut arriver pendant qu'on l'écrit.
  const ia = p.querySelector<HTMLInputElement>('[data-ia] input'), dit = ia?.value ?? '', parle = ia && document.activeElement === ia, ou = ia?.selectionStart ?? 0;
  p.innerHTML = `<header><b>Widgets</b><small>${new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</small></header>
    <section class="wg" data-w="ia">${iaHTML()}</section>
    <section class="wg" data-w="meteo">${meteoHTML(m)}</section>
    <section class="wg" data-w="agenda">${agendaHTML()}</section>
    <section class="wg" data-w="note"><h4>Note rapide</h4><textarea data-note placeholder="Une idée, une liste de courses…" aria-label="Note rapide">${esc(store.get<string>(NOTE, ''))}</textarea></section>
    <section class="wg" data-w="sys">${sysHTML()}</section>`;
  if (tape) { const n = p.querySelector<HTMLTextAreaElement>('[data-note]')!; n.focus(); n.setSelectionRange(n.value.length, n.value.length); }
  const q = p.querySelector<HTMLInputElement>('[data-ia] input')!; q.value = dit;
  reponse();
  if (parle) { q.focus(); q.setSelectionRange(ou, ou); }
  bouton(m);
}
function demande(t: string): void {
  const q = t.trim(); if (!q || enCours()) return;
  panel().querySelector<HTMLInputElement>('[data-ia] input')!.value = '';
  const d = comprendre(q);
  // Ouvrir une appli, capturer l'écran… : le panneau s'efface d'abord.
  if (d && changeEcran(d)) { closePanels(); void demander(q); return; }
  posee = true; void envoyer(q);
}

/** Bouton de la barre des tâches : température du moment, ou pictogramme des widgets. */
function bouton(m: Meteo | null = derniere()): void {
  const b = $('#wdgb'), v = getVille();
  if (v && m) {
    const [txt, ico] = decrire(m.code);
    b.innerHTML = `<span class="wg-ico" aria-hidden="true">${ico}</span><span>${m.temp}°</span>`;
    b.setAttribute('aria-label', `Widgets · ${v.name} : ${m.temp} degrés, ${txt.toLowerCase()}`);
  } else {
    b.innerHTML = '<svg viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/></svg>';
    b.setAttribute('aria-label', 'Widgets');
  }
}

async function actualiser(force = false): Promise<void> {
  if (!getVille()) { render(null); return; }
  chargement = true;
  const m = await meteo(force);
  chargement = false;
  if (ouvert()) render(m); else bouton(m);
}

export function openWidgets(): void {
  choix = false; posee &&= enCours(); render();
  panel().querySelector<HTMLInputElement>('[data-ia] input')!.focus({ preventScroll: true }); void actualiser();
}

export function initWidgets(): void {
  const p = panel();
  bouton();
  p.addEventListener('submit', async e => {
    const f = e.target as HTMLFormElement;
    if ('ia' in f.dataset) { e.preventDefault(); if (posee && enCours()) taireModele(); else demande((f.elements.namedItem('q') as HTMLInputElement).value); return; }
    if (!('ville' in f.dataset)) return;
    e.preventDefault();
    cherche = (f.elements.namedItem('q') as HTMLInputElement).value;
    erreurVille = '';
    try { villes = await chercherVilles(cherche); if (!villes.length) erreurVille = 'Aucune ville trouvée.'; }
    catch { villes = []; erreurVille = 'Recherche impossible : vérifiez la connexion.'; }
    render();
    p.querySelector<HTMLElement>('.wg-villes button')?.focus();
  });
  p.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return;
    const d = b.dataset;
    if (d.v !== undefined) { setVille(villes[+d.v]); villes = []; cherche = ''; choix = false; render(null); void actualiser(true); }
    else if ('change' in d) { choix = true; render(); p.querySelector<HTMLInputElement>('.wg-ville input')?.focus(); }
    else if ('annule' in d) { choix = false; villes = []; render(); }
    else if ('maj' in d) void actualiser(true);
    else if ('cal' in d) openApp('calendar');
    else if ('ex' in d) demande(b.textContent!);
    else if ('asst' in d) openApp('assistant');
    else if ('modele' in d) openApp('assistant', { modele: true });
    else if (d.ouvre) { closePanels(); void openFile(JSON.parse(d.ouvre) as string[]); }
    else if (d.oui) { const x = bulles()[+d.oui]; if (x.ecran) closePanels(); void accepter(x); }
    else if (d.non) refuser(bulles()[+d.non]);
    else if (d.defait) defaire(bulles()[+d.defait]).catch(err => toast('Annulation impossible', errText(err), 'error'));
  });
  let t: ReturnType<typeof setTimeout> | undefined;
  p.addEventListener('input', e => {
    const n = e.target as HTMLTextAreaElement; if (!('note' in n.dataset)) return;
    clearTimeout(t); t = setTimeout(() => store.set(NOTE, n.value), 400);
  });
  on('dialogue', () => { if (ouvert()) reponse(); });
  on('sys', () => { if (ouvert()) { const s = p.querySelector('[data-w="sys"]'); if (s) s.innerHTML = sysHTML(); } });
  on('events', () => { if (ouvert()) { const s = p.querySelector('[data-w="agenda"]'); if (s) s.innerHTML = agendaHTML(); } });
  // Prévisions rafraîchies toutes les 30 minutes (le bouton de la barre suit).
  void actualiser();
  setInterval(() => void actualiser(), 30 * 60_000);
  addEventListener('online', () => void actualiser());
}
