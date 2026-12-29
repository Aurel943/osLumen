/**
 * Assistant de premier démarrage (session Lumen OS installée) : Internet, apparence, sécurité, sauvegarde.
 * Il ne s'ouvre qu'une fois, sur un Lumen OS tout neuf ; « Revoir l'accueil » (Paramètres › Système) le rouvre, aussi sur le site.
 */
import './welcome.css';
import { $, esc, h } from '../core/dom';
import { on } from '../core/bus';
import { inTauri } from '../core/env';
import { store } from '../core/store';
import { ACC, S, WALLS, saveS, wallURL, type Theme } from '../settings/state';
import { choisirCouleur, pastilles } from './nuancier';
import { libelle, toucheDe } from './raccourcis';
import { apply, essayerAccent } from '../settings/apply';
import { lastInfo } from '../system/live';
import { DRIVES } from '../system/drives';
import { connectWifi, errText, getRadios, isLive, isSession, scanWifi, type Network } from '../system/controls';
import { SEC, checks, fixProtection, refreshSecurity } from '../system/security';
import { lockSecured } from './session';

const KEY = 'accueil';
const STEPS = ['bienvenue', 'internet', 'apparence', 'securite', 'sauvegarde', 'fin'] as const;
type Step = (typeof STEPS)[number];

/** À appeler avant le chargement des réglages : un Lumen OS sans aucun réglage vient d'être installé. */
export function noteFirstRun(): void {
  if (!inTauri() || Object.keys(store.dump()).length) return;
  store.set(KEY, 'a-faire');
}
export function initWelcome(): void {
  const off = on('session', async () => {
    off();
    if (store.get<string>(KEY, '') === 'a-faire' && await isSession() && !(await isLive())) openWelcome();
  });
}

export function openWelcome(): void {
  if (document.getElementById('welcome')) return;
  const back = document.activeElement as HTMLElement | null;
  const el = h('div'); el.id = 'welcome';
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'wT');
  document.body.insertBefore(el, document.getElementById('lock'));
  let step: Step = 'bienvenue', nets: Network[] | null = null, wifi: boolean | null = null, ssid = '', busy = '', error = '';
  const online = () => lastInfo()?.online ?? navigator.onLine;

  const internet = () => {
    if (online()) return `<ul><li><span><b class="okk">Connecté à Internet</b><small>${ssid ? '' : 'Rien d’autre à faire.'}</small></span></li></ul>`;
    if (!inTauri() || wifi === false) return '<ul><li><span><b>Hors ligne</b><small>Aucune carte Wi-Fi trouvée : branchez un câble réseau, ou continuez sans Internet.</small></span></li></ul>';
    if (!nets) return '<p class="lead" role="status">Recherche des réseaux…</p>';
    return `${error ? `<p class="lead" role="alert">${esc(error)}</p>` : ''}<ul>${nets.slice(0, 12).map(n => `<li><span><b>${esc(n.ssid)}</b><small>${n.secure ? 'Sécurisé' : 'Ouvert'} · signal ${n.signal} %</small></span>${ssid === n.ssid ? '' : `<button class="b" data-a="net" data-v="${esc(n.ssid)}" ${busy ? 'disabled' : ''}>Choisir</button>`}
${ssid === n.ssid ? `<form>${n.secure ? '<input type="password" name="pw" required minlength="8" placeholder="Mot de passe du Wi-Fi" aria-label="Mot de passe du Wi-Fi" autocomplete="off">' : ''}<button class="b pri" ${busy ? 'disabled' : ''}>${busy ? 'Connexion…' : 'Se connecter'}</button></form>` : ''}</li>`).join('') || '<li><span>Aucun réseau trouvé.</span></li>'}</ul><p><button class="b" data-a="scan" ${busy ? 'disabled' : ''}>Actualiser</button></p>`;
  };
  const security = () => {
    if (!SEC.av && !SEC.prot) return '<p class="lead" role="status">Vérification…</p>';
    const l = checks(SEC.av, SEC.prot, Date.now(), !inTauri() || lockSecured(), SEC.live).filter(c => ['av', 'fw', 'auto', 'lock'].includes(c.id));
    return `<ul>${l.map(c => `<li><span><b>${c.label}</b><small>${c.text}</small></span>${c.ok ? '<span class="okk" style="flex:none">Actif</span>' : c.action ? `<button class="b pri" data-a="fix" data-v="${c.id}" ${busy ? 'disabled' : ''}>${busy === c.id ? 'Patientez…' : c.action}</button>` : ''}</li>`).join('')}</ul><p class="lead" style="margin-top:14px">${error ? esc(error) : 'Activer une protection demande le mot de passe de votre compte.'}</p>`;
  };
  const backup = () => {
    const disks = DRIVES.filter(d => d.seg), opt = (v: string, t: string, cur: string) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(t)}</option>`;
    return `<ul><li><span><b>Sauvegarde automatique</b><small>Vos fichiers et vos réglages, dans une archive datée</small></span><select name="every" aria-label="Sauvegarde automatique">${opt('off', 'Jamais', S.backupEvery)}${opt('day', 'Chaque jour', S.backupEvery)}${opt('week', 'Chaque semaine', S.backupEvery)}</select></li>
