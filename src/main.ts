// Styles, dans l'ordre de la cascade d'origine. Ceux des applis sont importés par chaque appli.
import './styles/base.css';
import './shell/desktop.css';
import './wm/wm.css';
import './shell/taskbar.css';
import './shell/startmenu.css';
import './shell/quick.css';
import './shell/calendar.css';
import './shell/overlays.css';
import './shell/session.css';

import { initFS } from './fs';
import { setApps, initWM } from './wm/wm';
import { APPS } from './apps/registry';
import { apply, initApply, setSoftRender } from './settings/apply';
import { initDesktop, renderDesk } from './shell/desktop';
import { initTaskbar, renderBar } from './shell/taskbar';
import { initPanels } from './shell/panels';
import { initStartMenu } from './shell/startmenu';
import { initQuick } from './shell/quick';
import { initCalendar } from './shell/calendar';
import { checkReminders } from './apps/calendar/store';
import { initSession } from './shell/session';
import { initTaskView } from './shell/taskview';
import { initClipboard } from './shell/clipboard';
import { initOffline } from './system/offline';
import { initWidgets } from './shell/widgets';
import { initClock, clockTick } from './shell/clock';
import { initTray } from './shell/tray';
import { initShortcuts } from './shell/shortcuts';
import { initSwitcher } from './shell/switcher';
import { initSessionStore } from './shell/restore';
import { initSysLive } from './system/live';
import { watchUpdates } from './system/updates';
import { initExtWindows } from './system/extwin';
import { initWebWindows } from './system/webwin';
import { openApp, reflow } from './wm/wm';
import { focusOnClick, setShellMode } from './system/window';
import { inTauri } from './core/env';
import { S, loadSettings } from './settings/state';
import { initJournal } from './core/journal';

// Journal des erreurs : dès le début, pour ne rien manquer du démarrage.
initJournal();

// Appli de bureau : les réglages viennent du fichier de configuration, avant tout le reste.
if (inTauri()) await (await import('./core/config')).initConfigFile().catch(() => { /* on garde le localStorage */ });
loadSettings();
await initFS();
setApps(APPS);
initWM();
initApply();
initDesktop();
initTaskbar();
initPanels();
initStartMenu();
initQuick();
initCalendar(); setInterval(checkReminders, 15000); checkReminders();
initSession();
initTaskView();
initClipboard();
initOffline();
initWidgets();
initClock();
initTray();
initSysLive();
initShortcuts();
initSwitcher();
initSessionStore();
addEventListener('resize', reflow);
watchUpdates(() => openApp('settings', 'maj'));
initExtWindows();
initWebWindows();
import('./system/brightness').then(m => m.initBrightness()).then(ok => { if (ok) apply(); });
if (inTauri()) import('./system/controls').then(m => m.isSoftRender()).then(v => { if (v) setSoftRender(true); });
focusOnClick();
if (inTauri() && S.shell) setShellMode(true).catch(() => { /* fenêtre non modifiable */ });

apply(); renderDesk(); renderBar(); clockTick();
