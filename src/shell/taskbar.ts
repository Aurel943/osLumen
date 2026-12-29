import { $, $$, avalerClic, h } from '../core/dom';
import { on } from '../core/bus';
import { W, curDesk, deskCount, deskWins, getActive, getApps, ico, isMin, refreshApp, openApp, minimize, restore, close, type Win } from '../wm/wm';
import { poserApercu } from '../wm/apercu';
import { PINNED, pin, pinItems, pins, setPins } from './epingles';
import { winMenu } from './winmenu';
import { changeVolume, renderQuick } from './quick';
import { leBureau } from '../settings/espaces';
import { apply } from '../settings/apply';
import { S, Q, saveS } from '../settings/state';
import { menu, type MenuItem } from './contextmenu';
import { esc } from '../core/dom';
import { EXT, deskExt, extAction, extHere, extToDesk, lastExt, onDeskExt, ordre, TOPS, type ExtWin } from '../system/extwin';
import { installedApps } from '../system/launcher';
import { appliDe, demarre, estInstallee, existe, extIco, icoAppli, nomAppli, ouvrirAppli } from './applis';
import { WEB, webAction, lastWeb, openWeb } from '../system/webwin';
import { inTauri } from '../core/env';
import { toggleTaskView } from './taskview';
import { mesures, pres, verticale } from '../settings/barre';
import { montres } from './debord';
import { libelle } from './raccourcis';

interface Bouton { cle: string; cls: string; nom: string; html: string; app?: string; ext?: number; bulle: string }

/** Met à jour les boutons un par un : ceux qui n'ont pas changé restent en place (survol, clic en cours, animation). */
function accorder(box: HTMLElement, l: Bouton[]): void {
  const vieux = new Map(([...box.children] as HTMLElement[]).map(e => [e.dataset.cle!, e]));
  let avant: Element | null = null;
  for (const b of l) {
    let e = vieux.get(b.cle);
    if (e) vieux.delete(b.cle);
    else {
      e = h(b.html ? 'button' : 'span'); e.dataset.cle = b.cle;
      if (b.app) e.dataset.app = b.app;
      if (b.ext !== undefined) e.dataset.ext = String(b.ext);
    }
    if (e.className !== b.cls) e.className = b.cls;
    if (b.html && e.dataset.html !== b.html) { e.dataset.html = b.html; e.innerHTML = b.html; }
    if (b.nom && e.getAttribute('aria-label') !== b.nom) e.setAttribute('aria-label', b.nom);
    if (e.title !== b.bulle) e.title = b.bulle;
    const suivant: Element | null = avant ? avant.nextElementSibling : box.firstElementChild;
    if (suivant !== e) box.insertBefore(e, suivant);
    avant = e;
  }
  vieux.forEach(e => e.remove());
}

/** Fenêtres de l'appli a sur le bureau affiché, la plus récente en premier. */
const fenetres = (a: string): Win[] => deskWins().filter(w => w.app === a).sort((x, y) => +y.el.style.zIndex - +x.el.style.zIndex);

/** Fenêtres d'une appli de l'ordinateur sur le bureau affiché, dans l'ordre d'ouverture. */
const externes = (a: string): ExtWin[] => deskExt().filter(w => appliDe(w) === a);
/** Fenêtre d'une autre appli en cours d'utilisation, même si Lumen vient de prendre le clavier. */
const extActive = (w: ExtWin): boolean => !w.hidden && (w.active || (w.id === lastExt() && !deskExt().some(x => x.active)));