<li><span><b>Emplacement</b><small>${disks.length ? 'Sur un autre disque, vos fichiers survivent à une panne' : 'Branchez une clé USB ou un disque : il apparaîtra ici'}</small></span><select name="disk" aria-label="Emplacement des sauvegardes">${opt('', 'Cet ordinateur', S.backupDisk)}${disks.map(d => opt(d.seg!, d.name, S.backupDisk)).join('')}</select></li></ul>`;
  };
  const pages: Record<Step, () => [string, string, string]> = {
    bienvenue: () => ['Bienvenue sur Lumen OS', 'Quatre réglages rapides : Internet, apparence, sécurité et sauvegarde. Tout se change plus tard dans Paramètres.', ''],
    internet: () => ['Se connecter à Internet', 'Pour les mises à jour, la Boutique et les signatures de l’antivirus.', internet()],
    apparence: () => ['À votre goût', 'Le changement se voit tout de suite.', `<div class="themes">${([['auto', 'Automatique'], ['light', 'Clair'], ['dark', 'Sombre']] as [Theme, string][]).map(([k, t]) => `<button data-a="theme" data-v="${k}" class="${S.theme === k ? 'on' : ''}" aria-pressed="${S.theme === k}">${t}</button>`).join('')}</div>
<h2>Couleur</h2><div class="wa">${pastilles(ACC, S.accent, c => `data-a="acc" data-v="${c}"`).replace('data-autrec', 'data-a="autrec"')}</div>
<h2>Fond d’écran</h2><div class="ww">${WALLS.map((x, i) => `<button data-a="wall" data-v="${i}" class="${S.wall === i ? 'on' : ''}" style="background-image:${wallURL(i).replace(/"/g, "'")}" aria-label="${x.n}" aria-pressed="${S.wall === i}"></button>`).join('')}</div>`],
    securite: () => ['Protéger l’ordinateur', 'Lumen OS vérifie ses protections. Le détail est dans l’appli Sécurité.', security()],
    sauvegarde: () => ['Garder une copie de vos fichiers', 'Une sauvegarde régulière évite de tout perdre si l’ordinateur tombe en panne.', backup()],
    fin: () => ['Tout est prêt', 'De quoi démarrer :', `<dl class="tips"><div><dt>Trouver une appli</dt><dd>Menu Démarrer, ${libelle('menu') ? `ou ${libelle('menu')} ` : ''}puis son nom.</dd></div><div><dt>Mots de passe</dt><dd>Le Navigateur propose de les enregistrer dans un coffre chiffré, ouvert avec votre session.</dd></div><div><dt>Une mise à jour ratée ?</dt><dd>Paramètres › Mises à jour › Revenir en arrière. Si l’ordinateur ne démarre plus : Échap au démarrage.</dd></div><div><dt>Verrouiller</dt><dd>${libelle('verrouiller') || 'Menu Démarrer, bouton d’alimentation'}.</dd></div></dl>`]
  };
  const draw = (focus = false) => {
    const [t, lead, body] = pages[step](), i = STEPS.indexOf(step), pw = el.querySelector<HTMLInputElement>('[name=pw]')?.value ?? '', y = el.querySelector('.wb')?.scrollTop ?? 0;
    el.innerHTML = `<div class="wc"><div class="wb">${step === 'bienvenue' ? '<div class="lg"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M7 15a5 5 0 0 1 10 0M3.5 15h17M7 18.5h10M12 4.5V7M5 7.5l1.6 1.6M19 7.5l-1.6 1.6"/></svg></div>' : ''}<h1 id="wT" tabindex="-1">${t}</h1><p class="lead">${lead}</p>${body}</div>
