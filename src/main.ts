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
import { initSession } from './shell/session';
import { initClock, clockTick } from './shell/clock';
import { initTray } from './shell/tray';
import { initShortcuts } from './shell/shortcuts';
import { initSysLive } from './system/live';
import { watchUpdates } from './system/updates';
import { initExtWindows } from './system/extwin';
import { openApp } from './wm/wm';
import { focusOnClick, setShellMode } from './system/window';
import { inTauri } from './core/env';
import { S, loadSettings } from './settings/state';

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
initCalendar();
initSession();
initClock();
initTray();
initSysLive();
initShortcuts();
watchUpdates(() => openApp('settings', 'maj'));
initExtWindows();
import('./system/brightness').then(m => m.initBrightness()).then(ok => { if (ok) apply(); });
if (inTauri()) import('./system/controls').then(m => m.isSoftRender()).then(v => { if (v) setSoftRender(true); });
focusOnClick();
if (inTauri() && S.shell) setShellMode(true).catch(() => { /* fenêtre non modifiable */ });

apply(); renderDesk(); renderBar(); clockTick();