/** Boutons de la barre : épinglés puis applis ouvertes ; point sous les applis lancées, trait sous l'active. */
export function renderBar(): void {
  // Comme sur les autres bureaux : seules les fenêtres du bureau virtuel affiché.
  const APPS = getApps(), ws = deskWins(), active = getActive(), fixes = pins().filter(existe), xs = deskExt(), t = mesures().icone;
  // Ordre d'ouverture : un bouton ne change pas de place quand on passe d'une fenêtre à l'autre.
  const ids = [...new Set([...fixes, ...ws.map(w => w.app), ...xs.map(appliDe).filter(a => a !== null)])];
  const l = ids.map((a): Bouton => {
    if (estInstallee(a)) {
      const v = xs.filter(w => appliDe(w) === a), n = v.length;
      return { cle: 'a' + a, app: a, cls: `tbtn${n ? ' run' : ''}${v.some(extActive) ? ' act' : ''}${n > 1 ? ' multi' : ''}${n && v.every(w => w.hidden) ? ' hid' : ''}${demarre(a) ? ' lance' : ''}`, nom: nomAppli(a) + (n > 1 ? `, ${n} fenêtres` : ''), html: icoAppli(a, t, v[0]?.icon) + '<i></i>', bulle: n > 1 ? '' : v[0]?.title ?? nomAppli(a) };
    }
    const mine = ws.filter(w => w.app === a), n = a === 'web' && WEB.length ? WEB.length : mine.length;
    // Navigateur de l'appli de bureau : ses fenêtres sont natives (WEB), pas des fenêtres Lumen.
    const act = a === 'web' && WEB.length ? WEB.some(w => w.active) : !!active && mine.includes(active);
    // Une appli ouverte montre ses aperçus au survol : pas d'infobulle en plus.
    return { cle: 'a' + a, app: a, cls: `tbtn${n ? ' run' : ''}${act ? ' act' : ''}${n > 1 ? ' multi' : ''}`, nom: APPS[a].n + (n > 1 ? `, ${n} fenêtres` : ''), html: ico(a, t) + '<i></i>', bulle: mine.length ? '' : APPS[a].n };
  });
  accorder($('#apps'), [...l, ...extButtons()]);
  ajuster();
}

/** Barre trop courte pour toutes les applis : les dernières passent derrière « Autres applis », jamais celle qu'on utilise. */
function ajuster(): void {
  const mid = $('#mid'), plus = $('#plus'), l = $$('#apps .tbtn');
  const long = (e: HTMLElement) => (verticale() ? e.offsetHeight : e.offsetWidth), libre = verticale() ? mid.clientHeight : mid.clientWidth;
  const pris = [...mid.children].filter(e => e !== plus && e.id !== 'apps' && long(e as HTMLElement)).reduce((n, e) => n + long(e as HTMLElement) + 2, 12);
  const sep = document.querySelector<HTMLElement>('#apps .tsep');
  const vus = montres(l.length, libre ? Math.max(1, libre - pris - (sep ? 11 : 0)) : 0, l.findIndex(b => b.classList.contains('act')), mesures().bouton + 2);
  l.forEach((b, i) => { b.hidden = !vus.has(i); });
  const caches = l.filter(b => b.hidden);
  if (sep) sep.hidden = caches.length > 0;
  plus.hidden = !caches.length;
  plus.classList.toggle('run', caches.some(b => b.classList.contains('run')));
  const nom = `Autres applis (${caches.length})`;
  if (plus.title !== nom) { plus.title = nom; plus.setAttribute('aria-label', nom); }
}
/** Liste des applis qui n'ont pas trouvé de place : un choix fait comme un clic sur leur bouton. */
function menuPlus(): void {
  const p = pres($('#plus').getBoundingClientRect());
  menu(p.x, p.y, $$('#apps .tbtn').filter(b => b.hidden).map((b): MenuItem => [
    (b.getAttribute('aria-label') ?? '').slice(0, 45), () => b.click(), { ic: b.querySelector('.ico')?.outerHTML, on: b.classList.contains('run') }]), p.dessus);
}

/** Menu d'une fenêtre d'une autre appli : barre des tâches et vue des tâches. */
export function extMenu(w: ExtWin): MenuItem[] {
  const it: MenuItem[] = [[w.hidden ? 'Afficher' : 'Mettre au premier plan', () => extAction(w, 'activate')], ['Réduire', () => extAction(w, 'minimize')], '-'];
  for (let i = 0; i < deskCount(); i++) if (i !== (w.desk < 0 ? curDesk() : w.desk)) it.push([`Déplacer vers ${leBureau(i)}`, () => extToDesk(w, i)]);
  if (deskCount() < 8) it.push(['Déplacer vers un nouveau bureau', () => extToDesk(w, deskCount())]);
  it.push('-', ['Fermer la fenêtre', () => extAction(w, 'close')]);
  return it;
}

