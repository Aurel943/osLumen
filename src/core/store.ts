/**
 * Persistance des réglages, sous des clés courtes (« set », « recent »…).
 * Navigateur : localStorage, préfixe « lumen. ». Appli de bureau : un fichier JSON
 * dans le dossier de configuration (voir useFileBackend). Ne lève jamais d'exception.
 */
const P = 'lumen.';
/** Hors des sauvegardes : les fichiers du site (archivés à part), les notifications déjà reçues, les essais de cet ordinateur-ci et ce qui a été copié (peut-être un mot de passe). */
const HORS = ['fs', 'notifs', 'clip', 'testpc'];
/** Textes pas encore enregistrés : ceux d'aujourd'hui survivent à la restauration d'anciens réglages. */
const BROUILLONS = 'brouillons';
/** Place des fenêtres : change à chaque clic d'une fenêtre à l'autre. Elle part avec l'écriture suivante, ou au bout de `PATIENCE`. */
const LENTES = ['session'], PATIENCE = 15_000;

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
      const ici = store.get<Record<string, unknown>>(BROUILLONS, {}), avant = JSON.parse(o[BROUILLONS] || '{}') as Record<string, unknown>;
      B.keys().filter(k => !HORS.includes(k)).forEach(k => B.remove(k));
      for (const [k, v] of Object.entries(o)) if (!HORS.includes(k) && typeof v === 'string') B.set(k, v);
      if (Object.keys(ici).length) B.set(BROUILLONS, JSON.stringify({ ...avant, ...ici }));
    } catch { /* stockage plein */ }
  },
  remove(k: string): void { try { B.remove(k); } catch { /* stockage indisponible */ } },
  /** `garder` : clés à laisser en place. */
  clear(garder: string[] = []): void {
    try { B.keys().filter(k => !garder.includes(k)).forEach(k => B.remove(k)); } catch { /* stockage indisponible */ }
  }
};

/** Contenu du localStorage de Lumen, pour reprendre les réglages d'une version précédente. */
export function localSnapshot(): Record<string, string> {
  const o: Record<string, string> = {};
  try { local.keys().forEach(k => { const v = local.get(k); if (v !== null) o[k] = v; }); } catch { /* indisponible */ }
  return o;
}

let vider: () => Promise<boolean> = async () => true;
/** Attend que tous les réglages soient sur le disque (avant d'éteindre) ; faux si ce n'est pas possible. */
export const enregistrerTout = (): Promise<boolean> => vider();

/**
 * Bascule sur un stockage en mémoire, enregistré par `save` peu après chaque modification
 * (et immédiatement quand la page se ferme), une écriture à la fois, la dernière gagnant toujours. Un échec (disque
 * plein) est signalé une fois par `rate`, puis réessayé. Renvoie la fonction qui force l'enregistrement.
 */
export function useFileBackend(initial: Record<string, string>, save: (json: string) => Promise<unknown>, rate: (e: unknown) => void = () => {}): () => void {
  const m = new Map(Object.entries(initial));
  let timer: ReturnType<typeof setTimeout> | undefined, echeance = 0, neuf = false, cours: Promise<boolean> | null = null, dit = false;
  const ecrire = async (): Promise<boolean> => {
    let ok = true;
    while (neuf && ok) {
      neuf = false;
      try { await save(JSON.stringify(Object.fromEntries(m))); dit = false; }
      catch (e) { ok = false; neuf = true; if (!dit) { dit = true; rate(e); } }
    }
    cours = null;
    if (!ok) { clearTimeout(timer); timer = setTimeout(flush, 30_000); }
    return ok;
  };
  // Rien de neuf (déjà emporté par l'écriture d'avant) : sans ce test, `cours` resterait occupé et plus rien ne serait enregistré.
  const flush = () => { clearTimeout(timer); timer = undefined; if (neuf) cours ??= ecrire(); };
  const later = (ms = 400) => {
    neuf = true;
    // Une écriture déjà prévue plus tôt emporte aussi une modification qui peut attendre.
    const t = Date.now() + ms; if (timer && ms > 400 && echeance <= t) return;
    clearTimeout(timer); echeance = t; timer = setTimeout(flush, ms);
  };
  B = {
    get: k => m.get(k) ?? null,
    // Tout le fichier est réécrit à chaque fois : rien à faire quand la valeur est la même.
    set: (k, v) => { if (m.get(k) === v) return; m.set(k, v); later(LENTES.includes(k) ? PATIENCE : 400); },
    keys: () => [...m.keys()],
    remove: k => { if (m.delete(k)) later(); }
  };
  vider = async () => { flush(); return (await cours) ?? true; };
  addEventListener('pagehide', () => { if (timer) flush(); });
  return () => { neuf = true; flush(); };
}
