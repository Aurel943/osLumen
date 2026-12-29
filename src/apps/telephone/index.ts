import './telephone.css';
import { encode } from 'uqr';
import { $, esc, h } from '../../core/dom';
import { emit } from '../../core/bus';
import { fs, type Path } from '../../fs';
import { errText } from '../../system/controls';
import { bytes } from '../../system/info';
import { adresse, relier, type Lien, type Nouvelle } from '../../system/telephone';
import { servirDemo } from '../../telephone/demo';
import { remember } from '../../shell/clipboard';
import { toast } from '../../shell/toast';
import { getActive, openApp, type Win } from '../../wm/wm';
import { choisir } from '../choisir';
import { openFile } from '../openFile';
import { undoCreate } from '../undo';
import { DEPOT, getDragged, type Depot } from '../files/echange';

/** QR code dessiné d'un seul tracé, toujours noir sur blanc : c'est ce que les téléphones lisent le mieux. */
export function qr(texte: string): string {
  const { data, size } = encode(texte, { ecc: 'M', border: 3 });
  let d = '';
  data.forEach((l, y) => { for (let x = 0; x < size; x++) if (l[x]) { let n = 1; while (l[x + n]) n++; d += `M${x} ${y}h${n}v1h-${n}z`; x += n; } });
  return `<svg viewBox="0 0 ${size} ${size}" role="img" aria-label="QR code à scanner avec l’appareil photo du téléphone" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
const estLien = (t: string): boolean => /^https?:\/\/\S+$/i.test(t.trim());

/** Téléphone : un QR code à scanner, et des photos, des fichiers et des textes passent dans les deux sens. */
export function initTelephone(w: Win, arg?: unknown): void {
  w.body.innerHTML = `<div class="tel"><section class="tel-g"></section><section class="tel-d"><div class="tel-a"><button type="button" class="pri" data-f>Envoyer des fichiers…</button><form><input autocomplete="off" aria-label="Texte ou lien à envoyer au téléphone" placeholder="Texte ou lien à envoyer"><button>Envoyer</button></form></div><p class="mut tel-s" role="status"></p><ul></ul></section></div>`;
  const G = $('.tel-g', w.body), dire = $('.tel-s', w.body), U = $('ul', w.body), I = $<HTMLInputElement>('input', w.body);
  let lien: Lien | null = null, coupe = () => {}, ferme = false, tour = 0, relie = '', occupe = 0;
  const attente: Path[] = Array.isArray(arg) ? arg as Path[] : [], lignes = new Map<string, HTMLElement>();

  // Fichiers reçus d'affilée : une seule notification, et une seule ligne dans « Annuler ».
  let lot: Path[] = [], lotT = 0;
  const finLot = () => {
    const l = lot; lot = []; if (!l.length) return;
    emit('fs:changed'); undoCreate(l, 'réception');
    toast(l.length === 1 ? 'Fichier reçu du téléphone' : `${l.length} fichiers reçus du téléphone`, l.length === 1 ? l[0].at(-1) : 'Cliquez pour ouvrir le dossier', 'notif', () => { if (l.length === 1) void openFile(l[0]); else openApp('files', l[0].slice(0, -1)); });
  };
  const ligne = (cle: string, titre: string): HTMLElement => {
    let li = lignes.get(cle);
    if (!li) { li = h('li', '', `<div><b>${esc(titre)}</b><small></small></div>`); lignes.set(cle, li); U.prepend(li); $('.tel-v', w.body)?.remove(); }
    return li;
  };
  const nouvelle = (n: Nouvelle) => {
    if (n.t === 'arrive') { relie = n.nom; dire.textContent = `« ${n.nom} » est relié`; dire.classList.add('ok'); /* La fenêtre le dit déjà quand on la regarde. */ if (getActive() !== w) toast('Téléphone relié', n.nom); }
    else if (n.t === 'texte') {
      const li = h('li', 'txt', `<div><p>${esc(n.texte)}</p><small>Texte du téléphone</small></div>${estLien(n.texte) ? '<button type="button" data-o>Ouvrir</button>' : ''}<button type="button" data-c>Copier</button>`);
      $('[data-c]', li).onclick = () => { remember(n.texte); void navigator.clipboard?.writeText(n.texte).catch(() => {}); toast('Texte copié', 'Ctrl + V pour coller', null); };
      if (estLien(n.texte)) $('[data-o]', li).onclick = () => openApp('web', n.texte.trim());
      U.prepend(li); $('.tel-v', w.body)?.remove(); toast('Texte reçu du téléphone', n.texte.slice(0, 120));
    } else if (n.t === 'rate') { occupe = 0; const li = ligne(`recu${n.id}`, n.nom); $('small', li).textContent = 'Envoi interrompu'; li.querySelector('progress')?.remove(); }
    else if (n.t === 'avance') {
      const li = ligne(n.sens + n.id, n.nom), fini = n.fait >= n.taille; occupe = fini ? 0 : Date.now();
      let p = li.querySelector('progress');
      if (!p && !fini && n.fait) { p = h('progress'); p.max = 1; li.append(p); }
      if (p) p.value = n.fait / (n.taille || 1);
      $('small', li).textContent = n.sens === 'recu' ? `Réception : ${bytes(n.fait)} sur ${bytes(n.taille)}` : fini ? `Envoyé · ${bytes(n.taille)}` : n.fait ? `Envoi : ${bytes(n.fait)} sur ${bytes(n.taille)}` : 'Proposé au téléphone';
      if (fini && n.sens === 'envoye') p?.remove();
    } else {
      occupe = 0;
      const li = ligne(`recu${n.id}`, n.nom); li.querySelector('progress')?.remove();
      $('b', li).textContent = n.nom; $('small', li).textContent = `Reçu · ${bytes(n.taille)}`;
      if (n.chemin) {
        const p = n.chemin; lot.push(p); clearTimeout(lotT); lotT = window.setTimeout(finLot, 1500);
        const b = h('button', '', 'Ouvrir'), d = h('button', '', 'Dossier'); b.type = d.type = 'button'; b.onclick = () => void openFile(p); d.onclick = () => openApp('files', p.slice(0, -1)); li.append(b, d);
      }
    }
  };
  const envoyer = async (l: Path[]) => {
    if (!lien) { attente.push(...l); return; }
    for (const p of l) try { await lien.fichier(p); } catch (e) { toast('Envoi impossible', `${p.at(-1)} : ${errText(e)}`, 'error'); }
    if (l.length && !relie) dire.textContent = 'Ils partiront dès que le téléphone sera relié.';
  };

  const demarrer = async () => {
    const t = ++tour; coupe(); await lien?.fin(); lien = null; relie = ''; dire.classList.remove('ok');
    G.innerHTML = '<p class="mut">Préparation…</p>'; dire.textContent = '';
    let l: Lien;
    try { l = await relier(nouvelle); } catch (e) {
      if (t !== tour) return;
      G.innerHTML = `<div class="tel-e"><b>Pas de réseau local</b><p>${esc(errText(e))}</p><button type="button" class="pri" data-r>Réessayer</button></div>`; return;
    }
    if (ferme || t !== tour) { await l.fin(); return; }
    lien = l;
    if (l.url) {
      const [adr] = l.url.split('#');
      G.innerHTML = `<div class="tel-q">${qr(l.url)}</div><ol><li>Mettez le téléphone sur le même Wi-Fi que cet ordinateur.</li><li>Ouvrez son appareil photo et visez ce code.</li><li>Touchez le lien qui apparaît : rien à installer.</li></ol>
${l.ouvert ? '' : '<p class="tel-w">Le pare-feu de cet ordinateur bloque l’accès du téléphone. Autorisez les ports 47632:47635/tcp dans Paramètres › Administration.</p>'}
<details><summary>La page ne s’ouvre pas ?</summary><p>Le téléphone doit pouvoir joindre ${esc(adr)}. Les réseaux « invités » et certains Wi-Fi publics l’empêchent. Dans une machine virtuelle, choisissez un réseau « ponté » (bridged) : avec le réseau partagé, seul l’ordinateur hôte la voit.</p></details>
<p class="mut tel-n">Tout reste sur votre réseau, chiffré avec ce code. Fermer cette fenêtre coupe la connexion. <button type="button" class="lk" data-r>Nouveau code</button></p>`;
    } else {
      G.innerHTML = '<div class="tel-t"><iframe title="Téléphone de démonstration" src="telephone.html#demo"></iframe></div><p class="mut tel-n">Sur ce site, le téléphone est imaginaire : essayez-le. Dans Lumen OS, un QR code ouvre cette page sur votre vrai téléphone.</p>';
      coupe = servirDemo($<HTMLIFrameElement>('iframe', G), l.repondre!);
    }
    await envoyer(attente.splice(0));
  };
  // Autre Wi-Fi : l'adresse du code n'est plus la bonne. Un transfert en cours garde l'ancienne jusqu'au bout.
  const veille = window.setInterval(async () => { if (!lien?.url || Date.now() - occupe < 60_000) return; const a = await adresse(); if (!ferme && lien?.url && a !== lien.ip) void demarrer(); }, 5000);

  w.body.addEventListener('click', async e => {
    const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return;
    if ('r' in b.dataset) void demarrer();
    if ('f' in b.dataset) { const p = await choisir(w.el, { titre: 'Envoyer au téléphone', depart: fs().special.pictures }); if (p) void envoyer([p]); }
  });
  $('form', w.body).onsubmit = async e => {
    e.preventDefault(); const t = I.value.trim(); if (!t || !lien) return;
    try { await lien.texte(t); I.value = ''; const li = h('li', 'txt', `<div><p>${esc(t)}</p><small>Envoyé au téléphone</small></div>`); U.prepend(li); $('.tel-v', w.body)?.remove(); } catch (x) { toast('Envoi impossible', errText(x), 'error'); }
  };
  // Fichiers déposés depuis Fichiers ou le bureau.
  const zone = $('.tel', w.body);
  zone.ondragover = e => { if (getDragged()) { e.preventDefault(); zone.classList.add('drop'); } };
  zone.ondragleave = () => zone.classList.remove('drop');
  zone.ondrop = e => { const l = getDragged(); zone.classList.remove('drop'); if (l) { e.preventDefault(); void envoyer(l); } };
  let dt = 0;
  zone.addEventListener(DEPOT, e => {
    const d = (e as CustomEvent<Depot>).detail, l = d.paths; d.pris = true; clearTimeout(dt); zone.classList.toggle('drop', !d.lacher);
    if (d.lacher) void envoyer(l); else dt = window.setTimeout(() => zone.classList.remove('drop'), 1500);
  });
  U.innerHTML = '<li class="tel-v mut">Déposez ici des fichiers pour les envoyer. Ce qui vient du téléphone arrive aussi dans cette liste, rangé dans Images › Téléphone ou Téléchargements.</li>';
  w.reopen = a => { if (Array.isArray(a)) void envoyer(a as Path[]); };
  w.onclose = () => { ferme = true; clearInterval(veille); coupe(); finLot(); void lien?.fin(); };
  void demarrer();
}
