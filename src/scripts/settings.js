// Panneau de paramètres. Vit dans un shadow DOM : ni le style ni le code de TikTok ne l'atteignent.
function createSettingsPanel(post) {
  const GROUPS = [
    ['Mises à jour', [
      ['autoUpdate', 'Mise à jour automatique', 'Téléchargée en arrière-plan, installée quand tu fermes l’app.'],
      ['update'],
    ]],
    ['Démarrage et fenêtre', [
      ['startPage', 'Page d’ouverture', '', { foryou: 'Pour toi', following: 'Suivis', friends: 'Amis', messages: 'Messages' }],
      ['autostart', 'Lancer au démarrage de Windows'],
      ['alwaysOnTop', 'Toujours au premier plan', 'La fenêtre reste visible par-dessus les autres.'],
      ['pauseMinimized', 'Mettre en pause quand la fenêtre est réduite', 'La lecture reprend quand tu la rouvres. Libère aussi de la mémoire.'],
      ['mini'],
    ]],
    ['Qualité vidéo', [
      ['bestSource', 'Toujours la meilleure qualité', 'Prend la version 1080p quand elle existe. Utilise plus de données. Vaut pour les prochaines vidéos chargées.'],
      ['enhance', 'Rendu haute précision', 'Image plus nette et dégradés sans bandes. Utilise la carte graphique, et s’arrête seul si le PC ne suit pas.'],
      ['sharpness', 'Netteté', '', { 0: 'Aucune', 25: 'Légère', 50: 'Normale', 80: 'Forte' }],
      ['vividColors', 'Couleurs plus vives', 'Sinon, les couleurs sont celles de la vidéo d’origine.'],
    ]],
    ['Lecture', [
      ['fastMotion', 'Navigation rapide', 'Un cran de molette change de vidéo, et les animations de TikTok sont raccourcies.'],
      ['cleanMode', 'Mode épuré', 'Masque le menu et la description pendant les vidéos.'],
      ['keepSpeed', 'Garder la vitesse de lecture', 'Celle que tu choisis dans le lecteur s’applique aussi aux vidéos suivantes.'],
      ['hideProgress', 'Masquer la barre de progression', 'Elle revient quand la souris passe en bas de la vidéo. Allège la carte graphique.'],
      ['breakReminder', 'Rappel de pause', '', { 0: 'Jamais', 30: '30 min', 60: '1 h', 120: '2 h' }],
    ]],
    ['Messages', [
      ['messageBanners', 'Bannières dans l’app'],
      ['windowsNotifications', 'Notifications Windows', 'Quand l’app n’est pas au premier plan.'],
      ['notificationSound', 'Son des notifications Windows'],
      ['taskbarBadge', 'Pastille sur l’icône de la barre des tâches', 'Quand il reste des messages non lus.'],
      ['messagePreview', 'Afficher le contenu des messages', 'Sinon, seul le nom apparaît.'],
    ]],
    ['Affichage et stockage', [
      ['zoom', 'Taille de l’affichage', '', { 80: '80 %', 90: '90 %', 100: '100 %', 110: '110 %', 125: '125 %', 150: '150 %' }],
      ['profileCover', 'Bandeau flouté sur les profils'],
      ['cache'],
    ]],
  ];
  const SHORTCUTS = [['Ctrl + ,', 'Paramètres'], ['Ctrl + M', 'Messages'], ['Ctrl + E', 'Commentaires'], ['Ctrl + H', 'Mode épuré'],
    ['Ctrl + D', 'Mini-fenêtre'], ['Ctrl + J', 'Comparer le rendu'], ['F11', 'Plein écran']];

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: "Segoe UI Variable Text", "Segoe UI", sans-serif; }
    .gear { position: fixed; left: 16px; bottom: 56px; z-index: 2147483645; width: 36px; height: 36px; padding: 8px;
      border: 0; border-radius: 50%; background: #2a2a2c; color: #fff; cursor: pointer; opacity: .75; }
    .gear:hover, .gear:focus-visible { opacity: 1; background: #3c3c3f; }
    .gear[hidden] { display: none; }
    .gear.quiet:not(:hover, :focus-visible) { opacity: .35; }
    .restore { left: auto; bottom: auto; top: 14px; right: 14px; width: 48px; height: 48px; padding: 12px; }
    .restore svg { width: 24px; height: 24px; }
    .gear.dot::after { content: ""; position: absolute; top: 1px; right: 1px; width: 10px; height: 10px;
      border-radius: 50%; background: #fe2c55; }
    svg { display: block; width: 20px; height: 20px; }
    dialog { width: min(540px, calc(100vw - 32px)); max-height: min(760px, calc(100vh - 32px)); padding: 0; border: 0;
      border-radius: 14px; background: #1b1b1d; color: #f3f3f4; font-size: 14px; line-height: 1.4; overflow: hidden;
      box-shadow: 0 24px 70px rgba(0,0,0,.6); }
    dialog[open] { display: flex; flex-direction: column; }
    dialog::backdrop { background: rgba(0,0,0,.6); }
    header { display: flex; align-items: center; justify-content: space-between; padding: 16px 12px 10px 24px; }
    h2 { margin: 0; font-size: 20px; font-weight: 600; }
    main { padding: 0 24px 22px; overflow-y: auto; scrollbar-color: #55555a transparent; }
    h3 { margin: 20px 0 4px; font-size: 13px; font-weight: 600; color: #a9a9b0; }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 20px; min-height: 48px; padding: 7px 0; }
    .row + .row { border-top: 1px solid #2c2c2f; }
    label.row { cursor: pointer; }
    .hint { display: block; color: #a9a9b0; font-size: 12.5px; }
    input { appearance: none; flex: none; position: relative; width: 42px; height: 24px; margin: 0; border-radius: 12px;
      background: #55555a; cursor: pointer; transition: background .15s; }
    input::after { content: ""; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%;
      background: #fff; transition: transform .15s; }
    :is(input, select):disabled { opacity: .45; cursor: default; }
    input:checked { background: #fe2c55; }
    input:checked::after { transform: translateX(18px); }
    select, button.action { flex: none; padding: 7px 14px; border: 0; border-radius: 8px; background: #343438; color: #fff;
      font-size: 14px; cursor: pointer; }
    select:hover, button.action:hover:enabled { background: #434348; }
    button.action:disabled { opacity: .55; cursor: default; }
    button.primary { background: #fe2c55; }
    button.primary:hover:enabled { background: #e8204a; }
    .close { width: 36px; height: 36px; padding: 8px; border: 0; border-radius: 8px; background: none; color: #fff; cursor: pointer; }
    .close:hover { background: #343438; }
    :focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
    .keys { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 24px; margin-top: 8px; }
    .keys div { display: flex; justify-content: space-between; }
    kbd { color: #a9a9b0; font-size: 13px; }
    @media (max-width: 480px) { .keys { grid-template-columns: 1fr; } }
    @media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
  `;

  let state = null;
  let host, dialog, gear, restore, updateText, updateButton, cacheText, cacheButton;
  const controls = {};

  function element(tag, properties = {}, ...children) {
    const e = Object.assign(document.createElement(tag), properties);
    e.append(...children);
    return e;
  }

  function icon(path) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    shape.setAttribute('d', path);
    shape.setAttribute('fill', 'currentColor');
    svg.append(shape);
    return svg;
  }

  function change(key, value) {
    state.settings = { ...state.settings, [key]: value };
    render();
    post({ type: 'settings', settings: state.settings });
  }

  function row(tag, title, hint, control) {
    const label = element('span', {}, title);
    const hintElement = element('span', { className: 'hint', textContent: hint ?? '' });
    if (hint !== undefined) label.append(hintElement);
    return [element(tag, { className: 'row' }, label, control), hintElement];
  }

  function buildRow([key, title, hint, options]) {
    if (key === 'update') {
      updateButton = element('button', { type: 'button', className: 'action' });
      updateButton.onclick = () => post({ type: state.update.state === 'ready' ? 'install-update' : 'check-update' });
      const [line, text] = row('div', `TikTok Rust ${state.version}`, '', updateButton);
      updateText = text;
      updateText.setAttribute('role', 'status');
      return line;
    }
    if (key === 'mini') {
      const button = element('button', { type: 'button', className: 'action', textContent: 'Ouvrir' });
      button.onclick = () => {
        dialog.close();
        post({ type: 'mini' });
      };
      return row('div', 'Mini-fenêtre', 'La vidéo dans un coin de l’écran, par-dessus le reste.', button)[0];
    }
    if (key === 'cache') {
      cacheButton = element('button', { type: 'button', className: 'action', textContent: 'Vider' });
      cacheButton.onclick = () => {
        cacheButton.disabled = true;
        post({ type: 'clear-cache' });
      };
      const [line, text] = row('div', 'Cache', 'Libère de l’espace disque. Tu restes connecté.', cacheButton);
      cacheText = text;
      cacheText.setAttribute('role', 'status');
      return line;
    }
    let control;
    if (options) {
      control = element('select', {}, ...Object.entries(options).map(([value, name]) => new Option(name, value)));
      control.onchange = () => change(key, typeof state.settings[key] === 'number' ? Number(control.value) : control.value);
    } else {
      control = element('input', { type: 'checkbox' });
      control.setAttribute('role', 'switch');
      control.onchange = () => change(key, control.checked);
    }
    controls[key] = control;
    return row('label', title, hint || undefined, control)[0];
  }

  function build() {
    const root = element('div');
    const shadow = root.attachShadow({ mode: 'closed' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    shadow.adoptedStyleSheets = [sheet];

    gear = element('button', { type: 'button', className: 'gear', title: 'Paramètres de l’app (Ctrl+,)' },
      icon('M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6a.5.5 0 0 0 .1-.7l-2-3.4a.5.5 0 0 0-.6-.2l-2.5 1a7.3 7.3 0 0 0-1.7-1l-.4-2.7a.5.5 0 0 0-.5-.4h-4a.5.5 0 0 0-.5.4L9 5.1a7.3 7.3 0 0 0-1.7 1l-2.5-1a.5.5 0 0 0-.6.2l-2 3.4a.5.5 0 0 0 .1.7L4.5 11a7.6 7.6 0 0 0 0 2l-2.1 1.6a.5.5 0 0 0-.1.7l2 3.4c.1.2.4.3.6.2l2.5-1a7.3 7.3 0 0 0 1.7 1l.4 2.7c0 .2.2.4.5.4h4c.3 0 .5-.2.5-.4l.4-2.7a7.3 7.3 0 0 0 1.7-1l2.5 1c.2.1.5 0 .6-.2l2-3.4a.5.5 0 0 0-.1-.7zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z'));
    gear.setAttribute('aria-label', 'Paramètres de l’app');
    gear.onclick = toggle;

    restore = element('button', { type: 'button', className: 'gear restore', title: 'Agrandir (Ctrl+D)' },
      icon('M4 4h7v2H7.4l4.3 4.3-1.4 1.4L6 7.4V11H4zM20 20h-7v-2h3.6l-4.3-4.3 1.4-1.4 4.3 4.3V13h2z'));
    restore.setAttribute('aria-label', 'Agrandir la fenêtre');
    restore.onclick = () => post({ type: 'mini' });

    const close = element('button', { type: 'button', className: 'close' },
      icon('M18.3 5.7 12 12l6.3 6.3-1.4 1.4L10.6 13.4l-6.3 6.3-1.4-1.4L9.2 12 2.9 5.7l1.4-1.4 6.3 6.3 6.3-6.3z'));
    close.setAttribute('aria-label', 'Fermer');
    close.onclick = () => dialog.close();

    dialog = element('dialog', {},
      element('header', {}, element('h2', { textContent: 'Paramètres' }), close),
      element('main', {},
        ...GROUPS.flatMap(([title, rows]) => [element('h3', { textContent: title }), ...rows.map(buildRow)]),
        element('h3', { textContent: 'Raccourcis' }),
        element('div', { className: 'keys' },
          ...SHORTCUTS.map(([key, name]) => element('div', {}, name, element('kbd', { textContent: key }))))));
    dialog.setAttribute('aria-label', 'Paramètres de TikTok Rust');
    dialog.onmousedown = (e) => {
      if (e.target === dialog) dialog.close();
    };
    shadow.append(gear, restore, dialog);
    return root;
  }

  function render() {
    if (!state || !document.body) return;
    host ??= build();
    // TikTok peut reconstruire la page : on se remet en place si besoin.
    if (!host.isConnected) document.documentElement.append(host);
    for (const [key, control] of Object.entries(controls)) {
      if (control.type === 'checkbox') control.checked = state.settings[key];
      else control.value = state.settings[key];
    }
    controls.sharpness.disabled = controls.vividColors.disabled = !state.settings.enhance;
    const { state: update, version } = state.update;
    updateText.textContent = {
      idle: '',
      checking: 'Recherche en cours…',
      current: 'Tu as la dernière version.',
      ready: `La version ${version} est prête.`,
      error: 'Recherche impossible. Vérifie ta connexion, puis réessaie.',
    }[update];
    updateButton.textContent = update === 'ready' ? 'Redémarrer et installer' : 'Rechercher';
    updateButton.disabled = update === 'checking';
    updateButton.classList.toggle('primary', update === 'ready');
    gear.classList.toggle('dot', update === 'ready');
    const fullscreen = state.fullscreen || !!document.fullscreenElement;
    gear.hidden = fullscreen || state.mini;
    gear.classList.toggle('quiet', state.settings.cleanMode);
    restore.hidden = fullscreen || !state.mini;
  }

  function toggle() {
    render();
    if (!dialog) return;
    if (dialog.open) dialog.close();
    else dialog.showModal();
  }

  addEventListener('DOMContentLoaded', render);
  document.addEventListener('fullscreenchange', render);
  setInterval(() => host && !host.isConnected && render(), 1000);

  return {
    toggle,
    isOpen: () => !!dialog?.open,
    get: (key) => state?.settings[key],
    set: (key, value) => state && change(key, value),
    isMini: () => !!state?.mini,
    setState(next) {
      state = next;
      render();
    },
    cacheCleared(ok) {
      if (!cacheText) return;
      cacheText.textContent = ok ? 'Cache vidé.' : 'Impossible de vider le cache.';
      cacheButton.disabled = false;
    },
  };
}
