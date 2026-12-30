import { $ } from '../core/dom';
import { emit } from '../core/bus';
import { enregistrerTout, store } from '../core/store';
import { inTauri } from '../core/env';
import { DEFAULTS, S, saveS } from '../settings/state';
import { W, close, focusInside, getActive } from '../wm/wm';
import { handleShortcut } from './shortcuts';
import { switcherKey } from './switcher';
import { figerSession, reprendreSession, restoreSession } from './restore';
import { closePanels } from './panelBase';
import { closeTaskView } from './taskview';
import { closeClipboard } from './clipboard';
import { closeEmojis } from './emojis';
import { toucheNiveau } from './niveau';
import { apply, peindreAvatar } from '../settings/apply';
import { closeAssist } from './snapassist';
import { typeInMenu } from './startmenu';
import { deskKey } from './desktop';
import { closeMenu } from './contextmenu';
import { toast } from './toast';
import { menu, type MenuItem } from './contextmenu';
import { ask } from '../wm/dialog';
import { checkPin, hasPin } from './pin';
import { changerCompte, errText, idleMs, isLive, isSession, lockEngage, lockInfo, lockUnlock, peutChanger, power, type LockInfo, type PowerAction } from '../system/controls';

let greeted = false, fails = 0, waitUntil = 0, checking = false;
let acct: LockInfo | null = null, infoReady = false, infoP: Promise<void> = Promise.resolve();
/** Écran verrouillé. */
export const isLocked = (): boolean => locked();
const locked = () => !$('#lock').classList.contains('up');

/** Session Lumen OS installée : le mot de passe du compte déverrouille l'écran (vérifié par le système). */
export const accountLock = (): LockInfo | null => (acct?.account ? acct : null);
/** Un mot de passe ou un code est demandé pour déverrouiller. */
export const lockSecured = (): boolean => !!accountLock() || hasPin();

/** Pendant le verrouillage, rien derrière l'écran ne reçoit le clavier (Tab) ni la souris. */
const DEVANT = ['lock', 'boot', 'sleep', 'off', 'ring', 'kbdx'];
const figer = (el: Node, on = true): void => { if (el instanceof HTMLElement && !DEVANT.includes(el.id)) el.inert = on; };
/** Ce qui s'ouvre une fois l'écran verrouillé (question, avertissement) attend aussi derrière. */
const arrivees = new MutationObserver(l => l.forEach(m => m.addedNodes.forEach(n => figer(n))));
function setInert(on: boolean): void {
  document.body.classList.toggle('verrouille', on);
  if (on) arrivees.observe(document.body, { childList: true }); else arrivees.disconnect();
  for (const el of document.body.children) figer(el, on);
}

/** Lève le verrouillage côté système, puis ouvre le bureau ; false si le mot de passe est refusé. */
async function release(password?: string): Promise<boolean> {
  try { await lockUnlock(password); } catch (e) { $('#lkE').textContent = errText(e); return false; }
  enter(); return true;
}

/** Mot de bienvenue : une seule fois, pas à chaque ouverture. */
function premiereFois(): void {
  if (store.get('bienvenue', false)) return;
  store.set('bienvenue', true);
  toast('Bienvenue sur Lumen OS', 'Double-cliquez une icône ou ouvrez le menu Démarrer.');
}

function enter(): void {
  setInert(false);
  $('#lock').classList.remove('ask');
  $('#lock').classList.add('up');
  // Question posée pendant le verrouillage : elle prend le clavier, une fois finie la frappe qui déverrouille.
  setTimeout(() => [...document.querySelectorAll<HTMLElement>('body>.dlg form')].at(-1)?.focus(), 30);
  if (!greeted) {
    greeted = true;
    restoreSession();
    isLive().then(live => setTimeout(() => live
      ? toast('Bienvenue dans l’essai de Lumen OS', 'Rien n’est modifié sur cet ordinateur. « Tester mon ordinateur » vérifie si tout marche ; « Installer Lumen OS » le garde.')
      : premiereFois(), 600));
  }
}

/** Déverrouille ; avec un code, affiche d'abord le champ de saisie. */
export function unlock(): void {
  if (!locked()) return;
  if (!infoReady) { void infoP.then(unlock); return; }
  if (!lockSecured()) { void release(); return; }
  const l = $('#lock');
  if (!l.classList.contains('ask')) {
    l.classList.add('ask');
    const a = accountLock();
    $('#lkN').textContent = a && a.login !== S.user ? `${S.user} (${a.login})` : S.user;
    peindreAvatar($('#lkA'));
    const p = $<HTMLInputElement>('#lkP');
    p.placeholder = a ? 'Mot de passe' : 'Code';
    p.setAttribute('aria-label', a ? 'Mot de passe du compte' : 'Code de verrouillage');
    $('#lkE').textContent = '';
  }
  setTimeout(() => $<HTMLInputElement>('#lkP').focus(), 30);
}

