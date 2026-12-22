import './security.css';
import { esc } from '../../core/dom';
import { on } from '../../core/bus';
import { inTauri } from '../../core/env';
import { S, saveS } from '../../settings/state';
import type { Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { toast } from '../../shell/toast';
import { lockSecured } from '../../shell/session';
import { bytes } from '../../system/info';
import { errText } from '../../system/controls';
import { adminDo, type AdminAction } from '../../system/admin';
import { SEC, avReady, cancelScan, checks, isolateFound, lastScan, purgeItems, refreshSecurity, restoreItem, setWatch, startScan, type Check, type Scan } from '../../system/security';
import { demoSecurity } from '../../system/securityDemo';

const SHIELD = '<path d="M12 2.8l7.8 3.1v5.3c0 4.8-3.1 8.3-7.8 10.1-4.7-1.8-7.8-5.3-7.8-10.1V5.9z"/>';
const MARKS = { ok: '<path d="M8.4 12l2.5 2.5 4.7-5.1"/>', warn: '<path d="M12 8v5M12 16v.1"/>', wait: '<path d="M8.5 12h7"/>' };
const icon = (k: keyof typeof MARKS, s: number) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SHIELD}${MARKS[k]}</svg>`;
const n = (x: number) => x.toLocaleString('fr-FR');
const when = (t: number) => new Date(t).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
const KINDS: Record<string, string> = { rapide: 'Analyse rapide', complete: 'Analyse complète', choix: 'Analyse de votre sélection', cle: 'Analyse du disque branché' };

/** Sécurité : état général, analyses, protections, quarantaine. */
export function initSecurity(w: Win): void {
  let busy = '';
  const btn = (act: string, label: string, cls = '', v = '') => `<button data-act="${act}"${v ? ` data-v="${esc(v)}"` : ''} class="${cls}" ${busy ? 'disabled' : ''}>${busy && busy === act + v ? 'Patientez…' : label}</button>`;

  const scanBox = (s: Scan): string => {
    if (s.running) {
      const p = s.total ? Math.round(s.done / s.total * 100) : 0;
      return `<div class="scan"><b>${KINDS[s.kind] ?? 'Analyse'} en cours${s.total ? ` : ${p} %` : ''}</b><progress ${s.done ? `max="100" value="${p}"` : ''} aria-label="Avancement de l’analyse"></progress>
<small class="mut cur">${s.done ? `${n(s.done)} fichiers sur ${n(s.total)} · ${esc(s.current)}` : s.total ? 'Chargement des signatures…' : 'Recherche des fichiers…'}</small>${s.found.length ? `<p class="ko">${n(s.found.length)} menace${s.found.length > 1 ? 's' : ''} trouvée${s.found.length > 1 ? 's' : ''}</p>` : ''}<p class="acts">${btn('stop', 'Arrêter')}</p></div>`;
    }
    const left = s.found.filter(f => f.state !== 'quarantaine'), rest = [s.skipped ? `${n(s.skipped)} non analysé${s.skipped > 1 ? 's' : ''} (plus de 500 Mo)` : '', s.errors ? `${n(s.errors)} illisible${s.errors > 1 ? 's' : ''}` : ''].filter(Boolean).join(', ');
    const res = !s.ended ? '' : s.error ? `<p class="ko">Analyse interrompue : ${esc(s.error)}</p>` : `<p>${s.cancelled ? 'Analyse arrêtée' : `${KINDS[s.kind] ?? 'Analyse'} terminée`} : ${n(s.done)} fichiers analysés, ${s.found.length ? `<b class="ko">${n(s.found.length)} menace${s.found.length > 1 ? 's' : ''}</b>` : 'aucune menace trouvée'}.${rest ? ` <span class="mut">${rest}.</span>` : ''}</p>`;
    const l = lastScan();
    return `<div class="scan">${res || `<p class="mut">${l ? `Dernière analyse : ${when(l.t)}, ${n(l.files)} fichiers, ${l.found ? `${n(l.found)} menace${l.found > 1 ? 's' : ''}` : 'aucune menace'}.` : 'Aucune analyse pour l’instant.'}</p>`}
