import './settings.css';
import { $, $$, esc } from '../../core/dom';
import { G, tile } from '../../core/glyphs';
import { store } from '../../core/store';
import { oublier } from '../../core/historique';
import { S, ACC, WALLS, wallURL, saveS, resetSettings, type Fx, type Theme } from '../../settings/state';
import { apply, essayerAccent, flousRetires } from '../../settings/apply';
import { fs } from '../../fs';
import { aFond, fondCSS } from '../../settings/image';
import { parcourirAvatar, parcourirFond } from '../monFond';
import { plier } from '../../fs/texte';
import { accentActuel, choisirAccent, choisirFondEcran, fondActuel } from '../../settings/espaces';
import { espacesClick, espacesSection } from './espaces';
import { openApp, type Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { FORCES, setLoupe } from '../../shell/loupe';
import { setClavier } from '../../shell/clavier';
import { oublierNotifs, toast } from '../../shell/toast';
import { choisirCouleur, pastilles } from '../../shell/nuancier';
import { entre, libelle } from '../../shell/raccourcis';
import { checkDnd } from '../../shell/calme';
import { racClick, raccourcisSection } from './raccourcis';
import { changeVolume } from '../../shell/quick';
import { openWelcome } from '../../shell/welcome';
import { clearPin, hasPin, pinSupported, setPin } from '../../shell/pin';
import { accountLock, lockSecured } from '../../shell/session';
import { inTauri } from '../../core/env';
import { DOWNLOAD_URL } from '../../system/download';
import { errText, exeSupport, exeTool, isSession, lumenOutdated, screenReader, zoomConseille, type ExeSupport } from '../../system/controls';
import { clearClipboard } from '../../shell/clipboard';
import { canInstall, installSite } from '../../system/offline';
import { getAutostart, isFullscreen, setAutostart, setFullscreen, setShellMode } from '../../system/window';
import { U, installAll, pending, refreshUpdates } from '../../system/updates';
import { emit, on } from '../../core/bus';
import { setBrightness } from '../../system/brightness';
import { checkNight } from '../../system/nuit';
import { devicesSection, displaysSection, hwChange, hwClick, hwLoad, hwRefresh, hwSubmit } from './hardware';
import { suivreEcrans } from '../../system/ecran';
import { reglerVersions } from '../../system/versions';
import { versionsClick, versionsLoad, versionsSection } from './versions';
import { MOTEURS } from '../../web/moteurs';
import { defautsSection, demarrageSection, pointeurSection, sesChange, sesClick, sesInput, sesLoad } from './session';
import { disksSection, firmwareSection, matClick, matLoad, powerSection } from './materiel';
import { pilotesClick, pilotesLoad, pilotesSection } from './pilotes';
import { majContenu } from '../../system/contenu';
import { barreClick, barreSection } from './barre';
import { card, group, minutes, select, toggle } from './cartes';
import { adminChange, adminClick, adminInput, adminLoad, adminSection, adminSubmit } from './admin';
import { netClick, netLoad, netSection, netSubmit } from './reseau';
import { rollbackClick, rollbackLoad, rollbackSection } from './retour';
import { backupSection, energySection, regionSection, soundSection, sysChange, sysClick, sysInput, sysLoad, sysSubmit } from './systeme';

/** Section « Mises à jour » : version installée, nouveautés, bouton d'installation. */
function updatesCard(app: boolean): string {
  if (!app) return '<div class="card"><span>Version en ligne<br><small class="mut">Toujours la dernière : rien à installer.</small></span></div>';
  const u = U.info, n = pending(u);
  const ver = u?.build ? `Lumen OS, version ${u.build}` : 'Lumen OS, version de développement';
  let sub: string, btn = '';
  if (U.installing) sub = 'Installation en cours… Laissez l’ordinateur allumé.';
  else if (U.checking) sub = 'Recherche des mises à jour…';
  else if (!u) sub = 'Pas encore vérifié.';
  else {
    const parts: string[] = [];
    if (lumenOutdated(u)) parts.push(`nouvelle version ${u.latest} de Lumen OS`);
    if (u.system?.length) parts.push(`${u.system.length} mise${u.system.length > 1 ? 's' : ''} à jour du système`);
    sub = parts.length ? 'Disponible : ' + parts.join(' et ') + '.' : u.error ? 'Vérification impossible : ' + esc(u.error) + '.' : 'Tout est à jour.';
    if (u.error && parts.length) sub += ' (Version de Lumen OS non vérifiée : ' + esc(u.error) + '.)';
    if (n && u.selfUpdate) btn = `<button class="pri" data-upd>${u.appUpdate ? 'Installer et redémarrer' : 'Tout installer'}</button>`;
    else if (lumenOutdated(u) && u.page) btn = `<a class="dl" href="${esc(u.page)}" target="_blank" rel="noopener">Télécharger</a>`;
    if (!u.selfUpdate && u.system?.length) sub += ' Dans le Terminal : sudo apt full-upgrade';
    if (u.system === null && !lumenOutdated(u)) sub += ' Les mises à jour du système se font dans les réglages de l’ordinateur.';
  }
  const busy = U.checking || U.installing;
  return `<div class="card" id="maj"><span>${ver}<br><small class="mut">${sub}</small></span><span class="btns"><button data-chk ${busy ? 'disabled' : ''}>Rechercher</button>${busy ? '' : btn}</span></div>`;
}

type Cat = 'apparence' | 'espaces' | 'ecran' | 'son' | 'reseau' | 'appareils' | 'energie' | 'region' | 'acces' | 'compte' | 'systeme' | 'admin' | 'maj' | 'donnees';
const CATS: [Cat, string, string, string][] = [
  ['apparence', 'Apparence', G.paint, '#e0607e'], ['espaces', 'Espaces', G.apps, '#7c5cd6'], ['ecran', 'Écran', G.ecran, '#3d8bfd'], ['son', 'Son', G.music, '#7c5cd6'], ['reseau', 'Réseau', G.net, '#3d8f9e'], ['appareils', 'Appareils', G.bt, '#4aa3df'],
  ['energie', 'Alimentation', G.eco, '#5b8c3a'], ['region', 'Clavier et langue', G.kbd, '#6c7a89'], ['acces', 'Accessibilité', G.acces, '#2a9d8f'], ['compte', 'Compte et sécurité', G.lock, '#d9a400'],
  ['systeme', 'Système', G.settings, '#5f6e7d'], ['admin', 'Administration', G.admin, '#3a6ea5'], ['maj', 'Mises à jour', G.update, '#2a9d8f'], ['donnees', 'Sauvegarde', G.save, '#ff7a59']
];

/** Ce que la personne a écrit elle-même : revenir aux réglages de départ n'y touche pas. */
const PERSONNEL = ['events', 'alarmes', 'brouillons', 'widget.note'];
/** Taille de l'affichage : bornes, en %. */
const ZMIN = 50, ZMAX = 400;

/** Paramètres : catégories à gauche, cartes à droite, et une recherche dans toutes les cartes. */
export function initSettings(w: Win, arg?: unknown): void {
  const app = inTauri(), isCat = (a: unknown): a is Cat => CATS.some(([c]) => c === a);
  let full = false, session = false, auto: boolean | null = null, pinEdit = false, exe: ExeSupport | null = null, reader: boolean | null = null;
  let adminAsked = false, conseil: number | null = null;
  // « catégorie#Titre d'une carte » : montre la carte (recherche du menu Démarrer).
  const [cat0, carte0] = typeof arg === 'string' ? arg.split('#') : [];
  let cat: Cat = isCat(cat0) ? cat0 : 'apparence', query = '';
  if (carte0) w.arg = cat;
  const sync = async () => {
    [full, auto, exe, reader, session] = await Promise.all([isFullscreen().catch(() => false), getAutostart(), exeSupport(), screenReader(), isSession()]);
    conseil = await zoomConseille();
    if (w.el.isConnected) w.refresh!();
  };
  w.body.innerHTML = `<div class="setx"><nav class="snav" aria-label="Catégories"><input type="search" class="sq" placeholder="Rechercher un réglage" aria-label="Rechercher un réglage" autocomplete="off">${CATS.map(([c, n, g, col]) => `<button data-cat="${c}">${tile(col, g, 22)}<span>${n}</span></button>`).join('')}</nav><div class="set"></div></div>`;
  const box = $('.set', w.body), q = $<HTMLInputElement>('.sq', w.body);
  const range = (k: string, label: string, min: number, v: number) => card(label, '', `<input type="range" min="${min}" max="100" value="${v}" data-r="${k}" aria-label="${label}">`);
  /** Taille de l'affichage : automatique (session Lumen OS), courante, ou n'importe quel pourcentage. */
  let zoomPerso = false;
  const zoomChoix = () => {
    const l = [...new Set([100, 110, 125, 150, 175, 200, 250, 300, S.zoom])].sort((a, b) => a - b).map(z => [String(z), `${z} %`] as [string, string]);
    return select('zoom', 'Taille de l’affichage', [...(conseil ? [['auto', `Automatique${S.zoomAuto ? ` (${S.zoom} %)` : ''}`] as [string, string]] : []), ...l, ['perso', 'Personnalisée…']], zoomPerso ? 'perso' : conseil && S.zoomAuto ? 'auto' : String(S.zoom))
      + (zoomPerso ? `<form class="pinf" data-zoomf><input type="number" name="z" min="${ZMIN}" max="${ZMAX}" value="${S.zoom}" required aria-label="Taille en pourcentage, de ${ZMIN} à ${ZMAX}"><button class="pri">Appliquer</button></form>` : '');
  };
  const html: Record<Cat, () => string> = {
    apparence: () => group('Thème',
      card('Mode de couleur', '', `<div class="seg">${[['auto', 'Auto'], ['light', 'Clair'], ['dark', 'Sombre']].map(([k, l]) => `<button data-th="${k}" class="${S.theme === k ? 'on' : ''}">${l}</button>`).join('')}</div>`, 'thème sombre clair'),
      card('Couleur d’accentuation', '', `<div class="acc">${pastilles(ACC, accentActuel(), c => `data-ac="${c}"`)}</div>`, 'accent couleur personnalisée autre'))
      + group('Fond d’écran', `<div class="walls card-l" data-w="fond d’écran image">${WALLS.map((x, i) => `<button data-wl="${i}" class="${fondActuel() === i ? 'on' : ''}" style="background-image:${wallURL(i).replace(/"/g, "'")}">${x.n}</button>`).join('')}<button data-wp class="${fondActuel() < 0 ? 'on' : ''}" ${aFond() ? `style="background-image:${fondCSS(-1).replace(/"/g, "'")}"` : ''}>Ma photo…</button></div>`)
      + barreSection()
      + group('Effets', card('Effets visuels', flousRetires() ? 'Flous retirés : l’affichage ralentissait. Choisissez « Complets » pour les garder.' : 'Automatique : les flous sont retirés si l’affichage ralentit. Allégés : sans flou ni animation', `<div class="seg">${(([['auto', 'Automatique'], ['full', 'Complets'], ['light', 'Allégés']]) as [Fx, string][]).map(([k, l]) => `<button data-fx="${k}" class="${S.fx === k ? 'on' : ''}">${l}</button>`).join('')}</div>`, 'animations flou petit pc machine virtuelle fluide')),
    espaces: espacesSection,
    ecran: () => group('Affichage',
      range('bright', 'Luminosité', 30, S.bright),
      toggle('night', S.night, 'Mode nuit', 'Teinte plus chaude, plus douce pour les yeux le soir'),
      toggle('nightAuto', S.nightAuto, 'Mode nuit automatique', 'S’active et se coupe tout seul aux heures choisies', 'horaire programmer'),
      S.nightAuto ? card('Horaires du mode nuit', '', `<label>De <input type="time" data-time="nightFrom" value="${S.nightFrom}" aria-label="Début du mode nuit" required></label><label>à <input type="time" data-time="nightTo" value="${S.nightTo}" aria-label="Fin du mode nuit" required></label>`) : '',
      card('Taille de l’affichage', app ? (session ? 'Lumen et toutes les autres applis (celles déjà ouvertes : à leur prochain lancement)' : 'Textes, icônes et fenêtres') + (conseil && !S.zoomAuto ? ` ; conseillé pour cet écran : ${conseil} %` : '') : 'Dans un navigateur : Ctrl + + et Ctrl + − agrandissent ou réduisent la page', app ? zoomChoix() : '', 'zoom grossir échelle 4k retina haute définition')) + displaysSection(),
    son: soundSection,
    reseau: netSection,
    appareils: () => pointeurSection() + devicesSection() || group('Appareils', card('Bluetooth et imprimantes', app ? 'Ils se règlent dans les paramètres de l’ordinateur.' : 'Dans Lumen OS installé, ils se règlent ici. Sur le site, ce sont ceux de votre appareil.', '', 'casque souris clavier imprimer')),
    energie: () => powerSection() + energySection(),
    region: () => regionSection() + raccourcisSection(),
    acces: () => group('Voir',
      toggle('contrast', S.contrast, 'Contraste élevé', 'Textes et bordures plus marqués, sans transparence ni animation ; contour épais autour de l’élément choisi au clavier'),
      card('Textes plus grands', 'Dans Écran › Taille de l’affichage', '<span class="btns"><button data-cat="ecran">Ouvrir</button></span>', 'zoom grossir'),
      session ? card('Loupe', 'Un cadre montre en grand ce qui entoure la souris, dans toutes les applis', select('loupe', 'Loupe', [['0', 'Fermée'], ...FORCES.map((f): [string, string] => [String(f), `× ${f}`])], String(S.loupe)), 'agrandir zoom')
        : card('Loupe', 'Dans Lumen OS installé, un cadre montre en grand ce qui entoure la souris. Ici, Ctrl et + agrandissent toute la page.', '', 'agrandir zoom')) + group('Écrire', toggle('clavierEcran', S.clavierEcran, 'Clavier à l’écran', 'À la souris ou au doigt, dans toutes les applis et sur l’écran de verrouillage' + entre('clavier'), 'tactile virtuel touches')) + group('Entendre et naviguer',
      reader === null ? '' : toggle('reader', reader, 'Lecteur d’écran (Orca)', 'Lit à voix haute l’interface et les applis ; Orca + Q pour l’arrêter'),
      card('Au clavier', 'Tab et Maj + Tab passent d’un élément à l’autre, Entrée ou Espace l’activent. Alt + Q change de fenêtre.', '<span class="btns"><button data-cat="region">Raccourcis</button></span>', 'raccourcis')),
    compte: () => group('Protection', card('Sécurité de l’ordinateur', 'Antivirus, quarantaine, pare-feu, correctifs automatiques', '<span class="btns"><button data-secu>Ouvrir Sécurité</button></span>', 'virus antivirus malware protection')) + group('Compte', card('Photo', 'Dans le menu Démarrer et sur l’écran de verrouillage', `${S.avatar ? `<img class="avp" src="${S.avatar}" alt="">` : ''}<span class="btns">${S.avatar ? '<button data-avx>Retirer</button>' : ''}<button data-avp>Choisir…</button></span>`, 'image profil avatar portrait'), card('Nom affiché', '', `<input type="text" value="${esc(S.user)}" data-name maxlength="30" aria-label="Nom affiché">`, 'utilisateur')) + group('Verrouillage',
      accountLock() ? card('Déverrouillage', `Avec le mot de passe du compte « ${esc(accountLock()!.login)} », demandé au démarrage et pour déverrouiller l’écran${entre('verrouiller', ' pour verrouiller')}. Pendant le verrouillage, les autres applis sont masquées et ne reçoivent ni le clavier ni la souris.`)
        : card('Code de verrouillage', hasPin() ? 'Demandé pour déverrouiller l’écran' + entre('verrouiller', ' pour verrouiller') : 'Aucun : un clic suffit pour déverrouiller', !pinSupported() ? '<small class="mut">Indisponible ici</small>' : pinEdit
          ? '<form class="pinf" data-pinf><input type="password" name="a" placeholder="Nouveau code" minlength="4" maxlength="64" required aria-label="Nouveau code"><input type="password" name="b" placeholder="Confirmer" required aria-label="Confirmer le code"><button type="button" data-pincancel>Annuler</button><button class="pri">Enregistrer</button></form>'
          : `<span class="btns">${hasPin() ? '<button data-pinoff>Retirer</button>' : ''}<button data-pinset>${hasPin() ? 'Changer' : 'Définir un code'}</button></span>`, 'mot de passe pin'),
      card('Verrouillage automatique', lockSecured() ? 'Après un moment sans toucher au clavier ni à la souris (jamais pendant une vidéo)' : 'Définissez d’abord un code de verrouillage', select('num="lockAfter"', 'Verrouillage automatique', minutes([0, 5, 10, 15, 30]), String(S.lockAfter), lockSecured() ? '' : 'disabled'))),
    systeme: () => group('Fenêtres et recherche',
      toggle('restore', S.restore, 'Rouvrir les fenêtres de la dernière session', session ? 'Elles reprennent leur place, et les applis de l’ordinateur reviennent dans leur espace' : 'Au déverrouillage, les fenêtres reprennent leur place'),
      toggle('clip', S.clipHist, 'Historique du presse-papiers', (libelle('clip') ? libelle('clip') + ' : l' : 'L') + 'es derniers textes copiés, dans Lumen et les autres applis, prêts à être recollés (jamais ceux signalés comme mots de passe)', 'copier coller'),
      toggle('contenu', S.contenu, 'Chercher dans les documents', 'Le menu Démarrer trouve aussi les mots écrits dans vos textes, PDF et documents de bureau. Tout reste sur cet ordinateur.', 'recherche contenu index'),
      card('Accueil de Lumen OS', 'Internet, apparence, sécurité et sauvegarde, pas à pas', '<span class="btns"><button data-accueil>Revoir l’accueil</button></span>', 'assistant premier démarrage bienvenue'),
      card('Moteur de recherche', 'Pour le Navigateur et la recherche sur le web', select('search', 'Moteur de recherche', Object.entries(MOTEURS).map(([k, m]) => [k, m.n]), S.search))) + demarrageSection() + defautsSection() + (session ? '' : group(app ? 'Démarrage' : 'Lumen OS sur votre appareil',
      toggle('full', full, 'Plein écran', 'Aussi avec la touche F11'),
      app ? toggle('shell', S.shell, 'Mode shell', 'Plein écran sans bordure à chaque démarrage, comme un vrai bureau') + (auto === null ? '' : toggle('auto', auto, 'Lancer avec la session', 'Lumen OS démarre en mode shell à l’ouverture de votre session'))
        : card('Installer Lumen OS', 'Ce site est une démo. Le vrai système s’installe sur un PC ou une machine virtuelle : vrais fichiers, applis, Wi-Fi, son…', `<a class="dl" href="${DOWNLOAD_URL}" target="_blank" rel="noopener">Télécharger</a>`, 'télécharger iso')
          + (canInstall() ? card('Installer ce site comme une appli', 'Une icône sur cet appareil ; Lumen OS s’ouvre alors aussi sans connexion', '<span class="btns"><button data-pwa>Installer</button></span>') : '')))
      + (session ? group('Applis Linux', card('Applis .deb et .AppImage', 'Double-cliquez sur le fichier dans Fichiers : l’appli s’ajoute au menu Démarrer. Pour la retirer, clic droit sur son icône, puis « Désinstaller ». La Boutique en propose aussi, sans fichier à télécharger.', '', 'installer logiciel paquet programme désinstaller')) : '')
      + (exe && !exe.native ? group('Programmes .exe', card('Programmes .exe', exe.available ? 'Double-cliquez sur un fichier .exe ou .msi dans Fichiers pour l’installer ou le lancer ; il apparaît ensuite dans le menu Démarrer. La plupart des programmes fonctionnent, pas tous.' : esc(exe.reason ?? ''), exe.available ? '<span class="btns"><button data-exe="winecfg">Réglages</button><button data-exe="uninstaller">Désinstaller…</button></span>' : '', 'désinstaller')) : '')
      + group('Matériel', card('Tester mon ordinateur', 'Wi-Fi, son, micro, caméra, carte graphique et veille, avec un rapport à envoyer', '<span class="btns"><button data-testpc>Ouvrir</button></span>', 'diagnostic vérifier matériel compatible panne'))
      + disksSection(),
    admin: adminSection,
    maj: () => group('Mises à jour', updatesCard(app)) + pilotesSection() + firmwareSection() + rollbackSection(),
    donnees: () => backupSection() + versionsSection() + group('Réinitialisation', card(fs().reset ? 'Tout effacer' : 'Réglages de départ', fs().reset ? 'Efface fichiers, dessins et réglages, et revient à l’état de départ' : 'Vos fichiers, votre agenda, vos alarmes et vos notes ne sont pas touchés', '<button class="danger" data-reset>Réinitialiser</button>', 'remettre à zéro effacer'))
  };

  /** Montre la catégorie choisie ou, pendant une recherche, les cartes trouvées dans toutes les catégories. */
  const r = () => {
    const words = plier(query).split(/\s+/).filter(Boolean);
    box.innerHTML = CATS.filter(([c]) => query || c === cat).map(([c, n]) => `<section data-c="${c}"><h2>${n}</h2>${html[c]()}</section>`).join('') + '<p class="mut rien" hidden>Aucun réglage trouvé.</p>';
    if (words.length) {
      const hit = (t: string) => { const p = plier(t); return words.every(x => p.includes(x)); };
      $$('section', box).forEach(s => {
        const head = $('h2', s).textContent!;
        $$('.sg', s).forEach(g => {
          const t = `${head} ${$('h3', g).textContent}`;
          $$('.card,.card-l', g).forEach(x => { x.hidden = !hit(`${t} ${x.dataset.w ?? ''} ${x.classList.contains('card') ? $('span', x)?.textContent ?? '' : ''}`); });
          g.hidden = !$('.card:not([hidden]),.card-l:not([hidden])', g);
        });
        s.hidden = !$('.sg:not([hidden])', s);
      });
      $('.rien', box).hidden = !!$('section:not([hidden])', box);
    }
    $$('.snav [data-cat]', w.body).forEach(b => { const o = !query && b.dataset.cat === cat; b.classList.toggle('on', o); if (o) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  };
  /** Élément retrouvé après un nouveau dessin : même balise, mêmes données. */
  const sig = (e: Element) => e.tagName + (e.getAttribute('name') ?? '') + JSON.stringify({ ...(e as HTMLElement).dataset });
  w.refresh = () => {
    const y = box.scrollTop, a = document.activeElement, focus = a && box.contains(a) ? sig(a) : '';
    // Un rafraîchissement ne doit ni effacer une saisie en cours, ni rendre le clavier au bureau.
    const typed = $$<HTMLInputElement>('input[name],select[name],[data-essai],[data-name]', box).map(i => [sig(i), i.value] as const);
    const at = a instanceof HTMLInputElement && focus && a.type !== 'time' && a.type !== 'range' ? a.selectionStart : null;
    r(); box.scrollTop = y;
    for (const i of $$<HTMLInputElement>('input[name],select[name],[data-essai],[data-name]', box)) { const v = typed.find(([s]) => s === sig(i)); if (v) i.value = v[1]; }
    if (!focus) return;
    const e = $$<HTMLInputElement>('button,input,select,a', box).find(x => sig(x) === focus);
    e?.focus({ preventScroll: true });
    if (at !== null) e?.setSelectionRange?.(at, at);
  };
  const open = (c: Cat) => { cat = c; query = q.value = ''; w.arg = c; r(); box.scrollTop = 0; loadAdmin(); };
  // Comptes, services et taille du disque : lus seulement quand on en a besoin.
  const loadAdmin = () => { if (cat === 'admin' || query) { if (cat !== 'admin' && adminAsked) return; adminAsked = true; void adminLoad(w); } };
  /** Amène la carte sous les yeux et la fait briller un instant. */
  const montrer = (titre?: string) => {
    const c = titre && ($$('.card', box).find(x => $('span', x)?.textContent?.startsWith(titre)) ?? $$('.sg', box).find(x => $('h3', x).textContent === titre));
    if (!c) return;
    c.scrollIntoView({ block: 'center' }); c.classList.add('eclat'); setTimeout(() => c.classList.remove('eclat'), 1600);
  };
  w.reopen = a => { if (typeof a !== 'string') return; const [c, t] = a.split('#'); if (isCat(c)) { open(c); montrer(t); } };
  q.oninput = () => { query = q.value.trim(); r(); box.scrollTop = 0; loadAdmin(); };
  w.body.onclick = e => {
    const t = (e.target as Element).closest<HTMLElement>('button'); if (!t) return;
    if (t.dataset.cat) return open(t.dataset.cat as Cat);
    if (racClick(w, t) || versionsClick(w, t) || espacesClick(w, t) || sesClick(w, t) || matClick(w, t) || pilotesClick(w, t) || hwClick(w, t) || sysClick(w, t) || adminClick(w, t) || rollbackClick(w, t) || netClick(w, t)) return;
    const d = t.dataset;
    if ('accueil' in d) { openWelcome(); return; }
    if ('secu' in d) { openApp('security'); return; }
    if ('testpc' in d) { openApp('testpc'); return; }
    if ('wp' in d) { void parcourirFond(w.el); return; }
    if ('avp' in d) { void parcourirAvatar(w.el); return; }
    if (barreClick(t)) { /* enregistré plus bas */ }
    else if (d.fx) S.fx = d.fx as Fx;
    else if (d.th) S.theme = d.th as Theme;
    else if (d.ac) choisirAccent(d.ac);
    else if ('autrec' in d) { void choisirCouleur(w.el, accentActuel(), ACC, essayerAccent).then(c => { if (!c) return; choisirAccent(c); apply(); w.refresh!(); }); return; }
    else if (d.wl) choisirFondEcran(+d.wl);
    else if ('avx' in d) S.avatar = '';
    else if ('chk' in d) { refreshUpdates(); return; }
    else if ('upd' in d) { ask(w.el, U.info?.appUpdate ? 'Installer la nouvelle version ? Lumen OS redémarrera : enregistrez d’abord vos documents ouverts.' : 'Installer toutes les mises à jour maintenant ?', null, () => installAll()); return; }
    else if (d.exe) { exeTool(d.exe as 'uninstaller' | 'winecfg').catch(err => toast('Ouverture impossible', errText(err), 'error')); return; }
    else if ('pwa' in d) { installSite().then(ok => { if (ok) toast('Lumen OS est installé', 'Il s’ouvre depuis l’icône de cet appareil, même hors ligne.'); w.refresh!(); }); return; }
    else if ('pinset' in d) { pinEdit = true; w.refresh!(); setTimeout(() => w.body.querySelector<HTMLInputElement>('[data-pinf] input')?.focus(), 20); return; }
    else if ('pincancel' in d) { pinEdit = false; w.refresh!(); return; }
    else if ('pinoff' in d) { return ask(w.el, 'Retirer le code de verrouillage ?', null, () => { clearPin(); w.refresh!(); toast('Code de verrouillage retiré'); }); }
    else if (d.tg === 'full') { setFullscreen(!full).catch(() => toast('Plein écran refusé par le navigateur')).finally(() => setTimeout(sync, 150)); return; }
    else if (d.tg === 'shell') { S.shell = !S.shell; setShellMode(S.shell).catch(() => {}).finally(() => setTimeout(sync, 150)); }
    else if (d.tg === 'auto') { setAutostart(!auto).then(() => toast(auto ? 'Lumen OS ne démarrera plus avec la session' : 'Lumen OS démarrera avec la session'), err => toast('Réglage impossible', String(err))).finally(sync); return; }
    else if (d.tg === 'restore') S.restore = !S.restore;
    else if (d.tg === 'clavierEcran') { setClavier(!S.clavierEcran); return; }
    else if (d.tg === 'contrast') S.contrast = !S.contrast;
    else if (d.tg === 'clip') { S.clipHist = !S.clipHist; if (!S.clipHist) clearClipboard(); }
    else if (d.tg === 'contenu') { S.contenu = !S.contenu; saveS(); void majContenu(); }
    else if (d.tg === 'reader') { screenReader(!reader).then(v => { reader = v; if (w.el.isConnected) w.refresh!(); }); return; }
    else if (d.tg === 'battAlert') S.battAlert = !S.battAlert;
    else if (d.tg === 'nightAuto') { S.nightAuto = !S.nightAuto; saveS(); checkNight(apply); }
    else if (d.tg === 'dndAuto') { S.dndAuto = !S.dndAuto; checkDnd(); }
    else if (d.tg === 'night') S.night = !S.night;
    else if ('reset' in d) {
      // En mode Tauri, la réinitialisation ne touche jamais aux vrais fichiers.
      const f = fs();
      return ask(w.el, f.reset ? 'Tout réinitialiser ? Vos fichiers seront supprimés.' : 'Revenir aux réglages de départ ? Vos fichiers, votre agenda, vos alarmes et vos notes sont gardés.', null, async () => {
        store.clear(f.reset ? [] : PERSONNEL); oublier(); oublierNotifs(); resetSettings(); checkDnd(); emit('espaces'); apply(); emit('epingles'); void suivreEcrans();
        if (f.reset) await f.reset().catch(() => { /* stockage plein : l'arbre est quand même remis à zéro */ });
        toast('Lumen OS réinitialisé');
      });
    }
    else return;
    saveS(); apply(); w.refresh!();
  };
  w.body.oninput = e => {
    const t = e.target as HTMLInputElement;
    if (sesInput(t) || sysInput(t)) return;
    adminInput(t);
    if (t.dataset.r === 'vol') { changeVolume(+t.value); saveS(); }
    else if (t.dataset.r === 'bright') { setBrightness(+t.value); apply(); }
    else if (t.dataset.r) { (S as unknown as Record<string, number>)[t.dataset.r] = +t.value; saveS(); apply(); }
    if ('name' in t.dataset) { S.user = t.value.trim() || 'Utilisateur'; saveS(); apply(); }
  };
  w.body.addEventListener('submit', async e => {
    const f = e.target as HTMLFormElement;
    if ('zoomf' in f.dataset) {
      e.preventDefault();
      S.zoom = Math.round(+(f.elements.namedItem('z') as HTMLInputElement).value); S.zoomAuto = false; zoomPerso = false; saveS(); apply(); w.refresh!();
      return;
    }
    if ('resf' in f.dataset) { e.preventDefault(); hwSubmit(w, f); return; }
    if ('admf' in f.dataset) { e.preventDefault(); adminSubmit(w, f); return; }
    if ('vpnf' in f.dataset) { e.preventDefault(); netSubmit(w, f); return; }
    if ('bkenc' in f.dataset || 'bkask' in f.dataset || 'heuref' in f.dataset) { e.preventDefault(); sysSubmit(w, f); return; }
    if (!('pinf' in f.dataset)) return;
    e.preventDefault();
    const a = (f.elements.namedItem('a') as HTMLInputElement).value, b = (f.elements.namedItem('b') as HTMLInputElement).value;
    if (a.length < 4) { toast('Code trop court', 'Au moins 4 caractères.', 'error'); return; }
    if (a !== b) { toast('Les deux codes sont différents', '', 'error'); return; }
    await setPin(a); pinEdit = false; w.refresh!(); toast('Code de verrouillage enregistré', 'Il sera demandé au prochain déverrouillage.');
  });
  w.body.addEventListener('change', e => {
    const t = e.target as HTMLSelectElement;
    if (t.dataset.time) { if (t.value) { S[t.dataset.time as 'nightFrom' | 'nightTo' | 'dndFrom' | 'dndTo'] = t.value; saveS(); checkNight(apply); checkDnd(); } return; }
    if ('zoom' in t.dataset) {
      zoomPerso = t.value === 'perso';
      if (t.value === 'auto') { S.zoomAuto = true; saveS(); void suivreEcrans(); }
      else if (!zoomPerso) { S.zoom = +t.value; S.zoomAuto = false; saveS(); apply(); }
      w.refresh!(); if (zoomPerso) $('[data-zoomf] input', box).focus();
      return;
    }
    if ('vgo' in t.dataset) { S.versionsGo = +t.value; saveS(); void reglerVersions().then(() => versionsLoad(w)).catch(() => {}); return; }
    if ('search' in t.dataset) { S.search = t.value; saveS(); return; }
    if ((e.target as HTMLElement).dataset.loupe !== undefined) { setLoupe(+(e.target as HTMLSelectElement).value); return; }
    if (!sesChange(w, t) && !hwChange(w, t) && !sysChange(w, t)) adminChange(w, t);
  });
  r();
  void sync().then(() => montrer(carte0));
  hwLoad(w);
  void sysLoad(w);
  void sesLoad(w);
  void matLoad(w);
  void pilotesLoad(w);
  rollbackLoad();
  void netLoad(w);
  void versionsLoad(w);
  loadAdmin();
  const ecrans = on('ecrans', () => { if (!w.el.isConnected || zoomPerso) return; hwRefresh(w); void sync(); });
  const esp = on('espaces', () => { if (w.el.isConnected) w.refresh!(); }), bur = on('desk', () => { if (cat === 'espaces' && w.el.isConnected) w.refresh!(); }), fini = on('updates', () => { if (w.el.isConnected) w.refresh!(); }), plein = () => { if (w.el.isConnected) void sync(); };
  if (app && !U.info && !U.checking) refreshUpdates();
  document.addEventListener('fullscreenchange', plein);
  const avant = w.onclose;
  w.onclose = () => { avant?.(); fini(); esp(); bur(); ecrans(); document.removeEventListener('fullscreenchange', plein); };
}
