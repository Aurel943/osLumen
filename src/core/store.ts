/**
 * Persistance des réglages, sous des clés courtes (« set », « recent »…).
 * Navigateur : localStorage, préfixe « lumen. ». Appli de bureau : un fichier JSON
 * dans le dossier de configuration (voir useFileBackend). Ne lève jamais d'exception.
 */
const P = 'lumen.';
/** Hors des sauvegardes : les fichiers du site (archivés à part) et les notifications déjà reçues. */
const HORS = ['fs', 'notifs'];

interface Backend {
  get(k: string): string | null;
  set(k: string, v: string): void;
  keys(): string[];
  remove(k: string): void;
}

const local: Backend = {
  get: k => localStorage.getItem(P + k),
  set: (k, v) => localStorage.setItem(P + k, v),
  keys: () => Object.keys(localStorage).filter(k => k.startsWith(P)).map(k => k.slice(P.length)),
  remove: k => localStorage.removeItem(P + k)
};
let B: Backend = local;

export const store = {
  get<T>(k: string, d: T): T {
    try { const v = B.get(k); return v ? JSON.parse(v) : d; } catch { return d; }
  },
  set(k: string, v: unknown): boolean {
    try { B.set(k, JSON.stringify(v)); return true; } catch { return false; }
  },
  /** Tous les réglages, pour une sauvegarde ; sans les clés de `HORS`. */
  dump(): Record<string, string> {
    const o: Record<string, string> = {};
    try { B.keys().filter(k => !HORS.includes(k)).forEach(k => { const v = B.get(k); if (v !== null) o[k] = v; }); } catch { /* indisponible */ }
    return o;
  },
  /** Remplace les réglages par ceux d'une sauvegarde ; celles de `HORS` ne sont pas touchées. */
  restore(o: Record<string, string>): void {
    try {
      B.keys().filter(k => !HORS.includes(k)).forEach(k => B.remove(k));
      for (const [k, v] of Object.entries(o)) if (!HORS.includes(k) && typeof v === 'string') B.set(k, v);
    } catch { /* stockage plein */ }
  },
  remove(k: string): void { try { B.remove(k); } catch { /* stockage indisponible */ } },
  clear(): void {
    try { B.keys().forEach(k => B.remove(k)); } catch { /* stockage indisponible */ }
  }
};

/** Contenu du localStorage de Lumen, pour reprendre les réglages d'une version précédente. */
export function localSnapshot(): Record<string, string> {
  const o: Record<string, string> = {};
  try { local.keys().forEach(k => { const v = local.get(k); if (v !== null) o[k] = v; }); } catch { /* indisponible */ }
  return o;
}

/**
 * Bascule sur un stockage en mémoire, enregistré par `save` peu après chaque modification
 * (et immédiatement quand la page se ferme). Renvoie la fonction qui force l'enregistrement.
 */
export function useFileBackend(initial: Record<string, string>, save: (json: string) => Promise<unknown>): () => void {
  const m = new Map(Object.entries(initial));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => { clearTimeout(timer); timer = undefined; save(JSON.stringify(Object.fromEntries(m))).catch(() => { /* disque indisponible : on réessaiera au prochain changement */ }); };
  const later = () => { clearTimeout(timer); timer = setTimeout(flush, 400); };
  B = {
    get: k => m.get(k) ?? null,
    set: (k, v) => { m.set(k, v); later(); },
    keys: () => [...m.keys()],
    remove: k => { m.delete(k); later(); }
  };
  addEventListener('pagehide', () => { if (timer) flush(); });
  return flush;
}
