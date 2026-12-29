// Script du Navigateur de Lumen OS injecté dans chaque page web (T : jeton secret de la fenêtre, défini avant).
// Les messages vers Lumen passent par une adresse lumen-nav:// que le Navigateur intercepte sans l'ouvrir.
const go = c => { location.href = 'lumen-nav://' + T + '/' + c; };

// ---------- Raccourcis clavier ----------
addEventListener('keydown', e => {
  const m = e.ctrlKey || e.metaKey, k = (e.key || '').toLowerCase();
  if (k === 'f9' || (m && e.altKey && e.code === 'KeyR')) { e.preventDefault(); e.stopImmediatePropagation(); lecture(); return; }
  if (lect && k === 'escape') { e.preventDefault(); fermer(); return; }
  let c = null;
  if (m && !e.altKey) {
    if (k === 'n') c = e.shiftKey ? 'prive' : 'fenetre';
    else if (k === 'h' || k === 'y') c = 'historique';
    else if (k === 'j' && !e.shiftKey) c = 'telechargements';
    else if (k === 't') c = e.shiftKey ? 'rouvrir' : 'nouveau';
    else if (k === 'w') c = 'fermer';
    else if (k === 'l') c = 'adresse';
    else if (k === 'f') c = 'chercher';
    else if (k === 'd') c = 'favori';
    else if (k === 'p') c = 'imprimer';
    else if (k === '+' || k === '=') c = 'zoom+';
    else if (k === '-') c = 'zoom-';
    else if (k === '0' || e.code === 'Digit0') c = 'zoom0';
    else if (k === 'r') c = 'reload';
    else if (k === '[' || (k === 'arrowleft' && e.metaKey)) c = 'back';
    else if (k === ']' || (k === 'arrowright' && e.metaKey)) c = 'forward';
    else if (k === 'tab') c = e.shiftKey ? 'precedent' : 'suivant';
  } else if (e.altKey && k === 'arrowleft') c = 'back';
  else if (e.altKey && k === 'arrowright') c = 'forward';
  else if (k === 'f5') c = 'reload';
  if (c) { e.preventDefault(); e.stopImmediatePropagation(); go(c); }
}, true);

// ---------- Son : haut-parleur sur l'onglet, couper le son ----------
let son = false, muet = false, tv = 0;
const medias = () => Array.from(document.querySelectorAll('video,audio'));
const verifier = () => {
  const p = medias().some(x => !x.paused && !x.ended && (muet || (!x.muted && x.volume > 0)));
  if (p !== son) { son = p; go(p ? 'son1' : 'son0'); }
};
['play', 'playing', 'pause', 'ended', 'volumechange', 'emptied'].forEach(t => addEventListener(t, () => { clearTimeout(tv); tv = setTimeout(verifier, 200); }, true));
addEventListener('play', e => { if (muet && e.target instanceof HTMLMediaElement) e.target.muted = true; }, true);
Object.defineProperty(window, '__lumenMuet', { value: b => { muet = !!b; medias().forEach(x => { x.muted = muet; }); } });

// ---------- Mode lecture ----------
let lect = null, debord = '';
const fermer = () => { if (!lect) return; lect.remove(); lect = null; document.documentElement.style.overflow = debord; };

/** Bloc principal de la page : celui qui contient le plus de texte en paragraphes, hors menus et listes de liens. */
function principal() {
  const arts = Array.from(document.querySelectorAll('article')).filter(a => (a.innerText || '').length > 600);
  if (arts.length === 1) return arts[0];
  const s = new Map();
  for (const p of document.querySelectorAll('p, pre, blockquote')) {
    const t = (p.innerText || '').trim();
    if (t.length < 40) continue;
    const n = t.length + t.split(/[,.;:!?]/).length * 10;
    let e = p.parentElement, f = 1;
    for (let i = 0; i < 3 && e && e !== document.body; i++, e = e.parentElement, f /= 2) s.set(e, (s.get(e) || 0) + n * f);
  }
  let best = null, b = 0;
  for (const [e, v] of s) {
    const total = (e.innerText || '').length || 1;
    const liens = Array.from(e.querySelectorAll('a')).reduce((x, a) => x + (a.innerText || '').length, 0) / total;
    const sc = v * (1 - Math.min(liens, 0.9));
    if (sc > b) { b = sc; best = e; }
  }
  return b > 400 ? best : null;
}

const GARDER = ['href', 'src', 'alt', 'title', 'colspan', 'rowspan', 'datetime'];
function nettoyer(src, titre) {
  const c = src.cloneNode(true);
  c.querySelectorAll('script,style,link,noscript,iframe,form,button,input,select,textarea,nav,aside,footer,svg,canvas,object,embed,source,[hidden],[aria-hidden="true"],[role="navigation"],[role="complementary"],[class*="share"],[class*="social"],[class*="comment"],[class*="related"],[class*="newsletter"],[class*="advert"],[class*="promo"],[id*="comment"]').forEach(x => x.remove());
  c.querySelectorAll('h1').forEach(h => { if ((h.textContent || '').trim() === titre.trim()) h.remove(); });
  c.querySelectorAll('img').forEach(i => {
    const lazy = i.getAttribute('data-src') || i.getAttribute('data-lazy-src') || i.getAttribute('data-original');
    const vrai = i.currentSrc || i.src;
    if (lazy && (!vrai || vrai.startsWith('data:'))) i.setAttribute('src', new URL(lazy, location.href).href);
    else if (vrai) i.setAttribute('src', vrai);
  });
  c.querySelectorAll('a[href]').forEach(a => a.setAttribute('href', a.href));
  for (const el of [c, ...c.querySelectorAll('*')]) {
    for (const at of Array.from(el.attributes)) if (!GARDER.includes(at.name)) el.removeAttribute(at.name);
  }
  return c;
}

