import './settings.css';
import { esc } from '../../core/dom';
import { store } from '../../core/store';
import { S, ACC, WALLS, wallURL, saveS, resetSettings, loadSettings, type Fx, type Theme } from '../../settings/state';
import { apply } from '../../settings/apply';
import { fs } from '../../fs';
import { resetRecent } from '../../fs/recent';
import type { Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { toast } from '../../shell/toast';
import { changeVolume } from '../../shell/quick';
import { clearPin, hasPin, pinSupported, setPin } from '../../shell/pin';
import { accountLock, lockSecured } from '../../shell/session';
import { inTauri } from '../../core/env';
import { DOWNLOAD_URL } from '../../system/download';
import { errText, exeSupport, exeTool, screenReader, type ExeSupport } from '../../system/controls';
import { clearClipboard } from '../../shell/clipboard';
import { canInstall, installSite } from '../../system/offline';
import { getAutostart, isFullscreen, setAutostart, setFullscreen, setShellMode } from '../../system/window';
import { lumenOutdated } from '../../system/controls';
import { U, installAll, pending, refreshUpdates } from '../../system/updates';
import { on } from '../../core/bus';
import { setBrightness } from '../../system/brightness';
import { hwChange, hwClick, hwLoad, hwSection } from './hardware';
import { backupNow, listBackups, restoreSettings } from '../../system/backup';
import { menu } from '../../shell/contextmenu';
import { openApp } from '../../wm/wm';
import { MOTEURS } from '../../web/moteurs';

/** Paramètres : thème, accent, fond d'écran, luminosité, volume, mode nuit, nom, réinitialisation. */
/** Section « Mises à jour » : version installée, nouveautés, bouton d'installation. */
function updatesCard(app: boolean): string {
  if (!app) return '<div class="card"><span>Version en ligne<br><small style="color:var(--mut)">Toujours la dernière : rien à installer.</small></span></div>';
  const u = U.info, n = pending(u);
  const ver = u?.build ? `Lumen OS, version ${u.build}` : 'Lumen OS, version de développement';
  let sub: string, btn = '';
  if (U.installing) sub = 'Installation en cours… Laissez l’ordinateur allumé.';
  else if (U.checking) sub = 'Recherche des mises à jour…';
  else if (!u) sub = 'Pas encore vérifié.';
  else {
    const parts: string[] = [];
    if (lumenOutdated(u)) parts.push(`nouvelle version ${u.latest} de Lumen OS`);
    if (u.system?.length) parts.push(`${u.system.length} mise${u.system.length > 1 ? 's' : ''} à jour du système`);
    sub = parts.length ? 'Disponible : ' + parts.join(' et ') + '.' : u.error ? 'Vérification impossible : ' + esc(u.error) + '.' : 'Tout est à jour.';
    if (u.error && parts.length) sub += ' (Version de Lumen OS non vérifiée : ' + esc(u.error) + '.)';
    if (n && u.selfUpdate) btn = `<button class="pri" data-upd>${u.appUpdate ? 'Installer et redémarrer' : 'Tout installer'}</button>`;
    else if (lumenOutdated(u) && u.page) btn = `<a class="dl" href="${esc(u.page)}" target="_blank" rel="noopener">Télécharger</a>`;
    if (!u.selfUpdate && u.system?.length) sub += ' Dans le Terminal : sudo apt full-upgrade';
    if (u.system === null && !lumenOutdated(u)) sub += ' Les mises à jour du système se font dans les réglages de l’ordinateur.';
  }
  const busy = U.checking || U.installing;
  return `<div class="card" id="maj"><span>${ver}<br><small style="color:var(--mut)">${sub}</small></span><span class="btns"><button data-chk ${busy ? 'disabled' : ''}>Rechercher</button>${busy ? '' : btn}</span></div>`;
}

export function initSettings(w: Win, arg?: unknown): void {
  const app = inTauri();
  let full = false, auto: boolean | null = null, pinEdit = false, busyBk = false, exe: ExeSupport | null = null, reader: boolean | null = null;
  const sync = async () => {
    [full, auto, exe, reader] = await Promise.all([isFullscreen().catch(() => false), getAutostart(), exeSupport(), screenReader()]);
    if (w.el.isConnected) w.refresh!();
  };
  const tg = (k: string, on: boolean, label: string, sub: string) =>
    `<div class="card"><span>${label}<br><small style="color:var(--mut)">${sub}</small></span><button class="tg ${on ? 'on' : ''}" data-tg="${k}" aria-label="${label}" aria-pressed="${on}"></button></div>`;
  const r = () => {
    w.body.innerHTML = `<div class="set"><h2>Paramètres</h2><p style="color:var(--mut);margin:0">Personnalisez Lumen OS. ${app ? 'Les choix sont enregistrés dans le fichier de configuration de l’appli.' : 'Les choix restent enregistrés dans ce navigateur.'}</p>
  <h3>Thème</h3><div class="card"><span>Mode de couleur</span><div class="seg">${[['auto', 'Auto'], ['light', 'Clair'], ['dark', 'Sombre']].map(([k, l]) => `<button data-th="${k}" class="${S.theme === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
  <div class="card"><span>Couleur d’accentuation</span><div class="acc">${ACC.map(c => `<button data-ac="${c}" style="background:${c}" class="${S.accent === c ? 'on' : ''}" aria-label="Accent ${c}"></button>`).join('')}</div></div>
  <h3>Fond d’écran</h3><div class="walls">${WALLS.map((x, i) => `<button data-wl="${i}" class="${S.wall === i ? 'on' : ''}" style="background-image:${wallURL(i).replace(/"/g, "'")}">${x.n}</button>`).join('')}</div>
  <h3>Affichage et son</h3>
  <div class="card"><span>Luminosité</span><input type="range" min="30" max="100" value="${S.bright}" data-r="bright" aria-label="Luminosité"></div>
  <div class="card"><span>Volume</span><input type="range" min="0" max="100" value="${S.vol}" data-r="vol" aria-label="Volume"></div>
  <div class="card"><span>Mode nuit<br><small style="color:var(--mut)">Teinte plus chaude, plus douce pour les yeux le soir</small></span><button class="tg ${S.night ? 'on' : ''}" data-tg="night" aria-label="Mode nuit" aria-pressed="${S.night}"></button></div>
  <h3>Accessibilité</h3>
  ${tg('contrast', S.contrast, 'Contraste élevé', 'Textes et bordures plus marqués, sans transparence ni animation ; contour épais autour de l’élément choisi au clavier')}
  <div class="card"><span>Taille de l’affichage<br><small style="color:var(--mut)">${app ? 'Textes, icônes et fenêtres' : 'Dans un navigateur : Ctrl + + et Ctrl + − agrandissent ou réduisent la page'}</small></span>${app ? `<select data-zoom aria-label="Taille de l’affichage">${[100, 110, 125, 150, 175, 200].map(z => `<option value="${z}" ${S.zoom === z ? 'selected' : ''}>${z} %</option>`).join('')}</select>` : ''}</div>
  ${reader === null ? '' : tg('reader', reader, 'Lecteur d’écran (Orca)', 'Lit à voix haute l’interface et les applis ; Orca + Q pour l’arrêter')}
  <div class="card"><span>Au clavier<br><small style="color:var(--mut)">Tab et Maj + Tab passent d’un élément à l’autre, Entrée ou Espace l’activent. Alt + Q change de fenêtre, Ctrl + Alt + Tab ouvre la vue des tâches ; tous les raccourcis sont dans À propos.</small></span></div>
  ${hwSection()}
  <h3>Système</h3>
  <div class="card"><span>Effets visuels<br><small style="color:var(--mut)">Allégés : sans flou ni animation, plus fluide sur un petit PC ou une machine virtuelle</small></span><div class="seg">${(([['auto', 'Automatique'], ['full', 'Complets'], ['light', 'Allégés']]) as [Fx, string][]).map(([k, l]) => `<button data-fx="${k}" class="${S.fx === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
  ${tg('restore', S.restore, 'Rouvrir les fenêtres de la dernière session', 'Au déverrouillage, les fenêtres reprennent leur place')}
  ${tg('clip', S.clipHist, 'Historique du presse-papiers', 'Ctrl + Alt + V : les derniers textes copiés, prêts à être recollés (jamais les mots de passe)')}
  <div class="card"><span>Moteur de recherche<br><small style="color:var(--mut)">Pour le Navigateur et la recherche sur le web</small></span><select data-search aria-label="Moteur de recherche">${Object.entries(MOTEURS).map(([k, m]) => `<option value="${k}" ${S.search === k ? 'selected' : ''}>${m.n}</option>`).join('')}</select></div>
  ${tg('full', full, 'Plein écran', 'Aussi avec la touche F11')}
  ${app ? tg('shell', S.shell, 'Mode shell', 'Plein écran sans bordure à chaque démarrage, comme un vrai bureau') + (auto === null ? '' : tg('auto', auto, 'Lancer avec la session', 'Lumen OS démarre en mode shell à l’ouverture de votre session')) : `<div class="card"><span>Appli de bureau<br><small style="color:var(--mut)">Vos vrais fichiers, un vrai terminal, vos applis installées et les vraies mesures du système (Windows, macOS, Linux)</small></span><a class="dl" href="${DOWNLOAD_URL}" target="_blank" rel="noopener">Télécharger</a></div>` + (canInstall() ? `<div class="card"><span>Installer ce site comme une appli<br><small style="color:var(--mut)">Une icône sur cet appareil ; Lumen OS s’ouvre alors aussi sans connexion</small></span><button data-pwa>Installer</button></div>` : '')}
  ${exe && !exe.native ? `<div class="card"><span>Programmes .exe<br><small style="color:var(--mut)">${exe.available ? 'Double-cliquez sur un fichier .exe ou .msi dans Fichiers pour l’installer ou le lancer ; il apparaît ensuite dans le menu Démarrer. La plupart des programmes fonctionnent, pas tous.' : esc(exe.reason ?? '')}</small></span>${exe.available ? '<span class="btns"><button data-exe="winecfg">Réglages</button><button data-exe="uninstaller">Désinstaller…</button></span>' : ''}</div>` : ''}
  <h3>Mises à jour</h3>${updatesCard(app)}
  <h3>Compte</h3><div class="card"><span>Nom affiché</span><input type="text" value="${esc(S.user)}" data-name maxlength="30" aria-label="Nom affiché"></div>
  ${accountLock() ? `<div class="card"><span>Déverrouillage<br><small style="color:var(--mut)">Avec le mot de passe du compte « ${esc(accountLock()!.login)} », demandé au démarrage et pour déverrouiller l’écran (Ctrl + Alt + L pour verrouiller). Pendant le verrouillage, les autres applis sont masquées et ne reçoivent ni le clavier ni la souris.</small></span></div>` : `<div class="card"><span>Code de verrouillage<br><small style="color:var(--mut)">${hasPin() ? 'Demandé pour déverrouiller l’écran (Ctrl + Alt + L pour verrouiller)' : 'Aucun : un clic suffit pour déverrouiller'}</small></span>${!pinSupported() ? '<small style="color:var(--mut)">Indisponible ici</small>' : pinEdit
    ? `<form class="pinf" data-pinf><input type="password" name="a" placeholder="Nouveau code" minlength="4" maxlength="64" required aria-label="Nouveau code"><input type="password" name="b" placeholder="Confirmer" required aria-label="Confirmer le code"><button type="button" data-pincancel>Annuler</button><button class="pri">Enregistrer</button></form>`
    : `<span class="btns">${hasPin() ? '<button data-pinoff>Retirer</button>' : ''}<button data-pinset>${hasPin() ? 'Changer' : 'Définir un code'}</button></span>`}</div>`}
  <div class="card"><span>Verrouillage automatique<br><small style="color:var(--mut)">${lockSecured() ? 'Après un moment sans toucher au clavier ni à la souris (jamais pendant une vidéo)' : 'Définissez d’abord un code de verrouillage'}</small></span><select data-lockafter aria-label="Verrouillage automatique" ${lockSecured() ? '' : 'disabled'}>${[0, 5, 10, 15, 30].map(m => `<option value="${m}" ${S.lockAfter === m ? 'selected' : ''}>${m ? `Après ${m} min` : 'Jamais'}</option>`).join('')}</select></div>
  <h3>Données</h3><div class="card"><span>Sauvegarde<br><small style="color:var(--mut)">Bureau, Documents, Images, Musique et réglages, dans une archive du dossier « Sauvegardes ». Copiez-la sur une clé USB pour la garder à l’abri.</small></span><span class="btns"><button data-bkr>Restaurer les réglages…</button><button class="pri" data-bk ${busyBk ? 'disabled' : ''}>${busyBk ? 'Sauvegarde…' : 'Sauvegarder'}</button></span></div><div class="card"><span>${fs().reset ? 'Effacer fichiers, dessins et réglages, et revenir à l’état de départ' : 'Revenir aux réglages de départ (vos fichiers ne sont pas touchés)'}</span><button class="danger" data-reset>Réinitialiser</button></div></div>`;
  };
  w.refresh = () => { const y = w.body.scrollTop; r(); w.body.scrollTop = y; };
  w.body.onclick = e => {
    const t = (e.target as Element).closest<HTMLElement>('button'); if (!t) return;
    if (hwClick(w, t)) return;
    const d = t.dataset;
    if (d.fx) S.fx = d.fx as Fx;
    else if ('bk' in d) {
      busyBk = true; w.refresh!();
      backupNow().then(
        n => toast('Sauvegarde terminée', `« ${n} », dans le dossier Sauvegardes. Cliquez pour l’afficher.`, 'notif', () => openApp('files', ['Sauvegardes'])),
        err => toast('Sauvegarde impossible', errText(err), 'error')
      ).finally(() => { busyBk = false; if (w.el.isConnected) w.refresh!(); });
      return;
    }
    else if ('bkr' in d) {
      const b = t.getBoundingClientRect();
      listBackups().then(list => {
        if (!list.length) { toast('Aucune sauvegarde', 'Cliquez d’abord sur « Sauvegarder ».'); return; }
        menu(b.left, b.bottom + 4, list.slice(0, 12).map(n => [n.replace(/\.zip$/i, ''), () => ask(w.el, `Remplacer vos réglages par ceux de « ${n.replace(/\.zip$/i, '')} » ? Vos fichiers ne changent pas.`, null, () => {
          restoreSettings(n).then(() => {
            loadSettings(); apply(); w.refresh!();
            toast('Réglages restaurés', 'Pour récupérer des fichiers, ouvrez la sauvegarde dans Fichiers puis « Extraire ici ».');
          }, err => toast('Restauration impossible', errText(err), 'error'));
        })]));
      }, err => toast('Sauvegardes illisibles', errText(err), 'error'));
      return;
    }
    else if (d.th) S.theme = d.th as Theme;
    else if (d.ac) S.accent = d.ac;
    else if (d.wl) S.wall = +d.wl;
    else if ('chk' in d) { refreshUpdates(); return; }
    else if ('upd' in d) { ask(w.el, U.info?.appUpdate ? 'Installer la nouvelle version ? Lumen OS redémarrera : enregistrez d’abord vos documents ouverts.' : 'Installer toutes les mises à jour maintenant ?', null, () => installAll()); return; }
    else if (d.exe) { exeTool(d.exe as 'uninstaller' | 'winecfg').catch(err => toast('Ouverture impossible', errText(err), 'error')); return; }
    else if ('pwa' in d) { installSite().then(ok => { if (ok) toast('Lumen OS est installé', 'Il s’ouvre depuis l’icône de cet appareil, même hors ligne.'); w.refresh!(); }); return; }
    else if ('pinset' in d) { pinEdit = true; w.refresh!(); setTimeout(() => w.body.querySelector<HTMLInputElement>('[data-pinf] input')?.focus(), 20); return; }
    else if ('pincancel' in d) { pinEdit = false; w.refresh!(); return; }
    else if ('pinoff' in d) { return ask(w.el, 'Retirer le code de verrouillage ?', null, () => { clearPin(); w.refresh!(); toast('Code de verrouillage retiré'); }); }
    else if (d.tg === 'full') { setFullscreen(!full).catch(() => toast('Plein écran refusé par le navigateur')).finally(() => setTimeout(sync, 150)); return; }
    else if (d.tg === 'shell') { S.shell = !S.shell; setShellMode(S.shell).catch(() => {}).finally(() => setTimeout(sync, 150)); }
    else if (d.tg === 'auto') { setAutostart(!auto).then(() => toast(auto ? 'Lumen OS ne démarrera plus avec la session' : 'Lumen OS démarrera avec la session'), err => toast('Réglage impossible', String(err))).finally(sync); return; }
    else if (d.tg === 'restore') S.restore = !S.restore;
    else if (d.tg === 'contrast') S.contrast = !S.contrast;
    else if (d.tg === 'clip') { S.clipHist = !S.clipHist; if (!S.clipHist) clearClipboard(); }
    else if (d.tg === 'reader') { screenReader(!reader).then(v => { reader = v; if (w.el.isConnected) w.refresh!(); }); return; }
    else if (d.tg) S.night = !S.night;
    else if ('reset' in d) {
      // En mode Tauri, la réinitialisation ne touche jamais aux vrais fichiers.
      const f = fs();
      return ask(w.el, f.reset ? 'Tout réinitialiser ? Vos fichiers seront supprimés.' : 'Revenir aux réglages de départ ?', null, async () => {
        store.clear(); resetRecent(); resetSettings(); apply();
        if (f.reset) await f.reset().catch(() => { /* stockage plein : l'arbre est quand même remis à zéro */ });
        toast('Lumen OS réinitialisé');
      });
    }
    else return;
    saveS(); apply(); w.refresh!();
  };
  w.body.oninput = e => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.r === 'vol') { changeVolume(+t.value); saveS(); }
    else if (t.dataset.r === 'bright') { setBrightness(+t.value); apply(); }
    else if (t.dataset.r) { (S as unknown as Record<string, number>)[t.dataset.r] = +t.value; saveS(); apply(); }
    if ('name' in t.dataset) { S.user = t.value.trim() || 'Utilisateur'; saveS(); apply(); }
  };
  w.body.addEventListener('submit', async e => {
    const f = e.target as HTMLFormElement; if (!('pinf' in f.dataset)) return;
    e.preventDefault();
    const a = (f.elements.namedItem('a') as HTMLInputElement).value, b = (f.elements.namedItem('b') as HTMLInputElement).value;
    if (a.length < 4) { toast('Code trop court', 'Au moins 4 caractères.', 'error'); return; }
    if (a !== b) { toast('Les deux codes sont différents', '', 'error'); return; }
    await setPin(a); pinEdit = false; w.refresh!(); toast('Code de verrouillage enregistré', 'Il sera demandé au prochain déverrouillage.');
  });
  w.body.addEventListener('change', e => {
    const t = e.target as HTMLSelectElement;
    if ('lockafter' in t.dataset) { S.lockAfter = +t.value; saveS(); return; }
    if ('zoom' in t.dataset) { S.zoom = +t.value; saveS(); apply(); return; }
    if ('search' in t.dataset) { S.search = t.value; saveS(); return; }
    hwChange(w, t);
  });
  r();
  sync();
  hwLoad(w);
  on('updates', () => { if (w.el.isConnected) w.refresh!(); });
  if (app && !U.info && !U.checking) refreshUpdates();
  if (arg === 'maj') setTimeout(() => w.body.querySelector('#maj')?.scrollIntoView({ block: 'center' }), 50);
  document.addEventListener('fullscreenchange', () => { if (w.el.isConnected) sync(); });
}
