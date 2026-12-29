/** Choix d'une couleur libre : trois curseurs et un code « #rrggbb ». Les couleurs choisies restent proposées ensuite. */
import './nuancier.css';
import { $, $$, esc, h } from '../core/dom';
import { G } from '../core/glyphs';
import { S, saveS } from '../settings/state';
import { accentVisible, depuisTSC, estCouleur, lireCouleur, surAccent, versTSC } from '../settings/lisible';
import { donnerClavier, poser } from '../wm/dialog';

/** Couleurs personnelles gardées. */
const GARDER = 6;
const retenir = (c: string, base: string[]): void => { if (!base.includes(c)) { S.couleurs = [c, ...S.couleurs.filter(x => x !== c)].slice(0, GARDER); saveS(); } };

/** Pastilles : couleurs proposées, couleurs personnelles, puis « Autre couleur ». `attr` : attribut lu au clic. */
export function pastilles(base: string[], actuelle: string, attr: (c: string) => string): string {
  const l = [...new Set([...base, ...S.couleurs.filter(estCouleur), ...(estCouleur(actuelle) ? [actuelle] : [])])];
  return l.map((c, i) => `<button type="button" ${attr(c)} style="background:${c}" class="${c === actuelle ? 'on' : ''}" aria-label="${i < base.length ? `Couleur ${i + 1}` : `Couleur personnelle ${esc(c)}`}" aria-pressed="${c === actuelle}"></button>`).join('')
    + '<button type="button" class="autrec" data-autrec title="Autre couleur…" aria-label="Autre couleur"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6v12M6 12h12"/></svg></button>';
}

const CURSEURS: [string, string, number][] = [['t', 'Teinte', 360], ['s', 'Saturation', 100], ['c', 'Clarté', 100]];
/** Boîte de choix posée sur `hote`. `essayer` : appelée à chaque mouvement, puis avec null à la fermeture. Renvoie null si l'on annule. */
export function choisirCouleur(hote: HTMLElement, depart: string, base: string[], essayer: (c: string | null) => void = () => {}): Promise<string | null> {
  return new Promise(fini => {
    if ($('.nua', hote)) { fini(null); return; }
    let c = depart, v = versTSC(depart);
    const o = h('div', 'dlg', `<form class="nua"><h3>Autre couleur</h3><div class="nu-a" aria-hidden="true"><b>Aperçu</b><i>${`<svg viewBox="0 0 24 24">${G.paint}</svg>`}</i></div>
${CURSEURS.map(([k, n, max]) => `<label><span>${n}</span><input type="range" min="0" max="${max}" step="1" data-n="${k}"></label>`).join('')}
<label><span>Code</span><input type="text" data-code maxlength="7" autocomplete="off" spellcheck="false" aria-label="Code de la couleur, par exemple #3d8bfd"></label>
<small class="mut" role="status"></small>
<div><button type="button" class="ghost">Annuler</button><button class="pri">Choisir</button></div></form>`);
    const code = $<HTMLInputElement>('[data-code]', o), curs = $$<HTMLInputElement>('[data-n]', o), ap = $('.nu-a', o), mot = $('small', o), ok = $<HTMLButtonElement>('.pri', o);
    const montrer = (saisie = false) => {
      curs.forEach((r, i) => { r.value = String(Math.round(v[i])); });
      curs[1].style.setProperty('--g', `${depuisTSC([v[0], 0, v[2]])},${depuisTSC([v[0], 100, v[2]])}`);
      curs[2].style.setProperty('--g', `#000,${depuisTSC([v[0], v[1], 50])},#fff`);
      if (!saisie) code.value = c;
      code.removeAttribute('aria-invalid'); ok.disabled = false;
      const sombre = document.body.dataset.mode === 'dark', vu = accentVisible(c, sombre, S.contrast);
      ap.style.background = vu; ap.style.color = surAccent(vu);
      mot.textContent = vu === c ? '' : `Trop proche du fond des fenêtres : Lumen l’${sombre ? 'éclaircit' : 'assombrit'} un peu pour que les boutons restent visibles.`;
      essayer(c);
    };
    const fermer = (r: string | null) => { o.remove(); essayer(null); if (r) retenir(r, base); fini(r); };
    curs.forEach((r, i) => { r.oninput = () => { v[i] = +r.value; c = depuisTSC(v); montrer(); }; });
    code.oninput = () => {
      const l = lireCouleur(code.value);
      if (l) { c = l; v = versTSC(l); montrer(true); } else { code.setAttribute('aria-invalid', 'true'); ok.disabled = true; mot.textContent = 'Un code a six chiffres ou lettres de A à F, comme #3d8bfd.'; }
    };
    poser(o, hote, () => fermer(null));
    montrer();
    donnerClavier(() => curs[0].focus());
    $('.ghost', o).onclick = () => fermer(null);
    $('form', o).onsubmit = e => { e.preventDefault(); if (!ok.disabled) fermer(c); };
  });
}
