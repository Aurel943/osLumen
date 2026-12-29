/** Copies et déplacements longs : une carte montre l'avancement, le temps restant et un bouton Annuler. */
import { $, h } from '../../core/dom';
import { fs, FsError, segLabel, type Avance, type Path } from '../../fs';
import { sameDisk } from '../../fs/disks';
import { bytes } from '../../system/info';
import { play } from '../../shell/sound';

export interface Tache { p: Path; dir: Path; /** Nom à l'arrivée ; sans lui, celui d'origine (ou « nom - Copie »). */ nom?: string }
export interface Bilan { ko: string[]; annule: boolean; /** Raccourcis et fichiers spéciaux que le disque n'a pas acceptés. */ laisses: number }

/** Une copie plus courte que ça ne montre rien. */
const DELAI = 700;
/** Au-delà, les éléments ne sont pas mesurés un par un avant la fin : la barre avance au nombre d'éléments. */
const MESURER = 300;

const nombre = (n: number): string => n.toLocaleString('fr-FR');
/** « encore 2 min », d'après la vitesse moyenne ; vide tant qu'elle n'est pas connue. */
export function reste(fait: number, total: number, ms: number): string {
  if (ms < 3000 || fait <= 0 || total <= fait) return '';
  const s = (total - fait) / fait * ms / 1000;
  return s < 10 ? 'encore quelques secondes' : s < 55 ? `encore ${Math.ceil(s / 10) * 10} s` : s < 3570 ? `encore ${Math.ceil(s / 60)} min` : `encore ${Math.floor(s / 3600)} h ${String(Math.round(s % 3600 / 60) % 60).padStart(2, '0')}`;
}

/**
 * Fait les transferts l'un après l'autre. `fini(i, nom)` suit chaque réussite. Une erreur n'arrête pas les suivants ;
 * « Annuler » arrête tout : l'élément en cours ne laisse rien à moitié copié, ceux déjà arrivés restent.
 */
export async function transferer(taches: Tache[], cut: boolean, fini: (i: number, nom: string) => void | Promise<void>): Promise<Bilan> {
  const stop = new AbortController(), ko: string[] = [], debut = Date.now(), n = taches.length;
  let laisses = 0, faits = 0, octets = 0, fichiers = 0, ici: Avance = { octets: 0, fichiers: 0 }, total: Avance | null = null, carte: HTMLElement | null = null, image = 0;
  // La mesure se fait pendant la copie : elle ne la retarde pas.
  const aMesurer = fs().kind === 'tauri' && n <= MESURER ? taches.filter(t => !cut || !sameDisk(t.p, t.dir)) : [];
  if (aMesurer.length) void Promise.all(aMesurer.map(t => fs().measure(t.p))).then(l => {
    if (l.some(m => m.partiel)) return;
    total = { octets: l.reduce((a, m) => a + m.taille, 0), fichiers: l.reduce((a, m) => a + m.fichiers, 0) }; dessiner();
  }, () => { /* sans total : la barre suit le nombre d'éléments */ });

  const dessiner = () => {
    if (!carte || image) return;
    image = requestAnimationFrame(() => {
      image = 0; if (!carte) return;
      const o = octets + ici.octets, f = fichiers + ici.fichiers, part = total?.octets ? Math.min(1, o / total.octets) : n > 1 ? faits / n : 0;
      const b = $('.cp-b', carte), p = Math.round(part * 100);
      b.classList.toggle('floue', !part); ($('i', b)).style.width = part ? `${part * 100}%` : '';
      if (part) b.setAttribute('aria-valuenow', String(p)); else b.removeAttribute('aria-valuenow');
      const t = total;
      $('small', carte).textContent = stop.signal.aborted ? 'Arrêt en cours…' : [
        t && t.fichiers > 1 ? `${nombre(Math.min(f, t.fichiers))} sur ${nombre(t.fichiers)} fichiers` : n > 1 ? `${nombre(faits)} sur ${nombre(n)} éléments` : '',
        t?.octets ? `${bytes(Math.min(o, t.octets))} sur ${bytes(t.octets)}` : o ? bytes(o) : '',
        t ? reste(o, t.octets, Date.now() - debut) : ''].filter(Boolean).join(' · ') || 'En cours…';
    });
  };
  const montrer = () => {
    const box = $('#toasts'); if (!box) return;
    carte = h('div', 'toast copie', '<b></b><div class="cp-b floue" role="progressbar" aria-valuemin="0" aria-valuemax="100"><i></i></div><div class="cp-f"><small></small><button>Annuler</button></div>');
    // Les chiffres changent sans cesse : un lecteur d'écran ne les annonce que si on y va.
    carte.setAttribute('aria-live', 'off');
    const nom = n === 1 ? `« ${segLabel(taches[0].p.at(-1)!)} »` : `${nombre(n)} éléments`, ou = taches[0].dir.at(-1);
    $('b', carte).textContent = `${cut ? 'Déplacement' : 'Copie'} de ${nom}${ou ? ` vers « ${segLabel(ou)} »` : ''}`;
    $('.cp-b', carte).setAttribute('aria-label', $('b', carte).textContent!);
    $('button', carte).onclick = e => { (e.currentTarget as HTMLButtonElement).disabled = true; stop.abort(); dessiner(); };
    box.prepend(carte); dessiner();
  };
  const minuterie = setTimeout(montrer, DELAI);
  try {
    for (const [i, t] of taches.entries()) {
      if (stop.signal.aborted) break;
      try {
        const o = { nom: t.nom, signal: stop.signal, laisses: (x: number) => { laisses += x; }, avance: (a: Avance) => { ici = a; dessiner(); } };
        let nom = t.nom ?? t.p.at(-1)!;
        if (cut) await fs().move(t.p, t.dir, o); else nom = await fs().copy(t.p, t.dir, o);
        await fini(i, nom);
      } catch (e) {
        if (e instanceof FsError && e.code === 'cancel') break;
        ko.push(`${t.p.at(-1)} : ${(e as Error).message}`);
      }
      faits++; octets += ici.octets; fichiers += ici.fichiers; ici = { octets: 0, fichiers: 0 }; dessiner();
    }
  } finally {
    clearTimeout(minuterie); cancelAnimationFrame(image);
    const c = carte as HTMLElement | null; carte = null; c?.remove();
  }
  // Une longue attente se termine par un son : on était peut-être ailleurs.
  if (Date.now() - debut > 10_000 && !stop.signal.aborted && !ko.length) play('notif');
  return { ko, laisses, annule: stop.signal.aborted && faits < n };
}
