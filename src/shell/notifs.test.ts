// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
vi.hoisted(() => { (globalThis as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false, addEventListener() {} }); });
import page from '../../index.html?raw';
import { store } from '../core/store';
import { DEFAULTS, Q, S } from '../settings/state';
import { quand } from './calendar';
import { checkDnd } from './calme';
import { chargerNotifs, effacer, markRead, notifs, oublierNotifs, toast, unread } from './toast';

const redemarrer = () => { notifs.length = 0; chargerNotifs(); };
const a = (h: number, m = 0) => checkDnd(new Date(2026, 11, 29, h, m));
beforeEach(() => {
  document.body.innerHTML = page.replace(/^[\s\S]*<body[^>]*>|<script[\s\S]*$/g, '');
  localStorage.clear(); Object.assign(S, DEFAULTS); Q.dnd = false; a(12); oublierNotifs();
});

it('notifications gardées après un redémarrage, dans l’ordre, avec le nombre de nouvelles', () => {
  toast('Ancienne', 'a'); toast('Capture', 'x.png', 'notif', ['ouvrir', ['Images', 'x.png']]);
  const avant = notifs.map(n => ({ ...n }));
  redemarrer();
  expect(notifs).toEqual(avant.map(n => expect.objectContaining({ t: n.t, b: n.b, time: n.time, act: n.act })));
  expect(unread()).toBe(2);
  markRead(); redemarrer(); expect(unread()).toBe(0);
  effacer(notifs[0]); redemarrer(); expect(notifs.map(n => n.t)).toEqual(['Ancienne']);
  oublierNotifs(); redemarrer(); expect(notifs).toEqual([]);
});
it('action impossible à garder : plus d’invitation à cliquer', () => {
  toast('Icône retirée', 'L’appli reste dans le menu Démarrer · cliquez pour annuler', null, () => {});
  toast('Disque', '« Clé » est vide : cliquez pour le préparer.', null, () => {});
  redemarrer();
  expect(notifs.map(n => [n.b, n.act])).toEqual([['« Clé » est vide', undefined], ['L’appli reste dans le menu Démarrer', undefined]]);
});
it('liste abîmée : ignorée sans erreur', () => {
  for (const v of [3, 'x', { l: 4 }, { neuves: 9, l: [null, { t: 1 }, { t: 'ok', b: '', q: 5, act: [3] }] }]) { store.set('notifs', v); redemarrer(); }
  expect(notifs).toEqual([expect.objectContaining({ t: 'ok', act: undefined })]);
  expect(unread()).toBe(1);
});
it('les notifications ne vont pas dans les sauvegardes, et une restauration ne les efface pas', () => {
  toast('Privée'); expect(store.dump()).not.toHaveProperty('notifs');
  store.restore({ autre: '1' }); redemarrer(); expect(notifs).toHaveLength(1);
});
it('date courte', () => {
  const ici = new Date(2026, 0, 1, 9);
  expect([quand(new Date(2026, 0, 1, 8, 5), ici), quand(new Date(2025, 11, 31, 21, 4), ici), quand(new Date(2025, 11, 28, 21, 4), ici)]).toEqual(['08:05', 'hier 21:04', '28 déc. 21:04']);
});
it('Ne pas déranger : horaires, y compris après minuit et au démarrage', () => {
  S.dndAuto = true;
  a(21, 59); expect(Q.dnd).toBe(false);
  a(22); expect(Q.dnd).toBe(true);
  a(3); expect(Q.dnd).toBe(true);
  a(7); expect(Q.dnd).toBe(false);
});
it('Ne pas déranger : un choix à la main tient jusqu’à l’heure suivante, et couper les horaires le coupe', () => {
  S.dndAuto = true;
  a(23); Q.dnd = false; a(23, 1); expect(Q.dnd).toBe(false);
  a(7); a(22); expect(Q.dnd).toBe(true);
  S.dndAuto = false; a(22, 1); expect(Q.dnd).toBe(false);
  Q.dnd = true; a(22, 2); expect(Q.dnd).toBe(true);
});
