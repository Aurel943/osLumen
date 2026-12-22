/**
 * Impression : le contenu à imprimer est posé dans #print, seul visible sur le papier (shell/print.css),
 * puis la fenêtre d'impression du navigateur ou de l'ordinateur s'ouvre.
 */
import './print.css';
import { h } from '../core/dom';

let urls: string[] = [];

/** `page` : règles CSS de la feuille (marges, taille) ; `blobs` : images temporaires, libérées à l'impression suivante. */
export async function printNode(node: HTMLElement, page = 'margin:15mm', blobs: string[] = []): Promise<void> {
  // La fenêtre d'impression lit la page après le retour de print() : on ne nettoie qu'à l'impression suivante.
  document.getElementById('print')?.remove();
  urls.forEach(u => URL.revokeObjectURL(u));
  urls = blobs;
  const box = h('div', '', `<style>@page{${page}}</style>`);
  box.id = 'print'; box.setAttribute('aria-hidden', 'true');
  box.append(node);
  document.body.append(box);
  await Promise.all([...box.querySelectorAll('img')].map(i => i.decode().catch(() => { /* image illisible : place vide */ })));
  window.print();
}

/** « 1-3, 5 » → [1, 2, 3, 5], dans l'ordre et sans double ; null si la saisie n'a pas de sens. */
export function pageRange(t: string, max: number): number[] | null {
  const out = new Set<number>();
  for (const p of t.split(/[,;]/).map(x => x.trim()).filter(Boolean)) {
    const m = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(p); if (!m) return null;
    const a = +m[1], b = Math.min(max, +(m[2] ?? m[1]));
    if (a < 1 || a > max || b < a) return null;
    for (let i = a; i <= b; i++) out.add(i);
  }
  return out.size ? [...out].sort((a, b) => a - b) : null;
}
