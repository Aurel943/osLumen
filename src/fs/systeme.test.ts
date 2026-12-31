// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { createBrowserFS } from './browser';
import { showPath } from './disks';
import { avecSysteme, vraiChemin } from './systeme';
import { sourceDemo } from './systemeDemo';
import type { FileSystem } from './types';

let f: FileSystem;
const ETC = ['systeme:', 'etc'];
beforeEach(() => { localStorage.clear(); const b = createBrowserFS(); f = avecSysteme(b, sourceDemo(b)); });

describe('dossiers système', () => {
  it('se parcourent et se lisent, éléments cachés compris', async () => {
    expect((await f.list(['systeme:'])).map(e => e.name)).toContain('etc');
    expect((await f.list([...ETC, 'skel'])).map(e => e.name)).toEqual(['.bashrc']);
    expect(await f.readText([...ETC, 'hostname'])).toBe('lumen\n');
    expect((await f.details(ETC)).hostname.size).toBe(6);
    expect(await f.stat([...ETC, 'absent'])).toBeNull();
    await expect(f.list(['systeme:', 'root'])).rejects.toMatchObject({ code: 'denied' });
    expect(vraiChemin([...ETC, 'fstab'])).toBe('/etc/fstab');
    expect(vraiChemin(['systeme:'])).toBe('/');
    expect(showPath([...ETC, 'fstab'])).toBe('Système / etc / fstab');
  });
  it('refusent toute écriture', async () => {
    const x = [...ETC, 'hosts'], ici = ['Documents'], note = ['Documents', 'Bienvenue.txt'];
    for (const g of [() => f.writeText(x, ''), () => f.writeBytes(x, new Uint8Array()), () => f.writeImage(x, ''), () => f.mkdir([...ETC, 'n']), () => f.rename(x, 'h'), () => f.move(x, ici), () => f.move(note, ETC), () => f.copy(note, ETC), () => f.remove(x), () => f.copy(['systeme:'], ici)])
      await expect(g()).rejects.toMatchObject({ code: 'denied' });
    expect(await f.readText(x)).toContain('localhost');
  });
  it('se copient dans le dossier personnel, sans nom caché', async () => {
    expect(await f.copy([...ETC, 'hosts'], ['Documents'])).toBe('hosts');
    expect(await f.copy([...ETC, 'hosts'], ['Documents'])).toBe('hosts - Copie');
    expect(await f.copy([...ETC, 'skel', '.bashrc'], ['Documents'])).toBe('bashrc');
    await f.copy([...ETC, 'default'], ['Documents']);
    expect(await f.readText(['Documents', 'default', 'grub'])).toContain('GRUB');
  });
  it('la recherche reste dans le dossier choisi', async () => {
    expect(await f.search('grub', 10, ['systeme:'])).toEqual([[...ETC, 'default', 'grub']]);
    expect(await f.search('hostname', 10)).toEqual([]);
  });
});
