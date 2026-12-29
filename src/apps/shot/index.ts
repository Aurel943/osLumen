import { $ } from '../../core/dom';
import { on } from '../../core/bus';
import { G } from '../../core/glyphs';
import { minimize, restore, type Win } from '../../wm/wm';
import { screenshot, type Quoi } from '../../system/screenshot';
import { arreter, demarrer, depuis, garderOptions, options, peutEnregistrer } from '../../system/enregistrement';
import { openFile } from '../openFile';
import { libelle } from '../../shell/raccourcis';

/** Capture d'écran : image ou vidéo, tout de suite ou avec un délai ; la fenêtre se cache pendant la prise. */
export function initShot(w: Win): void {
  w.body.innerHTML = `<div class="shot"><svg viewBox="0 0 24 24">${G.shot}</svg>
<p>Enregistrée dans <b>Images › Captures d’écran</b>.</p>
<div class="row"><button class="pri" data-q="tout">Tout l’écran</button><button data-q="choix">Zone ou fenêtre</button></div>
<div class="row"><label>Délai <select name="d" aria-label="Délai avant la capture"><option value="0">aucun</option><option value="3">3 s</option><option value="10">10 s</option></select></label></div>
<p><small>Raccourcis : Impr. écran pour tout l’écran, ${libelle('capture') || 'Maj + Impr. écran'} pour une zone ou une fenêtre.</small></p>
<div class="video" hidden><div class="row"><button class="pri" data-v></button></div>
<div class="row"><label><input type="checkbox" name="son"> Son de l’ordinateur</label><label><input type="checkbox" name="micro"> Micro</label></div>
${libelle('filmer') ? `<p><small>Raccourci : ${libelle('filmer')}, pour commencer comme pour arrêter.</small></p>` : ''}</div></div>`;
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
    const q = t.dataset.q as Quoi | undefined; if (!q) return;
    minimize(w);
    setTimeout(async () => { await screenshot(openFile, q); restore(w); }, 350 + +$<HTMLSelectElement>('[name=d]', w.body).value * 1000);
  };
}
