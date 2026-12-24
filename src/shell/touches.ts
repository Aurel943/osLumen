/** Dessin du clavier à l'écran : lettres selon le clavier choisi, chiffres, accents et symboles. */
const LETTRES: Record<string, string[]> = {
  azerty: ['azertyuiop', 'qsdfghjklm', 'wxcvbn'], qwerty: ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'], qwertz: ['qwertzuiop', 'asdfghjkl', 'yxcvbnm'],
  bepo: ['bépoèvdljz', 'auiectsrnm', 'yxqghf'], dvorak: ['pyfgcrl', 'aoeuidhtns', 'qjkxbmwvz'], colemak: ['qwfpgjluy', 'arstdhneio', 'zxcvbkm']
};
const ACCENTS: Record<string, string> = { fr: 'éèêëàâçùûôîïœ', de: 'äöüß', ch: 'äöüéèàç', at: 'äöüß', es: 'ñáéíóúü¿¡', latam: 'ñáéíóúü¿¡', it: 'àèéìòù', pt: 'ãõáéíóúâêôç', br: 'ãõáéíóúâêôç', dk: 'æøå', no: 'æøå', se: 'åäö', fi: 'äöå', pl: 'ąćęłńóśźż', cz: 'áčďéěíňóřšťúůýž', hu: 'áéíóöőúüű', ro: 'ăâîșț', tr: 'çğıöşü' };
const SYMBOLES = ['1234567890', '@#€$%&*()_', '-+=/\\:;"~|', '!?<>[]{}«»'];

/** Famille du clavier « disposition:variante ». */
export function famille(k: string): string {
  const [l, v = ''] = k.split(':');
  if (v === 'bepo') return 'bepo'; if (v === 'dvorak' || v === 'colemak') return v;
  return ['fr', 'be'].includes(l) ? 'azerty' : ['de', 'ch', 'at', 'cz', 'hu'].includes(l) ? 'qwertz' : 'qwerty';
}
/** Rangées de caractères : chiffres, accents, puis trois rangées de lettres ; ou les symboles. */
export function rangees(k: string, symboles: boolean): string[][] {
  if (symboles) return SYMBOLES.map(r => [...r]);
  const l = k.split(':')[0], a = ACCENTS[l] ?? (['be', 'ca'].includes(l) ? ACCENTS.fr : '');
  const f = LETTRES[famille(k)];
  return [[...'1234567890'], ...(a ? [[...a]] : []), ...f.map((r, i) => [...r, ...(i === 2 ? [',', '.', '\'', '-'] : [])])];
}