export function lock(): Promise<void> {
  closePanels(); closeTaskView(); closeClipboard(); closeEmojis(); closeAssist(); closeMenu();
  const l = $('#lock'); l.classList.remove('up', 'ask');
  $<HTMLInputElement>('#lkP').value = '';
  setInert(true);
  emit('lock');
  return lockEngage();
}
/** Écran de connexion, pour un autre compte : cette session reste ouverte et verrouillée. */
async function changer(): Promise<void> {
  if (!locked()) await lock();
  await changerCompte().catch(e => { $('#lkE').textContent = errText(e); toast('Changement de compte impossible', errText(e), 'error'); });
}
export function sleep(): void { closePanels(); $('#sleep').hidden = false; }

/** Ferme toutes les fenêtres. Renvoie false si l'une d'elles refuse (document non enregistré). */
function closeAll(force: boolean): boolean {
  for (const w of Object.values(W)) {
    if (!force && w.canClose && !w.canClose()) return false;
  }
  if (!force) figerSession();
  Object.values(W).forEach(w => { w.canClose = null; close(w); });
  return true;
}

/** Redémarrage de Lumen (site) : écran de démarrage puis verrouillage. */
export function reboot(): void {
  closePanels(); closeAll(true);
  $('#off').hidden = true;
  $('#boot').hidden = false;
  setTimeout(() => { lock(); $('#boot').hidden = true; }, 1800);
}

/** Site : écran « éteint », un clic rallume. */
function shutdownSite(): void {
  closePanels(); closeAll(true);
  $('#off').hidden = false;
}

const LABEL: Record<PowerAction, [string, string]> = {
  shutdown: ['Éteindre l’ordinateur ?', 'Éteindre'],
  reboot: ['Redémarrer l’ordinateur ?', 'Redémarrer'],
  suspend: ['', ''],
  logout: ['', '']
};

/** Action d'alimentation réelle (appli) : confirmation, documents à enregistrer, puis commande du système. */
async function realPower(a: PowerAction, sessionMode: boolean): Promise<void> {
  if (a === 'suspend') { if (lockSecured()) lock(); power('suspend').catch(e => toast('Mise en veille impossible', errText(e), 'error')); return; }
  const msg = a === 'logout' ? (sessionMode ? 'Fermer la session ?' : 'Quitter Lumen OS ?') : LABEL[a][0];
  ask(document.body, msg + ' Les fenêtres ouvertes seront fermées.', null, () => {
    if (!closeAll(false)) { toast('Action annulée', 'Enregistrez ou fermez d’abord vos documents.', 'error'); return; }
    void enregistrerTout().then(() => power(a)).catch(e => { reprendreSession(); toast('Action impossible', errText(e), 'error'); });
  });
}

/** Actions proposées par la recherche du menu Démarrer. */
export async function doPower(a: PowerAction): Promise<void> {
  if (inTauri()) return realPower(a, await isSession());
  if (a === 'suspend') sleep(); else if (a === 'reboot') reboot(); else shutdownSite();
}

/** Menu du bouton d'alimentation du menu Démarrer. */
export async function powerMenu(x: number, bottom: number): Promise<void> {
  const app = inTauri(), sess = app && await isSession(), autre = sess && await peutChanger();
  const items: MenuItem[] = app
    ? [['Verrouiller', lock], ...(autre ? [['Changer de compte', () => void changer()] as MenuItem] : []), ['Mettre en veille', () => realPower('suspend', sess)], '-', ['Redémarrer', () => realPower('reboot', sess)], ['Éteindre', () => realPower('shutdown', sess)], '-', [sess ? 'Fermer la session' : 'Quitter Lumen OS', () => realPower('logout', sess)]]
    : [['Verrouiller', lock], ['Mettre en veille', sleep], '-', ['Redémarrer', reboot], ['Éteindre', shutdownSite]];
  menu(x, bottom - (items.length * 36), items);
}

/**
 * Verrouillage automatique après S.lockAfter minutes sans activité, si un mot de passe ou un code est demandé.
 * Dans la session Lumen OS, l'inactivité est mesurée dans toutes les applis (et une vidéo en cours l'empêche) ;
 * ailleurs, seulement dans Lumen OS.
 */
