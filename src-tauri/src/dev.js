// ---------- Outils de développement de Lumen (F12) ----------
// Panneau en français, dans la page : console, éléments et règles CSS, réseau, performances, stockage, audit et code source.
// L'Inspecteur web complet du moteur (débogueur, points d'arrêt, chronologies) s'ouvre avec Ctrl+Maj+I.
// DEV (défini avant) : mode développeur activé dans les Réglages ; la console est alors capturée dès le chargement.

try { performance.setResourceTimingBufferSize(3000); } catch (_) {}

// ----- Journal de la console -----
const journal = [], debut = Date.now();
let capture = false, devMaj = () => {};
const noter = (n, a) => {
  journal.push({ n, t: Date.now() - debut, a });
  if (journal.length > 1500) journal.splice(0, journal.length - 1500);
  devMaj('console');
};
function capturer() {
  if (capture) return;
  capture = true;
  for (const n of ['log', 'info', 'warn', 'error', 'debug']) {
    const o = console[n];
    if (typeof o !== 'function') continue;
    console[n] = function (...a) { noter(n, a); return o.apply(this, a); };
  }
  const o = console.clear;
  console.clear = function () { journal.length = 0; devMaj('console'); return o && o.apply(this); };
}
if (DEV) capturer();
addEventListener('error', e => {
  const c = e.target;
  if (c && c !== window && c.nodeType === 1) noter('error', [`Échec du chargement de ${c.localName} : ${c.currentSrc || c.src || c.href || ''}`]);
  else noter('error', [e.error instanceof Error ? e.error : (e.message || 'Erreur') + (e.filename ? `\n    à ${e.filename}:${e.lineno}:${e.colno}` : '')]);
}, true);
addEventListener('unhandledrejection', e => noter('error', ['Promesse rejetée sans traitement :', e.reason]));
addEventListener('securitypolicyviolation', e => noter('warn', [`Bloqué par la politique de sécurité (CSP) : ${e.violatedDirective} ${e.blockedURI || ''}`]));

