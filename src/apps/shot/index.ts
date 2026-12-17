import { G } from '../../core/glyphs';
import { minimize, restore, type Win } from '../../wm/wm';
import { screenshot } from '../../system/screenshot';
import { openFile } from '../openFile';

/** Capture d'écran : tout de suite ou avec un délai, la fenêtre se cache pendant la prise. */
export function initShot(w: Win): void {
  w.body.innerHTML = `<div class="shot"><svg viewBox="0 0 24 24">${G.shot}</svg>
<p>Capture de tout l’écran, enregistrée dans <b>Images › Captures d’écran</b>.<br><small>Raccourci : touche Impr. écran.</small></p>
<div class="row"><button class="pri" data-d="0">Capturer</button><button data-d="3">Dans 3 s</button><button data-d="10">Dans 10 s</button></div></div>`;
  w.body.onclick = e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-d]'); if (!b) return;
    minimize(w);
    setTimeout(async () => { await screenshot(openFile); restore(w); }, 350 + +b.dataset.d! * 1000);
  };
}
