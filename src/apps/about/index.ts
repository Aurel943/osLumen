import './about.css';
import { LOGO } from '../../core/glyphs';
import { inTauri } from '../../core/env';
import { getApps, type Win } from '../../wm/wm';
import { fs } from '../../fs';
import { DOWNLOAD_URL } from '../../system/download';
import { RACCOURCIS, libelle } from '../../shell/raccourcis';

export function initAbout(w: Win): void {
  const n = Object.values(getApps()).filter(a => !a.hidden).length;
  const app = inTauri();
  const intro = app
    ? 'Votre bureau Lumen, branché sur l’ordinateur : vrais fichiers, vrai terminal, applis installées et mesures du système.'
    : 'Un bureau qui tourne entièrement dans votre navigateur. Les fichiers fournis au départ sont des exemples.';
  const keys = [...RACCOURCIS.filter(([id]) => libelle(id)).map(([id, , d]) => `${libelle(id)} : ${d.replace(/ \(.*\)$/, '')}`), 'Alt + Q (ou Alt + Tab) : passer d’une fenêtre à l’autre', 'F11 : plein écran', 'Impr. écran : capture d’écran', 'Échap : fermer les menus et les questions', 'Alt + ← / → / ↑ : précédent, suivant, dossier parent (Fichiers)', 'F2, Suppr, Ctrl + X, C, V, Z : renommer, supprimer, couper, copier, coller, annuler (Fichiers et bureau)', 'Ctrl + clic ou clic du milieu dans la barre : nouvelle fenêtre'].join('<br>');
  w.body.innerHTML = `<div class="ab"><div class="lg">${LOGO}</div><h2>Lumen OS</h2><p>${intro}</p>${app ? '' : `<a class="dl" href="${DOWNLOAD_URL}" target="_blank" rel="noopener">Télécharger Lumen OS</a><p class="os">Image ISO pour PC ou machine virtuelle</p>`}<dl><dt>Version</dt><dd>1.1 « Midi »</dd><dt>Édition</dt><dd>${app ? 'Système' : 'Démo web'}</dd><dt>Applis</dt><dd>${n} intégrées</dd><dt>Stockage</dt><dd>${fs().label}</dd><dt>Raccourcis<br><small>À changer dans Paramètres › Clavier et langue</small></dt><dd>${keys}</dd></dl></div>`;
}
