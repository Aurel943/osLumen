import './media.css';
import { $, esc } from '../../core/dom';
import { G } from '../../core/glyphs';
import { fs, isAudioName, isMediaName, type Path } from '../../fs';
import { inTauri } from '../../core/env';
import { errText } from '../../system/controls';
import type { Win } from '../../wm/wm';
import { choisir } from '../choisir';

/** Lecteur : vidéos et musiques, avec la liste des autres médias du même dossier. */
export function initMedia(w: Win, arg?: unknown): void {
  let list: Path[] = [], idx = -1;
  let own: (() => void)[] = []; // adresses à libérer
  w.body.innerHTML = `<div class="mp"><div class="stage"><div class="empty">
<svg viewBox="0 0 24 24">${G.media}</svg><p>Choisissez une vidéo ou une musique.</p><button class="pick" data-open>Ouvrir…</button>
${inTauri() ? '' : '<label class="pick">Depuis cet appareil…<input type="file" accept="audio/*,video/*" hidden></label>'}</div></div>
<aside class="pl" hidden></aside></div>`;
  const stage = $('.stage', w.body), pl = $('.pl', w.body);

  const free = () => { own.forEach(f => f()); own = []; };
  const show = (src: string, name: string) => {
    const audio = isAudioName(name);
    stage.innerHTML = audio
      ? `<div class="aud"><svg viewBox="0 0 24 24">${G.music}</svg><b>${esc(name)}</b><audio controls autoplay></audio></div>`
      : '<video controls autoplay playsinline></video>';
    const m = stage.querySelector<HTMLMediaElement>('audio,video')!;
    m.src = src;
    m.onended = () => { if (idx >= 0 && idx < list.length - 1) play(idx + 1); };
    m.onerror = () => {
      stage.insertAdjacentHTML('beforeend', `<p class="err">Lecture impossible : format non pris en charge${inTauri() ? ' (sur Linux, les décodeurs vidéo sont fournis par GStreamer)' : ' par ce navigateur'}.</p>`);
    };
    w.title(`${name} – Lecteur`);
  };
  const play = async (i: number) => {
    idx = i; const p = list[i];
    free();
    try {
      const url = await fs().mediaURL(p);
      if (list[idx] !== p || !w.el.isConnected) { fs().mediaClose(url); return; } // autre média choisi, ou fenêtre fermée entre-temps
      own.push(() => fs().mediaClose(url));
      show(url, p.at(-1)!);
    } catch (e) { stage.innerHTML = `<p class="err">Impossible d’ouvrir « ${esc(p.at(-1))} » : ${esc(errText(e))}.</p>`; }
    renderList();
  };
  const renderList = () => {
    pl.hidden = list.length < 2;
    pl.innerHTML = '<h4>Dans ce dossier</h4>' + list.map((p, i) =>
      `<button data-i="${i}" class="${i === idx ? 'on' : ''}"><svg viewBox="0 0 24 24">${isAudioName(p.at(-1)!) ? G.music : G.media}</svg><span>${esc(p.at(-1))}</span></button>`).join('');
  };
  pl.onclick = e => { const b = (e.target as Element).closest<HTMLElement>('[data-i]'); if (b) play(+b.dataset.i!); };
  w.body.addEventListener('change', e => {
    const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return;
    free(); list = []; idx = -1; renderList();
    const u = URL.createObjectURL(f); own.push(() => URL.revokeObjectURL(u)); show(u, f.name);
  });
  w.onkey = e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') { e.preventDefault(); void ouvrir(); return; }
    const m = stage.querySelector<HTMLMediaElement>('audio,video'); if (!m) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === ' ' && !(e.target as Element).closest('button,input')) { e.preventDefault(); if (m.paused) m.play(); else m.pause(); }
    else if (e.key === 'ArrowRight') m.currentTime += 5;
    else if (e.key === 'ArrowLeft') m.currentTime -= 5;
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); m.volume = Math.max(0, Math.min(1, m.volume + (e.key === 'ArrowUp' ? .1 : -.1))); }
    else if (e.key.toLowerCase() === 'm') m.muted = !m.muted;
    else if (e.key.toLowerCase() === 'f' && m instanceof HTMLVideoElement) void (document.fullscreenElement ? document.exitFullscreen() : m.requestFullscreen()).catch(() => { /* refusé */ });
    else if (e.key.toLowerCase() === 'n' && idx < list.length - 1) void play(idx + 1);
    else if (e.key.toLowerCase() === 'p' && idx > 0) void play(idx - 1);
  };
  w.onclose = free;

  const demarrer = (p: Path) => {
    const dir = p.slice(0, -1);
    w.arg = p;
    fs().list(dir).then(es => {
      list = es.filter(e => !e.dir && isMediaName(e.name)).map(e => [...dir, e.name]).sort((a, b) => a.at(-1)!.localeCompare(b.at(-1)!, 'fr', { numeric: true }));
      if (!list.length) list = [p];
    }, () => { list = [p]; }).finally(() => play(Math.max(0, list.findIndex(x => x.at(-1) === p.at(-1)))));
  };
  const ouvrir = async () => { const p = await choisir(w.el, { titre: 'Ouvrir une vidéo ou une musique', depart: list[idx]?.slice(0, -1) ?? [], filtre: e => isMediaName(e.name), accept: 'audio/*,video/*' }); if (p) demarrer(p); };
  stage.addEventListener('click', e => { if ((e.target as Element).closest('[data-open]')) void ouvrir(); });
  if (Array.isArray(arg)) demarrer(arg as Path);
}
