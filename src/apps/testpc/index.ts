import './testpc.css';
import { $, esc, h } from '../../core/dom';
import { G } from '../../core/glyphs';
import { inTauri } from '../../core/env';
import { enregistrerTout, store } from '../../core/store';
import { on } from '../../core/bus';
import { freeName, fs } from '../../fs';
import { audioDevices, errText, getLiens, getRadios, getVolume, isSession, isLive, isSoftRender, scanWifi, setVolume } from '../../system/controls';
import { lireConfid } from '../../system/confid';
import { bytes, readInfo } from '../../system/info';
import { M, lireMateriel } from '../../system/materiel';
import { P, lirePilotes } from '../../system/pilotes';
import { essaiSon } from '../../shell/sound';
import { toast } from '../../shell/toast';
import { isLocked } from '../../shell/session';
import { ask } from '../../wm/dialog';
import type { Win } from '../../wm/wm';
import { navigateur, systeme, type Cam, type Source } from '../camera';
import { choisir } from '../choisir';
import { ecouter } from '../dicta';
import { qr } from '../telephone';
import { ESSAIS, NOMS, courriel, entendu, juger, jugerVeille, rapport, resume, revenu, veilleConnue, type Avant, type Essai, type Etat, type Faits, type Ligne, type Materiel } from './juger';

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> { const { invoke } = await import('@tauri-apps/api/core'); return invoke<T>(cmd, args); }
const pause = (ms: number): Promise<void> => new Promise(ok => setTimeout(ok, ms));
const svg = (g: string, s = 22): string => `<svg class="g" viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true">${g}</svg>`;
const IC: Record<Etat, string> = {
  ok: '<circle cx="12" cy="12" r="8.5"/><path d="M8.3 12.3l2.6 2.6 4.8-5.2"/>', avt: '<path d="M12 4 3.5 19h17zM12 10v4.2M12 16.7h.01"/>', ko: '<circle cx="12" cy="12" r="8.5"/><path d="M9 9l6 6M15 9l-6 6"/>',
  rien: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12h7"/>', faire: '<circle cx="12" cy="12" r="8.5"/>', cours: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'
};
const DITS: Record<Etat, string> = { ok: 'Marche', avt: 'À regarder', ko: 'En panne', rien: 'Sans objet', faire: 'À tester', cours: 'En cours' };
const INVITES: Record<Essai, string> = {
  son: 'Un son à gauche, puis à droite.', micro: 'Parlez quelques secondes ; rien n’est enregistré.', camera: 'Son image s’affiche ici ; rien n’est enregistré.',
  veille: 'L’ordinateur s’endort. Réveillez-le après une demi-minute, avec une touche ou le bouton d’allumage.'
};
/** Essais faits, gardés d'une ouverture à l'autre. `nuit` : veille commencée et pas finie, avec le démarrage de l'ordinateur à ce moment. */
interface Garde { faits: Partial<Record<Essai, Ligne>>; remarques: string; nuit: string; ordi: string }

/** Images par seconde pendant un mouvement ; null si rien ne se dessine (fenêtre cachée), ou dès que la fenêtre se ferme. */
async function images(w: Win): Promise<number | null> {
  if (document.hidden) return null;
  const b = h('div', 'tp-m'); w.body.append(b);
  const t: number[] = [];
  await new Promise<void>(ok => {
    const limite = setTimeout(ok, 2500), fin = () => { clearTimeout(limite); ok(); };
    const pas = (x: number) => { if (w.ferme) { fin(); return; } t.push(x); b.style.transform = `translateX(${(x % 1000) / 4}px)`; if (x - t[0] < 1000) requestAnimationFrame(pas); else fin(); };
    requestAnimationFrame(pas);
  });
  b.remove();
  // La médiane : une image longue pendant les autres vérifications ne compte pas.
  const e = t.slice(1).map((x, i) => x - t[i]).sort((a, z) => a - z), m = e[Math.floor(e.length / 2)];
  return e.length > 5 && m > 0 ? Math.round(1000 / m) : null;
}
/** Carte graphique vue par le navigateur ; vide : dessin par le processeur ; null : il ne le dit pas. */
function carteWeb(): string | null {
  const gl = document.createElement('canvas').getContext('webgl'); if (!gl) return '';
  const x = gl.getExtension('WEBGL_debug_renderer_info'), n = String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /swiftshader|llvmpipe|software|basic render/i.test(n) ? '' : /^webkit webgl$/i.test(n) || !n ? null : n;
}