${s.found.length ? `<ul class="found">${s.found.slice(0, 200).map(f => `<li><span><b>${esc(f.label.split('/').at(-1)!)}</b><small class="mut">${esc(f.label)} · ${esc(f.threat)}</small></span><small class="${f.state === 'quarantaine' ? 'mut' : 'ko'}">${f.state === 'quarantaine' ? 'en quarantaine' : f.state === 'erreur' ? 'non déplacé' : 'à traiter'}</small></li>`).join('')}</ul>` : ''}
<p class="acts">${left.length ? btn('isolate', left.length > 1 ? 'Tout mettre en quarantaine' : 'Mettre en quarantaine', 'pri') : ''}${btn('quick', 'Analyse rapide', left.length ? '' : 'pri')}${btn('full', 'Analyse complète')}</p></div>`;
  };

  const checkRow = (c: Check) => `<li class="${c.ok === true ? 'ok' : c.ok === null ? 'info' : 'bad'}">${icon(c.ok === true ? 'ok' : c.ok === null ? 'wait' : 'warn', 22)}<span><b>${c.label}</b><small class="mut">${c.text}</small></span>${c.action ? btn('fix', c.action, '', c.id) : ''}</li>`;

  const r = () => {
    const { av, prot } = SEC, y = w.body.querySelector('.sec')?.scrollTop ?? 0;
    if (!SEC.ready) { w.body.innerHTML = '<div class="sec"><p class="mut">Vérification…</p></div>'; return; }
    if (!av || !prot) { w.body.innerHTML = `<div class="sec"><header class="info">${icon('wait', 56)}<span><h2>Protection gérée par l’ordinateur</h2><p>Lumen OS s’en charge quand il est le système de la machine.</p></span></header></div>`; return; }
    const l = checks(av, prot, Date.now(), !inTauri() || lockSecured() || SEC.live, SEC.live), bad = l.filter(c => c.ok === false), threats = av.scan.found.filter(f => f.state !== 'quarantaine').length;
    const state = threats ? 'bad' : bad.length ? 'warn' : 'ok';
    const title = threats ? `${n(threats)} menace${threats > 1 ? 's' : ''} à traiter` : bad.length ? `${bad.length} point${bad.length > 1 ? 's' : ''} à corriger` : 'Cet ordinateur est protégé';
    const text = threats ? 'En quarantaine, un fichier ne peut plus s’ouvrir.' : bad.length ? bad.map(c => c.label).join(', ') : 'Toutes les protections sont actives.';
    w.body.innerHTML = `<div class="sec"><header class="${state}">${icon(state === 'ok' ? 'ok' : 'warn', 56)}<span><h2>${title}</h2><p>${text}</p></span></header>
