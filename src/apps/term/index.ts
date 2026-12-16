import './term.css';
import { $, h } from '../../core/dom';
import { fsRoot, node, fsChanged } from '../../fs/state';
import { clean, dir, txt, walk, type DirNode, type Path } from '../../fs/tree';
import { resolvePath } from '../../fs/path';
import { S, WALLS, saveS, type Theme } from '../../settings/state';
import { apply } from '../../settings/apply';
import { W, getApps, openApp, refreshApp, type Win } from '../../wm/wm';

/** Terminal simulé : commandes en français sur le système de fichiers du navigateur. */
export function initTerm(w: Win): void {
  let cwd: Path = [], hi = 0;
  const hist: string[] = [];
  w.body.innerHTML = `<div class="tm"><div class="out"></div><form><span class="ps"></span><input autocomplete="off" spellcheck="false" aria-label="Commande"></form></div>`;
  const tm = $('.tm', w.body), out = $('.out', w.body), inp = $<HTMLInputElement>('input', w.body), ps = $('.ps', w.body);
  const pr = (t: string, c?: string) => { const d = h('div', c); d.textContent = t; out.append(d); };
  const user = () => S.user.toLowerCase().normalize('NFD').replace(/[^\w]/g, '') || 'utilisateur';
  const prom = () => { ps.textContent = `${user()}@lumen:/${cwd.join('/')}$`; };
  const res = (a: string) => resolvePath(cwd, a);
  const here = () => node(cwd) as DirNode;
  const visible = () => { const A = getApps(); return Object.keys(A).filter(x => !A[x].hidden); };
  const C: Record<string, (a: string) => void> = {
    aide: () => pr('Commandes : aide, ls [dossier], cd <dossier>, cat <fichier>, mkdir <nom>, touch <nom>, rm <nom>, echo <texte>, date, ouvrir <appli>, theme clair|sombre|auto, infos, qui, clear'),
    ls: a => { const n = node(res(a)); if (!n || n.t !== 'dir') return pr('ls : dossier introuvable', 'err'); const k = Object.keys(n.c); pr(k.length ? k.map(x => n.c[x].t === 'dir' ? x + '/' : x).join('    ') : '(vide)'); },
    cd: a => { const p = a ? res(a) : []; const n = node(p); if (!n || n.t !== 'dir') return pr('cd : dossier introuvable', 'err'); cwd = p; },
    cat: a => { const n = node(res(a)); if (!n) return pr('cat : fichier introuvable', 'err'); if (n.t !== 'txt') return pr('cat : ce n’est pas un fichier texte', 'err'); pr(n.c || '(fichier vide)'); },
    mkdir: a => { const d = here(); if (!a) return pr('mkdir : nom manquant', 'err'); if (d.c[clean(a)]) return pr('mkdir : existe déjà', 'err'); d.c[clean(a)] = dir(); fsChanged(); },
    touch: a => { const d = here(); if (!a) return pr('touch : nom manquant', 'err'); if (!d.c[clean(a)]) d.c[clean(a)] = txt(''); fsChanged(); },
    rm: a => { const p = res(a), d = node(p.slice(0, -1)); if (!a || !d || d.t !== 'dir' || !d.c[p.at(-1)!]) return pr('rm : introuvable', 'err'); delete d.c[p.at(-1)!]; fsChanged(); },
    echo: a => pr(a),
    date: () => pr(new Date().toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'medium' })),
    clear: () => { out.innerHTML = ''; },
    qui: () => pr(S.user),
    infos: () => pr(`Lumen OS 1.0\nNoyau : navigateur web\nFenêtres ouvertes : ${Object.keys(W).length}\nThème : ${S.theme} · accent ${S.accent}\nFond d'écran : ${WALLS[S.wall].n}\nFichiers : ${walk(fsRoot(), [], []).length}`),
    theme: a => {
      const m = ({ clair: 'light', sombre: 'dark', auto: 'auto' } as Record<string, Theme>)[a];
      if (!m) return pr('Usage : theme clair|sombre|auto', 'err');
      S.theme = m; saveS(); apply(); refreshApp('settings'); pr('Thème : ' + a);
    },
    ouvrir: a => {
      const k = (a || '').toLowerCase(), A = getApps();
      const id = visible().find(x => x === k || A[x].n.toLowerCase() === k);
      if (!id) return pr('ouvrir : appli inconnue. Applis : ' + visible().map(x => A[x].n.toLowerCase()).join(', '), 'err');
      openApp(id);
    }
  };
  C.help = C.aide; C.dir = C.ls; C.cls = C.clear; C.open = C.ouvrir;
  $('form', w.body).onsubmit = e => {
    e.preventDefault();
    const v = inp.value.trim(); pr(ps.textContent + ' ' + v, 'cmd'); inp.value = '';
    if (v) {
      hist.push(v); hi = hist.length;
      const [c, ...r] = v.split(/\s+/);
      const f = Object.hasOwn(C, c.toLowerCase()) ? C[c.toLowerCase()] : undefined;
      f ? f(r.join(' ')) : pr(`${c} : commande introuvable. Tapez « aide ».`, 'err');
    }
    prom(); tm.scrollTop = tm.scrollHeight;
  };
  inp.onkeydown = e => {
    if (e.key === 'ArrowUp' && hi > 0) { inp.value = hist[--hi]; e.preventDefault(); }
    if (e.key === 'ArrowDown') { hi = Math.min(hist.length, hi + 1); inp.value = hist[hi] || ''; }
  };
  tm.onclick = () => { if (!getSelection()!.toString()) inp.focus(); };
  pr('Lumen OS — Terminal. Tapez « aide » pour la liste des commandes.', 'dim'); prom(); setTimeout(() => inp.focus(), 60);
}