/** Fenêtres qu'on ne sait rattacher à aucune appli installée : un bouton chacune, à la fin de la barre. */
function extButtons(): Bouton[] {
  const l = deskExt().filter(w => !appliDe(w));
  if (!l.length) return [];
  return [{ cle: 'sep', cls: 'tsep', nom: '', html: '', bulle: '' }, ...l.map((w): Bouton => {
    const act = extActive(w);
    return { cle: 'x' + w.id, ext: w.id, cls: `tbtn run${act ? ' act' : ''}${w.hidden ? ' hid' : ''}`, nom: w.title, html: extIco(w, mesures().icone) + '<i></i>', bulle: w.title };
  })];
}

/** Fenêtres réduites par « Afficher le bureau », de la plus basse à la plus haute, pour les remettre. */
let cachees: { lumen: Win[]; ext: ExtWin[] } | null = null, enCours = false;
/** Réduit toutes les fenêtres du bureau affiché, celles des autres applis comprises ; une deuxième fois, les remet. */
export function showDesktop(): void {
  const ws = deskWins().filter(w => !isMin(w)).sort((a, b) => +a.el.style.zIndex - +b.el.style.zIndex), xs = extHere() ? TOPS.filter(w => onDeskExt(w) && !w.hidden) : [];
  enCours = true;
  if (ws.length || xs.length) {
    cachees = { lumen: ws, ext: xs };
    xs.forEach(w => extAction(w, 'minimize'));
    // Celles du dessous d'abord : aucune ne prend le clavier au passage.
    ws.forEach(minimize);
  } else if (cachees) {
    const c = cachees; cachees = null;
    c.lumen.filter(w => W[w.id]).forEach(restore);
    c.ext.filter(w => TOPS.some(x => x.id === w.id)).forEach(w => extAction(w, 'activate'));
  }
  enCours = false;
}

// ---------------------------------------------------------------- aperçus au survol

let bulle: HTMLElement | null = null, bulleApp = '', ouvre = 0, ferme = 0;
export function hidePreview(): void { clearTimeout(ouvre); clearTimeout(ferme); bulle?.remove(); bulle = null; bulleApp = ''; }
/** Place l'aperçu à côté de son bouton, vers l'intérieur de l'écran ; il reste tant que la souris est dessus. */
function poserBulle(b: HTMLElement, o: HTMLElement): void {
  const r = b.getBoundingClientRect();
  if (verticale()) o.style.top = Math.max(6, Math.min(innerHeight - o.offsetHeight - 6, r.top + r.height / 2 - o.offsetHeight / 2)) + 'px';
  else o.style.left = Math.max(6, Math.min(innerWidth - o.offsetWidth - 6, r.left + r.width / 2 - o.offsetWidth / 2)) + 'px';
  o.onpointerenter = () => clearTimeout(ferme);
  o.onpointerleave = () => { ferme = window.setTimeout(hidePreview, 220); };
}
/** Plusieurs fenêtres d'une appli de l'ordinateur : leurs titres (Lumen ne voit pas leur contenu). */
function listeExt(b: HTMLElement, a: string): void {
  const v = externes(a); if (v.length < 2 || !$('#ctx').hidden || document.querySelector('.panel:not([hidden]),#tview')) return;
  const o = bulle = h('div', 'liste', v.map(w => `<div class="ap" data-x="${w.id}"><header>${icoAppli(a, 16, w.icon)}<button class="ap-t">${esc(w.title)}</button><button class="ap-x" aria-label="Fermer ${esc(w.title)}">✕</button></header></div>`).join(''));
  o.id = 'apv'; bulleApp = a; document.body.append(o); poserBulle(b, o);
  const agir = (e: MouseEvent, fermer: boolean) => {
    const l = (e.target as Element).closest<HTMLElement>('[data-x]'), w = v.find(x => x.id === +(l?.dataset.x ?? 0)); if (!l || !w) return;
    extAction(w, fermer ? 'close' : 'activate');
    if (fermer) l.remove();
    if (!fermer || o.childElementCount < 1) hidePreview();
  };
  o.onclick = e => agir(e, !!(e.target as Element).closest('.ap-x'));
  o.onauxclick = e => { if (e.button === 1) agir(e, true); };
}
function showPreview(b: HTMLElement): void {
  // Bouton en train d'être déplacé : pas d'aperçu.
  if ($('#apps').classList.contains('ordre')) return;
  const a = b.dataset.app!, ws = fenetres(a).sort((x, y) => +x.id.slice(1) - +y.id.slice(1));
  hidePreview();
  if (estInstallee(a)) { listeExt(b, a); return; }
  if (!ws.length || !$('#ctx').hidden || document.querySelector('.panel:not([hidden]),#tview')) return;
  const lw = Math.min(220, Math.floor((innerWidth - 24 - (verticale() ? mesures().barre : 0)) / ws.length) - 26);
  // Trop de fenêtres pour des images : une liste de titres.
  const images = lw >= 110;
  bulle = h('div', images ? '' : 'liste', ws.map(w => `<div class="ap" data-w="${w.id}"><header>${ico(a, 16)}<button class="ap-t">${esc($('.tt', w.el).textContent)}</button><button class="ap-x" aria-label="Fermer ${esc($('.tt', w.el).textContent)}">✕</button></header></div>`).join(''));
  bulle.id = 'apv'; bulleApp = a;
  document.body.append(bulle);
  if (images) ws.forEach(w => poserApercu($(`[data-w="${w.id}"]`, bulle!), w, lw, 140));
  poserBulle(b, bulle);
  const agir = (e: MouseEvent, fermer: boolean) => {
    const id = (e.target as Element).closest<HTMLElement>('[data-w]')?.dataset.w, w = id ? W[id] : undefined; if (!w) return;
    if (!fermer) { hidePreview(); restore(w); return; }
    close(w);
    // Il en reste : les aperçus restent ouverts pour en fermer plusieurs de suite.
    if (!W[w.id] && fenetres(a).length) showPreview(b); else hidePreview();
  };
  bulle.onclick = e => agir(e, !!(e.target as Element).closest('.ap-x'));
  bulle.onauxclick = e => { if (e.button === 1) agir(e, true); };
  bulle.oncontextmenu = e => { e.preventDefault(); const w = W[(e.target as Element).closest<HTMLElement>('[data-w]')?.dataset.w ?? '']; if (w) { hidePreview(); winMenu(w, e.clientX, e.clientY); } };
}

