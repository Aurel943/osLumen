import { $ } from '../core/dom';
import { inTauri } from '../core/env';
import { DEFAULTS, S, saveS } from '../settings/state';
import { apply } from '../settings/apply';
import { W, close, getActive } from '../wm/wm';
import { handleShortcut } from './shortcuts';
import { switcherKey } from './switcher';
import { restoreSession } from './restore';
import { closePanels } from './panelBase';
import { closeTaskView } from './taskview';
import { closeClipboard } from './clipboard';
import { toast } from './toast';
import { menu, type MenuItem } from './contextmenu';
import { ask } from '../wm/dialog';
import { checkPin, hasPin } from './pin';
import { errText, idleMs, isLive, isSession, lockEngage, lockInfo, lockUnlock, power, type LockInfo, type PowerAction } from '../system/controls';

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
function setInert(on: boolean): void {
  for (const el of document.body.children) if (!['lock', 'boot', 'sleep', 'off', 'ring'].includes(el.id)) (el as HTMLElement).inert = on;
}

/** Lève le verrouillage côté système, puis ouvre le bureau ; false si le mot de passe est refusé. */
async function release(password?: string): Promise<boolean> {
  try { await lockUnlock(password); } catch (e) { $('#lkE').textContent = errText(e); return false; }
  enter(); return true;
}

function enter(): void {
  setInert(false);
  $('#lock').classList.remove('ask');
  $('#lock').classList.add('up');
  if (!greeted) {
    greeted = true;
    restoreSession();
    isLive().then(live => setTimeout(() => live
      ? toast('Bienvenue dans l’essai de Lumen OS', 'Rien n’est modifié sur cet ordinateur. Pour garder Lumen OS, double-cliquez sur « Installer Lumen OS ».')
      : toast('Bienvenue sur Lumen OS', 'Double-cliquez une icône ou ouvrez le menu Démarrer.'), 600));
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
    $('#lkA').textContent = (S.user.trim()[0] || 'U').toUpperCase();
    const p = $<HTMLInputElement>('#lkP');
    p.placeholder = a ? 'Mot de passe' : 'Code';
    p.setAttribute('aria-label', a ? 'Mot de passe du compte' : 'Code de verrouillage');
    $('#lkE').textContent = '';
  }
  setTimeout(() => $<HTMLInputElement>('#lkP').focus(), 30);
}

export function lock(): void {
  closePanels(); closeTaskView(); closeClipboard();
  const l = $('#lock'); l.classList.remove('up', 'ask');
  $<HTMLInputElement>('#lkP').value = '';
  setInert(true);
  void lockEngage();
}
export function sleep(): void { closePanels(); $('#sleep').hidden = false; }

/** Ferme toutes les fenêtres. Renvoie false si l'une d'elles refuse (document non enregistré). */
function closeAll(force: boolean): boolean {
  for (const w of Object.values(W)) {
    if (!force && w.canClose && !w.canClose()) return false;
  }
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
    power(a).catch(e => toast('Action impossible', errText(e), 'error'));
  });
}

/** Menu du bouton d'alimentation du menu Démarrer. */
export async function powerMenu(x: number, bottom: number): Promise<void> {
  const app = inTauri(), sess = app && await isSession();
  const items: MenuItem[] = app
    ? [['Verrouiller', lock], ['Mettre en veille', () => realPower('suspend', sess)], '-', ['Redémarrer', () => realPower('reboot', sess)], ['Éteindre', () => realPower('shutdown', sess)], '-', [sess ? 'Fermer la session' : 'Quitter Lumen OS', () => realPower('logout', sess)]]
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
    if (e.key === 'Escape') { closePanels(); closeTaskView(); closeClipboard(); $('#ctx').hidden = true; return; }
    if (handleShortcut(e)) return;
    if ((e.target as Element).matches('input,textarea')) return;
    const a = getActive();
    a && !a.el.classList.contains('min') && a.onkey && a.onkey(e);
  });
}
