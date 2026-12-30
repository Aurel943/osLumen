import './privacy.css';
import { esc } from '../../core/dom';
import { on } from '../../core/bus';
import { inTauri } from '../../core/env';
import { G } from '../../core/glyphs';
import { S, saveS } from '../../settings/state';
import { audioDevices, errText, micSet } from '../../system/controls';
import { adminDo } from '../../system/admin';
import { CONFID, QUOI, couper, effacerConfid, enCours, isolable, lireConfid, nomConfid, proteger, protegeables, reglerConfid, type Quoi } from '../../system/confid';
import { couperCamera } from '../../system/confidDemo';
import { appliInstallee, installedApps, letterIco } from '../../system/launcher';
import { icoAppli } from '../../shell/applis';
import { ask } from '../../wm/dialog';
import { toast } from '../../shell/toast';
import { noter } from '../../core/historique';
import type { Win } from '../../wm/wm';
import { fs } from '../../fs';
import { duree, parJour, plage } from './journal';

const GL: Record<Quoi, string> = { camera: G.cam, micro: G.micro, reseau: G.web };
const svg = (g: string, s = 20): string => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true">${g}</svg>`;
const MAX = 200;

/** Confidentialité : qui s'est servi de la caméra, du micro et d'Internet, quand, et de quoi le couper. */
export function initPrivacy(w: Win): void {
  let filtre: Quoi | '' = '', micro: boolean | null = null, occupe = '', autres: [string, string][] = [], aProteger: [string, string][] = [], dossiers: string[] = [];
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
  const protegee = (a: string): string => {
    const l = CONFID!.protegees[a], n = esc(nomConfid(a)), libres = dossiers.filter(d => !l.includes(d));
    return `<li class="pvf">${ico(a)}<span><b>${n}</b><small>${l.length ? 'Dossiers permis :' : `Ne voit que « Téléchargements › ${n} »`}</small>${l.length ? `<span class="pvd">${l.map(d => `<button data-ote="${esc(d)}" data-de="${esc(a)}" title="Ne plus permettre ${esc(d)}" aria-label="Ne plus permettre ${esc(d)} à ${n}" ${occupe ? 'disabled' : ''}>${esc(d)} ×</button>`).join('')}</span>` : ''}</span>
${libres.length ? `<select data-dossier="${esc(a)}" aria-label="Permettre un dossier à ${n}" ${occupe ? 'disabled' : ''}><option value="">Permettre un dossier…</option>${libres.map(d => `<option>${esc(d)}</option>`).join('')}</select>` : ''}<button class="tg on" data-prot="${esc(a)}" aria-label="Fenêtre protégée pour ${n}" aria-pressed="true" ${occupe ? 'disabled' : ''}></button></li>`;
  };
  const r = () => {
    const v = CONFID, y = w.body.querySelector('.pv')?.scrollTop ?? 0;
    if (!v) { w.body.innerHTML = '<div class="pv"><p class="mut">Disponible quand Lumen OS est le système de la machine.</p></div>'; return; }
    const vifs = enCours(v), apps = [...new Set([...Object.keys(v.coupes), ...[...v.journal].sort((a, b) => b.fin - a.fin).map(u => u.app)])], l = v.journal.filter(u => !filtre || u.quoi === filtre), jours = parJour(l.sort((a, b) => b.debut - a.debut).slice(0, MAX));
    const prot = Object.keys(v.protegees), resteProt = aProteger.filter(([c]) => !prot.includes(c));
    const reste = autres.filter(([c]) => !apps.includes(c));
    w.body.innerHTML = `<div class="pv"><header class="${vifs.length ? 'vif' : ''}">${svg(vifs.length ? GL[vifs[0].quoi] : G.admin, 44)}<span><h2>${vifs.length ? vifs.map(u => `${esc(nomConfid(u.app))} utilise ${u.quoi === 'camera' ? 'la caméra' : 'le micro'}`).join('<br>') : 'Ni caméra ni micro en ce moment'}</h2><p>Un témoin apparaît dans la barre des tâches dès qu’une appli s’en sert.</p></span></header>
${demo ? '<p class="note">Démo : ces applis et ces heures sont imaginaires. Un site ne voit pas ce que font vos programmes ; dans Lumen OS installé, tout est réel.</p>' : ''}
<h3>Pour toutes les applis</h3><ul><li>${svg(G.cam)}<span><b>Caméra</b><small>${v.camera ? 'La couper demande votre mot de passe. Une appli qui filme déjà doit être fermée.' : 'Aucune caméra branchée'}</small></span><button class="tg ${v.camera_coupee ? '' : 'on'}" data-cam aria-label="Caméra permise" aria-pressed="${!v.camera_coupee}" ${occupe ? 'disabled' : ''}></button></li>
${micro === null ? '' : `<li>${svg(G.micro)}<span><b>Micro</b><small>Coupé, il ne donne plus que du silence</small></span><button class="tg ${micro ? '' : 'on'}" data-mic aria-label="Micro permis" aria-pressed="${!micro}"></button></li>`}</ul>
<h3>Appli par appli</h3>${apps.length ? `<ul>${apps.map(appli).join('')}</ul>` : '<p class="mut">Aucune appli relevée pour l’instant.</p>'}
${reste.length ? `<p class="pvx"><select data-plus aria-label="Couper une autre appli"><option value="">Couper une autre appli…</option>${reste.map(([c, n]) => `<option value="${esc(c)}">${esc(n)}</option>`).join('')}</select></p>` : ''}
<h3>Fenêtre protégée</h3><p class="mut pvi">L’appli s’ouvre dans un écran et un dossier à elle : elle ne voit ni ce que vous tapez ailleurs, ni le reste de l’écran, ni vos fichiers. Pour coller dedans, utilisez Ctrl + V.</p>
${prot.length ? `<ul>${prot.map(protegee).join('')}</ul>` : ''}
${resteProt.length ? `<p class="pvx"><select data-proteger aria-label="Protéger une appli" ${occupe ? 'disabled' : ''}><option value="">Protéger une appli…</option>${resteProt.map(([c, n]) => `<option value="${esc(c)}">${esc(n)}</option>`).join('')}</select></p>` : prot.length ? '' : '<p class="mut">Aucune appli installée ne peut l’être pour l’instant : celles de la Boutique et les programmes .exe n’en font pas partie.</p>'}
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
  /** `d` : dossiers permis, ou null pour ne plus protéger. */
  const reglerProt = (a: string, d: string[] | null, titre: string, texte: string) => travail('prot' + a, async () => {
    const avant = CONFID?.protegees[a] ?? null;
    await proteger(a, d);
    noter('reglage', `${titre} : ${nomConfid(a)}`, async () => { await proteger(a, avant); draw(); });
    toast(`${titre} : ${nomConfid(a)}`, texte, null);
  });
  const demander = (a: string) => ask(w.el, `Ouvrir « ${nomConfid(a)} » en fenêtre protégée ? Elle repartira de zéro, dans un dossier à elle : ses réglages et comptes actuels sont gardés, et reviennent si vous coupez la protection. Certaines applis, surtout les jeux et la capture d’écran, peuvent mal marcher ainsi.`, null,
    () => void reglerProt(a, [], 'Fenêtre protégée', 'Si l’appli est ouverte, fermez-la : c’est à sa prochaine ouverture que cela compte.'), undefined, 'Protéger');
  w.body.onclick = e => {
    const t = (e.target as Element).closest<HTMLElement>('button'); if (!t) return; const d = t.dataset;
    if (d.f !== undefined) { filtre = d.f as Quoi | ''; draw(); }
    else if (d.prot) void reglerProt(d.prot, null, 'Fenêtre protégée coupée', 'À sa prochaine ouverture, l’appli retrouve ses réglages habituels. Son dossier à part est gardé.');
    else if (d.ote) void reglerProt(d.de!, CONFID!.protegees[d.de!].filter(x => x !== d.ote), `Dossier ${d.ote} retiré`, 'À la prochaine ouverture de l’appli.');
    else if (d.app) void changer(d.app, d.q as Quoi);
    else if ('cam' in d) void travail('cam', async () => { const c = !!CONFID?.camera_coupee; await adminDo('camera', [c ? 'oui' : 'non']); if (demo) couperCamera(!c); });
    else if ('mic' in d) void travail('mic', async () => { if (!demo) await micSet(undefined, !micro); micro = !micro; });
    else if ('tenir' in d) { S.confid = !S.confid; saveS(); void travail('tenir', reglerConfid); }
    else if ('eff' in d) ask(w.el, 'Effacer tout le journal de confidentialité ? C’est définitif. Les coupures restent en place.', null, () => void travail('eff', effacerConfid));
  };
  w.body.onchange = e => {
    const t = e.target as HTMLSelectElement, d = t.dataset, v = t.value; if (!v) return;
    t.blur();
    if ('plus' in d) void changer(v, 'reseau');
    else if ('proteger' in d) { t.value = ''; demander(v); }
    else if (d.dossier) void reglerProt(d.dossier, [...CONFID!.protegees[d.dossier], v], `Dossier ${v} permis`, 'À la prochaine ouverture de l’appli.');
  };
  const off = on('confid', draw), t = setInterval(() => void Promise.all([lireConfid(), lireMicro()]).then(draw), 5000);
  // Coupé aussi depuis Paramètres ou le clavier : relu en même temps que le journal.
  async function lireMicro(): Promise<void> { if (demo) micro ??= false; else if (!occupe) micro = (await audioDevices().catch(() => null))?.mic?.[1] ?? null; }
  w.onclose = () => { off(); clearInterval(t); };
  w.refresh = draw; r();
  void (async () => {
    await lireMicro();
    autres = (await installedApps().catch(() => [])).map((a): [string, string] => [a.cle, a.name]);
    aProteger = await protegeables();
    dossiers = (await fs().list([]).catch(() => [])).filter(x => x.dir && x.name !== 'Corbeille').map(x => x.name).sort((a, b) => a.localeCompare(b, 'fr'));
    await lireConfid(); draw();
  })();
}