${inTauri() ? '' : '<p class="note">Démo : aucun fichier n’est analysé et cet ordinateur est imaginaire. Un site ne peut pas protéger votre appareil ; dans Lumen OS installé, tout est réel.</p>'}
${avReady() ? `<h3>Antivirus</h3>${scanBox(av.scan)}` : ''}
<h3>Protections</h3><ul class="chk">${l.map(checkRow).join('')}</ul>
<h3>Quarantaine <span class="mut">${av.quarantine.length || 'vide'}</span></h3>${av.quarantine.length ? `<ul class="found">${av.quarantine.map(q => `<li><span><b>${esc(q.name)}</b><small class="mut">${esc(q.threat)} · ${when(q.date)} · ${bytes(q.size)}<br>${esc(q.path)}</small></span>${btn('restore', 'Restaurer', '', q.id)}${btn('purge', 'Effacer', '', q.id)}</li>`).join('')}</ul>${av.quarantine.length > 1 ? `<p class="acts">${btn('purgeall', 'Tout effacer')}</p>` : ''}` : '<p class="mut">Les fichiers dangereux y sont mis de côté : ils ne peuvent plus s’ouvrir, et vous pouvez les récupérer en cas d’erreur.</p>'}
<h3>Réglages</h3><ul class="chk set2"><li><span><b>Analyser ce qui arrive</b><small class="mut">Téléchargements, Bureau et clés USB</small></span><button class="tg ${S.avWatch ? 'on' : ''}" data-act="watch" aria-label="Analyser ce qui arrive" aria-pressed="${S.avWatch}"></button></li>
<li><span><b>Correctifs de sécurité automatiques</b><small class="mut">Ceux du système, une fois par jour ; votre mot de passe est demandé pour changer ce réglage</small></span><button class="tg ${prot.autoUpdates ? 'on' : ''}" data-act="auto" aria-label="Correctifs de sécurité automatiques" aria-pressed="${!!prot.autoUpdates}" ${busy ? 'disabled' : ''}></button></li>
<li><span><b>Analyse rapide automatique</b><small class="mut">En arrière-plan, jamais sur batterie</small></span><select data-every aria-label="Analyse rapide automatique">${[['off', 'Jamais'], ['day', 'Chaque jour'], ['week', 'Chaque semaine']].map(([v, t]) => `<option value="${v}" ${S.avEvery === v ? 'selected' : ''}>${t}</option>`).join('')}</select></li></ul>
<p class="mut foot">Moteur d’analyse : ClamAV, un logiciel libre. Aucun antivirus ne détecte tout : n’ouvrez que des fichiers dont vous connaissez l’origine, et gardez une sauvegarde sur un disque débranché.</p></div>`;
    w.body.querySelector('.sec')!.scrollTop = y;
  };

  /** Pendant une analyse, l'état change plusieurs fois par seconde : le bouton qui a le focus le garde. */
  const draw = () => {
    if (!w.el.isConnected) return;
    const a = document.activeElement as HTMLElement | null, k = a && w.body.contains(a) ? [a.dataset.act, a.dataset.v] : null;
    r();
    if (k?.[0]) w.body.querySelector<HTMLElement>(`[data-act="${k[0]}"]${k[1] ? `[data-v="${CSS.escape(k[1])}"]` : ''}`)?.focus({ preventScroll: true });
  };
  const work = async (id: string, f: () => Promise<unknown>, fail: string) => {
    busy = id; draw();
    try { await f(); } catch (e) { toast(fail, errText(e), 'error'); }
    busy = ''; await refreshSecurity(); draw();
  };
  const FIX: Record<string, [AdminAction, string[], string, string?]> = {
    fw: ['pare-feu', ['activer'], 'Pare-feu activé'], auto: ['maj-auto', ['oui'], 'Correctifs automatiques activés'], av: ['antivirus', ['maj'], 'Mise à jour demandée', 'Les signatures arrivent dans quelques minutes.']
  };
  const fix = (id: string) => {
    if (id === 'watch') { S.avWatch = true; saveS(); if (!inTauri()) demoSecurity.watch(true); return work('fixwatch', async () => { await setWatch(true); await new Promise(f => setTimeout(f, 300)); }, 'Surveillance impossible'); }
    const [action, args, done, more] = FIX[id];
    return work(`fix${id}`, async () => {
      await adminDo(action, id === 'av' && !SEC.av?.installed ? ['installer'] : args);
      if (!inTauri()) demoSecurity.protect(id === 'fw' ? 'firewall' : 'autoUpdates');
      toast(done, more);
    }, 'Action non effectuée');
  };

  w.body.onclick = e => {
    const t = (e.target as Element).closest<HTMLElement>('[data-act]'); if (!t) return;
    const v = t.dataset.v ?? '', q = SEC.av?.quarantine.find(x => x.id === v);
    switch (t.dataset.act) {
      case 'quick': void startScan('rapide'); break;
      case 'full': void startScan('complete'); break;
      case 'stop': cancelScan(); break;
      case 'isolate': void work('isolate', isolateFound, 'Mise en quarantaine incomplète'); break;
      case 'fix': void fix(v); break;
      case 'restore': ask(w.el, `Restaurer « ${q?.name} » ? L’antivirus le juge dangereux (${q?.threat}). Ne le faites que si vous êtes sûr de ce fichier : il ne sera plus signalé.`, null, () => void work(`restore${v}`, async () => toast('Fichier restauré', await restoreItem(v)), 'Restauration impossible')); break;
      case 'purge': ask(w.el, `Effacer définitivement « ${q?.name} » ? Il ne passera pas par la corbeille.`, null, () => void work(`purge${v}`, () => purgeItems([v]), 'Suppression impossible')); break;
      case 'purgeall': ask(w.el, 'Effacer définitivement tous les fichiers en quarantaine ? Ils ne passeront pas par la corbeille.', null, () => void work('purgeall', () => purgeItems(SEC.av!.quarantine.map(x => x.id)), 'Suppression impossible')); break;
      case 'auto': {
        const to = !SEC.prot?.autoUpdates;
        void work('auto', async () => { await adminDo('maj-auto', [to ? 'oui' : 'non']); if (!inTauri()) demoSecurity.protect('autoUpdates', to); }, 'Réglage non modifié');
        break;
      }
      case 'watch':
        S.avWatch = !S.avWatch; saveS(); if (!inTauri()) demoSecurity.watch(S.avWatch);
        void work('watch', async () => { await setWatch(S.avWatch); await new Promise(f => setTimeout(f, 300)); }, 'Surveillance impossible');
    }
  };
  w.body.addEventListener('change', e => { const t = e.target as HTMLSelectElement; if ('every' in t.dataset) { S.avEvery = t.value as typeof S.avEvery; saveS(); } });
  const off = on('security', () => { if (w.el.isConnected) draw(); else off(); });
  w.refresh = draw;
  r();
  void refreshSecurity();
}