const CSS = `:host{all:initial}
.page{position:absolute;inset:0;overflow:auto;background:#fbfaf7;color:#1f2328;font:20px/1.65 Charter,"Iowan Old Style",Georgia,"Times New Roman",serif;-webkit-font-smoothing:antialiased}
.page.sepia{background:#f4ecd8;color:#5b4636}.page.sombre{background:#1c1e22;color:#dde1e6}
.outils{position:sticky;top:0;display:flex;align-items:center;gap:6px;padding:10px 16px;background:inherit;font:13px system-ui,-apple-system,sans-serif;border-bottom:1px solid rgba(127,127,127,.18);z-index:1}
.outils .vide{flex:1;opacity:.6}
.outils button{border:1px solid rgba(127,127,127,.35);background:transparent;color:inherit;border-radius:8px;padding:5px 11px;font:inherit;cursor:pointer}
.outils button:hover{background:rgba(127,127,127,.12)}.outils button.on{border-color:currentColor;font-weight:600}
.lecture{max-width:680px;margin:0 auto;padding:40px 24px 120px}.lecture article,.lecture main,.lecture section,.lecture div{margin:0;padding:0}
.site{font:600 13px system-ui,sans-serif;text-transform:uppercase;letter-spacing:.06em;opacity:.6}
h1.titre{font-size:1.9em;line-height:1.2;margin:.3em 0 .25em}.meta{font:14px system-ui,sans-serif;opacity:.6;margin-bottom:2em}
img,video,figure{max-width:100%;height:auto;border-radius:6px}figure{margin:1.5em 0}figcaption{font-size:.75em;opacity:.7}
a{color:#2f6fdd}.sombre a{color:#7aa7ff}.sepia a{color:#8a4b14}
pre,code{font:.8em ui-monospace,Menlo,monospace;white-space:pre-wrap;background:rgba(127,127,127,.12);border-radius:4px}pre{padding:12px;overflow:auto}
blockquote{margin:1em 0;padding-left:1em;border-left:3px solid rgba(127,127,127,.4)}
table{border-collapse:collapse;font-size:.85em}td,th{border:1px solid rgba(127,127,127,.3);padding:4px 8px}h2,h3,h4{line-height:1.3}
.rien{font:16px system-ui,sans-serif;opacity:.7}`;

function lecture() {
  if (lect) { fermer(); return; }
  const titre = (document.querySelector('meta[property="og:title"]') || {}).content || document.title || '';
  const el = principal();
  const hote = document.createElement('div');
  hote.style.cssText = 'position:fixed;inset:0;z-index:2147483647;';
  const ombre = hote.attachShadow({ mode: 'closed' });
  try { const f = new CSSStyleSheet(); f.replaceSync(CSS); ombre.adoptedStyleSheets = [f]; }
  catch { const st = document.createElement('style'); st.textContent = CSS; ombre.append(st); }
  const page = document.createElement('div');
  let taille = 20, theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'sombre' : 'clair';
  const appliquer = () => { page.className = 'page ' + theme; page.style.fontSize = taille + 'px'; outils.querySelectorAll('[data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === theme)); };
  const outils = document.createElement('div');
  outils.className = 'outils';
  const bouton = (txt, titreB, f, t) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = txt; b.title = titreB; if (t) b.dataset.t = t; b.onclick = f; outils.append(b); };
  const lib = document.createElement('span'); lib.className = 'vide'; lib.textContent = 'Mode lecture'; outils.append(lib);
  bouton('A−', 'Texte plus petit', () => { taille = Math.max(14, taille - 2); appliquer(); });
  bouton('A+', 'Texte plus grand', () => { taille = Math.min(32, taille + 2); appliquer(); });
  bouton('Clair', 'Thème clair', () => { theme = 'clair'; appliquer(); }, 'clair');
  bouton('Sépia', 'Thème sépia', () => { theme = 'sepia'; appliquer(); }, 'sepia');
  bouton('Sombre', 'Thème sombre', () => { theme = 'sombre'; appliquer(); }, 'sombre');
  bouton('Fermer ✕', 'Quitter le mode lecture (Échap)', fermer);
  const art = document.createElement('div'); art.className = 'lecture';
  const site = document.createElement('div'); site.className = 'site'; site.textContent = location.hostname.replace(/^www\./, '');
  const h = document.createElement('h1'); h.className = 'titre'; h.textContent = titre;
  art.append(site, h);
  if (el) {
    const corps = nettoyer(el, titre);
    const mots = (corps.textContent || '').trim().split(/\s+/).length;
    const meta = document.createElement('div'); meta.className = 'meta'; meta.textContent = Math.max(1, Math.round(mots / 220)) + ' min de lecture';
    art.append(meta, corps);
  } else {
    const p = document.createElement('p'); p.className = 'rien'; p.textContent = 'Le mode lecture n’a pas trouvé d’article sur cette page.'; art.append(p);
  }
  page.append(outils, art);
  ombre.append(page);
  appliquer();
  debord = document.documentElement.style.overflow;
  document.documentElement.style.overflow = 'hidden';
  (document.body || document.documentElement).append(hote);
  lect = hote;
}
Object.defineProperty(window, '__lumenLecture', { value: lecture });
