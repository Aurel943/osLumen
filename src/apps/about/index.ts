import './about.css';
import { LOGO } from '../../core/glyphs';
import { getApps, type Win } from '../../wm/wm';
import { fs } from '../../fs';

export function initAbout(w: Win): void {
  const n = Object.values(getApps()).filter(a => !a.hidden).length;
  w.body.innerHTML = `<div class="ab"><div class="lg">${LOGO}</div><h2>Lumen OS</h2><p>Un bureau imaginaire qui tourne entièrement dans votre navigateur. Les fichiers fournis au départ sont des exemples.</p><dl><dt>Version</dt><dd>1.0 « Aube »</dd><dt>Applis</dt><dd>${n} intégrées</dd><dt>Stockage</dt><dd>${fs().label}</dd><dt>Raccourcis</dt><dd>Ctrl + Alt + T : terminal<br>Échap : fermer les menus<br>Suppr : supprimer (Fichiers)</dd></dl></div>`;
}
