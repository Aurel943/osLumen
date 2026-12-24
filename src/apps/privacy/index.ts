import './privacy.css';
import { esc } from '../../core/dom';
import { on } from '../../core/bus';
import { inTauri } from '../../core/env';
import { G } from '../../core/glyphs';
import { S, saveS } from '../../settings/state';
import { audioDevices, errText, micSet } from '../../system/controls';
import { adminDo } from '../../system/admin';
import { CONFID, QUOI, couper, effacerConfid, enCours, isolable, lireConfid, nomConfid, reglerConfid, type Quoi } from '../../system/confid';
import { couperCamera } from '../../system/confidDemo';
import { appliInstallee, installedApps, letterIco } from '../../system/launcher';
import { icoAppli } from '../../shell/applis';
import { ask } from '../../wm/dialog';
import { toast } from '../../shell/toast';
import { noter } from '../../core/historique';
import type { Win } from '../../wm/wm';
import { duree, parJour, plage } from './journal';

const GL: Record<Quoi, string> = { camera: G.cam, micro: G.micro, reseau: G.web };
const svg = (g: string, s = 20): string => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true">${g}</svg>`;
const MAX = 200;

/** Confidentialité : qui s'est servi de la caméra, du micro et d'Internet, quand, et de quoi le couper. */
export function initPrivacy(w: Win): void {
  let filtre: Quoi | '' = '', micro: boolean | null = null, occupe = '', autres: [string, string][] = [];
  const ico = (a: string) => a === 'lumen' ? icoAppli('about', 30) : appliInstallee(a) ? icoAppli('x:' + a, 30) : letterIco(nomConfid(a), 30);
  const demo = !inTauri();

  const appli = (a: string): string => {
    const v = CONFID!, der = v.journal.filter(u => u.app === a).sort((x, y) => y.fin - x.fin)[0], c = v.coupes[a] ?? [];
    const b = (['camera', 'micro', 'reseau'] as Quoi[]).filter(q => a !== 'lumen' && (q === 'micro' || isolable(a))).map(q => {
      const k = c.includes(q), t = `${QUOI[q]} : ${k ? 'coupé' + (q === 'camera' ? 'e' : '') : 'permis' + (q === 'camera' ? 'e' : '')}`;
      return `<button class="pvb ${k ? 'non' : ''}" data-app="${esc(a)}" data-q="${q}" aria-pressed="${!k}" title="${t}" aria-label="${t} pour ${esc(nomConfid(a))}" ${occupe ? 'disabled' : ''}>${svg(GL[q])}</button>`;
    }).join('');
    return `<li>${ico(a)}<span><b>${esc(nomConfid(a))}</b><small>${der ? `${QUOI[der.quoi]} · ${der.vif ? 'en ce moment' : parJour([der])[0][0].toLowerCase() + ', ' + plage(der)}` : 'Aucun usage relevé'}</small></span>${b}</li>`;
  };
  const r = () => {
    const v = CONFID, y = w.body.querySelector('.pv')?.scrollTop ?? 0;
    if (!v) { w.body.innerHTML = '<div class="pv"><p class="mut">Disponible quand Lumen OS est le système de la machine.</p></div>'; return; }
    const vifs = enCours(v), apps = [...new Set([...Object.keys(v.coupes), ...[...v.journal].sort((a, b) => b.fin - a.fin).map(u => u.app)])], l = v.journal.filter(u => !filtre || u.quoi === filtre), jours = parJour(l.sort((a, b) => b.debut - a.debut).slice(0, MAX));
    const reste = autres.filter(([c]) => !apps.includes(c));
    w.body.innerHTML = `<div class="pv"><header class="${vifs.length ? 'vif' : ''}">${svg(vifs.length ? GL[vifs[0].quoi] : G.admin, 44)}<span><h2>${vifs.length ? vifs.map(u => `${esc(nomConfid(u.app))} utilise ${u.quoi === 'camera' ? 'la caméra' : 'le micro'}`).join('<br>') : 'Ni caméra ni micro en ce moment'}</h2><p>Un témoin apparaît dans la barre des tâches dès qu’une appli s’en sert.</p></span></header>
${demo ? '<p class="note">Démo : ces applis et ces heures sont imaginaires. Un site ne voit pas ce que font vos programmes ; dans Lumen OS installé, tout est réel.</p>' : ''}
<h3>Pour toutes les applis</h3><ul><li>${svg(G.cam)}<span><b>Caméra</b><small>${v.camera ? 'La couper demande votre mot de passe. Une appli qui filme déjà doit être fermée.' : 'Aucune caméra branchée'}</small></span><button class="tg ${v.camera_coupee ? '' : 'on'}" data-cam aria-label="Caméra permise" aria-pressed="${!v.camera_coupee}" ${occupe ? 'disabled' : ''}></button></li>
${micro === null ? '' : `<li>${svg(G.micro)}<span><b>Micro</b><small>Coupé, il ne donne plus que du silence</small></span><button class="tg ${micro ? '' : 'on'}" data-mic aria-label="Micro permis" aria-pressed="${!micro}"></button></li>`}</ul>
<h3>Appli par appli</h3>${apps.length ? `<ul>${apps.map(appli).join('')}</ul>` : '<p class="mut">Aucune appli relevée pour l’instant.</p>'}
${reste.length ? `<p class="pvx"><select data-plus aria-label="Couper une autre appli"><option value="">Couper une autre appli…</option>${reste.map(([c, n]) => `<option value="${esc(c)}">${esc(n)}</option>`).join('')}</select></p>` : ''}
<h3>Journal <span class="seg" role="group" aria-label="Montrer">${([['', 'Tout'], ['camera', 'Caméra'], ['micro', 'Micro'], ['reseau', 'Internet']] as const).map(([q, n]) => `<button data-f="${q}" aria-pressed="${filtre === q}">${n}</button>`).join('')}</span></h3>
${jours.map(([j, l]) => `<h4>${j}</h4><ul class="pvj">${l.map(u => `<li>${svg(GL[u.quoi], 18)}<span><b>${esc(nomConfid(u.app))}</b></span><small>${QUOI[u.quoi]}</small><small class="pvt">${plage(u)}${u.fin - u.debut >= 60_000 ? ` · ${duree(u.fin - u.debut)}` : ''}</small></li>`).join('')}</ul>`).join('') || `<p class="mut">${S.confid ? 'Rien à montrer.' : 'Le journal est arrêté.'}</p>`}
<h3>Réglages</h3><ul><li><span><b>Tenir le journal</b><small>Gardé 30 jours sur cet ordinateur seulement ; ni adresse visitée, ni contenu</small></span><button class="tg ${S.confid ? 'on' : ''}" data-tenir aria-label="Tenir le journal" aria-pressed="${S.confid}"></button></li></ul>
<p class="pvx"><button data-eff ${v.journal.length ? '' : 'disabled'}>Effacer le journal…</button></p>
<p class="mut foot">Ce qu’il faut savoir : couper Internet ou la caméra vaut à la prochaine ouverture de l’appli par Lumen OS, et les applis de la Boutique restent coupées d’où qu’elles s’ouvrent. Une appli installée autrement, lancée depuis un terminal, échappe à ces deux limites. Une connexion Internet de quelques secondes peut manquer au journal, ainsi que ce que fait le système lui-même.</p></div>`;
    w.body.querySelector('.pv')!.scrollTop = y;
  };
  /** Le bouton qui a le focus le garde après un nouveau dessin. */
  const draw = () => {
    if (!w.el.isConnected) return;
    const a = document.activeElement as HTMLElement | null, k = a && w.body.contains(a) ? JSON.stringify({ ...a.dataset }) : '';
    if (a?.tagName === 'SELECT' && w.body.contains(a)) return;
    r(); if (k) [...w.body.querySelectorAll<HTMLElement>('button')].find(b => JSON.stringify({ ...b.dataset }) === k)?.focus({ preventScroll: true });
  };
  const travail = async (id: string, f: () => Promise<unknown>) => { occupe = id; draw(); try { await f(); } catch (e) { toast('Réglage impossible', errText(e), 'error'); } occupe = ''; await lireConfid(); draw(); };
  const changer = (app: string, q: Quoi) => travail(app + q, async () => {
    const oui = !CONFID?.coupes[app]?.includes(q);
    await couper(app, q, oui);
    noter('reglage', `${QUOI[q]} ${oui ? 'coupé' : 'rendu'}${q === 'camera' ? 'e' : ''} : ${nomConfid(app)}`, async () => { await couper(app, q, !oui); draw(); });
    toast(`${QUOI[q]} ${oui ? 'coupé' : 'permis'}${q === 'camera' ? 'e' : ''} pour ${nomConfid(app)}`, q === 'micro' ? 'Tout de suite.' : 'Si l’appli est ouverte, fermez-la : c’est à sa prochaine ouverture que cela compte.', null);
  });
  w.body.onclick = e => {
    const t = (e.target as Element).closest<HTMLElement>('button'); if (!t) return; const d = t.dataset;
    if (d.f !== undefined) { filtre = d.f as Quoi | ''; draw(); }
    else if (d.app) void changer(d.app, d.q as Quoi);
    else if ('cam' in d) void travail('cam', async () => { const c = !!CONFID?.camera_coupee; await adminDo('camera', [c ? 'oui' : 'non']); if (demo) couperCamera(!c); });
    else if ('mic' in d) void travail('mic', async () => { if (!demo) await micSet(undefined, !micro); micro = !micro; });
    else if ('tenir' in d) { S.confid = !S.confid; saveS(); void travail('tenir', reglerConfid); }
    else if ('eff' in d) ask(w.el, 'Effacer tout le journal de confidentialité ? C’est définitif. Les coupures restent en place.', null, () => void travail('eff', effacerConfid));
  };
  w.body.onchange = e => {
    const t = e.target as HTMLSelectElement; if (!('plus' in t.dataset) || !t.value) return;
    const a = t.value; t.blur(); void changer(a, 'reseau');
  };
  const off = on('confid', draw), t = setInterval(() => void Promise.all([lireConfid(), lireMicro()]).then(draw), 5000);
  // Coupé aussi depuis Paramètres ou le clavier : relu en même temps que le journal.
  async function lireMicro(): Promise<void> { if (demo) micro ??= false; else if (!occupe) micro = (await audioDevices().catch(() => null))?.mic?.[1] ?? null; }
  w.onclose = () => { off(); clearInterval(t); };
  w.refresh = draw; r();
  void (async () => {
    await lireMicro();
    autres = (await installedApps().catch(() => [])).map((a): [string, string] => [a.cle, a.name]);
    await lireConfid(); draw();
  })();
}
