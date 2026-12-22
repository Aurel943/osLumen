/**
 * Journal des erreurs : erreurs non rattrapées, promesses rejetées sans traitement et notifications d'erreur.
 * Gardé entre deux lancements (clé « journal », 200 entrées au plus) et affiché dans le Moniteur système,
 * pour comprendre ce qui a cassé chez un utilisateur. Ne lève jamais d'exception.
 */
import { store } from './store';
import { emit } from './bus';

export interface LogEntry { /** Date (ms). */ t: number; /** D'où vient l'erreur. */ src: string; msg: string }

export const MAX = 200;
const KEY = 'journal';
let entries: LogEntry[] | null = null;
let saving: ReturnType<typeof setTimeout> | null = null;
let busy = false;

const load = (): LogEntry[] => (entries ??= (v => (Array.isArray(v) ? v : []))(store.get<LogEntry[]>(KEY, [])));

/** Texte lisible d'une erreur quelconque (Error, texte venu de Rust, objet). */
export function describe(err: unknown): string {
  if (err instanceof Error) return err.message || err.name;
  if (typeof err === 'string') return err;
  try { return JSON.stringify(err) ?? String(err); } catch { return String(err); }
}

/** Note une erreur dans le journal (la plus récente en premier). */
export function logError(src: string, err: unknown): void {
  // Une erreur pendant l'enregistrement du journal ne doit pas en produire d'autres en boucle.
  if (busy) return;
  busy = true;
  try {
    const msg = describe(err).slice(0, 500);
    const list = load();
    // La même erreur répétée en rafale (boucle, minuterie) n'occupe qu'une ligne.
    if (list[0] && list[0].src === src && list[0].msg === msg && Date.now() - list[0].t < 5000) list[0].t = Date.now();
    else { list.unshift({ t: Date.now(), src, msg }); if (list.length > MAX) list.length = MAX; }
    if (!saving) saving = setTimeout(() => { saving = null; store.set(KEY, load()); }, 1000);
    emit('journal');
  } finally { busy = false; }
}

export const journal = (): readonly LogEntry[] => load();

export function clearJournal(): void {
  if (saving) { clearTimeout(saving); saving = null; }
  entries = [];
  store.set(KEY, []);
  emit('journal');
}

/** Texte du journal, à copier dans un rapport de bogue. */
export function journalText(list: readonly LogEntry[] = load()): string {
  return list.map(e => `${new Date(e.t).toISOString()}  [${e.src}]  ${e.msg}`).join('\n');
}

/** Capture les erreurs que rien n'a rattrapées. */
export function initJournal(target: Pick<Window, 'addEventListener'> = window): void {
  target.addEventListener('error', (e: Event) => {
    const ev = e as ErrorEvent;
    // Ressource introuvable (image…) : pas une erreur du code.
    if (!ev.message && !ev.error) return;
    const where = ev.filename ? ` (${ev.filename.split('/').pop()}:${ev.lineno})` : '';
    logError('Erreur', describe(ev.error ?? ev.message) + where);
  });
  target.addEventListener('unhandledrejection', (e: Event) => logError('Promesse', (e as PromiseRejectionEvent).reason));
}