async function relever(w: Win): Promise<Faits> {
  const app = inTauri(), session = app && await isSession(), k = devicePixelRatio || 1;
  const [mat, info, radios, liens, essai, logiciel, luminosite, img] = await Promise.all([
    session ? call<Materiel | null>('test_materiel').catch(() => null) : null, readInfo().catch(() => null), getRadios(), getLiens(), isLive(), isSoftRender(),
    app ? call<number | null>('brightness_get').catch(() => null) : null, images(w), lirePilotes(), session ? lireMateriel() : undefined
  ] as const);
  const reseaux = !w.ferme && radios?.wifi && radios.canScan ? await scanWifi().catch(() => null) : null;
  return {
    mat, pilotes: P.etat, radios, reseaux, cable: liens.some(l => l.genre === 'ethernet'), disques: M.disques, batterie: info?.battery ?? null, luminosite,
    ecran: `${Math.round(screen.width * (app ? 1 : k))} × ${Math.round(screen.height * (app ? 1 : k))}`, images: img, carte: app || w.ferme ? null : carteWeb(), logiciel,
    cpu: app ? info?.cpuName ?? '' : '', memoire: bytes(info?.memTotal ?? null), essai
  };
}
const compter = async (): Promise<Avant> => {
  const [r, a, c] = await Promise.all([getRadios(), audioDevices(), call<Cam[]>('cameras').catch(() => [])]);
  return { wifi: !!r?.ssid, sorties: a?.outputs.length ?? 0, cameras: c.length };
};

