import './store.css';
import { esc } from '../../core/dom';
import { inTauri } from '../../core/env';
import type { Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { toast } from '../../shell/toast';
import { letterIco, forgetInstalled, installedApps, launchInstalled, type Installed } from '../../system/launcher';
import { menu } from '../../shell/contextmenu';
import { ouvrirAppli } from '../../shell/applis';
import { pinItems } from '../../shell/epingles';
import { DOWNLOAD_URL } from '../../system/download';
import { errText, storeInstall, storeInstalled, storeLaunch, storeRemove, storeSearch, storeSite, storeStatus, type StoreApp, type StoreStatus } from '../../system/controls';
import { CATS, PICKS, iconURL, installeeSous, manque, selection } from './catalog';
import { openApp } from '../../wm/wm';
import { plier } from '../../fs/texte';

type Tab = 'home' | 'installed';

/** Boutique : applis Linux de Flathub, installées en un clic pour l'utilisateur (sans mot de passe). */
export function initStore(w: Win): void {
  const app = inTauri();
  let tab: Tab = 'home', cat = '', query = '', results: StoreApp[] | null = null, searching = false;
  let status: StoreStatus | null = null, installed = new Map<string, string>();
  const busy = new Map<string, 'install' | 'remove'>();
  const real = () => !!status?.available;
  /** Windows et macOS : applis déjà installées sur l'ordinateur (ex. Chrome), pour proposer « Ouvrir » plutôt que « Télécharger ». */
  let host: Installed[] = [];
  const onHost = (name: string): Installed | undefined => host.find(i => i.name.toLowerCase().includes(name.toLowerCase()));

  const picks = (): StoreApp[] => selection(cat, status?.arch).map(p => ({ id: p.id, name: p.name, summary: p.summary, icon: iconURL(p.id) }));
  const pickDe = (id: string) => PICKS.find(p => p.id === id || p.aussi?.includes(id));
  const card = (a: StoreApp) => {
    const p = pickDe(a.id), b = busy.get(a.id), sous = installeeSous(a.id, installed), has = !!sous, absente = real() && !has && (a.ici === false || !!p && manque(p, status?.arch)), site = app && !real() ? PICKS.find(p => p.id === a.id)?.site : undefined;
    const there = site ? onHost(a.name) : undefined;
    const btn = there ? `<button class="pri" data-inst="${esc(there.cle)}" data-n="${esc(there.name)}">Ouvrir</button>`
      : site ? `<button class="pri" data-site="${esc(site)}">Télécharger</button>` : b ? `<button class="pri" disabled>${b === 'install' ? 'Installation…' : 'Retrait…'}</button>`
      : has ? `<button class="pri" data-open="${esc(sous!)}">Ouvrir</button><button data-rm="${esc(sous!)}" aria-label="Désinstaller ${esc(a.name)}">Désinstaller</button>`
      : absente ? (p?.pc?.web ? `<button data-web="${esc(a.id)}" data-n="${esc(a.name)}">Version web</button>`
        : p?.pc?.appli ? (installed.has(p.pc.appli) ? `<button data-open="${esc(p.pc.appli)}">Ouvrir ${esc(p.pc.nom!)}</button>` : `<button data-get="${esc(p.pc.appli)}" data-n="${esc(p.pc.nom!)}"${busy.has(p.pc.appli) ? ' disabled' : ''}>Installer ${esc(p.pc.nom!)}</button>`)
        : p?.pc?.lumen ? `<button data-lumen="${esc(p.pc.lumen)}">Ouvrir ${esc(p.pc.nom!)}</button>` : '')
        : `<button class="pri" data-get="${esc(a.id)}" data-n="${esc(a.name)}">Installer</button>`;
    return `<div class="sapp${absente ? ' absente' : ''}"><span class="sico" data-letter="${esc(a.name)}">${a.icon ? `<img src="${esc(a.icon)}" alt="" loading="lazy">` : letterIco(a.name, 48)}</span>
<div class="sinfo"><b>${esc(a.name)}</b><small>${absente ? `Pas de version pour processeur ARM. ${esc(p?.pc?.texte ?? '')}` : esc(a.summary)}</small></div><div class="sbtn">${btn}</div></div>`;
  };

  const list = (): string => {
    if (tab === 'installed') {
      if (!real()) return '<p class="mut">Les applis installées depuis la Boutique apparaissent ici.</p>';
      const v = [...installed].map(([id, name]) => pickDe(id) ? { ...pickDe(id)!, id, icon: iconURL(id) } : { id, name, summary: '', icon: iconURL(id) });
      return v.length ? v.map(card).join('') : '<p class="mut">Aucune appli installée depuis la Boutique pour l’instant.</p>';
    }
    if (query) {
      if (searching) return '<p class="mut">Recherche…</p>';
      const v = results ?? [];
      return v.length ? v.map(card).join('') : `<p class="mut">Aucune appli trouvée pour « ${esc(query)} ».</p>`;
    }
    return picks().map(card).join('');
  };

  const notice = () => {
    if (!app) return `<p class="note">Démo : dans <a href="${DOWNLOAD_URL}" target="_blank" rel="noopener">Lumen OS installé</a>, la Boutique installe vraiment ces applis et des milliers d’autres.</p>`;
    if (status && !status.available) return `<p class="note">${esc(status.reason ?? '')} Ici, « Télécharger » ouvre le site officiel dans le Navigateur ; une fois installées, les applis de cet ordinateur apparaissent dans le menu Démarrer.</p>`;
    return '';
  };

  const r = () => {
    const y = w.body.querySelector('.sgrid')?.scrollTop ?? 0;
    const focused = document.activeElement?.matches('.shop input') ?? false;
    w.body.innerHTML = `<div class="shop">
<header><div><h2>Boutique</h2><small class="mut">Applis Linux de Flathub, installées pour vous seul, sans mot de passe</small></div>
<input type="search" placeholder="Rechercher une appli" value="${esc(query)}" aria-label="Rechercher une appli" data-q></header>
<nav><div class="seg"><button data-tab="home" class="${tab === 'home' ? 'on' : ''}">À découvrir</button><button data-tab="installed" class="${tab === 'installed' ? 'on' : ''}">Installées${installed.size ? ` (${installed.size})` : ''}</button></div>
${tab === 'home' && !query ? `<div class="cats"><button data-cat="" class="${cat ? '' : 'on'}">Tout</button>${CATS.map(c => `<button data-cat="${c}" class="${cat === c ? 'on' : ''}">${c}</button>`).join('')}</div>` : ''}</nav>
${notice()}<div class="sgrid">${list()}</div></div>`;
    w.body.querySelector('.sgrid')!.scrollTop = y;
    if (focused) { const i = w.body.querySelector<HTMLInputElement>('[data-q]')!; i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  };
  w.refresh = r;

  const loadInstalled = async () => {
    if (!real()) return;
    const v = await storeInstalled().catch(() => [] as StoreApp[]);
    installed = new Map(v.map(a => [a.id, a.name]));
    if (w.el.isConnected) r();
  };

  let timer = 0, seq = 0;
  const search = () => {
    clearTimeout(timer);
    if (!query) { results = null; r(); return; }
    timer = window.setTimeout(async () => {
      const q = query, n = ++seq;
      if (!real()) { // Démo : recherche dans la sélection.
        const k = q.toLowerCase();
        results = PICKS.filter(p => plier(p.name + ' ' + p.summary + ' ' + p.cat).includes(plier(k))).map(p => ({ ...p, icon: iconURL(p.id) }));
        r(); return;
      }
      searching = true; r();
      const v = await storeSearch(q).catch(e => { toast('Recherche impossible', errText(e), 'error'); return [] as StoreApp[]; });
      if (n !== seq) return;
      searching = false; results = v; if (w.el.isConnected) r();
    }, 300);
  };

  w.body.addEventListener('input', e => {
    const t = e.target as HTMLInputElement; if (!('q' in t.dataset)) return;
    query = t.value.trim(); if (query) tab = 'home'; search();
  });
  // Icône introuvable sur Flathub : initiale du nom à la place.
  w.body.addEventListener('error', e => {
    const img = e.target as HTMLElement; if (img.tagName !== 'IMG') return;
    const s = img.closest<HTMLElement>('[data-letter]'); if (s) s.innerHTML = letterIco(s.dataset.letter!, 48);
  }, true);

  // Appli installée : clic droit pour l'épingler. Son identifiant Flathub est aussi le nom de son fichier de lancement.
  w.body.oncontextmenu = e => {
    const id = (e.target as Element).closest('.sapp')?.querySelector<HTMLElement>('[data-open]')?.dataset.open; if (!id) return;
    e.preventDefault(); menu(e.clientX, e.clientY, [['Ouvrir', () => ouvrirAppli('x:' + id)], '-', ...pinItems('x:' + id)]);
  };
  w.body.onclick = e => {
    const t = (e.target as Element).closest<HTMLElement>('button'); if (!t) return;
    const d = t.dataset;
    if (d.tab) { tab = d.tab as Tab; if (tab === 'installed') { query = ''; results = null; } r(); return; }
    if (d.cat !== undefined) { cat = d.cat; r(); return; }
    if (d.inst) { launchInstalled(d.inst).then(() => toast(`${d.n} démarre…`), err => toast('Ouverture impossible', errText(err), 'error')); return; }
    if (d.site) { openApp('web', d.site); return; }
    if (d.get) {
      const id = d.get, name = d.n ?? id;
      if (!real()) { toast(`« ${name} »`, app ? (status?.reason ?? '') : 'Dans Lumen OS installé, ce bouton installe vraiment l’appli.'); return; }
      busy.set(id, 'install'); r();
      toast(`Installation de « ${name} »`, 'Cela peut prendre quelques minutes. Vous pouvez continuer à utiliser Lumen OS.', null);
      storeInstall(id).then(vrai => {
        installed.set(vrai, name); forgetInstalled();
        toast(`« ${name} » est installée`, 'Elle est aussi dans le menu Démarrer.', 'notif', () => storeLaunch(vrai).catch(err => toast('Ouverture impossible', errText(err), 'error')));
      }, err => toast(`« ${name} » n’a pas pu être installée`, errText(err), 'error'))
        .finally(() => { busy.delete(id); if (w.el.isConnected) r(); });
      return;
    }
    if (d.web) {
      const n = d.n ?? '';
      storeSite(d.web).then(ok => { if (!ok) toast(`Version web de ${n}`, 'Elle s’ouvre dans Google Chrome : installez-le d’abord, ici dans la Boutique.'); }, err => toast('Ouverture impossible', errText(err), 'error'));
      return;
    }
    if (d.lumen) { openApp(d.lumen); return; }
    if (d.open) { storeLaunch(d.open).catch(err => toast('Ouverture impossible', errText(err), 'error')); return; }
    if (d.rm) {
      const id = d.rm, name = installed.get(id) ?? id;
      ask(w.el, `Désinstaller « ${name} » ? Ses réglages sont conservés.`, null, () => {
        busy.set(id, 'remove'); r();
        storeRemove(id).then(() => { installed.delete(id); forgetInstalled(); toast(`« ${name} » est désinstallée`); },
          err => toast('Désinstallation impossible', errText(err), 'error'))
          .finally(() => { busy.delete(id); if (w.el.isConnected) r(); });
      });
    }
  };

  r();
  storeStatus().then(s => {
    status = s; if (!w.el.isConnected) return;
    r(); loadInstalled();
    if (!s?.available) installedApps().then(v => { host = v; if (w.el.isConnected) r(); });
  });
}
