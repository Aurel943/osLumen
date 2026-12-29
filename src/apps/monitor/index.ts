import './monitor.css';
import { esc } from '../../core/dom';
import { on } from '../../core/bus';
import { W, close, focus, getApps, restore, type Win } from '../../wm/wm';
import { bytes, duration, killProcess, type SysInfo } from '../../system/info';
import { ask } from '../../wm/dialog';
import { toast } from '../../shell/toast';
import { lastInfo } from '../../system/live';
import { DOWNLOAD_URL } from '../../system/download';
import { clearJournal, journal, journalText } from '../../core/journal';

const N = 60;
/** Courbe SVG des N dernières valeurs (0 à 100). */
const spark = (v: number[]) => {
  const pts = v.map((y, i) => `${(i + N - v.length) * (100 / (N - 1))},${40 - y * .38}`).join(' ');
  return `<svg class="spark" viewBox="0 0 100 40" preserveAspectRatio="none"><polyline points="${pts}" vector-effect="non-scaling-stroke"/></svg>`;
};
const bar = (pct: number | null) => `<div class="bar"><i style="width:${pct === null ? 0 : Math.min(100, Math.max(0, pct)).toFixed(1)}%"></i></div>`;
const hhmm = (t: number) => new Date(t).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
/** Journal des erreurs : les 50 plus récentes, à copier dans un rapport de bogue. */
const journalHTML = () => {
  const j = journal();
  return `<h3>Journal des erreurs <span>${j.length || 'aucune'}</span></h3>${j.length
    ? `<div class="tbl">${j.slice(0, 50).map(e => `<div class="tr jl"><span class="mut">${hhmm(e.t)}</span><span>${esc(e.src)}</span><span class="msg" title="${esc(e.msg)}">${esc(e.msg)}</span></div>`).join('')}</div><p class="jbtn"><button data-jcopy>Copier le journal</button><button data-jclear>Effacer</button></p>`
    : '<div class="tbl"><p class="mut">Aucune erreur depuis le dernier effacement.</p></div>'}`;
};
const pct = (n: number | null) => (n === null ? '—' : Math.round(n) + ' %');