<footer><ol aria-label="Étape ${i + 1} sur ${STEPS.length}">${STEPS.map((_, k) => `<li class="${k === i ? 'on' : ''}"></li>`).join('')}</ol>${i ? '<button class="b" data-a="prev">Précédent</button>' : '<button class="b" data-a="close">Passer</button>'}<button class="b pri" data-a="${step === 'fin' ? 'close' : 'next'}">${step === 'fin' ? 'Commencer' : step === 'bienvenue' ? 'C’est parti' : 'Continuer'}</button></footer></div>`;
    const p = el.querySelector<HTMLInputElement>('[name=pw]'); if (p) { p.value = pw; if (!focus) p.focus(); }
    if (focus) $('#wT', el).focus(); else $('.wb', el).scrollTop = y;
  };
  /** Redessine en gardant le focus au même endroit. */
  const redraw = () => {
    const a = document.activeElement as HTMLElement | null, k = a && el.contains(a) ? [a.dataset.a, a.dataset.v] : null;
    draw();
    if (k?.[0]) [...el.querySelectorAll<HTMLElement>(`[data-a="${k[0]}"]`)].find(x => x.dataset.v === k[1])?.focus();
  };
  const scan = async () => {
    if (!inTauri() || online()) return;
    nets = null; redraw();
    const r = await getRadios(); wifi = r ? !!r.wifi && r.canScan : false;
    if (wifi) nets = await scanWifi().catch(e => { error = errText(e); return []; });
    if (step === 'internet') redraw();
  };
  const show = (s: Step) => {
    step = s; error = ''; draw(true);
    if (s === 'internet') void scan();
    if (s === 'securite') void refreshSecurity().then(() => { if (step === 'securite') redraw(); });
  };
  const close = () => { store.set(KEY, 'fait'); clearInterval(iv); offs.forEach(f => f()); removeEventListener('keydown', keys, true); el.remove(); back?.focus?.(); };
  // Le reste du bureau est masqué : Tab reste dans l'assistant, et les raccourcis du bureau attendent (sauf celui qui verrouille).
  const keys = (e: KeyboardEvent) => {
    if (!$('#lock').classList.contains('up')) return;
    if (e.ctrlKey && e.altKey && e.key.toLowerCase() !== toucheDe('verrouiller') && !e.getModifierState('AltGraph')) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (e.key !== 'Tab' || el.querySelector('.dlg')) return;
    const l = [...el.querySelectorAll<HTMLElement>('button:not(:disabled),input,select')], a = document.activeElement as HTMLElement;
    if (!l.length) return;
    const first = l[0], last = l.at(-1)!;
    if (!el.contains(a) || (e.shiftKey && (a === first || a.id === 'wT'))) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
  };
  addEventListener('keydown', keys, true);
  el.addEventListener('click', async e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-a]'); if (!b) return;
    const v = b.dataset.v ?? '', i = STEPS.indexOf(step);
    switch (b.dataset.a) {
      case 'next': show(STEPS[i + 1]); break;
      case 'prev': show(STEPS[i - 1]); break;
      case 'close': close(); break;
      case 'scan': error = ''; void scan(); break;
      case 'net': ssid = v; error = ''; draw(); el.querySelector<HTMLElement>('form input,form button')?.focus(); break;
      case 'theme': S.theme = v as Theme; saveS(); apply(); redraw(); break;
      case 'acc': S.accent = v; saveS(); apply(); redraw(); break;
      case 'autrec': { const c = await choisirCouleur(el, S.accent, ACC, essayerAccent); if (c) { S.accent = c; saveS(); apply(); } redraw(); break; }
      case 'wall': S.wall = +v; saveS(); apply(); redraw(); break;
      case 'fix': {
        busy = v; error = ''; redraw();
        try { await fixProtection(v); } catch (x) { error = errText(x); }
        busy = ''; await refreshSecurity(); if (step === 'securite') redraw();
      }
    }
  });
  el.addEventListener('submit', async e => {
    e.preventDefault();
    const pw = el.querySelector<HTMLInputElement>('[name=pw]')?.value;
    busy = ssid; error = ''; draw();
    try { await connectWifi(ssid, pw); } catch (x) { error = errText(x); }
    busy = ''; if (step === 'internet') draw();
  });
  el.addEventListener('change', e => {
    const t = e.target as HTMLSelectElement;
    if (t.name === 'every') S.backupEvery = t.value as typeof S.backupEvery; else if (t.name === 'disk') S.backupDisk = t.value; else return;
    saveS();
  });
  // Connexion établie ou disque branché : la page se met à jour toute seule.
  let was = online(), n = DRIVES.length;
  const iv = window.setInterval(() => {
    if (step === 'internet' && online() !== was) { was = online(); redraw(); }
    if (step === 'sauvegarde' && DRIVES.length !== n) { n = DRIVES.length; redraw(); }
  }, 1000);
  const offs = [on('security', () => { if (step === 'securite' && !busy) redraw(); })];
  draw(true);
}
