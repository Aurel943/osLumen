/**
 * Sons de Lumen OS, synthétisés (aucun fichier). Leur volume suit le curseur de volume :
 * dans l'appli de bureau, ce curseur est le vrai volume de l'ordinateur ; sur le site, celui de Lumen.
 */
import { inTauri } from '../core/env';
import { S, Q } from '../settings/state';

export type Sound = 'notif' | 'tick' | 'alarm' | 'error';
const NOTES: Record<Sound, [number, number, number][]> = {
  // [fréquence Hz, début s, durée s]
  notif: [[880, 0, .12], [1320, .1, .18]],
  tick: [[660, 0, .07]],
  alarm: [[988, 0, .18], [784, .22, .18], [988, .44, .18], [784, .66, .18], [988, .88, .3]],
  error: [[330, 0, .14], [262, .13, .22]]
};

let ctx: AudioContext | null = null;

/** Un son de chaque côté, l'un après l'autre (« Tester mon ordinateur ») ; se termine avec le second. */
export async function essaiSon(cote: (c: 'gauche' | 'droite') => void): Promise<void> {
  ctx ??= new AudioContext();
  await ctx.resume();
  for (const c of ['gauche', 'droite'] as const) {
    cote(c);
    const t0 = ctx.currentTime + .05, p = ctx.createStereoPanner();
    p.pan.value = c === 'gauche' ? -1 : 1; p.connect(ctx.destination);
    [523, 659, 784].forEach((f, i) => {
      const o = ctx!.createOscillator(), g = ctx!.createGain(), t = t0 + i * .3;
      o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.35, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + .28);
      o.connect(g).connect(p); o.start(t); o.stop(t + .3);
    });
    await new Promise(ok => setTimeout(ok, 1200));
  }
}

export function play(s: Sound): void {
  // Dans l'appli, l'ordinateur applique déjà son volume : on joue à pleine échelle relative.
  const vol = (Q.mute ? 0 : inTauri() ? .5 : S.vol / 100 * .5) * (s === 'alarm' ? 1 : S.sons / 100);
  if (vol <= 0) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') ctx.resume();
    const t0 = ctx.currentTime + .01;
    for (const [f, start, dur] of NOTES[s]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t0 + start);
      g.gain.linearRampToValueAtTime(vol * .6, t0 + start + .01);
      g.gain.exponentialRampToValueAtTime(.0001, t0 + start + dur);
      o.connect(g).connect(ctx.destination);
      o.start(t0 + start); o.stop(t0 + start + dur + .02);
    }
  } catch { /* son indisponible (pas de sortie audio) */ }
}
