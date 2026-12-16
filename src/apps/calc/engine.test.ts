import { describe, it, expect } from 'vitest';
import { Calculator, fmt } from './engine';

const run = (keys: string[]) => { const c = new Calculator(); keys.forEach(k => c.press(k)); return c; };
const seq = (s: string) => [...s];

describe('fmt', () => {
  it('arrondit à 12 chiffres significatifs', () => {
    expect(fmt(0.1 + 0.2)).toBe('0.3');
    expect(fmt(1 / 3)).toBe('0.333333333333');
  });
  it('signale les valeurs non finies', () => {
    expect(fmt(NaN)).toBe('Erreur');
    expect(fmt(Infinity)).toBe('Erreur');
  });
});

describe('Calculator', () => {
  it('affiche 0 au départ', () => {
    const c = new Calculator();
    expect(c.main).toBe('0');
    expect(c.expr).toBe('');
  });
  it('additionne et montre le calcul complet après =', () => {
    const c = run(seq('12+7='));
    expect(c.main).toBe('19');
    expect(c.expr).toBe('12 + 7 =');
  });
  it('enchaîne les opérations de gauche à droite', () => {
    const c = run(['2', '+', '3', '×', '4', '=']);
    expect(c.main).toBe('20');
  });
  it('affiche l’opération en attente', () => {
    const c = run(['8', '÷']);
    expect(c.expr).toBe('8 ÷');
    expect(c.main).toBe('8');
  });
  it('utilise la virgule décimale à l’affichage', () => {
    const c = run(['7', ',', '5', '×', '2', '=']);
    expect(c.main).toBe('15');
    expect(run(['0', ',', '1', '+', '0', ',', '2', '=']).main).toBe('0,3');
    expect(run([',', '5']).main).toBe('0,5');
  });
  it('ignore une seconde virgule', () => {
    expect(run(['1', ',', '2', ',', '3']).main).toBe('1,23');
  });
  it('donne Erreur pour une division par zéro, puis repart à la touche suivante', () => {
    const c = run(['5', '÷', '0', '=']);
    expect(c.main).toBe('Erreur');
    c.press('4');
    expect(c.main).toBe('4');
    expect(c.expr).toBe('');
  });
  it('soustrait avec le signe moins typographique', () => {
    expect(run(['3', '−', '5', '=']).main).toBe('-2');
  });
  it('± change le signe', () => {
    expect(run(['9', '±']).main).toBe('-9');
  });
  it('% calcule un pourcentage de l’opérande pour + et −', () => {
    expect(run(['2', '0', '0', '+', '1', '0', '%']).main).toBe('20');
    expect(run(['5', '0', '%']).main).toBe('0,5');
  });
  it('⌫ efface le dernier chiffre, sans descendre sous 0', () => {
    expect(run(['1', '2', '3', '⌫']).main).toBe('12');
    expect(run(['7', '⌫']).main).toBe('0');
    // « -9 » puis ⌫ donnerait « - » seul : on revient à 0.
    expect(run(['9', '±', '⌫']).main).toBe('0');
  });
  it('C remet tout à zéro', () => {
    const c = run(['4', '+', '4', 'C']);
    expect(c.main).toBe('0');
    expect(c.expr).toBe('');
  });
  it('= sans opération ne change rien', () => {
    expect(run(['4', '2', '=']).main).toBe('42');
  });
});
