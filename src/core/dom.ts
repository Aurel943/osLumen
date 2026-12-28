/** Petits utilitaires DOM partagés par tout le bureau. */
export const $ = <T extends Element = HTMLElement>(s: string, r: ParentNode = document): T => r.querySelector(s) as T;
export const $$ = <T extends Element = HTMLElement>(s: string, r: ParentNode = document): T[] => [...r.querySelectorAll<T>(s)];

export function h<K extends keyof HTMLElementTagNameMap>(t: K, c?: string | null, html?: string | null): HTMLElementTagNameMap[K] {
  const e = document.createElement(t);
  if (c) e.className = c;
  if (html != null) e.innerHTML = html;
  return e;
}

const ENT: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: unknown): string => String(s).replace(/[&<>"']/g, c => ENT[c]);
/** Le clic qui suit la fin d'un glissement n'ouvre rien. */
export function avalerClic(): void {
  const avaler = (e: Event) => { e.stopPropagation(); e.preventDefault(); };
  addEventListener('click', avaler, { capture: true, once: true }); setTimeout(() => removeEventListener('click', avaler, true));
}
