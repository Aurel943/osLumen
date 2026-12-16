/** Persistance dans le localStorage, sous le préfixe « lumen. ». Ne lève jamais d'exception. */
const P = 'lumen.';
export const store = {
  get<T>(k: string, d: T): T {
    try { const v = localStorage.getItem(P + k); return v ? JSON.parse(v) : d; } catch { return d; }
  },
  set(k: string, v: unknown): boolean {
    try { localStorage.setItem(P + k, JSON.stringify(v)); return true; } catch { return false; }
  },
  clear(): void {
    try { Object.keys(localStorage).filter(k => k.startsWith(P)).forEach(k => localStorage.removeItem(k)); } catch { /* stockage indisponible */ }
  }
};
