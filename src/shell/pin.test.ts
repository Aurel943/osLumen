// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { checkPin, clearPin, hasPin, setPin } from './pin';


describe('code de verrouillage', () => {
  it('vérifie le code sans le stocker en clair', async () => {
    localStorage.clear();
    expect(hasPin()).toBe(false);
    expect(await checkPin('importe')).toBe(true);
    await setPin('1234');
    expect(hasPin()).toBe(true);
    expect(localStorage.getItem('lumen.pin')).not.toContain('1234');
    expect(await checkPin('1234')).toBe(true);
    expect(await checkPin('4321')).toBe(false);
    clearPin();
    expect(hasPin()).toBe(false);
  });
});
