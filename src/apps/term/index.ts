import './term.css';
import { $, h } from '../../core/dom';
import { fs, removalKind, type Path } from '../../fs';
import { clean } from '../../fs/tree';
import { resolvePath } from '../../fs/path';
import { ask } from '../../wm/dialog';
import { S, WALLS, saveS, type Theme } from '../../settings/state';
import { apply } from '../../settings/apply';
import { W, getActive, getApps, openApp, refreshApp, type Win } from '../../wm/wm';

type Cmd = (a: string) => void | Promise<void>;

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
  const visible = () => { const A = getApps(); return Object.keys(A).filter(x => !A[x].hidden); };
  const C: Record<string, Cmd> = {
    aide: () => pr('Commandes : aide, ls [dossier], cd <dossier>, cat <fichier>, mkdir <nom>, touch <nom>, rm <nom>, echo <texte>, date, ouvrir <appli>, theme clair|sombre|auto, infos, qui, clear'),
    ls: async a => {
      const l = await fs().list(res(a)).catch(() => null);
      if (!l) return pr('ls : dossier introuvable', 'err');
      pr(l.length ? l.map(e => e.dir ? e.name + '/' : e.name).join('    ') : '(vide)');
    },
    cd: async a => { const p = a ? res(a) : []; const e = await fs().stat(p); if (!e || !e.dir) return pr('cd : dossier introuvable', 'err'); cwd = p; },
    cat: async a => {
      const p = res(a), e = await fs().stat(p);
      if (!e) return pr('cat : fichier introuvable', 'err');
      if (e.dir || e.image) return pr('cat : ce n’est pas un fichier texte', 'err');
      try { pr(await fs().readText(p) || '(fichier vide)'); } catch (err) { pr('cat : ' + (err as Error).message, 'err'); }
    },
    mkdir: async a => {
      if (!a) return pr('mkdir : nom manquant', 'err');
      const p = [...cwd, clean(a)];
      if (await fs().stat(p)) return pr('mkdir : existe déjà', 'err');
      try { await fs().mkdir(p); } catch (err) { pr('mkdir : ' + (err as Error).message, 'err'); }
    },
    touch: async a => {
      if (!a) return pr('touch : nom manquant', 'err');
      const p = [...cwd, clean(a)];
      if (!(await fs().stat(p))) try { await fs().writeText(p, ''); } catch (err) { pr('touch : ' + (err as Error).message, 'err'); }
    },
    rm: async a => {
      const p = res(a);
      if (!a || !p.length || !(await fs().stat(p))) return pr('rm : introuvable', 'err');
      const n = p.at(-1)!, toTrash = removalKind(p) === 'trash';
      // Toute suppression demande une confirmation.
      await new Promise<void>(done => ask(w.el, toTrash ? `Envoyer « ${n} » à la corbeille ?` : `Supprimer définitivement « ${n} » ?`, null, async () => {
        try { pr((await fs().remove(p)) === 'trash' ? `rm : « ${n} » envoyé à la corbeille` : `rm : « ${n} » supprimé`); }
        catch (err) { pr('rm : ' + (err as Error).message, 'err'); }
        done();
      }, () => { pr('rm : annulé', 'dim'); done(); }));
    },
    echo: a => pr(a),
    date: () => pr(new Date().toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'medium' })),
    clear: () => { out.innerHTML = ''; },
    qui: () => pr(S.user),
    infos: () => pr(`Lumen OS 1.0\nNoyau : navigateur web\nFenêtres ouvertes : ${Object.keys(W).length}\nThème : ${S.theme} · accent ${S.accent}\nFond d'écran : ${WALLS[S.wall].n}\nStockage : ${fs().label}`),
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
  let busy = false;
  $('form', w.body).onsubmit = async e => {
    e.preventDefault();
    if (busy) return;
    const v = inp.value.trim(); pr(ps.textContent + ' ' + v, 'cmd'); inp.value = '';
    if (v) {
      hist.push(v); hi = hist.length;
      const [c, ...r] = v.split(/\s+/);
      const f = Object.hasOwn(C, c.toLowerCase()) ? C[c.toLowerCase()] : undefined;
      busy = true;
      try { f ? await f(r.join(' ')) : pr(`${c} : commande introuvable. Tapez « aide ».`, 'err'); }
      finally { busy = false; }
    }
    prom(); tm.scrollTop = tm.scrollHeight;
    // Une boîte de confirmation a pu prendre le focus : on le rend à la ligne de commande.
    if (getActive() === w) inp.focus();
  };
  inp.onkeydown = e => {
    if (e.key === 'ArrowUp' && hi > 0) { inp.value = hist[--hi]; e.preventDefault(); }
    if (e.key === 'ArrowDown') { hi = Math.min(hist.length, hi + 1); inp.value = hist[hi] || ''; }
  };
  tm.onclick = () => { if (!getSelection()!.toString()) inp.focus(); };
  pr('Lumen OS — Terminal. Tapez « aide » pour la liste des commandes.', 'dim'); prom(); setTimeout(() => inp.focus(), 60);
}