function initPreviews(apps: HTMLElement): void {
  apps.addEventListener('pointerover', e => {
    if (e.pointerType === 'touch' || e.buttons) return;
    const b = (e.target as Element).closest<HTMLElement>('[data-app]');
    clearTimeout(ouvre);
    if (!b) return;
    clearTimeout(ferme);
    if (bulle && bulleApp === b.dataset.app) return;
    // Déjà ouvert pour l'appli d'à côté : le suivant vient tout de suite.
    ouvre = window.setTimeout(() => showPreview(b), bulle ? 60 : 380);
  });
  apps.addEventListener('pointerleave', () => { clearTimeout(ouvre); clearTimeout(ferme); ferme = window.setTimeout(hidePreview, 220); });
  document.addEventListener('pointerdown', e => { if (!(e.target as Element).closest('#apv')) hidePreview(); }, true);
}

// ---------------------------------------------------------------- réordonner à la souris

/** Glisser un bouton : les épinglés changent d'ordre ; une appli ouverte non épinglée s'épingle là où on la pose. */
function initReorder(apps: HTMLElement): void {
  apps.addEventListener('pointerdown', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-app]'); if (!b || e.button !== 0) return;
    const vert = verticale(), ou = (ev: PointerEvent) => (vert ? ev.clientY : ev.clientX), axe = vert ? 'Y' : 'X', sx = ou(e), a = b.dataset.app!;
    let dx = 0, on = false, img = 0, i0 = 0, voisins: HTMLElement[] = [], but = 0;
    const largeur = (vert ? b.offsetHeight : b.offsetWidth) + 2;
    const dessiner = () => {
      img = 0;
      b.style.transform = `translate${axe}(${dx}px)`;
      but = Math.max(0, Math.min(voisins.length - 1, i0 + Math.round(dx / largeur)));
      voisins.forEach((v, i) => { if (v !== b) v.style.transform = `translate${axe}(${i > i0 && i <= but ? -largeur : i < i0 && i >= but ? largeur : 0}px)`; });
    };
    const mv = (ev: PointerEvent) => {
      dx = ou(ev) - sx;
      if (!on) {
        if (Math.abs(dx) < 7) return;
        on = true; hidePreview(); b.setPointerCapture(e.pointerId);
        voisins = $$('[data-app]', apps).filter(v => !v.hidden); i0 = voisins.indexOf(b);
        apps.classList.add('ordre'); b.classList.add('tire');
      }
      if (!img) img = requestAnimationFrame(dessiner);
    };
    const fin = (garder: boolean) => {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', annuler);
      if (!on) return;
      cancelAnimationFrame(img); if (garder) dessiner();
      apps.classList.remove('ordre'); b.classList.remove('tire'); voisins.forEach(v => { v.style.transform = ''; });
      avalerClic();
      if (garder && but !== i0) pin(a, $$('[data-app]', apps).indexOf(voisins[but]));
    };
    const up = () => fin(true), annuler = () => fin(false);
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', annuler);
  });
}