function watchIdle(): void {
  let last = Date.now();
  for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(ev, () => { last = Date.now(); }, { passive: true, capture: true });
  setInterval(async () => {
    if (!S.lockAfter || !lockSecured() || locked()) return;
    const playing = [...document.querySelectorAll<HTMLMediaElement>('video')].some(v => !v.paused);
    const idle = playing ? 0 : (await idleMs()) ?? Date.now() - last;
    if (idle >= S.lockAfter * 60_000 && !locked()) lock();
  }, 20_000);
}

export function initSession(): void {
  // Pas de menu du moteur web (« Recharger »…) sur l'écran de verrouillage.
  $('#lock').addEventListener('contextmenu', e => e.preventDefault());
  // Lumen OS démarre verrouillé : dans la session installée, avec ouverture automatique, c'est cet écran
  // (et le mot de passe du compte) qui protège l'ordinateur.
  setInert(true);
  void lockEngage();
  infoP = lockInfo().then(i => {
    acct = i; infoReady = true;
    // Nom donné à l'installation, tant que la personne n'en a pas choisi un autre dans Paramètres.
    if (i?.account && i.name && S.user === DEFAULTS.user) { S.user = i.name.slice(0, 30); saveS(); apply(); }
  });
  watchIdle();
  $('#lock').onclick = e => { if (!(e.target as Element).closest('#lkF')) unlock(); };
  void peutChanger().then(v => { $('#lkC').hidden = !v; });
  $('#lkC').onclick = () => void changer();
  $('#sleep').onclick = () => { $('#sleep').hidden = true; lock(); };
  $('#off').onclick = reboot;
  $('#lkF').onsubmit = async e => {
    e.preventDefault();
    const inp = $<HTMLInputElement>('#lkP');
    const shake = () => { $('#lkF').classList.remove('shake'); void $('#lkF').offsetWidth; $('#lkF').classList.add('shake'); };
    if (checking) return;
    if (accountLock()) {
      // Mot de passe du compte : vérifié par le système (PAM), qui compte aussi les essais.
      checking = true; inp.disabled = true; $('#lkE').textContent = 'Vérification…';
      const ok = await release(inp.value);
      checking = false; inp.disabled = false; inp.value = '';
      if (!ok) { shake(); inp.focus(); }
      return;
    }
    if (Date.now() < waitUntil) { $('#lkE').textContent = `Trop d’essais : patientez ${Math.ceil((waitUntil - Date.now()) / 1000)} s.`; return; }
    if (await checkPin(inp.value)) { fails = 0; inp.value = ''; await release(); return; }
    fails++; inp.value = '';
    if (fails >= 5) { waitUntil = Date.now() + 30_000; fails = 0; }
    $('#lkE').textContent = Date.now() < waitUntil ? 'Trop d’essais : patientez 30 s.' : 'Code incorrect.';
    shake();
  };
  addEventListener('keydown', e => {
    if (!$('#off').hidden) return;
    if (!$('#sleep').hidden) { $('#sleep').hidden = true; lock(); return; }
    if (locked()) {
      if (toucheNiveau(e)) return;
      if (!$('#boot').hidden) return;
      if ($('#lock').classList.contains('ask')) {
        if (e.key === 'Escape') lock();
        // Champ quitté par un clic à côté : ce qu'on tape y va quand même, dès la première lettre.
        else if (document.activeElement === document.body) $<HTMLInputElement>('#lkP').focus();
        return;
      }
      unlock(); return;
    }
    if (switcherKey(e)) return;
    const a = getActive();
    // Échap ferme d'abord ce qui est ouvert par-dessus ; sinon la touche va à l'appli.
    if (e.key === 'Escape' && document.querySelector('.panel:not([hidden]),#tview,#clipp,#emo,#assist')) {
      closePanels(); closeTaskView(); closeClipboard(); closeEmojis(); closeAssist();
      if (a) focusInside(a);
      return;
    }
    if (handleShortcut(e)) return;
    // Question posée, mais le clavier est ailleurs (clic à côté) : il y retourne, et rien n'agit derrière.
    const dlg = document.querySelector<HTMLElement>('body>.dlg') ?? a?.el.querySelector<HTMLElement>('.dlg');
    if (dlg) {
      // Une boîte sans « Annuler » (Propriétés) se ferme par sa propre touche Échap.
      if (e.key === 'Escape') { const non = dlg.querySelector<HTMLElement>('.ghost'); if (non) non.click(); else dlg.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })); }
      else if (!dlg.contains(document.activeElement) && !/^(Shift|Control|Alt|Meta)/.test(e.key)) dlg.querySelector<HTMLElement>('input,.pri')?.focus();
      return;
    }
    if (typeInMenu(e)) return;
    if ((e.target as Element).matches('input,textarea,select,[contenteditable]')) return;
    if (a) { if (!a.el.classList.contains('min')) a.onkey?.(e); } else deskKey(e);
  });
}
