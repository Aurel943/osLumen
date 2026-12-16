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

/** Paramètres : thème, accent, fond d'écran, luminosité, volume, mode nuit, nom, réinitialisation. */
export function initSettings(w: Win): void {
  const r = () => {
    w.body.innerHTML = `<div class="set"><h2>Paramètres</h2><p style="color:var(--mut);margin:0">Personnalisez Lumen OS. Les choix restent enregistrés dans ce navigateur.</p>
  <h3>Thème</h3><div class="card"><span>Mode de couleur</span><div class="seg">${[['auto', 'Auto'], ['light', 'Clair'], ['dark', 'Sombre']].map(([k, l]) => `<button data-th="${k}" class="${S.theme === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
  <div class="card"><span>Couleur d’accentuation</span><div class="acc">${ACC.map(c => `<button data-ac="${c}" style="background:${c}" class="${S.accent === c ? 'on' : ''}" aria-label="Accent ${c}"></button>`).join('')}</div></div>
  <h3>Fond d’écran</h3><div class="walls">${WALLS.map((x, i) => `<button data-wl="${i}" class="${S.wall === i ? 'on' : ''}" style="background-image:${wallURL(i).replace(/"/g, "'")}">${x.n}</button>`).join('')}</div>
  <h3>Affichage et son</h3>
  <div class="card"><span>Luminosité</span><input type="range" min="30" max="100" value="${S.bright}" data-r="bright" aria-label="Luminosité"></div>
  <div class="card"><span>Volume</span><input type="range" min="0" max="100" value="${S.vol}" data-r="vol" aria-label="Volume"></div>
  <div class="card"><span>Mode nuit<br><small style="color:var(--mut)">Teinte plus chaude, plus douce pour les yeux le soir</small></span><button class="tg ${S.night ? 'on' : ''}" data-tg="night" aria-label="Mode nuit" aria-pressed="${S.night}"></button></div>
  <h3>Compte</h3><div class="card"><span>Nom affiché</span><input type="text" value="${esc(S.user)}" data-name maxlength="30" aria-label="Nom affiché"></div>
  <h3>Données</h3><div class="card"><span>${fs().reset ? 'Effacer fichiers, dessins et réglages, et revenir à l’état de départ' : 'Revenir aux réglages de départ (vos fichiers ne sont pas touchés)'}</span><button class="danger" data-reset>Réinitialiser</button></div></div>`;
  };
  w.refresh = () => { const y = w.body.scrollTop; r(); w.body.scrollTop = y; };
  w.body.onclick = e => {
    const t = (e.target as Element).closest<HTMLElement>('button'); if (!t) return;
    const d = t.dataset;
    if (d.th) S.theme = d.th as Theme;
    else if (d.ac) S.accent = d.ac;
    else if (d.wl) S.wall = +d.wl;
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
    if (t.dataset.r) { (S as unknown as Record<string, number>)[t.dataset.r] = +t.value; saveS(); apply(); }
    if ('name' in t.dataset) { S.user = t.value.trim() || 'Utilisateur'; saveS(); apply(); }
  };
  r();
}