/** Clic sur une appli de l'ordinateur : l'ouvrir, réduire ou ramener sa fenêtre, ou passer à la suivante. */
function clicInstallee(a: string, nouvelle: boolean): void {
  const v = externes(a);
  if (!v.length || nouvelle) { ouvrirAppli(a, true); return; }
  const i = v.findIndex(extActive);
  if (v.length === 1) extAction(v[0], i === 0 ? 'minimize' : 'activate');
  else extAction(i < 0 ? [...v].sort((x, y) => ordre(y.id) - ordre(x.id))[0] : v[(i + 1) % v.length], 'activate');
}
function menuInstallee(a: string): MenuItem[] {
  const v = externes(a), it: MenuItem[] = [[v.length ? 'Nouvelle fenêtre' : 'Ouvrir', () => ouvrirAppli(a, true)], '-'];
  if (v.length === 1) it.push(...extMenu(v[0]).slice(0, -1));
  else it.push(...v.map((w): MenuItem => [w.title.slice(0, 45), () => extAction(w, 'activate'), { on: extActive(w) }]));
  it.push('-', ...pinItems(a), '-');
  if (v.length) it.push([v.length > 1 ? 'Fermer toutes les fenêtres' : 'Fermer la fenêtre', () => v.forEach(w => extAction(w, 'close'))]);
  return it;
}

