import './settings.css';
import { esc } from '../../core/dom';
import { store } from '../../core/store';
import { S, ACC, WALLS, wallURL, saveS, resetSettings, type Theme } from '../../settings/state';
import { apply } from '../../settings/apply';
import { fs } from '../../fs';
import { resetRecent } from '../../fs/recent';
import type { Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { toast } from '../../shell/toast';
import { changeVolume } from '../../shell/quick';
import { clearPin, hasPin, pinSupported, setPin } from '../../shell/pin';
import { inTauri } from '../../core/env';
import { DOWNLOAD_URL } from '../../system/download';
import { errText, exeSupport, exeTool, type ExeSupport } from '../../system/controls';
import { getAutostart, isFullscreen, setAutostart, setFullscreen, setShellMode } from '../../system/window';

/** Paramètres : thème, accent, fond d'écran, luminosité, volume, mode nuit, nom, réinitialisation. */
export function initSettings(w: Win): void {
  const app = inTauri();
  let full = false, auto: boolean | null = null, pinEdit = false, exe: ExeSupport | null = null;
  const sync = async () => {
    [full, auto, exe] = await Promise.all([isFullscreen().catch(() => false), getAutostart(), exeSupport()]);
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
  <h3>Système</h3>
  ${tg('full', full, 'Plein écran', 'Aussi avec la touche F11')}
  ${app ? tg('shell', S.shell, 'Mode shell', 'Plein écran sans bordure à chaque démarrage, comme un vrai bureau') + (auto === null ? '' : tg('auto', auto, 'Lancer avec la session', 'Lumen OS démarre en mode shell à l’ouverture de votre session')) : `<div class="card"><span>Appli de bureau<br><small style="color:var(--mut)">Vos vrais fichiers, un vrai terminal, vos applis installées et les vraies mesures du système (Windows, macOS, Linux)</small></span><a class="dl" href="${DOWNLOAD_URL}" target="_blank" rel="noopener">Télécharger</a></div>`}
  ${exe && !exe.native ? `<div class="card"><span>Programmes .exe<br><small style="color:var(--mut)">${exe.available ? 'Double-cliquez sur un fichier .exe ou .msi dans Fichiers pour l’installer ou le lancer ; il apparaît ensuite dans le menu Démarrer. La plupart des programmes fonctionnent, pas tous.' : esc(exe.reason ?? '')}</small></span>${exe.available ? '<span class="btns"><button data-exe="winecfg">Réglages</button><button data-exe="uninstaller">Désinstaller…</button></span>' : ''}</div>` : ''}
  <h3>Compte</h3><div class="card"><span>Nom affiché</span><input type="text" value="${esc(S.user)}" data-name maxlength="30" aria-label="Nom affiché"></div>
  <div class="card"><span>Code de verrouillage<br><small style="color:var(--mut)">${hasPin() ? 'Demandé pour déverrouiller l’écran (Ctrl + Alt + L pour verrouiller)' : 'Aucun : un clic suffit pour déverrouiller'}</small></span>${!pinSupported() ? '<small style="color:var(--mut)">Indisponible ici</small>' : pinEdit
    ? `<form class="pinf" data-pinf><input type="password" name="a" placeholder="Nouveau code" minlength="4" maxlength="64" required aria-label="Nouveau code"><input type="password" name="b" placeholder="Confirmer" required aria-label="Confirmer le code"><button type="button" data-pincancel>Annuler</button><button class="pri">Enregistrer</button></form>`
    : `<span class="btns">${hasPin() ? '<button data-pinoff>Retirer</button>' : ''}<button data-pinset>${hasPin() ? 'Changer' : 'Définir un code'}</button></span>`}</div>
  <h3>Données</h3><div class="card"><span>${fs().reset ? 'Effacer fichiers, dessins et réglages, et revenir à l’état de départ' : 'Revenir aux réglages de départ (vos fichiers ne sont pas touchés)'}</span><button class="danger" data-reset>Réinitialiser</button></div></div>`;
  };
  w.refresh = () => { const y = w.body.scrollTop; r(); w.body.scrollTop = y; };
  w.body.onclick = e => {
    const t = (e.target as Element).closest<HTMLElement>('button'); if (!t) return;
    const d = t.dataset;
    if (d.th) S.theme = d.th as Theme;
    else if (d.ac) S.accent = d.ac;
    else if (d.wl) S.wall = +d.wl;
    else if (d.exe) { exeTool(d.exe as 'uninstaller' | 'winecfg').catch(err => toast('Ouverture impossible', errText(err), 'error')); return; }
    else if ('pinset' in d) { pinEdit = true; w.refresh!(); setTimeout(() => w.body.querySelector<HTMLInputElement>('[data-pinf] input')?.focus(), 20); return; }
    else if ('pincancel' in d) { pinEdit = false; w.refresh!(); return; }
    else if ('pinoff' in d) { return ask(w.el, 'Retirer le code de verrouillage ?', null, () => { clearPin(); w.refresh!(); toast('Code de verrouillage retiré'); }); }
    else if (d.tg === 'full') { setFullscreen(!full).catch(() => toast('Plein écran refusé par le navigateur')).finally(() => setTimeout(sync, 150)); return; }
    else if (d.tg === 'shell') { S.shell = !S.shell; setShellMode(S.shell).catch(() => {}).finally(() => setTimeout(sync, 150)); }
    else if (d.tg === 'auto') { setAutostart(!auto).then(() => toast(auto ? 'Lumen OS ne démarrera plus avec la session' : 'Lumen OS démarrera avec la session'), err => toast('Réglage impossible', String(err))).finally(sync); return; }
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
  r();
  sync();
  document.addEventListener('fullscreenchange', () => { if (w.el.isConnected) sync(); });
}