/** Moniteur système : processeur, mémoire, stockage, batterie, réseau, fenêtres et processus. */
export function initMonitor(w: Win): void {
  const cpuH: number[] = [], memH: number[] = [];
  let prev: { rx: number; tx: number; t: number } | null = null, rate: [number, number] | null = null;
  let alive = true;

  const render = (i: SysInfo | null) => {
    if (!i) { w.body.innerHTML = '<div class="mon"><p class="mut">Mesure en cours…</p></div>'; return; }
    const memP = i.memTotal && i.memUsed !== null && i.source === 'système' ? i.memUsed / i.memTotal * 100 : null;
    const diskUsed = i.diskTotal !== null && i.diskFree !== null ? i.diskTotal - i.diskFree : null;
    const diskP = i.diskTotal ? (diskUsed ?? 0) / i.diskTotal * 100 : null;
    const b = i.battery;
    const web = i.source === 'navigateur';
    const apps = getApps();
    const wins = Object.values(W);
    w.body.innerHTML = `<div class="mon">
<div class="grid">
  <section><h4>${web ? 'Charge de la page' : 'Processeur'}</h4><b class="big">${pct(i.cpu)}</b>${spark(cpuH)}<small>${esc(i.cpuName)} · ${i.cores} cœur${i.cores > 1 ? 's' : ''}</small></section>
  <section><h4>Mémoire</h4>${web
    ? `<b class="big">${i.memTotal ? '≈ ' + bytes(i.memTotal) : '—'}</b><small>sur l'appareil${i.memUsed !== null ? ` · ${bytes(i.memUsed)} utilisés par Lumen` : ''}</small>`
    : `<b class="big">${pct(memP)}</b>${spark(memH)}<small>${bytes(i.memUsed)} sur ${bytes(i.memTotal)}</small>`}</section>
  <section><h4>${web ? 'Stockage du navigateur' : 'Disque'}</h4><b class="big">${bytes(diskUsed)}</b>${bar(diskP)}<small>${i.diskFree !== null ? bytes(i.diskFree) + ' libres' : 'inconnu'}${i.diskTotal ? ' sur ' + bytes(i.diskTotal) : ''}</small></section>
  <section><h4>Batterie</h4><b class="big">${b ? b.level + ' %' : web ? '—' : 'Secteur'}</b>${bar(b ? b.level : null)}<small>${b ? (b.charging ? 'En charge' : 'Sur batterie') : web ? 'Non communiquée par ce navigateur' : 'Aucune batterie détectée'}</small></section>
  <section><h4>Réseau</h4><b class="big ${i.online ? 'ok' : 'ko'}">${i.online ? 'En ligne' : 'Hors ligne'}</b><small>${rate ? `↓ ${bytes(rate[0])}/s · ↑ ${bytes(rate[1])}/s` : i.link ? 'Connexion : ' + esc(i.link) : web ? 'Débit masqué par le navigateur' : 'Mesure du débit…'}</small></section>
  <section><h4>Système</h4><b class="big sm">${esc(i.os)}</b><small>${esc(i.host)} · ${web ? 'page ouverte depuis' : 'allumé depuis'} ${duration(i.uptime)}</small></section>
</div>
<h3>Fenêtres de Lumen <span>${wins.length}</span></h3>
<div class="tbl">${wins.length ? wins.map(x => `<div class="tr"><span>${esc(apps[x.app]?.n ?? x.app)}</span><span class="mut">${$t(x) !== apps[x.app]?.n ? esc($t(x)) : ''}</span><button data-go="${x.id}">Afficher</button><button data-end="${x.id}" class="danger">Fin de tâche</button></div>`).join('') : '<p class="mut">Aucune fenêtre ouverte.</p>'}</div>
${web ? `<p class="note">Dans un navigateur, le processeur, le débit et les autres programmes sont masqués pour protéger votre vie privée. <a href="${DOWNLOAD_URL}" target="_blank" rel="noopener">Lumen OS installé</a> affiche les vraies mesures de l’ordinateur.</p>`
    : `<h3>Processus de l’ordinateur <span>les plus actifs</span></h3><div class="tbl">${i.procs.map(p => `<div class="tr pr"><span title="Processus n° ${p.pid}">${esc(p.name)}</span><span>${p.cpu.toFixed(1)} %</span><span>${bytes(p.mem)}</span>${p.killable ? `<button data-kill="${p.pid}" data-name="${esc(p.name)}" class="danger" aria-label="Arrêter ${esc(p.name)}">Arrêter</button>` : '<span class="mut" title="Processus du système, d’un autre utilisateur ou de Lumen OS">—</span>'}</div>`).join('')}</div>`}
${journalHTML()}
</div>`;
  };
  const $t = (x: Win) => x.el.querySelector('.tt')?.textContent ?? '';

  // Les mesures arrivent toutes les 2 secondes : ni le bouton choisi au clavier, ni un clic commencé, ni un texte sélectionné ne sont perdus.
  let appui = false, retard = false;
  const cle = (b: HTMLElement) => JSON.stringify({ ...b.dataset });
  const redessiner = (i: SysInfo | null) => {
    if (w.el.classList.contains('min')) return;
    const s = getSelection();
    if (appui || (s && !s.isCollapsed && w.body.contains(s.anchorNode))) { retard = true; return; }
    const y = w.body.scrollTop, a = document.activeElement as HTMLElement | null, k = a && w.body.contains(a) ? cle(a) : '';
    render(i); w.body.scrollTop = y;
    if (k) [...w.body.querySelectorAll<HTMLElement>('button,a')].find(b => cle(b) === k)?.focus({ preventScroll: true });
  };
  const lache = () => { if (!appui) return; appui = false; if (retard) { retard = false; setTimeout(() => { if (alive && w.el.isConnected) redessiner(lastInfo()); }); } };
  w.body.addEventListener('pointerdown', () => { appui = true; });
  addEventListener('pointerup', lache); addEventListener('pointercancel', lache);

  const feed = (i: SysInfo) => {
    if (!alive) return;
    if (i.cpu !== null) { cpuH.push(i.cpu); if (cpuH.length > N) cpuH.shift(); }
    if (i.memTotal && i.memUsed !== null) { memH.push(i.memUsed / i.memTotal * 100); if (memH.length > N) memH.shift(); }
    if (i.netRx !== null && i.netTx !== null) {
      const t = performance.now();
      if (prev && t > prev.t) rate = [Math.max(0, i.netRx - prev.rx) / ((t - prev.t) / 1000), Math.max(0, i.netTx - prev.tx) / ((t - prev.t) / 1000)];
      prev = { rx: i.netRx, tx: i.netTx, t };
    }
    redessiner(i);
  };
  const abos = [on('sys', feed), on('wm:change', () => { if (alive && w.el.isConnected) redessiner(lastInfo()); }),
    on('journal', () => { if (alive && w.el.isConnected) redessiner(lastInfo()); })];
  // Fenêtre fermée : plus rien ne tourne pour elle.
  w.onclose = () => { alive = false; abos.forEach(f => f()); removeEventListener('pointerup', lache); removeEventListener('pointercancel', lache); };
  w.body.onclick = e => {
    const t = (e.target as Element).closest<HTMLElement>('button'); if (!t) return;
    if ('jcopy' in t.dataset) {
      navigator.clipboard.writeText(journalText()).then(() => toast('Journal copié', 'Collez-le dans votre rapport de bogue.'), () => toast('Copie impossible', 'Le presse-papiers est indisponible.'));
      return;
    }
    if ('jclear' in t.dataset) { clearJournal(); return; }
    if (t.dataset.kill) {
      const p = { pid: +t.dataset.kill, name: t.dataset.name ?? '' };
      ask(w.el, `Arrêter « ${p.name} » ? Les données non enregistrées de ce programme seront perdues.`, null, () => {
        killProcess(p).then(() => toast('Processus arrêté', p.name), err => toast('Arrêt impossible', `${p.name} : ${(err as Error).message}`));
      });
      return;
    }
    const x = W[t.dataset.go ?? t.dataset.end ?? ''];
    if (!x) return;
    if (t.dataset.end) close(x); else { restore(x); focus(x); }
  };
  const first = lastInfo();
  if (first) feed(first); else render(null);
}
