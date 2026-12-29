/** Texte lisible sur une couleur « #rrggbb » : blanc, ou foncé quand le blanc s'y perd (contraste sous 3). Même règle dans apparence.rs. */
export function surAccent(c: string): string {
  const n = parseInt(c.slice(1), 16);
  const [r, g, b] = [n >> 16 & 255, n >> 8 & 255, n & 255].map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  return 1.05 / (.2126 * r + .7152 * g + .0722 * b + .05) < 3 ? '#1b1d21' : '#ffffff';
}
