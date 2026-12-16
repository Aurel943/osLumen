import { $, h } from '../../core/dom';
import { fs, removalKind, type Path } from '../../fs';
import { clean } from '../../fs/tree';
import { resolvePath } from '../../fs/path';
import { ask } from '../../wm/dialog';
import { S, WALLS, saveS, type Theme } from '../../settings/state';
import { apply } from '../../settings/apply';
import { W, getActive, getApps, openApp, refreshApp, type Win } from '../../wm/wm';
import { openFile } from '../openFile';
import { readInfo, bytes, duration } from '../../system/info';
import { complete } from './complete';

type Cmd = (a: string) => void | Promise<void>;

/** Terminal du mode navigateur : commandes en français sur le système de fichiers de Lumen. */
export function initSimTerm(w: Win): void {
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
    aide: () => pr([
      'Fichiers   ls [dossier] · cd <dossier> · pwd · arbre [dossier] · cat <fichier>',
      '           mkdir <nom> · touch <nom> · cp <source> <destination> · mv <source> <destination> · rm <nom>',
      'Système    systeme · infos · date · qui · historique',
      'Lumen      ouvrir <appli ou fichier> · theme clair|sombre|auto · echo <texte> · clear',
      'Clavier    Tab : compléter · ↑ ↓ : historique · Ctrl + L : effacer · Ctrl + C : annuler la ligne'
    ].join('\n')),
    pwd: () => pr('/' + cwd.join('/')),
    historique: () => pr(hist.map((c, i) => String(i + 1).padStart(4) + '  ' + c).join('\n') || '(vide)'),
    arbre: async a => {
      const base = a ? res(a) : cwd, e = await fs().stat(base);
      if (!e || !e.dir) return pr('arbre : dossier introuvable', 'err');
      const lines = ['/' + base.join('/')];
      const walk = async (p: Path, pre: string, depth: number) => {
        const l = await fs().list(p).catch(() => []);
        for (const [i, x] of l.entries()) {
          const last = i === l.length - 1;
          lines.push(pre + (last ? '└── ' : '├── ') + x.name + (x.dir ? '/' : ''));
          if (x.dir && depth < 3) await walk([...p, x.name], pre + (last ? '    ' : '│   '), depth + 1);
        }
      };
      await walk(base, '', 1); pr(lines.join('\n'));
    },
    cp: async a => {
      const [s1, d1] = a.split(/\s+/);
      if (!s1 || !d1) return pr('Usage : cp <source> <destination>', 'err');
      const src = res(s1), e = await fs().stat(src);
      if (!e) return pr('cp : source introuvable', 'err');
      if (e.dir) return pr('cp : la copie de dossiers n’est pas prise en charge', 'err');
      const de = await fs().stat(res(d1));
      const to = de?.dir ? [...res(d1), src.at(-1)!] : res(d1);
      if (await fs().stat(to)) return pr('cp : « ' + to.at(-1) + ' » existe déjà', 'err');
      try { e.image ? await fs().writeImage(to, await fs().readImage(src)) : await fs().writeText(to, await fs().readText(src)); }
      catch (err) { pr('cp : ' + (err as Error).message, 'err'); }
    },
    mv: async a => {
      const [s1, d1] = a.split(/\s+/);
      if (!s1 || !d1) return pr('Usage : mv <source> <destination>', 'err');
      const src = res(s1);
      if (!src.length || !(await fs().stat(src))) return pr('mv : source introuvable', 'err');
      const dst = res(d1), de = await fs().stat(dst);
      try {
        if (de?.dir) await fs().move(src, dst);
        else {
          const dir = dst.slice(0, -1), pe = await fs().stat(dir);
          if (!pe?.dir) return pr('mv : dossier de destination introuvable', 'err');
          if (de) return pr('mv : « ' + dst.at(-1) + ' » existe déjà', 'err');
          const name = clean(dst.at(-1)!);
          if (dir.join('/') !== src.slice(0, -1).join('/')) await fs().move(src, dir);
          await fs().rename([...dir, src.at(-1)!], name);
        }
      } catch (err) { pr('mv : ' + (err as Error).message, 'err'); }
    },
    systeme: async () => {
      const i = await readInfo().catch(() => null);
      if (!i) return pr('systeme : mesure indisponible', 'err');
      const mem = i.memTotal ? (i.source === 'système' && i.memUsed !== null ? `${bytes(i.memUsed)} / ${bytes(i.memTotal)}` : '≈ ' + bytes(i.memTotal)) : 'masquée par le navigateur';
      const logo = ['    .--.    ', ' .-(    )-. ', '(__________)', '  ʟᴜᴍᴇɴ  ᴏꜱ ', '            '];
      const rows = [
        `${user()}@lumen`,
        `Système    ${i.os} (via ${i.source === 'système' ? 'l’appli de bureau' : 'le navigateur'})`,
        `Processeur ${i.cores} cœur${i.cores > 1 ? 's' : ''}`,
        `Mémoire    ${mem}`,
        `Batterie   ${i.battery ? `${i.battery.level} %${i.battery.charging ? ' (en charge)' : ''}` : 'inconnue'}`,
        `Réseau     ${i.online ? 'en ligne' : 'hors ligne'}${i.link ? ' · ' + i.link : ''}`,
        `Session    ${duration(i.uptime)}`,
        `Stockage   ${fs().label}`
      ];
      pr(rows.map((r, k) => (logo[k] ?? ' '.repeat(12)) + '  ' + r).join('\n'));
    },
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
    ouvrir: async a => {
      const k = (a || '').toLowerCase(), A = getApps();
      const id = visible().find(x => x === k || A[x].n.toLowerCase() === k);
      if (id) return void openApp(id);
      const p = res(a || ''), e = a ? await fs().stat(p) : null;
      if (e && !e.dir) return void openFile(p);
      if (e?.dir) return void openApp('files', p);
      pr('ouvrir : appli ou fichier inconnu. Applis : ' + visible().map(x => A[x].n.toLowerCase()).join(', '), 'err');
    }
  };
  C.help = C.aide; C.dir = C.ls; C.cls = C.clear; C.open = C.ouvrir; C.history = C.historique; C.tree = C.arbre; C.neofetch = C.systeme; C.sysinfo = C.systeme; C.move = C.mv; C.copy = C.cp;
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
  inp.onkeydown = async e => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const v = inp.value, r = await complete(v, Object.keys(C), cwd);
      if (inp.value !== v) return;
      if (r.value !== v) inp.value = r.value;
      else if (r.options.length > 1) { pr(ps.textContent + ' ' + v, 'cmd'); pr(r.options.join('    ')); tm.scrollTop = tm.scrollHeight; }
      return;
    }
    if (e.ctrlKey && e.key.toLowerCase() === 'l') { e.preventDefault(); out.innerHTML = ''; return; }
    if (e.ctrlKey && e.key.toLowerCase() === 'c' && !getSelection()!.toString()) { e.preventDefault(); pr(ps.textContent + ' ' + inp.value + '^C', 'cmd'); inp.value = ''; return; }
    if (e.key === 'ArrowUp' && hi > 0) { inp.value = hist[--hi]; e.preventDefault(); }
    if (e.key === 'ArrowDown') { hi = Math.min(hist.length, hi + 1); inp.value = hist[hi] || ''; }
  };
  tm.onclick = () => { if (!getSelection()!.toString()) inp.focus(); };
  pr('Lumen OS — Terminal. Tapez « aide » pour la liste des commandes.', 'dim'); prom(); setTimeout(() => inp.focus(), 60);
}
