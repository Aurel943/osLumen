import { $ } from '../../core/dom';
import { on } from '../../core/bus';
import { G } from '../../core/glyphs';
import { minimize, restore, type Win } from '../../wm/wm';
import { screenshot } from '../../system/screenshot';
import { arreter, demarrer, depuis, garderOptions, options, peutEnregistrer } from '../../system/enregistrement';
import { openFile } from '../openFile';

/** Capture d'écran : image ou vidéo, tout de suite ou avec un délai ; la fenêtre se cache pendant la prise. */
export function initShot(w: Win): void {
  w.body.innerHTML = `<div class="shot"><svg viewBox="0 0 24 24">${G.shot}</svg>
<p>Tout l’écran, enregistré dans <b>Images › Captures d’écran</b>.</p>
<div class="row"><button class="pri" data-d="0">Capturer</button><button data-d="3">Dans 3 s</button><button data-d="10">Dans 10 s</button></div>
<p><small>Raccourci : touche Impr. écran.</small></p>
<div class="video" hidden><div class="row"><button class="pri" data-v></button></div>
<div class="row"><label><input type="checkbox" name="son"> Son de l’ordinateur</label><label><input type="checkbox" name="micro"> Micro</label></div>
<p><small>Raccourci : Ctrl + Alt + R, pour commencer comme pour arrêter.</small></p></div></div>`;
  const v = $('.video', w.body), son = $<HTMLInputElement>('[name=son]', v), micro = $<HTMLInputElement>('[name=micro]', v), b = $('[data-v]', v);
  ({ son: son.checked, micro: micro.checked } = options());
  const dessiner = () => { b.textContent = depuis ? 'Arrêter l’enregistrement' : 'Enregistrer une vidéo'; son.disabled = micro.disabled = !!depuis; };
  dessiner();
  const off = on('enregistrement', () => { if (w.el.isConnected) dessiner(); else off(); });
  void peutEnregistrer().then(ok => { v.hidden = !ok; });
  v.onchange = () => garderOptions({ son: son.checked, micro: micro.checked });
  w.body.onclick = e => {
    const t = (e.target as Element).closest<HTMLElement>('button'); if (!t) return;
    if (t === b) {
      if (depuis) { void arreter(); return; }
      minimize(w);
      setTimeout(async () => { if (!(await demarrer())) restore(w); }, 350);
      return;
    }
    minimize(w);
    setTimeout(async () => { await screenshot(openFile); restore(w); }, 350 + +t.dataset.d! * 1000);
  };
}
