/** Date d'une photo : celle que son nom contient (téléphones, captures), sinon celle du fichier. Calculs purs. */
export function datePhoto(nom: string, mtime: number): number {
  const a = /(?:^|\D)((?:19|20)\d\d)[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?:[-_. T]*(?:à )?([01]\d|2[0-3])[-_.:h]?([0-5]\d)[-_.:]?([0-5]\d)?(?:\d{3})?)?(?!\d)/.exec(nom);
  const b = a ? null : /(?:^|\D)(0[1-9]|[12]\d|3[01])[-_.](0[1-9]|1[0-2])[-_.]((?:19|20)\d\d)(?: à ([01]\d|2[0-3])[.:h]([0-5]\d)[.:]?([0-5]\d)?)?/.exec(nom);
  const [y, m, j, h, mi, s] = a ? a.slice(1) : b ? [b[3], b[2], b[1], b[4], b[5], b[6]] : [];
  if (!y) return mtime;
  const d = new Date(+y, +m - 1, +j, +(h ?? 0), +(mi ?? 0), +(s ?? 0));
  return d.getDate() === +j && d.getTime() < Date.now() + 864e5 ? d.getTime() : mtime;
}
const maj = (s: string) => s[0].toUpperCase() + s.slice(1);
export const mois = (t: number): string => (t ? maj(new Date(t).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })) : 'Sans date');
/** Photos triées de la plus récente à la plus ancienne, rangées par mois. */
export function parMois<T extends { date: number }>(l: T[]): [string, T[]][] {
  const g = new Map<string, T[]>();
  for (const x of [...l].sort((a, b) => b.date - a.date)) { const m = mois(x.date), v = g.get(m); if (v) v.push(x); else g.set(m, [x]); }
  return [...g];
}