/** Tester mon ordinateur : vérifie le matériel, avec ou sans installation, puis prépare un rapport à envoyer. */
export function initTestpc(w: Win): void {
  const g0 = store.get<Partial<Garde>>('testpc', {}), g: Garde = { faits: g0.faits ?? {}, remarques: g0.remarques ?? '', nuit: g0.nuit ?? '', ordi: g0.ordi ?? '' };
  let faits: Faits | null = null, auto: Ligne[] = [], session = false, occupe: Essai | 'auto' | '' = '', finir: (() => void) | null = null, stop = false, code = '';
  /** Arrête l'essai en cours, où qu'il en soit : bouton, écran verrouillé ou fenêtre fermée. */
  const arreter = () => { stop = true; finir?.(); };
  const garder = () => store.set('testpc', g);
  w.body.innerHTML = `<div class="tp"><header>${svg(G.testpc, 44)}<span role="status"><h2></h2><p></p></span><button data-re>Revérifier</button></header>
${inTauri() ? '' : '<p class="note">Un site ne voit pas le Wi-Fi, les pilotes ni la veille : ils se testent dans Lumen OS, même démarré depuis une clé USB, sans l’installer.</p>'}
<h3>À tester avec vous</h3><ul class="tp-e"></ul><h3>Vérifié tout seul</h3><ul class="tp-a"></ul>
<h3>Rapport</h3><textarea aria-label="Remarques" placeholder="Autre chose qui ne va pas ? (touches de luminosité, écran tactile, ventilateur…)" maxlength="600"></textarea>
<p class="mut">Il contient le modèle de l’ordinateur et ces résultats, sans votre nom, vos réseaux ni aucun numéro de série. Rien ne part tout seul.<span class="tp-u"></span></p>
<div class="tp-b"><button class="pri" data-qr>Envoyer avec mon téléphone</button><button data-cp>Copier</button><button data-sv>Enregistrer…</button></div><div class="tp-qz"></div>
<details><summary>Voir le rapport</summary><pre></pre></details></div>`;
  const E = $('.tp-e', w.body), A = $('.tp-a', w.body), T = $<HTMLTextAreaElement>('textarea', w.body), Q = $('.tp-qz', w.body);
  T.value = g.remarques;

  const lignes = (): Ligne[] => {
    const l = ESSAIS.filter(e => e !== 'veille' || session).map((id): Ligne => g.faits[id] ?? { id, etat: 'faire', detail: INVITES[id] });
    return [...l, ...auto];
  };
  const texte = (): string => rapport(faits!, lignes().map(l => l.etat === 'faire' && ESSAIS.includes(l.id as Essai) ? { ...l, detail: '' } : l), T.value, new Date());
  /** Chaque ligne garde son élément : l'image de la caméra n'est jamais reconstruite pendant qu'elle s'affiche. */
  const ligne = (ou: HTMLElement, l: Ligne) => {
    let li = ou.querySelector<HTMLElement>(`[data-l="${l.id}"]`);
    const essai = ESSAIS.includes(l.id as Essai);
    if (!li) { li = h('li', '', `<div class="tp-l"><i></i><span><b>${NOMS[l.id]}</b><small></small></span>${essai ? `<button data-t="${l.id}"></button>` : ''}</div><div class="tp-z"></div>`); li.dataset.l = l.id; ou.append(li); }
    const etat = occupe === l.id ? 'cours' : l.etat;
    li.dataset.e = etat; $('i', li).innerHTML = svg(IC[etat]); $('i', li).title = DITS[etat]; $('small', li).textContent = occupe === l.id ? 'Essai en cours…' : `${l.etat === 'faire' ? '' : DITS[l.etat] + '. '}${l.detail}`;
    const b = li.querySelector<HTMLButtonElement>('[data-t]');
    if (b) { b.hidden = l.id === 'veille' && !!faits?.mat?.virtuel; b.textContent = occupe === l.id ? 'Arrêter' : l.etat === 'faire' ? 'Tester' : 'Refaire'; b.disabled = !faits || (!!occupe && occupe !== l.id) || (occupe === 'veille'); b.setAttribute('aria-label', `${b.textContent} : ${NOMS[l.id]}`); }
  };
  const dessiner = () => {
    if (w.ferme) return;
    const l = lignes(), r = resume(l), tete = $('header', w.body);
    for (const x of l) ligne(ESSAIS.includes(x.id as Essai) ? E : A, x);
    for (const li of [...A.children] as HTMLElement[]) if (!auto.some(x => x.id === li.dataset.l)) li.remove();
    tete.dataset.e = faits ? r.etat : 'cours'; $('h2', tete).textContent = faits ? r.titre : 'Vérification…';
    $('p', tete).textContent = faits?.mat?.modele || (faits?.mat?.virtuel ? 'Machine virtuelle' : 'Quelques secondes suffisent, dans l’ordre que vous voulez.');
    $<HTMLButtonElement>('[data-re]', w.body).disabled = !!occupe;
    for (const b of w.body.querySelectorAll<HTMLButtonElement>('[data-qr],[data-cp],[data-sv]')) b.disabled = !faits;
    $('.tp-u', w.body).textContent = faits?.essai ? ' En mode essai, il disparaît quand l’ordinateur s’éteint : envoyez-le ou enregistrez-le sur une autre clé USB avant.' : '';
    if (faits) $('pre', w.body).textContent = texte();
    // Le code affiché suit les derniers résultats.
    if (Q.firstChild && faits) { const c = courriel(texte()); if (c !== code) { code = c; $('div', Q).innerHTML = qr(c, 'L'); } }
  };
  const verifier = async () => {
    if (occupe) return;
    occupe = 'auto'; dessiner();
    try {
      session = await isSession();
      faits = await relever(w); if (w.ferme) return; auto = juger(faits);
      const ordi = faits.mat?.modele ?? '';
      // Réglages restaurés ou disque branché ailleurs : ces essais étaient ceux d'un autre ordinateur.
      if (g.ordi !== ordi) { if (g.ordi) g.faits = {}; g.ordi = ordi; }
      g.faits.veille = veilleConnue(faits.mat, g.nuit, g.faits.veille); g.nuit = '';
      garder();
    } catch (e) { if (!w.ferme) toast('Vérification impossible', errText(e), 'error'); }
    occupe = ''; dessiner();
  };

  // ---------------------------------------------------------------- essais avec la personne
  const zone = (id: Essai): HTMLElement => $('.tp-z', $(`[data-l="${id}"]`, E));
  /** Pose une question sous l'essai ; '' si la personne l'arrête. */
  const demander = (z: HTMLElement, q: string, choix: [string, string][]): Promise<string> => new Promise(ok => {
    if (stop) { ok(''); return; }
    z.querySelectorAll('.tp-d').forEach(x => x.remove());
    const d = h('div', 'tp-d', `<p>${esc(q)}</p><div class="tp-b">${choix.map(([k, t], i) => `<button data-c="${k}" ${i ? '' : 'class="pri"'}>${esc(t)}</button>`).join('')}</div>`);
    const fin = (v: string) => { finir = null; ok(v); };
    d.onclick = e => { const c = (e.target as Element).closest<HTMLElement>('[data-c]'); if (c) fin(c.dataset.c!); };
    finir = () => fin('');
    z.append(d); $('button', d).focus();
  });
  type Issue = Omit<Ligne, 'id'> | null;

  const son = async (z: HTMLElement): Promise<Issue> => {
    const a = inTauri() ? await audioDevices() : null;
    if (a && !a.outputs.length) return { etat: 'ko', detail: 'Aucune sortie audio reconnue.' };
    const v = await getVolume();
    if (v && (v.muted || v.level < 15)) {
      const c = await demander(z, 'Le son est coupé ou très bas.', [['monter', 'Le mettre à 40 %'], ['non', 'Garder et tester']]);
      if (!c) return null;
      if (c === 'monter') await setVolume(40, false);
    }
    for (;;) {
      z.innerHTML = '<p role="status"></p>';
      await essaiSon(c => { $('p', z).textContent = c === 'gauche' ? '◀ À gauche…' : 'À droite… ▶'; });
      if (stop) return null;
      z.innerHTML = '';
      const r = await demander(z, 'Qu’avez-vous entendu ?', [['ok', 'Gauche, puis droite'], ['un', 'Du son, mais pas des deux côtés'], ['rien', 'Rien'], ['encore', 'Réécouter']]);
      if (r === 'encore') continue;
      return r === 'ok' ? { etat: 'ok', detail: 'Entendu à gauche, puis à droite.' } : r === 'un' ? { etat: 'avt', detail: 'Entendu, mais pas des deux côtés (normal avec un seul haut-parleur).' } : r === 'rien' ? { etat: 'ko', detail: 'Rien entendu. Une autre sortie se choisit dans Paramètres › Son.' } : null;
    }
  };

  const micro = async (z: HTMLElement): Promise<Issue> => {
    if (inTauri()) {
      const a = await audioDevices();
      if (a && !a.inputs.length) return { etat: faits?.mat?.portable ? 'ko' : 'rien', detail: 'Aucun micro reconnu.' };
      if (a?.mic?.[1]) return { etat: 'avt', detail: 'Le micro est coupé : rallumez-le dans Paramètres › Son, puis refaites l’essai.' };
    }
    let e: { niveau(): number | Promise<number>; fin(): void | Promise<unknown> };
    try {
      if (inTauri()) { await call('micro_essai'); e = { niveau: () => call<number>('dictee_niveau'), fin: () => call('dictee_fin') }; }
      else e = ecouter(await navigator.mediaDevices.getUserMedia({ audio: true }));
    } catch (x) { return x instanceof DOMException && x.name === 'NotAllowedError' ? { etat: 'faire', detail: 'Le navigateur n’a pas donné accès au micro.' } : { etat: 'ko', detail: `Micro indisponible : ${errText(x)}.` }; }
    z.innerHTML = '<p>Parlez normalement…</p><div class="tp-v"><i></i></div>';
    const v: number[] = [];
    try {
      // Au moins deux secondes, pour connaître le bruit de fond.
      for (let i = 0; i < 80 && !stop && (i < 20 || entendu(v) !== 'oui'); i++) { const n = await e.niveau(); v.push(n); $('i', z).style.transform = `scaleX(${n})`; await pause(100); }
    } catch (x) { const r = errText(x); if (r === 'arret') return null; return { etat: 'ko', detail: `Micro arrêté : ${r}.` }; } finally { await e.fin(); }
    if (stop) return null;
    const r = entendu(v);
    return r === 'oui' ? { etat: 'ok', detail: 'Votre voix a été entendue.' } : r === 'faible' ? { etat: 'avt', detail: 'Reconnu, mais votre voix est trop faible ou absente. Son niveau se règle dans Paramètres › Son.' } : { etat: 'avt', detail: 'Reconnu, mais silence complet : un bouton ou une touche le coupe peut-être.' };
  };

  const camera = async (z: HTMLElement): Promise<Issue> => {
    if (inTauri() && (await lireConfid())?.camera_coupee) return { etat: 'avt', detail: 'Coupée dans l’appli Confidentialité : rallumez-la, puis refaites l’essai.' };
    z.innerHTML = inTauri() ? '<canvas hidden></canvas>' : '<video muted playsinline hidden></video>';
    const vue = $<HTMLCanvasElement & HTMLVideoElement>('canvas,video', z);
    let perdue = '';
    const src: Source = inTauri() ? systeme(vue, e => { perdue = errText(e); arreter(); }) : navigateur(vue);
    try {
      const l = await src.liste();
      if (!l.length) return { etat: faits?.mat?.portable && !faits.mat.virtuel ? 'ko' : 'rien', detail: 'Aucune caméra reconnue.' };
      await src.debut(l[0].id, null, false);
      vue.hidden = false;
      const r = await demander(z, 'Voyez-vous une image nette ?', [['ok', 'Oui'], ['noir', 'L’image est noire'], ['mal', 'L’image est mauvaise']]);
      if (perdue) return perdue === 'arret' ? null : { etat: 'ko', detail: `Caméra arrêtée : ${perdue}.` };
      return r === 'ok' ? { etat: 'ok', detail: 'L’image est nette.' } : r === 'noir' ? { etat: 'avt', detail: 'Image noire : un cache ou une touche la coupe peut-être.' } : r === 'mal' ? { etat: 'avt', detail: 'Une image, mais de mauvaise qualité.' } : null;
    } catch (e) {
      return e instanceof DOMException && e.name === 'NotAllowedError' ? { etat: 'faire', detail: 'Le navigateur n’a pas donné accès à la caméra.' } : { etat: 'ko', detail: `Caméra indisponible : ${errText(e)}.` };
    } finally { await src.fin().catch(() => { /* déjà éteinte */ }); }
  };

  const veille = async (z: HTMLElement): Promise<Issue> => {
    const avant = await compter();
    g.nuit = faits?.mat?.demarrage ?? ''; garder();
    z.innerHTML = '<p role="status">Mise en veille…</p>';
    // Écrit sur le disque avant : si l'ordinateur ne se réveille pas, Lumen OS le saura au prochain démarrage.
    if (!await enregistrerTout()) { g.nuit = ''; garder(); return { etat: 'faire', detail: 'Essai non commencé : le disque n’accepte plus d’écriture.' }; }
    try {
      const s = await call<{ duree: number; profond: boolean | null }>('test_veille');
      z.innerHTML = '<p role="status">Réveillé. Vérification du Wi-Fi, du son et de la caméra…</p>';
      let apres = await compter();
      for (let i = 0; i < 12 && !revenu(avant, apres); i++) { await pause(2500); apres = await compter(); }
      return jugerVeille(s, avant, apres);
    } catch (e) { return { etat: 'ko', detail: `Veille impossible : ${errText(e)}.` }; } finally { g.nuit = ''; garder(); }
  };
  const FAIRE: Record<Essai, (z: HTMLElement) => Promise<Issue>> = { son, micro, camera, veille };

  const lancer = async (id: Essai) => {
    if (occupe || !faits) return;
    occupe = id; stop = false; dessiner();
    const z = zone(id);
    let r: Issue = null;
    try { r = await FAIRE[id](z); } catch (e) { r = { etat: 'ko', detail: `Essai interrompu : ${errText(e)}.` }; }
    z.innerHTML = ''; finir = null; occupe = '';
    // Arrêté par la personne : l'ancien résultat reste.
    if (r) { g.faits[id] = { id, ...r }; garder(); }
    dessiner();
    if (!w.ferme && !isLocked()) $(`[data-t="${id}"]`, E).focus();
  };
  const essayer = (id: Essai) => {
    if (id !== 'veille') { void lancer(id); return; }
    ask(w.el, `Endormir l’ordinateur maintenant ? Enregistrez d’abord votre travail. Attendez une demi-minute, puis réveillez-le avec une touche ou le bouton d’allumage. S’il ne se réveille pas, gardez ce bouton appuyé dix secondes, puis rallumez-le.${faits?.essai ? ' En mode essai, envoyez d’abord le rapport : il serait perdu.' : ''}`, null, () => void lancer('veille'));
  };

  // ---------------------------------------------------------------- rapport
  const enregistrer = async () => {
    const d = new Date(), z = (n: number) => String(n).padStart(2, '0'), nom = `Test de l’ordinateur du ${z(d.getDate())}-${z(d.getMonth() + 1)}-${d.getFullYear()}`;
    const c = await choisir(w.el, { titre: 'Enregistrer le rapport', depart: fs().special.documents, nom: nom + '.txt', filtre: e => /\.txt$/i.test(e.name) }); if (!c) return;
    const ou = c.slice(0, -1), libre = await freeName(ou, c.at(-1)!.replace(/\.txt$/i, ''), '.txt'), p = [...ou, libre];
    try { await fs().writeText(p, texte()); toast('Rapport enregistré', libre, null, ['ouvrir', p]); } catch (e) { toast('Enregistrement impossible', errText(e), 'error'); }
  };
  w.body.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button'); if (!b) return; const d = b.dataset;
    if (d.t) { if (occupe === d.t) arreter(); else essayer(d.t as Essai); }
    else if ('re' in d) void verifier();
    else if ('cp' in d) navigator.clipboard.writeText(texte()).then(() => toast('Rapport copié', 'Collez-le dans un message.', null), () => toast('Copie impossible', 'Le presse-papiers est indisponible.', 'error'));
    else if ('sv' in d) void enregistrer();
    else if ('qr' in d) {
      if (Q.firstChild) { Q.innerHTML = code = ''; return; }
      code = courriel(texte());
      Q.innerHTML = `<div class="tp-q"><div style="flex:1 1 300px">${qr(code, 'L')}</div><p>Visez ce code avec l’appareil photo du téléphone, puis touchez le lien. Un e-mail déjà écrit s’ouvre : choisissez à qui l’envoyer, ou copiez son texte ailleurs. Cet ordinateur n’a pas besoin d’Internet.</p></div>`;
      Q.scrollIntoView({ block: 'nearest' });
    }
  });
  T.oninput = () => { g.remarques = T.value; garder(); dessiner(); };
  // Écran verrouillé : ni micro ni caméra. La veille, elle, verrouille l'écran et continue.
  const off = on('lock', () => { if (occupe !== 'veille') arreter(); });
  w.onclose = () => { off(); arreter(); };
  w.refresh = dessiner;
  dessiner(); void verifier();
}
