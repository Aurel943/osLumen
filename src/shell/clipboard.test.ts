// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_ITEMS, clearClipboard, clipItems, remember, selectedText } from './clipboard';
import { S } from '../settings/state';

describe('historique du presse-papiers', () => {
  beforeEach(() => { S.clipHist = true; clearClipboard(); });

  it('garde les textes copiés, le dernier en tête et sans doublon', () => {
    remember('un'); remember('deux'); remember('un');
    expect(clipItems()).toEqual(['un', 'deux']);
  });
  it('ignore les textes vides et ne dépasse pas la taille maximale', () => {
    remember('   ');
    for (let i = 0; i < MAX_ITEMS + 5; i++) remember('t' + i);
    expect(clipItems()).toHaveLength(MAX_ITEMS);
    expect(clipItems()[0]).toBe('t' + (MAX_ITEMS + 4));
  });
  it('ne garde rien quand l’historique est désactivé', () => {
    S.clipHist = false;
    remember('secret');
    expect(clipItems()).toEqual([]);
  });
  it('ne lit jamais un champ de mot de passe', () => {
    const p = document.createElement('input'); p.type = 'password'; p.value = 'motdepasse'; document.body.append(p);
    p.setSelectionRange(0, 10);
    expect(selectedText(p)).toBeNull();
    const t = document.createElement('textarea'); t.value = 'Bonjour le monde'; document.body.append(t);
    t.setSelectionRange(8, 16);
    expect(selectedText(t)).toBe('le monde');
  });
});