// ----- Petits utilitaires -----
const SVGNS = 'http://www.w3.org/2000/svg';
const cree = (tag, props, ...enfants) => {
  const e = document.createElement(tag);
  if (props) for (const k in props) {
    const v = props[k];
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e[k] = v;
    else if (k === 'value') e.value = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of enfants.flat(9)) if (c != null && c !== false) e.append(c instanceof Node ? c : String(c));
  return e;
};
const ICO = {
  viser: 'M4 9V5h4M16 4h4v4M4 15v5h4M12 11l8 3.2-3.6 1.4-1.4 3.6z',
  contours: 'M4 4h16v16H4zM4 10h16M10 10v10',
  edition: 'M5 19l1-4L16 5l3 3L9 18zM14 7l3 3',
  css: 'M5 5l14 14M7 4h11l-1.2 12M6.4 8.5l.8 8.5L12 19l2.5-.8',
  appareil: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2',
  inspecteur: 'M10 4.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11zM14 14l6 6M8 10h4',
  bas: 'M4 4h16v16H4zM4 14h16',
  droite: 'M4 4h16v16H4zM14 4v16',
  fermer: 'M6 6l12 12M18 6L6 18',
  copier: 'M9 9h10v10H9zM5 15V5h10',
  suppr: 'M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12',
  vider: 'M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16zM6.5 17.5l11-11',
  rejouer: 'M19 12a7 7 0 1 1-2-4.9M19 4.5V8h-3.5',
};
const ico = n => {
  const s = document.createElementNS(SVGNS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  const p = document.createElementNS(SVGNS, 'path');
  p.setAttribute('d', ICO[n]);
  s.append(p);
  return s;
};
const virg = (n, d) => n.toFixed(d).replace('.', ',');
const oct = n => n == null || !isFinite(n) ? '—' : n < 1024 ? Math.round(n) + ' o' : n < 1048576 ? virg(n / 1024, 1) + ' Ko' : virg(n / 1048576, 2) + ' Mo';
const dur = n => n == null || !isFinite(n) || n < 0 ? '—' : n < 1000 ? Math.round(n) + ' ms' : virg(n / 1000, 2) + ' s';
const court = (s, n) => s.length > n ? s.slice(0, n) + '…' : s;
const NOUS = e => !!e && (e === (dev && dev.hote) || e === lect);

// ----- État du panneau -----
let dev = null;
const ETAT = { onglet: 'console', dock: 'bas', haut: 320, large: 460, niveau: 'tout', cherche: '', reseauType: 'Tout', reseauCherche: '', tri: 'debut', req: null,
  stylesTous: false, stylesFiltre: '', contours: false, edition: false, sanscss: false, audit: null, src: null, hist: [], histI: 0 };
let choix = null, viser = false, lcp = null, cls = null;
const ouverts = new WeakSet();

const DCSS = `:host{all:initial}
*{box-sizing:border-box}
.panneau{position:fixed;pointer-events:auto;display:flex;flex-direction:column;background:#1d1f24;color:#e3e5e8;font:12px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;box-shadow:0 -6px 24px rgba(0,0,0,.35);color-scheme:dark}
.panneau.bas{border-top:1px solid #3a3d45}.panneau.droite{border-left:1px solid #3a3d45}
.poignee{position:absolute;z-index:3}.bas .poignee{left:0;right:0;top:-3px;height:7px;cursor:ns-resize}.droite .poignee{top:0;bottom:0;left:-3px;width:7px;cursor:ew-resize}
.tete{display:flex;align-items:center;gap:2px;padding:0 6px;background:#25282e;border-bottom:1px solid #353840;min-height:34px;flex-wrap:wrap}
.marque{font-weight:700;color:#ff8a5c;padding:0 8px 0 4px;letter-spacing:.02em}
.onglet{border:0;background:none;color:#aab0ba;font:inherit;padding:8px 10px;cursor:pointer;border-bottom:2px solid transparent;white-space:nowrap}
.onglet:hover{color:#fff}.onglet.on{color:#fff;border-bottom-color:#ff8a5c}
.badge{display:inline-block;min-width:16px;padding:0 4px;margin-left:5px;border-radius:8px;background:#e5484d;color:#fff;font-size:10px;text-align:center}
.badge.warn{background:#d9a514;color:#1d1f24}
.vide{flex:1}
.outil{display:inline-flex;align-items:center;justify-content:center;gap:4px;border:0;background:none;color:#aab0ba;border-radius:6px;padding:5px;cursor:pointer;font:inherit}
.outil:hover{background:#353840;color:#fff}.outil.on{color:#ff8a5c;background:rgba(255,138,92,.12)}
svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;flex:none}
.corps{flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden}
.barre{display:flex;align-items:center;gap:6px;padding:5px 8px;border-bottom:1px solid #30333a;flex-wrap:wrap}
.barre .vide{flex:1}
input,select,textarea{font:inherit;color:inherit;background:#15171b;border:1px solid #3a3d45;border-radius:6px;padding:3px 7px;outline:none}
input:focus,textarea:focus,select:focus{border-color:#ff8a5c}
button.b{font:inherit;color:#e3e5e8;background:#30333a;border:1px solid #42464f;border-radius:6px;padding:3px 9px;cursor:pointer}
button.b:hover{background:#3a3e47}button.b.on{border-color:#ff8a5c;color:#ff8a5c}button.b.rouge{color:#ff8b8b}
.filtres button{font:inherit;border:0;background:none;color:#aab0ba;padding:3px 8px;border-radius:5px;cursor:pointer}
.filtres button.on{background:#353840;color:#fff}
.defile{flex:1;min-height:0;overflow:auto}
.mono,.c,.n,.src,.v-obj,.regle{font:11.5px/1.5 ui-monospace,"SF Mono",Menlo,Consolas,monospace}
.mut{color:#868c96}
.toast{position:absolute;right:12px;bottom:12px;background:#ff8a5c;color:#1d1f24;font-weight:600;padding:5px 12px;border-radius:7px;pointer-events:none;z-index:5}
/* Console */
.c{display:flex;gap:6px;padding:3px 10px;border-bottom:1px solid #2a2d33;white-space:pre-wrap;word-break:break-word}
.c-ico{width:12px;flex:none;color:#868c96}.c-corps{flex:1;min-width:0}.c-t{color:#6b717b;flex:none;font-size:10.5px}
.c.warn{background:#332b12;color:#f4d27a;border-color:#4a3e17}.c.err{background:#3a1d20;color:#ff9b9b;border-color:#542a2e}
.c.info{color:#9cc4ff}.c.debug{color:#9aa0a8}.c.in{color:#9aa0a8}.c.out .c-ico{color:#ff8a5c}
.saisie{display:flex;gap:6px;align-items:flex-start;padding:4px 10px;border-top:1px solid #30333a}
.saisie span{color:#ff8a5c;font:12px ui-monospace,Menlo,monospace;padding-top:3px}
.saisie textarea{flex:1;resize:none;border:0;background:none;padding:2px 0;font:11.5px/1.5 ui-monospace,Menlo,monospace;min-height:20px;max-height:140px}
.v-str{color:#f29e74}.c-corps>.v-str{color:inherit}.v-num{color:#a48cff}.v-nul{color:#868c96}.v-fn{color:#7cc4fa;font-style:italic}.v-err{color:#ff9b9b}
.v-el{color:#7cc4fa;cursor:pointer;text-decoration:underline dotted}
.v-obj{display:inline-block;vertical-align:top}.v-obj summary{cursor:pointer;color:#d0d4da}.v-obj summary::marker{color:#868c96}
.v-k{padding-left:16px}.cle{color:#c58af9}
/* Éléments */
.deux{flex:1;min-height:0;display:flex}.deux>*{min-width:0}
.arbre{flex:1.1;overflow:auto;padding:4px 0;border-right:1px solid #30333a}
.n{white-space:nowrap;padding:1px 8px 1px 0;cursor:default}
.n:hover{background:#2a2d34}.n.sel{background:#2f3a52}
.tri{display:inline-block;width:14px;color:#868c96;cursor:pointer;text-align:center}
.tag{color:#7cc4fa}.an{color:#c58af9}.av{color:#f29e74}.txt{color:#d0d4da}.cmt{color:#6b9955}.dt{color:#868c96}.kw{color:#ff7ab2}.nb{color:#a48cff}
.detail{flex:1;overflow:auto;padding:8px 12px}
.detail h3{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#868c96;margin:14px 0 6px}
.chemin{display:flex;flex-wrap:wrap;gap:2px;font:11px ui-monospace,Menlo,monospace}
.chemin span{cursor:pointer;color:#aab0ba;padding:1px 4px;border-radius:4px}.chemin span:hover{background:#353840;color:#fff}.chemin span.sel{color:#7cc4fa}
.actions{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px}
.bm{border:1px dashed #6b717b;padding:4px 6px;text-align:center;position:relative;font:10.5px ui-monospace,Menlo,monospace}
.bm.marge{background:rgba(246,178,107,.18)}.bm.bord{background:rgba(255,229,153,.16)}.bm.remp{background:rgba(147,196,125,.2)}.bm.contenu{background:rgba(111,168,220,.28);padding:8px;border-style:solid}
.bm-n{position:absolute;left:5px;top:2px;color:#a8adb6;font-family:system-ui,sans-serif}
.bm-m{display:flex;align-items:center;justify-content:space-between;gap:6px}.bm-m>.bm{flex:1}
.prop{display:flex;gap:8px;padding:1px 0;font:11.5px ui-monospace,Menlo,monospace;align-items:center}
.prop .pn{color:#c58af9;min-width:150px}.prop .pv{color:#e3e5e8;cursor:text;word-break:break-all}.prop .pv:hover{background:#2a2d34}
.prop input{flex:1;padding:0 4px;font:inherit}
.pastille{display:inline-block;width:10px;height:10px;border-radius:2px;border:1px solid #888;vertical-align:-1px;margin-right:4px}
.regle{background:#22252b;border:1px solid #30333a;border-radius:6px;padding:6px 8px;margin-bottom:6px}
.regle .sel{color:#7cc4fa}.regle .ori{float:right;color:#6b717b;font-family:system-ui,sans-serif}
.regle .barre-d{text-decoration:line-through;opacity:.55}
/* Réseau */
table{width:100%;border-collapse:collapse}
th{position:sticky;top:0;background:#25282e;text-align:left;font-weight:500;color:#aab0ba;padding:4px 8px;border-bottom:1px solid #353840;cursor:pointer;white-space:nowrap}
td{padding:3px 8px;border-bottom:1px solid #2a2d33;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:0}
tr:hover td{background:#252830}tr.sel td{background:#2f3a52}
td.nom{width:38%}td.ty{width:10%}td.ta,td.du{width:9%;text-align:right}td.ca{width:34%}
.cascade{position:relative;height:10px}.cascade i{position:absolute;top:1px;height:8px;border-radius:2px;background:#4b8ff0;min-width:2px}.cascade i.att{background:#3ab07a}
.resume{padding:5px 10px;border-top:1px solid #30333a;color:#aab0ba}
.req{border-top:1px solid #30333a;padding:8px 12px;max-height:45%;overflow:auto;background:#1a1c21}
.kv{display:grid;grid-template-columns:150px 1fr;gap:2px 10px}.kv>:nth-child(odd){color:#868c96}.kv>:nth-child(even){word-break:break-all}
.phase{display:grid;grid-template-columns:130px 1fr 70px;gap:8px;align-items:center;margin:2px 0}
.phase .bar{height:8px;background:#2a2d33;border-radius:3px;position:relative}.phase .bar i{position:absolute;top:0;bottom:0;border-radius:3px}
/* Performances */
.cartes{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;padding:10px}
.carte{background:#25282e;border:1px solid #30333a;border-radius:8px;padding:8px 10px}
.carte b{display:block;font-size:20px;font-weight:600;margin-top:2px}.carte small{color:#868c96}
.bon b{color:#3dd68c}.moyen b{color:#f4c542}.mauvais b{color:#ff6b6b}
.sect{padding:0 10px 10px}.sect h3{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#868c96;margin:10px 0 6px}
.pile{display:flex;height:16px;border-radius:4px;overflow:hidden;background:#2a2d33}.pile i{height:100%}
.leg{display:flex;flex-wrap:wrap;gap:4px 14px;margin-top:6px;color:#aab0ba}.leg span::before{content:"";display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:5px;background:var(--c)}
canvas{width:100%;height:70px;background:#15171b;border-radius:6px;display:block}
/* Stockage */
.stk h3{display:flex;align-items:center;gap:8px;font-size:12px;color:#e3e5e8;margin:12px 0 6px}
.stk h3 small{color:#868c96;font-weight:400}
.stk td input{width:100%;border:0;background:none;padding:0;font:11.5px ui-monospace,Menlo,monospace}
.stk td input:focus{background:#15171b}
.stk td.x{width:30px;max-width:30px;text-align:center}
/* Audit */
.scores{display:flex;flex-wrap:wrap;gap:14px;padding:12px}
.score{display:flex;align-items:center;gap:8px}.score .rond{width:46px;height:46px;border-radius:50%;display:grid;place-items:center;font-weight:700;font-size:14px;border:3px solid}
.score.bon .rond{border-color:#3dd68c;color:#3dd68c}.score.moyen .rond{border-color:#f4c542;color:#f4c542}.score.mauvais .rond{border-color:#ff6b6b;color:#ff6b6b}
.ctl{padding:5px 12px;border-bottom:1px solid #2a2d33}
.ctl>div{display:flex;gap:8px;align-items:baseline}.ctl .et{width:14px;flex:none;font-weight:700}
.ctl.ok .et{color:#3dd68c}.ctl.av .et{color:#f4c542}.ctl.ko .et{color:#ff6b6b}.ctl.in .et{color:#7cc4fa}
.ctl ul{margin:3px 0 0 22px;padding:0}.ctl li{cursor:pointer;color:#aab0ba;font:11px ui-monospace,Menlo,monospace}.ctl li:hover{color:#fff}
.palette{display:flex;flex-wrap:wrap;gap:6px;padding:6px 12px 12px}
.coul{display:flex;align-items:center;gap:6px;background:#25282e;border-radius:6px;padding:3px 8px 3px 3px;cursor:pointer;font:11px ui-monospace,Menlo,monospace}
.coul i{width:20px;height:20px;border-radius:4px;border:1px solid rgba(255,255,255,.2)}
/* Source */
.src{counter-reset:l;padding:4px 0;white-space:pre;tab-size:2}.src.wrap{white-space:pre-wrap;word-break:break-all}
.l{padding-left:58px;position:relative;min-height:1.5em}.l::before{counter-increment:l;content:counter(l);position:absolute;left:0;width:46px;text-align:right;color:#5d636d;user-select:none}
.l.trouve{background:#3a3320}.l.ici{background:#5a4a1a}
/* Surlignage dans la page */
.calque{position:fixed;inset:0;pointer-events:none}
.hl{position:fixed}.hl.marge{background:rgba(246,178,107,.35)}.hl.bord{background:rgba(255,229,153,.35)}.hl.remp{background:rgba(147,196,125,.4)}.hl.contenu{background:rgba(111,168,220,.5)}
.hl-lab{position:fixed;background:#1d1f24;color:#e3e5e8;font:11px ui-monospace,Menlo,monospace;padding:3px 7px;border-radius:5px;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,.4)}
.hl-lab b{color:#7cc4fa;font-weight:600}
.aide-viser{position:fixed;top:10px;left:50%;transform:translateX(-50%);background:#ff8a5c;color:#1d1f24;font:600 12px system-ui,sans-serif;padding:6px 12px;border-radius:8px}`;

// ----- Valeurs de la console -----
function nomEl(e) {
  let s = e.localName || e.nodeName.toLowerCase();
  if (e.id) s += '#' + e.id;
  const c = typeof e.className === 'string' ? e.className.trim().split(/\s+/).filter(Boolean).slice(0, 3) : [];
  if (c.length) s += '.' + c.join('.');
  return s;
}
function apercu(v, n = 0) {
  if (v === null) return 'null';
  const t = typeof v;
  if (t === 'undefined') return 'undefined';
  if (t === 'string') return n ? JSON.stringify(court(v, 80)) : v;
  if (t === 'bigint') return v + 'n';
  if (t !== 'object' && t !== 'function') return String(v);
  if (t === 'function') return 'ƒ ' + (v.name || 'anonyme') + '()';
  try {
    if (v instanceof Error) return v.name + ': ' + v.message;
    if (v instanceof Element) return '<' + nomEl(v) + '>';
    if (v instanceof Node) return v.nodeName;
    if (n > 1) return Array.isArray(v) ? `Array(${v.length})` : '{…}';
    if (Array.isArray(v)) return `Array(${v.length}) [${v.slice(0, 6).map(x => apercu(x, n + 1)).join(', ')}${v.length > 6 ? ', …' : ''}]`;
    if (v instanceof Map) return `Map(${v.size})`;
    if (v instanceof Set) return `Set(${v.size})`;
    if (v instanceof Promise) return 'Promise';
    const nom = v.constructor && v.constructor !== Object && v.constructor.name ? v.constructor.name + ' ' : '';
    const ks = Object.keys(v);
    return nom + '{' + ks.slice(0, 5).map(k => k + ': ' + apercu(v[k], n + 1)).join(', ') + (ks.length > 5 ? ', …' : '') + '}';
  } catch (_) { return '{…}'; }
}
function enfantsDe(v) {
  const out = [];
  const ligne = (k, x) => out.push(cree('div', { class: 'v-k' }, cree('span', { class: 'cle' }, k + ': '), valeur(x)));
  try {
    if (v instanceof Map) { let i = 0; for (const [k, x] of v) { if (i++ >= 200) break; ligne(apercu(k, 1), x); } }
    if (v instanceof Set) { let i = 0; for (const x of v) { if (i >= 200) break; ligne(String(i++), x); } }
    const ks = Object.getOwnPropertyNames(v);
    for (const k of ks.slice(0, 300)) { let x; try { x = v[k]; } catch (e) { x = e; } ligne(k, x); }
    if (ks.length > 300) out.push(cree('div', { class: 'mut v-k' }, `… ${ks.length - 300} de plus`));
    const p = Object.getPrototypeOf(v);
    if (p && p !== Object.prototype && p !== Array.prototype && p !== Function.prototype) ligne('[[Prototype]]', p);
  } catch (e) { out.push(cree('div', { class: 'mut v-k' }, String(e))); }
  return out;
}
function valeur(v, haut) {
  const t = typeof v;
  if (v === null || t === 'undefined') return cree('span', { class: 'v-nul' }, String(v));
  if (t === 'string') return cree('span', { class: 'v-str' }, haut ? v : JSON.stringify(court(v, 2000)));
  if (t === 'number' || t === 'boolean' || t === 'bigint') return cree('span', { class: 'v-num' }, apercu(v));
  if (t === 'symbol') return cree('span', { class: 'v-num' }, String(v));
  if (t === 'function') return cree('span', { class: 'v-fn' }, apercu(v));
  if (v instanceof Error) {
    const pile = String(v.stack || '').split('\n').filter(l => l.trim() && !l.includes(v.message)).map(l => '    ' + l.trim()).join('\n');
    return cree('span', { class: 'v-err' }, v.name + ': ' + v.message + (pile ? '\n' + pile : ''));
  }
  if (v instanceof Element) return cree('span', { class: 'v-el', title: 'Afficher dans Éléments', onclick: () => { choisir(v); ouvrir('elements'); } }, apercu(v));
  const d = cree('details', { class: 'v-obj' }, cree('summary', null, apercu(v)));
  let fait = false;
  d.ontoggle = () => { if (!fait && d.open) { fait = true; d.append(...enfantsDe(v)); } };
  return d;
}
/** Arguments d'un console.log, avec les formats %s %d %i %f %o %O %c. */
function formater(a) {
  if (typeof a[0] !== 'string' || !/%[sdifoOc]/.test(a[0])) return a;
  const reste = a.slice(1), out = [];
  let txt = a[0].replace(/%([sdifoOc%])/g, (m, f) => {
    if (f === '%') return '%';
    if (!reste.length) return m;
    const x = reste.shift();
    if (f === 'c') return '';
    if (f === 's') return String(x);
    if (f === 'd' || f === 'i') return String(parseInt(x));
    if (f === 'f') return String(parseFloat(x));
    return apercu(x);
  });
  out.push(txt, ...reste);
  return out;
}

// ----- Panneau -----
function construire() {
  if (dev) return dev;
  const hote = document.createElement('lumen-dev');
  for (const [k, v] of [['position', 'fixed'], ['inset', '0'], ['pointer-events', 'none'], ['z-index', '2147483647'], ['display', 'block']]) hote.style.setProperty(k, v, 'important');
  const ombre = hote.attachShadow({ mode: 'closed' });
  try { const f = new CSSStyleSheet(); f.replaceSync(DCSS); ombre.adoptedStyleSheets = [f]; }
  catch (_) { ombre.append(cree('style', null, DCSS)); }
  // Les touches tapées dans le panneau ne déclenchent pas les raccourcis de la page.
  for (const t of ['keydown', 'keyup', 'keypress', 'input']) hote.addEventListener(t, e => e.stopPropagation());
  const calque = cree('div', { class: 'calque' });
  const panneau = cree('div', { class: 'panneau', hidden: true });
  const tete = cree('div', { class: 'tete' });
  const corps = cree('div', { class: 'corps' });
  const poignee = cree('div', { class: 'poignee' });
  panneau.append(poignee, tete, corps);
  ombre.append(calque, panneau);
  dev = { hote, ombre, calque, panneau, tete, corps, ouvert: false };
  poignee.onpointerdown = e => {
    e.preventDefault(); poignee.setPointerCapture(e.pointerId);
    poignee.onpointermove = m => {
      if (ETAT.dock === 'bas') ETAT.haut = Math.max(120, Math.min(innerHeight - 60, innerHeight - m.clientY));
      else ETAT.large = Math.max(280, Math.min(innerWidth - 120, innerWidth - m.clientX));
      placer();
    };
    poignee.onpointerup = () => { poignee.onpointermove = null; };
  };
  try { new PerformanceObserver(l => { const x = l.getEntries().at(-1); if (x) lcp = x.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch (_) {}
  try { new PerformanceObserver(l => { for (const x of l.getEntries()) if (!x.hadRecentInput) cls = (cls || 0) + x.value; }).observe({ type: 'layout-shift', buffered: true }); } catch (_) {}
  try { new PerformanceObserver(() => devMaj('reseau')).observe({ type: 'resource', buffered: false }); } catch (_) {}
  let attente = 0;
  devMaj = quoi => {
    if (!dev || !dev.ouvert || (quoi !== ETAT.onglet && !(quoi === 'console' && dev.badges))) return;
    if (attente) return;
    attente = setTimeout(() => { attente = 0; if (quoi === 'console') { majBadges(); if (ETAT.onglet === 'console') majConsole(); } else if (quoi === ETAT.onglet) rendre(); }, quoi === 'console' ? 60 : 400);
  };
  return dev;
}
function placer() {
  const p = dev.panneau;
  p.className = 'panneau ' + ETAT.dock;
  p.style.cssText = ETAT.dock === 'bas' ? `left:0;right:0;bottom:0;height:${ETAT.haut}px` : `top:0;right:0;bottom:0;width:${ETAT.large}px`;
}
const ONGLETS = [['console', 'Console'], ['elements', 'Éléments'], ['reseau', 'Réseau'], ['performances', 'Performances'], ['stockage', 'Stockage'], ['audit', 'Audit'], ['source', 'Code source']];
function entete() {
  const t = dev.tete;
  t.replaceChildren(cree('span', { class: 'marque', title: 'Outils de développement de Lumen' }, '</> Lumen'));
  dev.badges = cree('span');
  for (const [id, nom] of ONGLETS) {
    const b = cree('button', { type: 'button', class: 'onglet' + (ETAT.onglet === id ? ' on' : ''), onclick: () => ouvrir(id) }, nom);
    if (id === 'console') b.append(dev.badges);
    t.append(b);
  }
  t.append(cree('span', { class: 'vide' }));
  const outil = (n, titre, f, on) => t.append(cree('button', { type: 'button', class: 'outil' + (on ? ' on' : ''), title: titre, 'aria-label': titre, onclick: f }, ico(n)));
  outil('viser', 'Sélectionner un élément de la page (Ctrl+Maj+C)', () => commencerVisee(), viser);
  outil('contours', 'Afficher les contours des éléments', () => basculer('contours'), ETAT.contours);
  outil('edition', 'Modifier le texte de la page', () => basculer('edition'), ETAT.edition);
  outil('css', 'Désactiver les feuilles de style', () => basculer('sanscss'), ETAT.sanscss);
  outil('appareil', 'Mode appareil : tailles de téléphone et de tablette (Ctrl+Maj+M)', () => go('appareil'));
  outil('inspecteur', 'Inspecteur web avancé : débogueur, points d’arrêt, chronologies (Ctrl+Maj+I)', () => go('inspecter'));
  outil(ETAT.dock === 'bas' ? 'droite' : 'bas', ETAT.dock === 'bas' ? 'Ancrer à droite' : 'Ancrer en bas', () => { ETAT.dock = ETAT.dock === 'bas' ? 'droite' : 'bas'; placer(); entete(); });
  outil('fermer', 'Fermer (F12)', fermerDev);
  majBadges();
}
function majBadges() {
  if (!dev || !dev.badges) return;
  const e = journal.filter(x => x.n === 'error').length, w = journal.filter(x => x.n === 'warn').length;
  dev.badges.replaceChildren(...[e && cree('span', { class: 'badge', title: e + ' erreur(s)' }, e), w && cree('span', { class: 'badge warn', title: w + ' avertissement(s)' }, w)].filter(Boolean));
}
function notif(t) {
  if (!dev) return;
  const n = cree('div', { class: 'toast' }, t);
  dev.panneau.append(n);
  setTimeout(() => n.remove(), 1400);
}
function copier(t) {
  const secours = () => {
    const z = cree('textarea', { style: 'position:fixed;opacity:0' }); z.value = t; dev.ombre.append(z); z.select();
    try { document.execCommand('copy'); notif('Copié'); } catch (_) { notif('Copie impossible'); }
    z.remove();
  };
  try { navigator.clipboard.writeText(t).then(() => notif('Copié'), secours); } catch (_) { secours(); }
}
function ouvrir(onglet) {
  construire();
  if (onglet) ETAT.onglet = onglet;
  if (!dev.hote.isConnected) document.documentElement.append(dev.hote);
  dev.ouvert = true;
  dev.panneau.hidden = false;
  if (!capture) capturer();
  placer(); entete(); rendre();
}
function fermerDev() {
  if (!dev) return;
  dev.ouvert = false; dev.panneau.hidden = true; finVisee(); surligner(null);
}
function rendre() {
  const c = dev.corps;
  const vues = { console: vueConsole, elements: vueElements, reseau: vueReseau, performances: vuePerformances, stockage: vueStockage, audit: vueAudit, source: vueSource };
  dev.dernier = null;
  try { c.replaceChildren(vues[ETAT.onglet]()); }
  catch (e) { c.replaceChildren(cree('div', { class: 'detail v-err' }, 'Erreur des outils : ' + e.message)); }
}

// ----- Console -----
function vueConsole() {
  const box = cree('div', { class: 'corps' });
  const filtres = cree('span', { class: 'filtres' });
  for (const [id, nom] of [['tout', 'Tout'], ['error', 'Erreurs'], ['warn', 'Avertissements'], ['info', 'Infos'], ['log', 'Messages']]) {
    filtres.append(cree('button', { type: 'button', class: ETAT.niveau === id ? 'on' : '', onclick: () => { ETAT.niveau = id; rendre(); } }, nom));
  }
  const cherche = cree('input', { type: 'search', placeholder: 'Filtrer', value: ETAT.cherche, style: 'width:160px', oninput: e => { ETAT.cherche = e.target.value; majConsole(); } });
  const barre = cree('div', { class: 'barre' },
    cree('button', { type: 'button', class: 'outil', title: 'Effacer la console', onclick: () => { journal.length = 0; majConsole(); majBadges(); } }, ico('vider')),
    filtres, cherche, cree('span', { class: 'vide' }),
    !DEV && cree('span', { class: 'mut', title: 'Activez le mode développeur dans les Réglages du navigateur pour capturer la console dès le chargement des pages.' }, 'Capture depuis l’ouverture du panneau'));
  const liste = cree('div', { class: 'defile' });
  const zone = cree('textarea', { rows: 1, spellcheck: 'false', placeholder: 'JavaScript… (Entrée pour exécuter, Maj+Entrée pour une nouvelle ligne, $0 : élément choisi)' });
  zone.oninput = () => { zone.style.height = 'auto'; zone.style.height = Math.min(140, zone.scrollHeight) + 'px'; };
  zone.onkeydown = e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const code = zone.value.trim(); if (!code) return;
      ETAT.hist.push(code); ETAT.histI = ETAT.hist.length;
      zone.value = ''; zone.oninput();
      evaluer(code);
    } else if (e.key === 'ArrowUp' && !zone.value.slice(0, zone.selectionStart).includes('\n') && ETAT.histI > 0) {
      e.preventDefault(); zone.value = ETAT.hist[--ETAT.histI]; zone.oninput();
    } else if (e.key === 'ArrowDown' && !zone.value.slice(zone.selectionEnd).includes('\n') && ETAT.histI < ETAT.hist.length) {
      e.preventDefault(); ETAT.histI++; zone.value = ETAT.hist[ETAT.histI] || ''; zone.oninput();
    } else if (e.key === 'l' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); journal.length = 0; majConsole(); }
  };
  box.append(barre, liste, cree('div', { class: 'saisie' }, cree('span', null, '›'), zone));
  dev.liste = liste;
  majConsole();
  setTimeout(() => zone.focus(), 0);
  return box;
}
function majConsole() {
  const l = dev && dev.liste; if (!l) return;
  const bas = l.scrollHeight - l.scrollTop - l.clientHeight < 30;
  const q = ETAT.cherche.toLowerCase();
  const garde = journal.filter(x => {
    if (ETAT.niveau !== 'tout' && !(x.n === ETAT.niveau || (ETAT.niveau === 'log' && /^(log|debug|entree|resultat)$/.test(x.n)))) return false;
    return !q || x.a.map(a => apercu(a)).join(' ').toLowerCase().includes(q);
  }).slice(-600);
  const cls = { log: '', info: 'info', debug: 'debug', warn: 'warn', error: 'err', entree: 'in', resultat: 'out' };
  l.replaceChildren(...garde.map(x => {
    const corps = cree('div', { class: 'c-corps' });
    if (x.n === 'entree') corps.append(x.a[0]);
    else for (const a of formater(x.a)) corps.append(valeur(a, true), ' ');
    return cree('div', { class: 'c ' + cls[x.n] }, cree('span', { class: 'c-ico' }, x.n === 'entree' ? '›' : x.n === 'resultat' ? '‹' : x.n === 'error' ? '✕' : x.n === 'warn' ? '⚠' : ''), corps, cree('span', { class: 'c-t' }, virg(x.t / 1000, 1) + ' s'));
  }));
  if (!garde.length) l.append(cree('div', { class: 'c mut' }, journal.length ? 'Aucun message ne correspond au filtre.' : 'La console est vide. Tapez du JavaScript ci-dessous.'));
  if (bas) l.scrollTop = l.scrollHeight;
}
function evaluer(code) {
  noter('entree', [code]);
  try { Object.defineProperty(window, '$0', { get: () => choix, configurable: true }); } catch (_) {}
  if (!('$$' in window)) try { Object.defineProperty(window, '$$', { value: s => Array.from(document.querySelectorAll(s)), configurable: true, writable: true }); } catch (_) {}
  let r;
  try { r = (0, eval)(code); }
  catch (e) {
    if (e instanceof EvalError || /unsafe-eval|Content Security Policy|Refused to evaluate/i.test(String(e))) noter('error', ['Cette page interdit l’exécution de code saisi (politique de sécurité CSP). Utilisez l’Inspecteur web avancé : Ctrl+Maj+I.']);
    else noter('error', [e]);
    return;
  }
  if (r && typeof r.then === 'function') r.then(x => noter('resultat', [x]), e => noter('error', ['Promesse rejetée :', e]));
  else noter('resultat', [r]);
}

// ----- Éléments -----
function selecteur(e) {
  const parts = [];
  for (let x = e; x && x.nodeType === 1; x = x.parentElement) {
    if (x === document.documentElement) { parts.unshift('html'); break; }
    if (x.id && document.querySelectorAll('#' + CSS.escape(x.id)).length === 1) { parts.unshift('#' + CSS.escape(x.id)); break; }
    let s = x.localName;
    const p = x.parentElement;
    if (p) { const memes = Array.from(p.children).filter(c => c.localName === x.localName); if (memes.length > 1) s += `:nth-of-type(${memes.indexOf(x) + 1})`; }
    parts.unshift(s);
  }
  return parts.join(' > ');
}
function choisir(e) {
  if (!e || e.nodeType !== 1) return;
  choix = e;
  for (let p = e.parentElement; p; p = p.parentElement) ouverts.add(p);
  try { Object.defineProperty(window, '$0', { get: () => choix, configurable: true }); } catch (_) {}
  if (dev && dev.ouvert && ETAT.onglet === 'elements') rendre();
}
function balise(e, etat) {
  const out = [cree('span', { class: 'tag' }, '<' + e.localName)];
  for (const a of Array.from(e.attributes).slice(0, 8)) {
    out.push(' ', cree('span', { class: 'an' }, a.name));
    if (a.value !== '') out.push(cree('span', { class: 'tag' }, '="'), cree('span', { class: 'av' }, court(a.value, 60)), cree('span', { class: 'tag' }, '"'));
  }
  if (e.attributes.length > 8) out.push(cree('span', { class: 'mut' }, ' …'));
  out.push(cree('span', { class: 'tag' }, '>'));
  if (etat === 'ferme') out.push(cree('span', { class: 'mut' }, '…'), cree('span', { class: 'tag' }, `</${e.localName}>`));
  if (typeof etat === 'string' && etat.startsWith('#')) out.push(cree('span', { class: 'txt' }, etat.slice(1)), cree('span', { class: 'tag' }, `</${e.localName}>`));
  return out;
}
function vueElements() {
  const arbre = cree('div', { class: 'arbre' });
  let rSel = null;
  const enfants = e => Array.from(e.childNodes).filter(n => (n.nodeType === 1 && !NOUS(n)) || (n.nodeType === 3 && n.textContent.trim()) || n.nodeType === 8);
  const noeud = (e, prof) => {
    const enf = enfants(e), ouvert = ouverts.has(e);
    const seulTexte = enf.length === 1 && enf[0].nodeType === 3 && enf[0].textContent.trim().length <= 80;
    const r = cree('div', { class: 'n' + (e === choix ? ' sel' : ''), style: `padding-left:${prof * 14 + 4}px` });
    const tri = cree('span', { class: 'tri' }, enf.length && !seulTexte ? (ouvert ? '▾' : '▸') : '');
    tri.onclick = ev => { ev.stopPropagation(); if (ouvert) ouverts.delete(e); else ouverts.add(e); rendre(); };
    r.append(tri, ...balise(e, seulTexte ? '#' + enf[0].textContent.trim() : !enf.length ? 'vide' : ouvert ? 'ouvre' : 'ferme'));
    r.onclick = () => { choix = e; rendre(); };
    r.ondblclick = () => { if (enf.length && !seulTexte) { if (ouvert) ouverts.delete(e); else ouverts.add(e); rendre(); } };
    r.onmouseenter = () => surligner(e);
    r.onmouseleave = () => surligner(null);
    arbre.append(r);
    if (e === choix) rSel = r;
    if (!ouvert || seulTexte) return;
    let i = 0;
    for (const n of enf) {
      if (i++ >= 400) { arbre.append(cree('div', { class: 'n mut', style: `padding-left:${(prof + 1) * 14 + 18}px` }, `… ${enf.length - 400} nœuds de plus`)); break; }
      if (n.nodeType === 1) noeud(n, prof + 1);
      else arbre.append(cree('div', { class: 'n', style: `padding-left:${(prof + 1) * 14 + 18}px` }, n.nodeType === 8 ? cree('span', { class: 'cmt' }, `<!-- ${court(n.textContent.trim(), 100)} -->`) : cree('span', { class: 'txt' }, '"' + court(n.textContent.trim(), 120) + '"')));
    }
    arbre.append(cree('div', { class: 'n', style: `padding-left:${prof * 14 + 18}px` }, cree('span', { class: 'tag' }, `</${e.localName}>`)));
  };
  ouverts.add(document.documentElement);
  if (document.body) ouverts.add(document.body);
  if (document.doctype) arbre.append(cree('div', { class: 'n', style: 'padding-left:18px' }, cree('span', { class: 'dt' }, `<!DOCTYPE ${document.doctype.name}>`)));
  noeud(document.documentElement, 0);
  if (rSel) setTimeout(() => rSel.scrollIntoView({ block: 'nearest' }), 0);
  return cree('div', { class: 'deux' }, arbre, detailsElement());
}
const PRINCIPAUX = ['display', 'position', 'top', 'right', 'bottom', 'left', 'width', 'height', 'min-width', 'max-width', 'margin', 'padding', 'border', 'border-radius', 'box-sizing',
  'color', 'background-color', 'background-image', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-align', 'opacity', 'visibility', 'z-index', 'overflow',
  'flex', 'flex-direction', 'flex-wrap', 'justify-content', 'align-items', 'gap', 'grid-template-columns', 'grid-template-rows', 'transform', 'transition', 'box-shadow', 'cursor', 'pointer-events'];
function ligneProp(nom, val, modifier) {
  const v = cree('span', { class: 'pv', title: modifier ? 'Cliquer pour modifier' : '' });
  const m = String(val).match(/rgba?\([^)]*\)|#[0-9a-f]{3,8}\b/i);
  if (m) v.append(cree('span', { class: 'pastille', style: 'background:' + m[0] }));
  v.append(String(val));
  const r = cree('div', { class: 'prop' }, cree('span', { class: 'pn' }, nom), v);
  if (modifier) v.onclick = () => {
    const i = cree('input', { value: String(val) });
    let fini = false;
    const valider = garder => { if (fini) return; fini = true; if (garder && i.value !== String(val)) modifier(i.value); setTimeout(rendre, 0); };
    i.onkeydown = e => { if (e.key === 'Enter') valider(true); else if (e.key === 'Escape') valider(false); };
    i.onblur = () => valider(true);
    v.replaceWith(i); i.focus(); i.select();
  };
  return r;
}
/** Règles CSS des feuilles de la page qui s'appliquent à l'élément (les plus fortes en premier). */
function reglesDe(e) {
  const out = []; let illisibles = 0;
  const parcourir = (regles, source) => {
    for (const r of Array.from(regles)) {
      if (out.length > 80) return;
      if (r.selectorText) { try { if (e.matches(r.selectorText)) out.push({ r, source }); } catch (_) {} }
      else if (r.cssRules) {
        if (r.media && r.media.mediaText && !matchMedia(r.media.mediaText).matches) continue;
        parcourir(r.cssRules, source);
      }
    }
  };
  const feuilles = [...Array.from(document.styleSheets), ...(document.adoptedStyleSheets || []).filter(s => s !== feuilleContours)];
  for (const s of feuilles) {
    let regles;
    try { regles = s.cssRules; } catch (_) { illisibles++; continue; }
    if (s.disabled) continue;
    const source = s.href ? court(s.href.split(/[?#]/)[0].split('/').pop() || s.href, 40) : s.ownerNode ? '<style>' : 'feuille construite';
    parcourir(regles, source);
  }
  return { regles: out.reverse(), illisibles };
}
function detailsElement() {
  const box = cree('div', { class: 'detail' });
  const e = choix;
  if (!e || !e.isConnected) {
    box.append(cree('p', { class: 'mut' }, 'Choisissez un élément dans l’arbre, ou cliquez sur ', ico('viser'), ' puis sur la page (Ctrl+Maj+C).'));
    return box;
  }
  const chemin = cree('div', { class: 'chemin' });
  const ancetres = []; for (let x = e; x && x.nodeType === 1; x = x.parentElement) ancetres.unshift(x);
  for (const x of ancetres) chemin.append(cree('span', { class: x === e ? 'sel' : '', onclick: () => choisir(x), onmouseenter: () => surligner(x), onmouseleave: () => surligner(null) }, nomEl(x)));
  box.append(chemin);
  box.append(cree('div', { class: 'actions' },
    cree('button', { type: 'button', class: 'b', onclick: () => copier(selecteur(e)) }, 'Copier le sélecteur'),
    cree('button', { type: 'button', class: 'b', onclick: () => copier(e.outerHTML) }, 'Copier le HTML'),
    cree('button', { type: 'button', class: 'b', onclick: () => { e.scrollIntoView({ block: 'center', behavior: 'smooth' }); setTimeout(() => { surligner(e); setTimeout(() => surligner(null), 1200); }, 350); } }, 'Faire défiler jusqu’à lui'),
    cree('button', { type: 'button', class: 'b' + (e.isContentEditable ? ' on' : ''), onclick: () => { e.contentEditable = e.isContentEditable ? 'inherit' : 'true'; rendre(); } }, 'Modifier le texte'),
    cree('button', { type: 'button', class: 'b' + (e.style.visibility === 'hidden' ? ' on' : ''), onclick: () => { e.style.visibility = e.style.visibility === 'hidden' ? '' : 'hidden'; rendre(); } }, 'Masquer'),
    cree('button', { type: 'button', class: 'b', onclick: () => { noter('resultat', [e]); ouvrir('console'); } }, 'Dans la console ($0)'),
    cree('button', { type: 'button', class: 'b rouge', onclick: () => { if (confirm(`Retirer <${nomEl(e)}> de la page ? (Actualiser la page le fait revenir.)`)) { const p = e.parentElement; e.remove(); choisir(p); rendre(); } } }, 'Retirer de la page')));
  // Modèle de boîte.
  const cs = getComputedStyle(e), r = e.getBoundingClientRect(), px = p => Math.round(parseFloat(cs.getPropertyValue(p)) || 0);
  const cote = p => [px(p + '-top'), px(p + '-right'), px(p + '-bottom'), px(p + '-left')];
  const [mt, mr, mb, ml] = cote('margin'), [pt, pr, pb, pl] = cote('padding');
  const [bt, br, bb, bl] = ['top', 'right', 'bottom', 'left'].map(s => px(`border-${s}-width`));
  const boite = (cls, nom, [h, d, b, g], dedans) => cree('div', { class: 'bm ' + cls }, cree('span', { class: 'bm-n' }, nom), cree('div', null, h || '–'), cree('div', { class: 'bm-m' }, cree('span', null, g || '–'), dedans, cree('span', null, d || '–')), cree('div', null, b || '–'));
  const contenu = cree('div', { class: 'bm contenu' }, `${Math.round(r.width - pl - pr - bl - br)} × ${Math.round(r.height - pt - pb - bt - bb)}`);
  box.append(cree('h3', null, 'Modèle de boîte'), boite('marge', 'marge', [mt, mr, mb, ml], boite('bord', 'bordure', [bt, br, bb, bl], boite('remp', 'remplissage', [pt, pr, pb, pl], contenu))));
  box.append(cree('div', { class: 'mut', style: 'margin-top:4px' }, `Position : ${Math.round(r.left + scrollX)}, ${Math.round(r.top + scrollY)} · Taille : ${virg(r.width, 1)} × ${virg(r.height, 1)} px`));
  // Styles en ligne, règles appliquées, styles calculés.
  box.append(cree('h3', null, 'Style de l’élément'));
  for (let i = 0; i < e.style.length; i++) {
    const n = e.style[i];
    box.append(ligneProp(n, e.style.getPropertyValue(n) + (e.style.getPropertyPriority(n) ? ' !important' : ''), v => e.style.setProperty(n, v.replace(/\s*!important\s*$/, ''), /!important\s*$/.test(v) ? 'important' : '')));
  }
  const ajout = cree('input', { placeholder: 'Ajouter : propriété: valeur (Entrée)', style: 'width:100%;margin-top:4px' });
  ajout.onkeydown = ev => {
    if (ev.key !== 'Enter') return;
    for (const d of ajout.value.split(';')) { const [n, ...v] = d.split(':'); if (n && n.trim() && v.length) e.style.setProperty(n.trim(), v.join(':').trim().replace(/\s*!important$/, ''), /!important\s*$/.test(v.join(':')) ? 'important' : ''); }
    rendre();
  };
  box.append(ajout);
  const { regles, illisibles } = reglesDe(e);
  box.append(cree('h3', null, `Règles CSS appliquées (${regles.length})`));
  for (const { r: rg, source } of regles.slice(0, 40)) {
    const bloc = cree('div', { class: 'regle' }, cree('span', { class: 'ori' }, source), cree('span', { class: 'sel' }, court(rg.selectorText, 200)), ' {');
    for (let i = 0; i < rg.style.length; i++) {
      const n = rg.style[i];
      bloc.append(ligneProp('  ' + n, rg.style.getPropertyValue(n) + (rg.style.getPropertyPriority(n) ? ' !important' : ''), v => rg.style.setProperty(n, v.replace(/\s*!important\s*$/, ''), /!important\s*$/.test(v) ? 'important' : '')));
    }
    bloc.append('}');
    box.append(bloc);
  }
  if (!regles.length) box.append(cree('div', { class: 'mut' }, 'Aucune règle lisible.'));
  if (illisibles) box.append(cree('div', { class: 'mut' }, `${illisibles} feuille(s) d’un autre site ne peuvent pas être lues ici : utilisez l’Inspecteur web avancé (Ctrl+Maj+I).`));
  const filtre = cree('input', { type: 'search', placeholder: 'Filtrer les propriétés', value: ETAT.stylesFiltre, style: 'width:180px;margin-left:8px', oninput: ev => { ETAT.stylesFiltre = ev.target.value; const t = box.querySelector('.calc'); t.replaceChildren(...calcules()); } });
  box.append(cree('h3', null, 'Styles calculés', filtre, cree('button', { type: 'button', class: 'b', style: 'margin-left:8px', onclick: () => { ETAT.stylesTous = !ETAT.stylesTous; rendre(); } }, ETAT.stylesTous ? 'Principaux' : `Tous (${cs.length})`)));
  const calcules = () => {
    const f = ETAT.stylesFiltre.toLowerCase();
    const noms = ETAT.stylesTous || f ? Array.from(cs).sort() : PRINCIPAUX;
    return noms.filter(n => !f || n.includes(f)).map(n => [n, cs.getPropertyValue(n)]).filter(([, v]) => v !== '').map(([n, v]) => ligneProp(n, v, x => e.style.setProperty(n, x)));
  };
  box.append(cree('div', { class: 'calc' }, ...calcules()));
  box.append(cree('h3', null, 'Attributs'));
  for (const a of Array.from(e.attributes)) box.append(ligneProp(a.name, a.value, v => e.setAttribute(a.name, v)));
  const ajA = cree('input', { placeholder: 'Ajouter : nom=valeur (Entrée)', style: 'width:100%;margin-top:4px' });
  ajA.onkeydown = ev => { if (ev.key === 'Enter') { const [n, ...v] = ajA.value.split('='); try { e.setAttribute(n.trim(), v.join('=').replace(/^["']|["']$/g, '')); } catch (_) { notif('Nom d’attribut invalide'); } rendre(); } };
  box.append(ajA);
  box.append(cree('h3', null, 'Accessibilité'));
  const nomAcc = (e.getAttribute('aria-label') || e.getAttribute('alt') || e.getAttribute('title') || (e.labels && e.labels[0] && e.labels[0].textContent) || e.textContent || '').trim();
  box.append(cree('div', { class: 'kv' },
    'Rôle', e.getAttribute('role') || roleImplicite(e) || '—',
    'Nom accessible', court(nomAcc, 120) || '(aucun)',
    'Atteignable au clavier', e.tabIndex >= 0 ? `oui (tabindex ${e.tabIndex})` : 'non',
    'Masqué aux lecteurs d’écran', e.closest('[aria-hidden="true"]') ? 'oui' : 'non'));
  return box;
}
function roleImplicite(e) {
  const t = e.localName;
  return { a: e.hasAttribute('href') ? 'lien' : '', button: 'bouton', nav: 'navigation', main: 'contenu principal', header: 'bannière', footer: 'pied de page', img: 'image', input: e.type === 'checkbox' ? 'case à cocher' : e.type === 'radio' ? 'bouton radio' : 'champ', textarea: 'champ', select: 'liste', ul: 'liste', ol: 'liste', li: 'élément de liste', table: 'tableau', form: 'formulaire', h1: 'titre 1', h2: 'titre 2', h3: 'titre 3', h4: 'titre 4', dialog: 'dialogue' }[t] || '';
}

// ----- Surlignage et sélection dans la page -----
function surligner(e) {
  if (!dev) return;
  const c = dev.calque;
  c.replaceChildren();
  if (viser) c.append(cree('div', { class: 'aide-viser' }, 'Cliquez sur un élément de la page · Échap pour annuler'));
  if (!e || !e.isConnected || NOUS(e)) return;
  const r = e.getBoundingClientRect(), cs = getComputedStyle(e), n = p => parseFloat(cs.getPropertyValue(p)) || 0;
  const bx = (x, y, w, h, k) => c.append(cree('div', { class: 'hl ' + k, style: `left:${x}px;top:${y}px;width:${Math.max(0, w)}px;height:${Math.max(0, h)}px` }));
  const [mt, mr, mb, ml] = ['top', 'right', 'bottom', 'left'].map(s => n('margin-' + s));
  const [bt, br, bb, bl] = ['top', 'right', 'bottom', 'left'].map(s => n(`border-${s}-width`));
  const [pt, pr, pb, pl] = ['top', 'right', 'bottom', 'left'].map(s => n('padding-' + s));
  bx(r.left - ml, r.top - mt, ml, r.height + mt + mb, 'marge'); bx(r.right, r.top - mt, mr, r.height + mt + mb, 'marge');
  bx(r.left, r.top - mt, r.width, mt, 'marge'); bx(r.left, r.bottom, r.width, mb, 'marge');
  bx(r.left, r.top, r.width, r.height, 'bord');
  bx(r.left + bl, r.top + bt, r.width - bl - br, r.height - bt - bb, 'remp');
  bx(r.left + bl + pl, r.top + bt + pt, r.width - bl - br - pl - pr, r.height - bt - bb - pt - pb, 'contenu');
  const lab = cree('div', { class: 'hl-lab' }, cree('b', null, nomEl(e)), `  ${virg(r.width, 0)} × ${virg(r.height, 0)}`);
  const y = r.top - mt > 28 ? r.top - mt - 26 : Math.min(innerHeight - 26, r.bottom + mb + 4);
  lab.style.left = Math.max(4, Math.min(innerWidth - 260, r.left)) + 'px';
  lab.style.top = y + 'px';
  c.append(lab);
}
const sousPointeur = ev => { const e = document.elementFromPoint(ev.clientX, ev.clientY); return NOUS(e) ? null : e; };
function commencerVisee() {
  ouvrir(ETAT.onglet);
  viser = true; entete(); surligner(null);
}
function finVisee() { if (viser) { viser = false; if (dev) { entete(); surligner(null); } } }
addEventListener('mousemove', ev => { if (viser) surligner(sousPointeur(ev)); }, true);
for (const t of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'click', 'dblclick', 'contextmenu']) {
  addEventListener(t, ev => {
    if (!viser) return;
    const e = sousPointeur(ev);
    if (!e) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    if (t === 'click') { finVisee(); choisir(e); ouvrir('elements'); }
  }, true);
}

// ----- Outils d'affichage -----
let feuilleContours = null, eteintes = [];
function basculer(quoi) {
  ETAT[quoi] = !ETAT[quoi];
  if (quoi === 'contours') {
    try {
      if (!feuilleContours) {
        feuilleContours = new CSSStyleSheet();
        const c = ['255,99,71', '66,133,244', '52,168,83', '251,188,5', '171,71,188', '0,172,193'];
        feuilleContours.replaceSync(c.map((x, i) => `${'* '.repeat(i + 1)}{outline:1px solid rgba(${x},.6)!important;outline-offset:-1px!important}`).join('\n'));
      }
      const autres = (document.adoptedStyleSheets || []).filter(s => s !== feuilleContours);
      document.adoptedStyleSheets = ETAT.contours ? [...autres, feuilleContours] : autres;
    } catch (_) { notif('Non disponible sur cette page'); }
  } else if (quoi === 'edition') {
    if (document.body) document.body.contentEditable = ETAT.edition ? 'true' : 'inherit';
    notif(ETAT.edition ? 'Cliquez dans la page pour modifier le texte' : 'Modification terminée');
  } else if (quoi === 'sanscss') {
    if (ETAT.sanscss) { eteintes = Array.from(document.styleSheets).filter(s => !s.disabled); eteintes.forEach(s => { s.disabled = true; }); }
    else { eteintes.forEach(s => { s.disabled = false; }); eteintes = []; }
  }
  entete();
}

// ----- Réseau -----
const EXT = [[/\.(js|mjs)$/, 'Script'], [/\.css$/, 'CSS'], [/\.(woff2?|ttf|otf|eot)$/, 'Police'], [/\.(png|jpe?g|gif|webp|avif|svg|ico|bmp)$/, 'Image'], [/\.(mp4|webm|mp3|ogg|wav|m4a|m3u8|ts)$/, 'Média'], [/\.(json)$/, 'Fetch/XHR']];
function typeRequete(x) {
  if (x.entryType === 'navigation') return 'Document';
  let chemin = '';
  try { chemin = new URL(x.name).pathname.toLowerCase(); } catch (_) {}
  const i = x.initiatorType;
  if (i === 'fetch' || i === 'xmlhttprequest' || i === 'beacon') return 'Fetch/XHR';
  for (const [re, t] of EXT) if (re.test(chemin)) return t;
  return { script: 'Script', link: 'CSS', css: 'Image', img: 'Image', image: 'Image', video: 'Média', audio: 'Média', iframe: 'Document', frame: 'Document' }[i] || 'Autre';
}
const requetes = () => [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')];
const taille = x => x.transferSize || x.encodedBodySize || 0;
function nomCourt(u) {
  try { const x = new URL(u); const f = x.pathname.split('/').filter(Boolean).pop(); return (f ? decodeURIComponent(f) : x.host) + (x.search ? court(x.search, 30) : ''); } catch (_) { return court(u, 60); }
}
function vueReseau() {
  const box = cree('div', { class: 'corps' });
  const toutes = requetes();
  const types = ['Tout', 'Document', 'Fetch/XHR', 'Script', 'CSS', 'Image', 'Police', 'Média', 'Autre'];
  const filtres = cree('span', { class: 'filtres' }, ...types.map(t => cree('button', { type: 'button', class: ETAT.reseauType === t ? 'on' : '', onclick: () => { ETAT.reseauType = t; rendre(); } }, t)));
  const q = ETAT.reseauCherche.toLowerCase();
  let liste = toutes.filter(x => (ETAT.reseauType === 'Tout' || typeRequete(x) === ETAT.reseauType) && (!q || x.name.toLowerCase().includes(q)));
  const tris = { debut: (a, b) => a.startTime - b.startTime, taille: (a, b) => taille(b) - taille(a), duree: (a, b) => b.duration - a.duration, nom: (a, b) => nomCourt(a.name).localeCompare(nomCourt(b.name)), type: (a, b) => typeRequete(a).localeCompare(typeRequete(b)) };
  liste.sort(tris[ETAT.tri] || tris.debut);
  const fin = Math.max(1, ...toutes.map(x => x.responseEnd || x.startTime + x.duration));
  const cherche = cree('input', { type: 'search', placeholder: 'Filtrer les adresses', value: ETAT.reseauCherche, style: 'width:170px' });
  cherche.oninput = () => { ETAT.reseauCherche = cherche.value; clearTimeout(dev.tc); dev.tc = setTimeout(() => { rendre(); const c = dev.corps.querySelector('input[type=search]'); if (c) { c.focus(); c.setSelectionRange(c.value.length, c.value.length); } }, 200); };
  box.append(cree('div', { class: 'barre' }, cherche, filtres, cree('span', { class: 'vide' }),
    cree('button', { type: 'button', class: 'b', title: 'Recharger la page pour tout voir depuis le début', onclick: () => location.reload() }, 'Recharger la page')));
  const th = (id, nom, k) => cree('th', { class: k, onclick: () => { ETAT.tri = id; rendre(); } }, nom + (ETAT.tri === id ? ' ▾' : ''));
  const tbody = cree('tbody');
  for (const x of liste.slice(0, 1500)) {
    const g = (x.startTime / fin) * 100, w = Math.max(0.3, (x.duration / fin) * 100);
    const att = x.responseStart > 0 ? ((x.responseStart - x.startTime) / fin) * 100 : 0;
    const t = taille(x), cache = !x.transferSize && x.decodedBodySize > 0;
    const tr = cree('tr', { class: ETAT.req === x.name ? 'sel' : '', title: x.name, onclick: () => { ETAT.req = ETAT.req === x.name ? null : x.name; rendre(); } },
      cree('td', { class: 'nom' }, nomCourt(x.name)), cree('td', { class: 'ty' }, typeRequete(x)),
      cree('td', { class: 'ta' }, cache ? 'cache' : t ? oct(t) : '—'), cree('td', { class: 'du' }, dur(x.duration)),
      cree('td', { class: 'ca' }, cree('div', { class: 'cascade' }, cree('i', { class: 'att', style: `left:${g}%;width:${Math.min(att, w)}%` }), cree('i', { style: `left:${g + Math.min(att, w)}%;width:${Math.max(0.3, w - att)}%` }))));
    tbody.append(tr);
  }
  const tab = cree('table', null, cree('thead', null, cree('tr', null, th('nom', 'Nom', 'nom'), th('type', 'Type', 'ty'), th('taille', 'Taille', 'ta'), th('duree', 'Durée', 'du'), th('debut', 'Cascade', 'ca'))), tbody);
  box.append(cree('div', { class: 'defile' }, liste.length ? tab : cree('p', { class: 'mut', style: 'padding:10px' }, 'Aucune requête.')));
  const sel = ETAT.req && toutes.find(x => x.name === ETAT.req);
  if (sel) box.append(detailRequete(sel));
  const nav = performance.getEntriesByType('navigation')[0];
  const total = toutes.reduce((s, x) => s + (x.transferSize || 0), 0), res = toutes.reduce((s, x) => s + (x.decodedBodySize || 0), 0);
  box.append(cree('div', { class: 'resume' }, `${liste.length} / ${toutes.length} requêtes · ${oct(total)} transférés · ${oct(res)} de ressources` + (nav ? ` · DOMContentLoaded : ${dur(nav.domContentLoadedEventEnd)} · Chargement : ${dur(nav.loadEventEnd || nav.duration)}` : '')));
  return box;
}
function detailRequete(x) {
  const d = cree('div', { class: 'req' });
  const ph = [['Redirection', x.redirectStart, x.redirectEnd, '#a48cff'], ['DNS', x.domainLookupStart, x.domainLookupEnd, '#3ab0a8'], ['Connexion', x.connectStart, x.secureConnectionStart > 0 ? x.secureConnectionStart : x.connectEnd, '#f29e74'],
    ['Chiffrement TLS', x.secureConnectionStart, x.secureConnectionStart > 0 ? x.connectEnd : 0, '#c58af9'], ['Attente (TTFB)', x.requestStart, x.responseStart, '#3ab07a'], ['Téléchargement', x.responseStart, x.responseEnd, '#4b8ff0']];
  const ok = ph.some(([, a, b]) => a > 0 && b > a);
  d.append(cree('div', { class: 'actions', style: 'margin:0 0 8px' },
    cree('b', { style: 'margin-right:8px' }, nomCourt(x.name)),
    cree('button', { type: 'button', class: 'b', onclick: () => copier(x.name) }, 'Copier l’adresse'),
    cree('button', { type: 'button', class: 'b', onclick: () => voirSource(x.name) }, 'Voir le contenu'),
    cree('button', { type: 'button', class: 'b', onclick: () => window.open(x.name, '_blank') }, 'Ouvrir dans un onglet')));
  const t = taille(x);
  d.append(cree('div', { class: 'kv' }, 'Adresse', x.name, 'Type', typeRequete(x) + (x.initiatorType ? ` (${x.initiatorType})` : ''), 'Protocole', x.nextHopProtocol || '—',
    'Transféré', x.transferSize ? oct(x.transferSize) : x.decodedBodySize ? 'depuis le cache' : '—', 'Taille compressée', oct(x.encodedBodySize), 'Taille réelle', oct(x.decodedBodySize),
    'Début', dur(x.startTime), 'Durée totale', dur(x.duration), ...(x.responseStatus ? ['Statut HTTP', String(x.responseStatus)] : []), ...(t ? [] : [])));
  if (ok) {
    const tot = Math.max(1, x.responseEnd - x.startTime);
    d.append(cree('h3', { style: 'font-size:11px;color:#868c96;text-transform:uppercase;margin:10px 0 4px' }, 'Étapes'));
    for (const [n, a, b, c] of ph) {
      if (!(a > 0 && b > a)) continue;
      d.append(cree('div', { class: 'phase' }, n, cree('div', { class: 'bar' }, cree('i', { style: `left:${((a - x.startTime) / tot) * 100}%;width:${Math.max(1, ((b - a) / tot) * 100)}%;background:${c}` })), dur(b - a)));
    }
  } else d.append(cree('p', { class: 'mut' }, 'Le détail des étapes n’est pas communiqué par ce serveur (en-tête Timing-Allow-Origin absent).'));
  return d;
}

// ----- Performances -----
let fpsBoucle = 0;
function vuePerformances() {
  const box = cree('div', { class: 'defile' });
  const nav = performance.getEntriesByType('navigation')[0] || {};
  const fcp = (performance.getEntriesByName('first-contentful-paint')[0] || {}).startTime;
  const toutes = requetes();
  const poids = toutes.reduce((s, x) => s + (x.transferSize || 0), 0);
  const note = (v, bon, moyen) => v == null || !isFinite(v) ? '' : v <= bon ? 'bon' : v <= moyen ? 'moyen' : 'mauvais';
  const carte = (nom, val, cls, aide) => cree('div', { class: 'carte ' + cls, title: aide || '' }, cree('small', null, nom), cree('b', null, val));
  const ttfb = nav.responseStart ? nav.responseStart - (nav.requestStart || 0) : null;
  box.append(cree('div', { class: 'cartes' },
    carte('Réponse du serveur (TTFB)', dur(ttfb), note(ttfb, 800, 1800), 'Temps entre la demande et le premier octet reçu. Bon : moins de 0,8 s.'),
    carte('Premier affichage (FCP)', dur(fcp), note(fcp, 1800, 3000), 'Premier texte ou image affiché. Bon : moins de 1,8 s.'),
    carte('Plus grand affichage (LCP)', lcp != null ? dur(lcp) : 'non mesuré', note(lcp, 2500, 4000), 'Affichage du plus grand élément visible. Bon : moins de 2,5 s.'),
    carte('Décalages de mise en page (CLS)', cls != null ? virg(cls, 3) : 'non mesuré', note(cls, 0.1, 0.25), 'Somme des déplacements inattendus. Bon : moins de 0,1.'),
    carte('DOMContentLoaded', dur(nav.domContentLoadedEventEnd), note(nav.domContentLoadedEventEnd, 2000, 4000)),
    carte('Chargement complet', dur(nav.loadEventEnd || null), note(nav.loadEventEnd, 3000, 6000)),
    carte('Poids transféré', oct(poids), note(poids / 1024, 1600, 4000), 'Bon : moins de 1,6 Mo.'),
    carte('Requêtes', String(toutes.length), note(toutes.length, 60, 120))));
  // Étapes du chargement de la page.
  if (nav.responseEnd) {
    const e = [['Redirection', nav.redirectEnd - nav.redirectStart, '#a48cff'], ['DNS', nav.domainLookupEnd - nav.domainLookupStart, '#3ab0a8'], ['Connexion', nav.connectEnd - nav.connectStart, '#f29e74'],
      ['Attente serveur', nav.responseStart - nav.requestStart, '#3ab07a'], ['Téléchargement', nav.responseEnd - nav.responseStart, '#4b8ff0'], ['Construction du DOM', nav.domInteractive - nav.responseEnd, '#c58af9'],
      ['Scripts différés', nav.domContentLoadedEventEnd - nav.domInteractive, '#f4c542'], ['Images et ressources', (nav.loadEventStart || nav.domComplete) - nav.domContentLoadedEventEnd, '#ff7ab2']].filter(x => x[1] > 0);
    const tot = e.reduce((s, x) => s + x[1], 0) || 1;
    box.append(cree('div', { class: 'sect' }, cree('h3', null, 'Étapes du chargement'),
      cree('div', { class: 'pile' }, ...e.map(([n, v, c]) => cree('i', { title: `${n} : ${dur(v)}`, style: `width:${(v / tot) * 100}%;background:${c}` }))),
      cree('div', { class: 'leg' }, ...e.map(([n, v, c]) => cree('span', { style: '--c:' + c }, `${n} ${dur(v)}`)))));
  }
  // Composition de la page.
  const tous = document.getElementsByTagName('*');
  let prof = 0;
  for (let i = 0; i < Math.min(tous.length, 20000); i++) { let d = 0; for (let x = tous[i]; x; x = x.parentElement) d++; if (d > prof) prof = d; }
  const parType = {};
  for (const x of toutes) { const t = typeRequete(x); parType[t] = parType[t] || [0, 0]; parType[t][0]++; parType[t][1] += x.transferSize || 0; }
  box.append(cree('div', { class: 'sect' }, cree('h3', null, 'Composition'),
    cree('div', { class: 'kv' },
      'Éléments HTML', `${tous.length}${tous.length > 1500 ? ' (beaucoup : la page peut être lente)' : ''}`, 'Profondeur maximale', String(prof),
      'Scripts', `${document.scripts.length} (${Array.from(document.scripts).filter(s => !s.src).length} dans la page)`, 'Feuilles de style', String(document.styleSheets.length),
      'Images', String(document.images.length), 'Cadres (iframe)', String(document.querySelectorAll('iframe').length),
      'Polices chargées', String(document.fonts ? Array.from(document.fonts).filter(f => f.status === 'loaded').length : '—'),
      ...Object.entries(parType).flatMap(([t, [n, o]]) => [`${t}`, `${n} requête(s), ${oct(o)}`]))));
  // Images par seconde, en direct.
  const can = cree('canvas', { width: 600, height: 70 });
  const fps = cree('b');
  box.append(cree('div', { class: 'sect' }, cree('h3', null, 'Images par seconde (en direct) ', fps), can));
  cancelAnimationFrame(fpsBoucle);
  const pts = []; let der = performance.now(), n = 0, acc = 0;
  const g = can.getContext('2d');
  const tour = t => {
    if (!can.isConnected || !dev.ouvert) return;
    n++; acc += t - der; der = t;
    if (acc >= 500) {
      const v = Math.round((n * 1000) / acc); n = 0; acc = 0;
      pts.push(v); if (pts.length > 60) pts.shift();
      fps.textContent = v + ' i/s'; fps.style.color = v >= 50 ? '#3dd68c' : v >= 30 ? '#f4c542' : '#ff6b6b';
      g.clearRect(0, 0, 600, 70); g.strokeStyle = '#30333a'; g.beginPath(); g.moveTo(0, 70 - 60 * 70 / 125); g.lineTo(600, 70 - 60 * 70 / 125); g.stroke();
      g.strokeStyle = '#ff8a5c'; g.lineWidth = 2; g.beginPath();
      pts.forEach((p, i) => { const x = (i / 59) * 600, y = 70 - Math.min(p, 120) * 70 / 125; if (i) g.lineTo(x, y); else g.moveTo(x, y); });
      g.stroke();
    }
    fpsBoucle = requestAnimationFrame(tour);
  };
  fpsBoucle = requestAnimationFrame(tour);
  return box;
}

// ----- Stockage -----
function tableStockage(titre, sous, lignes, modifier, supprimer, ajouter, toutEffacer) {
  const box = cree('div');
  box.append(cree('h3', null, titre, cree('small', null, sous), cree('span', { class: 'vide' }),
    toutEffacer && lignes.length ? cree('button', { type: 'button', class: 'b rouge', onclick: toutEffacer }, 'Tout effacer') : null));
  const tb = cree('tbody');
  for (const [k, v] of lignes) {
    const iv = cree('input', { value: v, title: v });
    iv.onchange = () => { modifier(k, iv.value); notif('Enregistré'); };
    tb.append(cree('tr', null, cree('td', { class: 'mono', style: 'width:30%', title: k }, k), cree('td', { class: 'mono' }, modifier ? iv : v),
      cree('td', { class: 'x' }, supprimer ? cree('button', { type: 'button', class: 'outil', title: 'Supprimer', onclick: () => { if (confirm(`Supprimer « ${k} » ?`)) { supprimer(k); rendre(); } } }, ico('suppr')) : null)));
  }
  if (ajouter) {
    const ik = cree('input', { placeholder: 'nouvelle clé' }), iv = cree('input', { placeholder: 'valeur (Entrée pour ajouter)' });
    iv.onkeydown = e => { if (e.key === 'Enter' && ik.value.trim()) { ajouter(ik.value.trim(), iv.value); rendre(); } };
    tb.append(cree('tr', null, cree('td', null, ik), cree('td', null, iv), cree('td')));
  }
  box.append(cree('table', null, cree('thead', null, cree('tr', null, cree('th', null, 'Clé'), cree('th', null, 'Valeur'), cree('th', { class: 'x' }))), tb));
  if (!lignes.length && !ajouter) box.append(cree('p', { class: 'mut' }, 'Vide.'));
  return box;
}
function lireStockage(s) {
  try { const st = window[s], out = []; for (let i = 0; i < st.length; i++) { const k = st.key(i); out.push([k, st.getItem(k)]); } return out; } catch (_) { return null; }
}
function vueStockage() {
  const box = cree('div', { class: 'defile stk', style: 'padding:0 12px 12px' });
  const cookies = document.cookie ? document.cookie.split(/;\s*/).map(c => { const i = c.indexOf('='); return [decodeURIComponent(c.slice(0, i)), decodeURIComponent(c.slice(i + 1))]; }) : [];
  const effCookie = k => { const d = location.hostname.split('.'); for (let i = 0; i < d.length - 1; i++) for (const p of ['/', location.pathname]) { document.cookie = `${encodeURIComponent(k)}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=${p}; domain=.${d.slice(i).join('.')}`; document.cookie = `${encodeURIComponent(k)}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=${p}`; } };
  box.append(tableStockage('Cookies', ` ${cookies.length} · ceux marqués HttpOnly sont invisibles pour la page (Inspecteur web avancé)`, cookies,
    (k, v) => { document.cookie = `${encodeURIComponent(k)}=${encodeURIComponent(v)}; path=/`; }, effCookie,
    (k, v) => { document.cookie = `${encodeURIComponent(k)}=${encodeURIComponent(v)}; path=/`; },
    () => { if (confirm('Supprimer tous les cookies lisibles de ce site ?')) { cookies.forEach(([k]) => effCookie(k)); rendre(); } }));
  for (const [s, nom] of [['localStorage', 'Stockage local'], ['sessionStorage', 'Stockage de session']]) {
    const l = lireStockage(s);
    if (!l) { box.append(cree('h3', null, nom, cree('small', null, ' inaccessible sur cette page'))); continue; }
    const taille = l.reduce((t, [k, v]) => t + (k.length + v.length) * 2, 0);
    box.append(tableStockage(nom, ` ${l.length} clé(s) · ${oct(taille)}`, l, (k, v) => window[s].setItem(k, v), k => window[s].removeItem(k), (k, v) => window[s].setItem(k, v),
      () => { if (confirm(`Effacer tout le ${nom.toLowerCase()} de ce site ?`)) { window[s].clear(); rendre(); } }));
  }
  const autres = cree('div', { class: 'kv', style: 'margin-top:6px' }, 'Chargement…', '');
  box.append(cree('h3', null, 'Autres stockages'), autres);
  (async () => {
    const lignes = [];
    try { const e = await navigator.storage.estimate(); lignes.push('Espace utilisé', `${oct(e.usage)} sur ${oct(e.quota)} autorisés`); } catch (_) {}
    try { const d = indexedDB.databases ? await indexedDB.databases() : null; if (d) lignes.push('Bases IndexedDB', d.length ? d.map(x => `${x.name} (v${x.version})`).join(', ') : 'aucune'); } catch (_) {}
    try { if (window.caches) { const k = await caches.keys(); lignes.push('Caches (Cache Storage)', k.length ? k.join(', ') : 'aucun'); } } catch (_) {}
    try { if (navigator.serviceWorker) { const r = await navigator.serviceWorker.getRegistrations(); lignes.push('Service workers', r.length ? r.map(x => x.scope).join(', ') : 'aucun'); } } catch (_) {}
    autres.replaceChildren(...(lignes.length ? lignes : ['—', '']).map(t => cree('span', null, t)));
  })();
  return box;
}

// ----- Audit : référencement, accessibilité, bonnes pratiques, design -----
const visible = e => { const r = e.getBoundingClientRect(); if (!r.width || !r.height) return false; const s = getComputedStyle(e); return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0; };
const nomAccessible = e => (e.getAttribute('aria-label') || e.getAttribute('title') || (e.getAttribute('aria-labelledby') || '').split(/\s+/).map(i => (document.getElementById(i) || {}).textContent || '').join(' ') || e.textContent || Array.from(e.querySelectorAll('img[alt]')).map(i => i.alt).join(' ')).trim();
function couleur(c) { const m = String(c).match(/rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+%?))?/); if (!m) return null; let a = m[4] == null ? 1 : parseFloat(m[4]) / (m[4].endsWith('%') ? 100 : 1); return [+m[1], +m[2], +m[3], a]; }
const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
function fond(e) {
  for (let x = e; x; x = x.parentElement) {
    const s = getComputedStyle(x);
    if (s.backgroundImage && s.backgroundImage !== 'none') return null;
    const c = couleur(s.backgroundColor);
    if (c && c[3] > 0.9) return c;
  }
  return [255, 255, 255, 1];
}
const hex = c => '#' + c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
function auditer() {
  const R = [];
  const ctl = (cat, etat, titre, aide, els) => R.push({ cat, etat, titre, aide, els: els || [] });
  const meta = n => (document.querySelector(`meta[name="${n}" i]`) || {}).content;
  const prop = n => (document.querySelector(`meta[property="${n}"]`) || {}).content;
  // Référencement.
  const t = document.title.trim();
  ctl('SEO', !t ? 'ko' : t.length < 10 || t.length > 70 ? 'av' : 'ok', t ? `Titre de la page (${t.length} caractères)` : 'Titre de la page absent', t ? `« ${court(t, 90)} » · idéal : 10 à 70 caractères` : 'Ajoutez une balise <title>.');
  const d = (meta('description') || '').trim();
  ctl('SEO', !d ? 'ko' : d.length < 50 || d.length > 160 ? 'av' : 'ok', d ? `Description (${d.length} caractères)` : 'Description absente', d ? court(d, 160) + ' · idéal : 50 à 160 caractères' : 'Ajoutez <meta name="description" content="…">, affichée par les moteurs de recherche.');
  const h1 = Array.from(document.querySelectorAll('h1'));
  ctl('SEO', h1.length === 1 ? 'ok' : h1.length ? 'av' : 'ko', h1.length === 1 ? 'Un seul titre principal (h1)' : `${h1.length} titres principaux (h1)`, 'Une page devrait avoir exactement un <h1>.', h1);
  const hs = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6')), sauts = [];
  hs.forEach((h, i) => { if (i && +h.localName[1] > +hs[i - 1].localName[1] + 1) sauts.push(h); });
  ctl('SEO', sauts.length ? 'av' : 'ok', sauts.length ? `${sauts.length} saut(s) dans la hiérarchie des titres` : 'Hiérarchie des titres correcte', 'Exemple de saut : un <h4> juste après un <h2>.', sauts);
  ctl('SEO', document.querySelector('link[rel="canonical"]') ? 'ok' : 'av', document.querySelector('link[rel="canonical"]') ? 'Adresse canonique indiquée' : 'Adresse canonique absente', 'link rel="canonical" évite les doublons dans les moteurs de recherche.');
  const robots = (meta('robots') || '').toLowerCase();
  ctl('SEO', /noindex/.test(robots) ? 'av' : 'ok', /noindex/.test(robots) ? 'Page exclue des moteurs de recherche (noindex)' : 'Page indexable', robots ? `meta robots : ${robots}` : 'Aucune restriction.');
  ctl('SEO', prop('og:title') && prop('og:image') ? 'ok' : 'av', prop('og:title') && prop('og:image') ? 'Aperçu de partage (Open Graph) complet' : 'Aperçu de partage incomplet', 'og:title et og:image donnent un bel aperçu sur les réseaux sociaux et les messageries.');
  const ld = document.querySelectorAll('script[type="application/ld+json"]').length;
  ctl('SEO', 'in', ld ? `${ld} bloc(s) de données structurées` : 'Pas de données structurées', 'Les données structurées (schema.org) enrichissent les résultats de recherche.');
  // Accessibilité.
  const imgs = Array.from(document.images).filter(i => !i.hasAttribute('alt') && visible(i));
  ctl('A11y', imgs.length ? 'ko' : 'ok', imgs.length ? `${imgs.length} image(s) sans texte de remplacement (alt)` : 'Toutes les images ont un attribut alt', 'Le texte alt est lu par les lecteurs d’écran (alt="" pour une image décorative).', imgs);
  const liens = Array.from(document.querySelectorAll('a[href]')).filter(a => visible(a) && !nomAccessible(a));
  ctl('A11y', liens.length ? 'ko' : 'ok', liens.length ? `${liens.length} lien(s) sans nom` : 'Tous les liens ont un nom', 'Un lien doit avoir un texte ou un aria-label.', liens);
  const btns = Array.from(document.querySelectorAll('button,[role="button"]')).filter(b => visible(b) && !nomAccessible(b));
  ctl('A11y', btns.length ? 'ko' : 'ok', btns.length ? `${btns.length} bouton(s) sans nom` : 'Tous les boutons ont un nom', 'Un bouton d’icône a besoin d’un aria-label.', btns);
  const champs = Array.from(document.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=image]),select,textarea')).filter(c => visible(c) && !(c.labels && c.labels.length) && !c.getAttribute('aria-label') && !c.getAttribute('aria-labelledby') && !c.title);
  ctl('A11y', champs.length ? 'ko' : 'ok', champs.length ? `${champs.length} champ(s) sans étiquette` : 'Tous les champs ont une étiquette', 'Associez un <label for="…"> ou un aria-label (un placeholder ne suffit pas).', champs);
  ctl('A11y', document.documentElement.lang ? 'ok' : 'ko', document.documentElement.lang ? `Langue déclarée : ${document.documentElement.lang}` : 'Langue de la page non déclarée', 'L’attribut lang de <html> choisit la voix des lecteurs d’écran.');
  const faible = [];
  let vus = 0;
  for (const e of document.body ? document.body.querySelectorAll('*') : []) {
    if (vus > 600 || NOUS(e)) break;
    if (!Array.from(e.childNodes).some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    if (!visible(e)) continue;
    vus++;
    const s = getComputedStyle(e), c = couleur(s.color), f = fond(e);
    if (!c || !f) continue;
    const a = c[3], m = [c[0] * a + f[0] * (1 - a), c[1] * a + f[1] * (1 - a), c[2] * a + f[2] * (1 - a)];
    const L1 = lum(m), L2 = lum(f), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const grand = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.66 && +s.fontWeight >= 700);
    if (ratio < (grand ? 3 : 4.5)) { e.__lumenRatio = ratio; faible.push(e); }
  }
  ctl('A11y', faible.length ? 'av' : 'ok', faible.length ? `${faible.length} texte(s) peu contrastés` : 'Contrastes de texte suffisants', 'Contraste minimal : 4,5:1 pour le texte courant, 3:1 pour le grand texte (WCAG AA).', faible);
  const vp = meta('viewport') || '';
  const bloque = /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?\b/.test(vp);
  ctl('A11y', bloque ? 'ko' : 'ok', bloque ? 'Le zoom est bloqué sur mobile' : 'Le zoom reste possible', 'user-scalable=no ou maximum-scale=1 empêche d’agrandir le texte.');
  const ifr = Array.from(document.querySelectorAll('iframe')).filter(f => !f.title && visible(f));
  if (document.querySelector('iframe')) ctl('A11y', ifr.length ? 'av' : 'ok', ifr.length ? `${ifr.length} cadre(s) sans titre` : 'Les cadres ont un titre', 'Un <iframe> a besoin d’un attribut title.', ifr);
  const tabs = Array.from(document.querySelectorAll('[tabindex]')).filter(e => e.tabIndex > 0);
  if (tabs.length) ctl('A11y', 'av', `${tabs.length} tabindex positif(s)`, 'Un tabindex supérieur à 0 casse l’ordre naturel du clavier.', tabs);
  // Bonnes pratiques.
  ctl('Pratiques', location.protocol === 'https:' ? 'ok' : location.protocol === 'http:' ? 'ko' : 'in', location.protocol === 'https:' ? 'Connexion chiffrée (HTTPS)' : 'Connexion non chiffrée', 'HTTPS protège les échanges et est requis par de nombreuses fonctions du navigateur.');
  const mixte = location.protocol === 'https:' ? requetes().filter(x => x.name.startsWith('http:')) : [];
  if (location.protocol === 'https:') ctl('Pratiques', mixte.length ? 'ko' : 'ok', mixte.length ? `${mixte.length} ressource(s) non chiffrée(s) (contenu mixte)` : 'Aucun contenu mixte', mixte.slice(0, 5).map(x => x.name).join(' · ') || 'Toutes les ressources passent par HTTPS.');
  ctl('Pratiques', document.doctype ? 'ok' : 'av', document.doctype ? 'Doctype présent' : 'Doctype absent', 'Sans <!DOCTYPE html>, la page s’affiche en mode de compatibilité.');
  ctl('Pratiques', meta('viewport') ? 'ok' : 'av', meta('viewport') ? 'Adaptée aux mobiles (viewport)' : 'Balise viewport absente', '<meta name="viewport" content="width=device-width, initial-scale=1">.');
  const errs = journal.filter(x => x.n === 'error').length;
  ctl('Pratiques', errs ? 'ko' : 'ok', errs ? `${errs} erreur(s) dans la console` : 'Aucune erreur dans la console', capture ? 'Voir l’onglet Console.' : 'Capturées depuis l’ouverture du panneau.');
  const lourdes = requetes().filter(x => (x.transferSize || x.encodedBodySize) > 500 * 1024);
  ctl('Pratiques', lourdes.length ? 'av' : 'ok', lourdes.length ? `${lourdes.length} ressource(s) de plus de 500 Ko` : 'Pas de ressource trop lourde', lourdes.slice(0, 5).map(x => `${nomCourt(x.name)} (${oct(x.transferSize || x.encodedBodySize)})`).join(' · ') || 'Bien.');
  const grandes = Array.from(document.images).filter(i => i.complete && i.naturalWidth && visible(i) && i.naturalWidth > i.getBoundingClientRect().width * devicePixelRatio * 2 && i.naturalWidth > 400);
  ctl('Pratiques', grandes.length ? 'av' : 'ok', grandes.length ? `${grandes.length} image(s) bien plus grandes que leur affichage` : 'Images à la bonne taille', 'Servez des images à la taille affichée (srcset) pour charger moins.', grandes);
  const sansDim = Array.from(document.images).filter(i => visible(i) && !i.getAttribute('width') && !i.getAttribute('height') && !i.style.width && !i.style.aspectRatio);
  ctl('Pratiques', sansDim.length ? 'av' : 'ok', sansDim.length ? `${sansDim.length} image(s) sans dimensions` : 'Images avec dimensions', 'width et height évitent que la page ne saute pendant le chargement (CLS).', sansDim);
  // Design : couleurs et polices.
  const cpt = new Map(), polices = new Map(), tailles = new Map();
  let n = 0;
  for (const e of document.body ? document.body.querySelectorAll('*') : []) {
    if (n++ > 2500 || NOUS(e)) break;
    if (!visible(e)) continue;
    const s = getComputedStyle(e);
    for (const p of ['color', 'background-color', 'border-top-color']) {
      const c = couleur(s.getPropertyValue(p));
      if (!c || c[3] < 0.5 || (p === 'border-top-color' && !parseFloat(s.borderTopWidth))) continue;
      const h = hex(c); cpt.set(h, (cpt.get(h) || 0) + 1);
    }
    if (Array.from(e.childNodes).some(x => x.nodeType === 3 && x.textContent.trim())) {
      const f = s.fontFamily.split(',')[0].replace(/["']/g, '').trim();
      polices.set(f, (polices.get(f) || 0) + 1);
      const tl = Math.round(parseFloat(s.fontSize)) + ' px'; tailles.set(tl, (tailles.get(tl) || 0) + 1);
    }
  }
  const tri = m => Array.from(m).sort((a, b) => b[1] - a[1]);
  return { R, couleurs: tri(cpt).slice(0, 24), polices: tri(polices).slice(0, 8), tailles: tri(tailles).slice(0, 10), quand: new Date() };
}
function vueAudit() {
  const box = cree('div', { class: 'defile' });
  if (!ETAT.audit) ETAT.audit = auditer();
  const { R, couleurs, polices, tailles, quand } = ETAT.audit;
  const cats = [['SEO', 'Référencement'], ['A11y', 'Accessibilité'], ['Pratiques', 'Bonnes pratiques']];
  const scores = cree('div', { class: 'scores' });
  for (const [c, nom] of cats) {
    const l = R.filter(x => x.cat === c && x.etat !== 'in');
    const s = l.length ? Math.round((l.reduce((t, x) => t + (x.etat === 'ok' ? 1 : x.etat === 'av' ? 0.5 : 0), 0) / l.length) * 100) : 100;
    scores.append(cree('div', { class: 'score ' + (s >= 90 ? 'bon' : s >= 50 ? 'moyen' : 'mauvais') }, cree('div', { class: 'rond' }, s), nom));
  }
  scores.append(cree('span', { class: 'vide' }), cree('button', { type: 'button', class: 'b', onclick: () => { ETAT.audit = null; rendre(); } }, ico('rejouer'), ' Relancer'), cree('span', { class: 'mut' }, ' à ' + quand.toLocaleTimeString('fr-FR')));
  box.append(scores);
  for (const [c, nom] of cats) {
    box.append(cree('div', { class: 'sect' }, cree('h3', null, nom)));
    for (const x of R.filter(r => r.cat === c).sort((a, b) => 'kaio'.indexOf(a.etat[0]) - 'kaio'.indexOf(b.etat[0]))) {
      const d = cree('div', { class: 'ctl ' + x.etat }, cree('div', null, cree('span', { class: 'et' }, { ok: '✓', av: '!', ko: '✕', in: 'i' }[x.etat]), cree('span', null, cree('b', { style: 'font-weight:500' }, x.titre), cree('div', { class: 'mut' }, x.aide))));
      if (x.els.length && x.etat !== 'ok') d.append(cree('ul', null, ...x.els.slice(0, 12).map(e => cree('li', { title: 'Afficher dans Éléments', onmouseenter: () => surligner(e), onmouseleave: () => surligner(null), onclick: () => { e.scrollIntoView({ block: 'center' }); choisir(e); ouvrir('elements'); } }, `<${nomEl(e)}>` + (e.__lumenRatio ? ` contraste ${virg(e.__lumenRatio, 2)}:1` : '') + (e.localName === 'img' ? ' ' + court(e.currentSrc || e.src || '', 60) : '')))));
      box.append(d);
    }
  }
  box.append(cree('div', { class: 'sect' }, cree('h3', null, 'Couleurs de la page (cliquer pour copier)')));
  box.append(cree('div', { class: 'palette' }, ...couleurs.map(([h, n]) => cree('span', { class: 'coul', title: n + ' utilisation(s)', onclick: () => copier(h) }, cree('i', { style: 'background:' + h }), h))));
  box.append(cree('div', { class: 'sect' }, cree('h3', null, 'Polices et tailles de texte'),
    cree('div', { class: 'kv' }, ...polices.flatMap(([f, n]) => [f, n + ' bloc(s) de texte']), 'Tailles', tailles.map(([t, n]) => `${t} (${n})`).join(' · '))));
  return box;
}

// ----- Code source -----
function voirSource(url) {
  ETAT.src = { url, texte: null, err: null, wrap: false, q: '', i: 0, dom: false };
  ouvrir('source');
  fetch(url, { credentials: 'include', cache: 'force-cache' }).then(r => { ETAT.src.type = r.headers.get('content-type') || ''; return r.text(); })
    .then(t => { if (ETAT.src && ETAT.src.url === url) { ETAT.src.texte = t; if (ETAT.onglet === 'source') rendre(); } })
    .catch(e => {
      if (!ETAT.src || ETAT.src.url !== url) return;
      if (url === location.href) { ETAT.src.dom = true; ETAT.src.texte = domActuel(); ETAT.src.err = 'La page n’a pas pu être relue : voici son code actuel (DOM).'; }
      else ETAT.src.err = 'Contenu illisible depuis cette page (autre site sans autorisation CORS) : ' + e.message;
      if (ETAT.onglet === 'source') rendre();
    });
}
const domActuel = () => (document.doctype ? `<!DOCTYPE ${document.doctype.name}>\n` : '') + document.documentElement.outerHTML.replace(/<lumen-dev[\s\S]*?<\/lumen-dev>/, '');
const JSKW = /^(?:await|async|break|case|catch|class|const|continue|debugger|default|delete|do|else|export|extends|false|finally|for|from|function|if|import|in|instanceof|let|new|null|of|return|static|super|switch|this|throw|true|try|typeof|undefined|var|void|while|with|yield)$/;
function jetons(t, genre) {
  const out = [];
  if (genre === 'html') {
    const re = /(<!--[\s\S]*?-->)|(<!DOCTYPE[^>]*>)|(<\/?)([A-Za-z][\w:.-]*)((?:\s+[^\s=>\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?>)/gi;
    let i = 0, m;
    while ((m = re.exec(t))) {
      if (m.index > i) out.push(['txt', t.slice(i, m.index)]);
      if (m[1]) out.push(['cmt', m[1]]);
      else if (m[2]) out.push(['dt', m[2]]);
      else {
        out.push(['tag', m[3] + m[4]]);
        const ra = /(\s+)([^\s=>\/]+)(?:(\s*=\s*)("[^"]*"|'[^']*'|[^\s>]+))?/g; let a;
        while ((a = ra.exec(m[5]))) { out.push(['', a[1]], ['an', a[2]]); if (a[3]) out.push(['tag', a[3]], ['av', a[4]]); }
        out.push(['tag', m[0].slice(m[3].length + m[4].length + m[5].length)]);
      }
      i = re.lastIndex;
    }
    if (i < t.length) out.push(['txt', t.slice(i)]);
    return out;
  }
  const re = genre === 'css'
    ? /(\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(#[0-9a-fA-F]{3,8}\b|-?\d*\.?\d+(?:px|em|rem|%|vh|vw|s|ms|deg|fr)?)|([\w-]+)(?=\s*:)|([^\s{};:,]+)(?=[^{}]*\{)/g
    : /(\/\*[\s\S]*?\*\/|\/\/[^\n]*)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(\b\d+\.?\d*(?:e[+-]?\d+)?\b|\b0x[0-9a-f]+\b)|([A-Za-z_$][\w$]*)/gi;
  let i = 0, m;
  while ((m = re.exec(t))) {
    if (m.index > i) out.push(['', t.slice(i, m.index)]);
    if (m[1]) out.push(['cmt', m[1]]);
    else if (m[2]) out.push(['av', m[2]]);
    else if (m[3]) out.push(['nb', m[3]]);
    else if (m[4]) out.push([genre === 'css' ? 'an' : JSKW.test(m[4]) ? 'kw' : '', m[4]]);
    else if (m[5]) out.push(['tag', m[5]]);
    i = re.lastIndex;
  }
  if (i < t.length) out.push(['', t.slice(i)]);
  return out;
}
function vueSource() {
  if (!ETAT.src) { voirSource(location.href); return cree('div', { class: 'detail mut' }, 'Chargement du code source…'); }
  const s = ETAT.src;
  const box = cree('div', { class: 'corps' });
  const page = s.url === location.href;
  const q = cree('input', { type: 'search', placeholder: 'Rechercher (Entrée : suivant)', value: s.q, style: 'width:200px' });
  const compte = cree('span', { class: 'mut' });
  const genre = /css/.test(s.type || '') || /\.css(\?|$)/.test(s.url) ? 'css' : /javascript|json/.test(s.type || '') || /\.(m?js|json)(\?|$)/.test(s.url) ? 'js' : 'html';
  box.append(cree('div', { class: 'barre' },
    cree('b', { title: s.url, style: 'max-width:340px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, page ? 'Page : ' + nomCourt(s.url) : nomCourt(s.url)),
    !page && cree('button', { type: 'button', class: 'b', onclick: () => voirSource(location.href) }, 'Code de la page'),
    page && cree('button', { type: 'button', class: 'b' + (s.dom ? ' on' : ''), title: 'Code d’origine reçu du serveur, ou code actuel modifié par les scripts', onclick: () => { if (s.dom) voirSource(location.href); else { ETAT.src = { ...s, dom: true, texte: domActuel(), err: null }; rendre(); } } }, s.dom ? 'DOM actuel' : 'Code d’origine'),
    (genre !== 'html') && cree('button', { type: 'button', class: 'b', onclick: () => { s.texte = miseEnForme(s.texte || '', genre); rendre(); } }, 'Mettre en forme'),
    cree('button', { type: 'button', class: 'b' + (s.wrap ? ' on' : ''), onclick: () => { s.wrap = !s.wrap; rendre(); } }, 'Retour à la ligne'),
    cree('button', { type: 'button', class: 'b', onclick: () => s.texte != null && copier(s.texte) }, 'Copier'),
    cree('span', { class: 'vide' }), q, compte));
  const zone = cree('div', { class: 'defile' });
  box.append(zone);
  if (s.err) zone.append(cree('div', { class: 'c warn' }, s.err));
  if (s.texte == null) { if (!s.err) zone.append(cree('div', { class: 'detail mut' }, 'Chargement…')); return box; }
  const pre = cree('div', { class: 'src' + (s.wrap ? ' wrap' : '') });
  const gros = s.texte.length > 600000;
  let ligne = cree('div', { class: 'l' });
  const lignes = [ligne];
  for (const [k, txt] of gros ? [['', s.texte]] : jetons(s.texte, genre)) {
    const parts = txt.split('\n');
    parts.forEach((p, i) => {
      if (i) { ligne = cree('div', { class: 'l' }); lignes.push(ligne); }
      if (p) ligne.append(k ? cree('span', { class: k }, p) : p);
    });
  }
  pre.append(...lignes);
  zone.append(pre);
  const chercher = suivant => {
    const t = s.q.toLowerCase();
    lignes.forEach(l => l.classList.remove('trouve', 'ici'));
    if (!t) { compte.textContent = ''; return; }
    const ok = lignes.filter(l => l.textContent.toLowerCase().includes(t));
    ok.forEach(l => l.classList.add('trouve'));
    if (!ok.length) { compte.textContent = 'aucun résultat'; return; }
    if (suivant) s.i = (s.i + 1) % ok.length; else s.i = Math.min(s.i, ok.length - 1);
    ok[s.i].classList.add('ici'); ok[s.i].scrollIntoView({ block: 'center' });
    compte.textContent = `ligne ${lignes.indexOf(ok[s.i]) + 1} · ${s.i + 1} / ${ok.length}`;
  };
  q.oninput = () => { s.q = q.value; s.i = 0; chercher(false); };
  q.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); chercher(true); } };
  if (s.q) setTimeout(() => chercher(false), 0);
  return box;
}
function miseEnForme(t, genre) {
  try { return JSON.stringify(JSON.parse(t), null, 2); } catch (_) {}
  if (genre === 'css') return t.replace(/\s*\{\s*/g, ' {\n  ').replace(/;\s*/g, ';\n  ').replace(/\s*\}\s*/g, '\n}\n').replace(/\n {2}\n\}/g, '\n}');
  // JavaScript minifié : un retour à la ligne après chaque instruction et accolade, avec indentation.
  let out = '', ind = 0, chaine = null;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (chaine) { out += c; if (c === '\\') { out += t[++i] || ''; } else if (c === chaine) chaine = null; continue; }
    if (c === '"' || c === "'" || c === '`') { chaine = c; out += c; continue; }
    if (c === '/' && (t[i + 1] === '/' || t[i + 1] === '*')) {
      // Commentaire recopié tel quel : sa fin de ligne compte, et ses apostrophes n'ouvrent pas de texte.
      const bloc = t[i + 1] === '*', f = t.indexOf(bloc ? '*/' : '\n', i + 2), fin = f < 0 ? t.length : bloc ? f + 2 : f;
      out += t.slice(i, fin) + '\n' + '  '.repeat(ind); i = t[fin] === '\n' ? fin : fin - 1; continue;
    }
    if (c === '{') { ind++; out += '{\n' + '  '.repeat(ind); }
    else if (c === '}') { ind = Math.max(0, ind - 1); out = out.trimEnd() + '\n' + '  '.repeat(ind) + '}'; }
    else if (c === ';') out += ';\n' + '  '.repeat(ind);
    else if (c === '\n') { if (i && !';{\n'.includes(t[i - 1])) out += '\n' + '  '.repeat(ind); }
    else out += c;
  }
  return out;
}

// ----- Commandes (raccourcis, menu du Navigateur) -----
function commande(c) {
  if (c === 'panneau') { if (dev && dev.ouvert) fermerDev(); else ouvrir(); }
  else if (c === 'viser') { if (viser) finVisee(); else commencerVisee(); }
  else if (c === 'source') { voirSource(location.href); }
  else if (c === 'contours' || c === 'edition' || c === 'sanscss') { construire(); basculer(c); }
  else if (c === 'fermer') fermerDev();
  else if (ONGLETS.some(([id]) => id === c)) { if (c === 'audit') ETAT.audit = null; ouvrir(c); }
}
Object.defineProperty(window, '__lumenDev', { value: commande });
addEventListener('keydown', e => {
  const m = e.ctrlKey || e.metaKey;
  if (e.key === 'F12') { e.preventDefault(); e.stopImmediatePropagation(); commande('panneau'); return; }
  if (viser && e.key === 'Escape') { e.preventDefault(); finVisee(); return; }
  if (!m) return;
  // La lettre M n'est pas à la même place sur un clavier français : la lettre tapée compte aussi.
  const c = e.code, lettreM = c === 'KeyM' || (e.key || '').toLowerCase() === 'm';
  // Ctrl+Maj+I (Cmd+Option+I sur Mac) : Inspecteur web du moteur ; Ctrl+Maj+M : mode appareil.
  if ((e.shiftKey && c === 'KeyI') || (e.metaKey && e.altKey && c === 'KeyI')) { e.preventDefault(); e.stopImmediatePropagation(); go('inspecter'); }
  else if ((e.shiftKey && lettreM) || (e.metaKey && e.altKey && c === 'KeyM')) { e.preventDefault(); e.stopImmediatePropagation(); go('appareil'); }
  else if ((e.shiftKey || e.altKey) && c === 'KeyJ' || (e.altKey && c === 'KeyC')) { e.preventDefault(); e.stopImmediatePropagation(); commande('console'); }
  else if (e.shiftKey && c === 'KeyC') { e.preventDefault(); e.stopImmediatePropagation(); commande('viser'); }
  // Dans un texte mis en forme (messagerie, documents en ligne), Ctrl+U souligne.
  else if (c === 'KeyU' && !e.shiftKey && !(e.target && e.target.isContentEditable)) { e.preventDefault(); e.stopImmediatePropagation(); commande('source'); }
}, true);
