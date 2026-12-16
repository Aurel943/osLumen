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
import { apply, initApply } from './settings/apply';
import { initDesktop, renderDesk } from './shell/desktop';
import { initTaskbar, renderBar } from './shell/taskbar';
import { initPanels } from './shell/panels';
import { initStartMenu } from './shell/startmenu';
import { initQuick } from './shell/quick';
import { initCalendar } from './shell/calendar';
import { initSession } from './shell/session';
import { initClock, clockTick } from './shell/clock';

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

apply(); renderDesk(); renderBar(); clockTick();
