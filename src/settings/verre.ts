/**
 * Verre dépoli des grands panneaux : le fond d'écran est flouté une seule fois, dans une petite image, au lieu d'être
 * reflouté à chaque image d'une animation (`backdrop-filter`, ce qui faisait sauter le menu Démarrer).
 * L'image est posée dans `--verre` et employée par `styles/verre.css`, sous la classe `verre` de `body`.
 */
import { marges, mesures } from './barre';
import { S } from './state';

/** Flou et couleurs avivées : les mêmes que ceux des petits panneaux, floutés en direct. */
const FLOU = 30, VIF = 1.5;
/** Largeur maximale de l'image : agrandie par l'affichage, elle reste lisse puisqu'elle est floue. */
const LARGEUR = 192, CASE = 10;

/** Image du fond : taille en cases, et flou compté en cases. */
export function taille(l: number, h: number): { w: number; h: number; sigma: number } {
  const c = Math.max(CASE, l / LARGEUR);
  return { w: Math.max(1, Math.round(l / c)), h: Math.max(1, Math.round(h / c)), sigma: FLOU / c };
}

/** Place d'une image (`iw` × `ih`) qui couvre `w` × `h`, centrée comme un fond « cover » : x, y, largeur, hauteur. */
export function cadrer(iw: number, ih: number, w: number, h: number): [number, number, number, number] {
  const k = Math.max(w / iw, h / ih), dw = iw * k, dh = ih * k;
  return [(w - dw) / 2, (h - dh) / 2, dw, dh];
}

/** Flou gaussien et saturation, sur place, de pixels RVBA opaques ; au-delà du bord, le pixel du bord se répète. */
export function depolir(px: Uint8ClampedArray, w: number, h: number, sigma: number, vif = VIF): void {
  const r = Math.ceil(sigma * 3), noyau = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
  const somme = noyau.reduce((a, b) => a + b, 0);
  let de = Float32Array.from(px), vers = new Float32Array(px.length);
  const passe = (n: number, pas: number, lignes: number, saut: number) => {
    for (let l = 0; l < lignes; l++) for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) {
      let v = 0;
      for (let k = -r; k <= r; k++) v += noyau[k + r] * de[(l * saut + Math.min(n - 1, Math.max(0, i + k)) * pas) * 4 + c];
      vers[(l * saut + i * pas) * 4 + c] = v / somme;
    }
    [de, vers] = [vers, de];
  };
  passe(w, 1, h, w); passe(h, w, w, 1);
  for (let i = 0; i < px.length; i += 4) {
    // Même gris que `saturate()` en CSS.
    const g = .213 * de[i] + .715 * de[i + 1] + .072 * de[i + 2];
    for (let c = 0; c < 3; c++) px[i + c] = g + (de[i + c] - g) * vif;
    px[i + 3] = 255;
  }
}

async function dessiner(fond: string, l: number, h: number): Promise<string> {
  const img = new Image();
  img.src = /^url\("(.*)"\)$/s.exec(fond)![1];
  await img.decode();
  const t = taille(l, h), c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true })!;
  c.width = t.w; c.height = t.h;
  x.imageSmoothingQuality = 'high';
  // Image entière, débordant du canevas : un rectangle source est mal compris pour un SVG sans taille.
  x.drawImage(img, ...cadrer(img.naturalWidth, img.naturalHeight, t.w, t.h));
  const d = x.getImageData(0, 0, t.w, t.h);
  depolir(d.data, t.w, t.h, t.sigma);
  x.putImageData(d, 0, 0);
  return c.toDataURL();
}

let voulu = '', pret = false, actif = false, attente = 0, fondVu = '';
const montrer = (): void => { document.body.classList.toggle('verre', actif && pret); };
function preparer(): void {
  const m = marges(S.barreAuto ? 0 : mesures().barre), l = innerWidth - m.gauche - m.droite, h = innerHeight - m.haut - m.bas;
  const cle = `${l}x${h} ${fondVu}`;
  if (!actif || cle === voulu || l < 1 || h < 1) return;
  voulu = cle;
  // Fond illisible ou dessin refusé par le moteur web : les panneaux gardent leur flou en direct.
  void dessiner(fondVu, l, h).catch(() => '').then(u => {
    if (cle !== voulu) return;
    pret = !!u;
    if (u) document.body.style.setProperty('--verre', `url("${u}")`);
    montrer();
  });
}

/** Suit le fond d'écran affiché ; `oui` : effets automatiques, sans quoi le flou reste en direct ou absent. */
export function poserVerre(fond: string, oui: boolean): void {
  if (fond !== fondVu) pret = false;
  fondVu = fond; actif = oui;
  preparer(); montrer();
}
export function initVerre(): void {
  addEventListener('resize', () => { clearTimeout(attente); attente = window.setTimeout(preparer, 200); });
}