export function initTaskbar(): void {
  const apps = $('#apps');
  // Clic : ouvrir, réduire/ramener, ou passer à la fenêtre suivante de l'appli.
  apps.onclick = e => {
    const x = (e.target as Element).closest<HTMLElement>('[data-ext]');
    if (x) {
      const w = EXT.find(v => v.id === +x.dataset.ext!); if (!w) return;
      extAction(w, !w.hidden && w.id === lastExt() ? 'minimize' : 'activate');
      return;
    }
    const b = (e.target as Element).closest<HTMLElement>('[data-app]'); if (!b) return;
    const a = b.dataset.app!, ws = deskWins().filter(w => w.app === a), active = getActive();
    if (a === 'web' && WEB.length) {
      const act = WEB.find(w => w.active);
      if (WEB.length === 1) webAction(WEB[0], act ? 'minimize' : 'show');
      else webAction(act ? WEB[(WEB.indexOf(act) + 1) % WEB.length] : WEB.find(w => w.label === lastWeb()) ?? WEB[0], 'show');
      return;
    }
    if (estInstallee(a)) { clicInstallee(a, e.ctrlKey || e.shiftKey); return; }
    if (!ws.length || e.ctrlKey || e.shiftKey) { openApp(a); return; }
    if (ws.length === 1) { const w = ws[0]; if (w === active && !w.el.classList.contains('min')) minimize(w); else restore(w); return; }
    // Plusieurs fenêtres : la plus récente, puis chacune à son tour.
    const i = ws.indexOf(active!);
    restore(i < 0 ? fenetres(a)[0] : ws[(i + 1) % ws.length]);
  };
  // Clic du milieu : une nouvelle fenêtre.
  apps.addEventListener('auxclick', e => { const a = (e.target as Element).closest<HTMLElement>('[data-app]')?.dataset.app; if (e.button === 1 && a) { e.preventDefault(); ouvrirAppli(a, true); } });
  initPreviews(apps); initReorder(apps);
  apps.oncontextmenu = e => {
    hidePreview();
    const x = (e.target as Element).closest<HTMLElement>('[data-ext]');
    if (x) {
      e.preventDefault();
      const w = EXT.find(v => v.id === +x.dataset.ext!); if (!w) return;
      menu(e.clientX, e.clientY, extMenu(w));
      return;
    }
    const b = (e.target as Element).closest<HTMLElement>('[data-app]'); if (!b) return;
    e.preventDefault();
    const a = b.dataset.app!, ws = deskWins().filter(w => w.app === a), APPS = getApps();
    if (estInstallee(a)) { menu(e.clientX, e.clientY, menuInstallee(a)); return; }
    const it: MenuItem[] = [[APPS[a].single && ws.length ? 'Afficher' : 'Nouvelle fenêtre', () => openApp(a)]];
    if (a === 'web' && inTauri()) it.push(['Nouvelle fenêtre de navigation privée', () => openWeb(undefined, true)]);
    if (a === 'web' && WEB.length) {
      it.push('-', ...WEB.map((w): MenuItem => [w.title.length > 40 ? w.title.slice(0, 39) + '…' : w.title, () => webAction(w, 'show')]));
      it.push('-', [WEB.length > 1 ? 'Fermer toutes les fenêtres' : 'Fermer la fenêtre', () => [...WEB].forEach(w => webAction(w, 'close'))]);
    }
    if (ws.length > 1) it.push('-', ...ws.map((w): MenuItem => [($('.tt', w.el).textContent ?? '').slice(0, 45), () => restore(w), { on: w === getActive() }]));
    it.push('-', ...pinItems(a));
    if (ws.length) it.push('-', [ws.length > 1 ? 'Fermer toutes les fenêtres' : 'Fermer la fenêtre', () => ws.forEach(close)]);
    menu(e.clientX, e.clientY, it);
  };
  $('#bar').addEventListener('contextmenu', e => {
    if ((e.target as Element).closest('[data-app]')) return;
    e.preventDefault();
    menu(e.clientX, e.clientY, [['Afficher le bureau', showDesktop, { k: libelle('bureau') }], ['Vue des tâches', () => toggleTaskView(), { k: libelle('taches') }], ['Moniteur système', () => openApp('monitor'), { k: libelle('monitor') }], ['Annuler un geste…', () => openApp('historique'), { k: libelle('historique') }], '-', ['Barre des tâches d’origine', () => setPins(PINNED), { off: pins().join() === PINNED.join() }], ['Masquer automatiquement', () => { S.barreAuto = !S.barreAuto; saveS(); apply(); refreshApp('settings'); }, { on: S.barreAuto }], ['Régler la barre des tâches', () => openApp('settings', 'apparence#Barre des tâches')], ['Paramètres', () => openApp('settings')]]);
  });
  // Plusieurs changements dans la même image : un seul passage.
  let img = 0;
  const bientot = () => { if (!img) img = requestAnimationFrame(() => { img = 0; renderBar(); }); };
  for (const ev of ['wm:change', 'ext:change', 'desk', 'epingles', 'applis', 'espaces', 'barre'] as const) on(ev, bientot);
  // Une fenêtre a été montrée depuis « Afficher le bureau » : la fois suivante réduit de nouveau.
  on('wm:change', () => { if (!enCours && cachees && deskWins().some(w => !isMin(w))) cachees = null; });
  new ResizeObserver(bientot).observe($('#mid'));
  $('#plus').innerHTML = `<svg viewBox="0 0 24 24"><path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="2.6"/></svg><i></i>`;
  $('#plus').onclick = menuPlus;
  // Applis de l'ordinateur : la liste donne leur nom et leur icône à celles qui sont épinglées.
  void installedApps();
  $('#showd').onclick = showDesktop;
  // Molette sur la zone de notification : règle le volume.
  $('#trayL').addEventListener('wheel', e => { e.preventDefault(); const v = Math.max(0, Math.min(100, S.vol + (e.deltaY < 0 ? 4 : -4))); changeVolume(v); saveS(); renderQuick(); volumeBulle(); }, { passive: false });
  $('#tvb').onclick = () => toggleTaskView();
}

let volT = 0;
/** Niveau du son montré un instant au-dessus de la barre. */
export function volumeBulle(): void {
  const o = document.querySelector<HTMLElement>('#volb') ?? h('div', '', '<b></b><i><u></u></i>');
  o.id = 'volb'; o.setAttribute('role', 'status');
  $('b', o).textContent = Q.mute || !S.vol ? 'Muet' : `${S.vol} %`; $('u', o).style.width = (Q.mute ? 0 : S.vol) + '%';
  if (!o.isConnected) document.body.append(o);
  clearTimeout(volT); volT = window.setTimeout(() => o.remove(), 1200);
}
