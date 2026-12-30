import { describe, expect, it } from 'vitest';
import { PICKS, installeeSous, manque, selection } from './catalog';

const pick = (id: string) => PICKS.find(p => p.id === id)!;

describe('sélection de la Boutique', () => {
  it('garde tout, dans l’ordre, sur Intel et AMD, ou quand le processeur est inconnu', () => {
    expect(selection('', 'x86_64')).toEqual(PICKS);
    expect(selection('', undefined)).toEqual(PICKS);
  });
  it('range à la fin, sur ARM, ce qui n’y existe pas', () => {
    const l = selection('Internet', 'aarch64').map(p => p.id);
    expect(l[0]).toBe('com.google.Chrome');
    expect(l.slice(-3)).toEqual(['com.microsoft.Edge', 'com.discordapp.Discord', 'us.zoom.Zoom']);
    expect(manque(pick('com.spotify.Client'), 'aarch64')).toBe(true);
    expect(manque(pick('org.videolan.VLC'), 'aarch64')).toBe(false);
  });
  it('ne propose à la place que des applis qui existent sur ARM', () => {
    for (const p of PICKS) {
      const a = p.pc?.appli && pick(p.pc.appli);
      if (a) expect(a.pc).toBeUndefined();
      if (p.pc?.appli || p.pc?.lumen) expect(p.pc.nom).toBeTruthy();
    }
  });
  it('reconnaît une appli renommée sur Flathub', () => {
    const l = new Map([['org.mozilla.thunderbird_esr', 'Thunderbird']]);
    expect(installeeSous('org.mozilla.thunderbird', l)).toBe('org.mozilla.thunderbird_esr');
    expect(installeeSous('org.videolan.VLC', l)).toBeUndefined();
  });
});
