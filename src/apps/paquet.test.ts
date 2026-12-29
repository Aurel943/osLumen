// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener: () => { /* rien */ } })) as never;
  return { lire: vi.fn(), installer: vi.fn(), lancer: vi.fn(), genre: 'tauri' };
});
vi.mock('../system/controls', async o => ({ ...await o<object>(), paquetLire: m.lire, paquetInstaller: m.installer }));
vi.mock('../system/launcher', async o => ({ ...await o<object>(), launchInstalled: m.lancer, installedApps: async () => [], forgetInstalled: () => { /* rien */ }, appliInstallee: (c: string) => (c === 'absente' ? undefined : { cle: c }) }));
vi.mock('../fs', async o => ({ ...await o<object>(), fs: () => ({ kind: m.genre }) }));
import { installerPaquet, isPackageName, questionPaquet } from './paquet';
import type { Paquet } from '../system/controls';

const deb = (p: Partial<Paquet> = {}): Paquet => ({ genre: 'deb', nom: 'code', version: '2.0', installee: null, ordre: '', cle: null, refus: null, ...p });
const dit = () => [...document.querySelectorAll('.toast')].map(t => t.textContent).join('\n');
const oui = () => document.querySelector<HTMLButtonElement>('.dlg .pri')!.click();
beforeEach(() => { document.body.innerHTML = '<div id="toasts"></div>'; m.genre = 'tauri'; for (const f of [m.lire, m.installer, m.lancer]) f.mockReset(); m.lancer.mockResolvedValue(undefined); });

it('reconnaît les fichiers et pose la bonne question', () => {
  expect(['a.deb', 'B.AppImage', 'c.appimage', 'd.rpm', 'deb'].map(isPackageName)).toEqual([true, true, true, false, false]);
  expect(questionPaquet(deb())).toMatch(/^Installer « code » \(version 2\.0\) \? Le mot de passe/);
  expect(questionPaquet(deb({ installee: '1.0', ordre: 'plus' }))).toMatch(/^Mettre à jour « code » \? La version 2\.0 remplacera la version 1\.0/);
  expect(questionPaquet(deb({ installee: '3.0', ordre: 'moins' }))).toContain('plus ancienne');
  expect(questionPaquet(deb({ installee: '2.0', ordre: 'meme' }))).toMatch(/^Réinstaller/);
  expect(questionPaquet(deb({ genre: 'appimage', nom: 'Obsidian' }))).not.toContain('mot de passe');
});

it('fichier refusé : la raison, sans question', async () => {
  m.lire.mockResolvedValue(deb({ refus: 'Ce fichier est fait pour un processeur ARM.' }));
  await installerPaquet(['Téléchargements', 'code.deb']);
  expect(dit()).toContain('processeur ARM'); expect(document.querySelector('.dlg')).toBeNull();
});

it('.deb : rien avant l’accord, puis un clic sur la notification ouvre l’appli', async () => {
  m.lire.mockResolvedValue(deb()); m.installer.mockResolvedValue({ cle: 'code', nom: 'Éditeur', maj: false });
  await installerPaquet(['code.deb']);
  expect(m.installer).not.toHaveBeenCalled();
  oui(); await vi.waitFor(() => expect(dit()).toContain('Appli installée'));
  expect(m.installer).toHaveBeenCalledWith('code.deb'); expect(m.lancer).not.toHaveBeenCalled();
  [...document.querySelectorAll<HTMLElement>('.toast')].at(-1)!.click();
  expect(m.lancer).toHaveBeenCalledWith('code');
});

it('.AppImage : installée puis ouverte ; la deuxième fois, ouverte tout de suite', async () => {
  m.lire.mockResolvedValue(deb({ genre: 'appimage', nom: 'Obsidian' })); m.installer.mockResolvedValue({ cle: 'lumen.appimage.obsidian', nom: 'Obsidian', maj: false });
  await installerPaquet(['o.AppImage']); oui();
  await vi.waitFor(() => expect(m.lancer).toHaveBeenCalledWith('lumen.appimage.obsidian'));
  m.lire.mockResolvedValue(deb({ genre: 'appimage', nom: 'Obsidian', cle: 'lumen.appimage.obsidian' }));
  await installerPaquet(['o.AppImage']);
  expect(document.querySelector('.dlg')).toBeNull(); expect(m.lancer).toHaveBeenCalledTimes(2); expect(m.installer).toHaveBeenCalledTimes(1);
});

it('échec ou paquet sans appli : dit clairement', async () => {
  m.lire.mockResolvedValue(deb()); m.installer.mockRejectedValueOnce('mot de passe refusé ou demande annulée');
  await installerPaquet(['x.deb']); oui(); await vi.waitFor(() => expect(dit()).toContain('demande annulée'));
  m.installer.mockResolvedValue({ cle: null, nom: 'outil', maj: false });
  await installerPaquet(['x.deb']); oui(); await vi.waitFor(() => expect(dit()).toContain('s’utilise dans le Terminal'));
  m.genre = 'browser'; await installerPaquet(['x.deb']); expect(dit()).toContain('pas sur le site');
});
