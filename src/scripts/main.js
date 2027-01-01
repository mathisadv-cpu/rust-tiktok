// Injecté dans la vue principale, après settings.js : raccourcis, bannières de message, ouverture du chat.
(() => {
  if (!/(^|\.)tiktok\.com$/.test(location.hostname)) return;

  const post = (message) => window.ipc.postMessage(JSON.stringify(message));
  const find = (name, root = document) => root.querySelector(`[data-e2e="${name}"]`);
  const theme = createTheme();
  const past = createHistoryMenu(post);
  const settings = createSettingsPanel(post, () => renderer.status(), theme, () => renderer.test(), past);
  // Les noms de classe de TikTok changent d'une version à l'autre : on s'en passe, sauf pour
  // les étapes d'ouverture du tiroir, nommées par la bibliothèque d'animation.
  const OPEN_DRAWER = '[class*="drawer-enter"]';
  const text = (element) => element?.textContent.trim() ?? '';

  // Les premières vidéos arrivent avant les réglages : on garde ce choix-là dans la page.
  const EARLY_KEY = 'ttr-early';
  const EARLY = ['bestSource', 'enhance', 'filterWords', 'filterPhotos', 'filterLives'];
  let kept = {};
  try {
    kept = JSON.parse(localStorage.getItem(EARLY_KEY)) ?? {};
  } catch {}
  const early = (key, fallback) => settings.get(key) ?? kept[key] ?? fallback;
  const feed = createFeed(() => ({ photos: early('filterPhotos'), lives: early('filterLives'), text: early('filterWords') }));
  forceBestSource(() => early('bestSource', true), feed.read);
  skipHiddenUpscaler(() => early('enhance', true));
  // Les réseaux pèsent lourd : la partie Rust n'envoie que ceux qui servent.
  const models = new Map();
  function loadModel(name) {
    if (!models.has(name)) {
      models.set(name, null);
      post({ type: 'model', name });
    }
    return models.get(name);
  }

  const hints = new WeakMap();
  /** Le nom et la description de la vidéo, avec ses hashtags. */
  function describe(video) {
    const known = hints.get(video);
    if (known && performance.now() - known.at < 1000) return known.value;
    const post = video.closest('article') ?? (video.closest('[data-e2e="browse-video"]') ? document : null);
    const value = [...(post?.querySelectorAll('[data-e2e*="video-desc"], [data-e2e="browse-video-desc"], a[href*="/tag/"]') ?? [])]
      .slice(0, 40).map(text).join(' ');
    hints.set(video, { at: performance.now(), value });
    return value;
  }

  /** Vitesse choisie dans notre menu. Comme la rotation, elle ne vaut que pour la vidéo en cours. */
  const chosenSpeed = new WeakMap();
  const manualSpeed = (video) => {
    const choice = chosenSpeed.get(video);
    return choice?.source === video.currentSrc ? choice.rate : 0;
  };
  const speed = {
    get: (video) => video.playbackRate,
    set(video, rate) {
      if (!video || !Number.isFinite(video.duration)) return;
      chosenSpeed.set(video, { source: video.currentSrc, rate });
      video.playbackRate = rate;
    },
  };

  const pad = (number) => String(number).padStart(2, '0');
  let capturing = false;

  async function capture() {
    const video = view.current();
    const picture = video && renderer.capture(video);
    if (!picture) return showBanner({ name: 'Rien à capturer', preview: 'Lance d’abord une vidéo.' }, null, 2500);
    if (capturing) return;
    capturing = true;
    try {
      const angle = view.angleOf(video);
      let canvas = picture;
      if (angle) {
        const lying = angle % 180 !== 0;
        canvas = new OffscreenCanvas(...(lying ? [picture.height, picture.width] : [picture.width, picture.height]));
        const context = canvas.getContext('2d', { alpha: false });
        context.translate(canvas.width / 2, canvas.height / 2);
        context.rotate(angle * Math.PI / 180);
        context.drawImage(picture, -picture.width / 2, -picture.height / 2);
      }
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const copied = await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).then(() => true, () => false);
      const now = new Date();
      const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}.${pad(now.getMinutes())}.${pad(now.getSeconds())}`;
      const { author } = feed.describe(video) ?? {};
      lastCapture = { copied, size: `${canvas.width} × ${canvas.height}` };
      post({ type: 'save-picture', name: `${author ? `@${author} ` : ''}${date}`, data: await toBase64(blob) });
    } catch (error) {
      console.warn('[Rust TikTok] capture :', error);
      showBanner({ name: 'Capture impossible', preview: 'TikTok protège cette vidéo.' }, null, 4000);
    } finally {
      capturing = false;
    }
  }

  let lastCapture = {};
  function pictureSaved(ok) {
    const { copied, size } = lastCapture;
    showBanner(ok ? { name: 'Image enregistrée', preview: `${size}${copied ? ', copiée aussi' : ''}. Clique pour ouvrir le dossier.` }
      : { name: 'Image non enregistrée', preview: copied ? 'Elle est quand même copiée : colle-la où tu veux.' : 'Vérifie l’espace libre sur ton PC.' },
    ok ? () => post({ type: 'open-pictures' }) : null, 5000);
  }

  const toBase64 = (blob) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

  const view = createVideoView(() => !!settings.get('fillScreen'), (fill) => settings.set('fillScreen', fill), speed, () => capture());
  /** Au ralenti, la vidéo n'a plus que quelques images par seconde : on en calcule d'autres. */
  const isSlowed = () => (view.current()?.playbackRate ?? 1) < 1;

  const renderer = createVideoRenderer(() => ({
    view: view.get,
    loadModel,
    hint: describe,
    clean: settings.get('aiClean') ?? 'off',
    contentType: settings.get('aiContent') ?? 'auto',
    multi: !!settings.get('aiMulti'),
    relief: (settings.get('localContrast') ?? 0) / 100,
    // Derrière le menu d'accueil, la vidéo ne se voit pas.
    enabled: !!settings.get('enhance') && !home.isOpen(),
    sharpness: (settings.get('sharpness') ?? 0) * 0.0024,
    vivid: settings.get('vividColors') ? 0.3 : 0,
    ai: settings.get('aiUpscale') ?? 'off',
    frames: (settings.get('frameGen') ?? 'off') === 'off' && isSlowed() ? 'x2' : settings.get('frameGen') ?? 'off',
  }));

  async function waitFor(get, timeout = 6000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const value = get();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return null;
  }

  function toggleChat() {
    const button = find('nav-messages');
    if (button) button.click();
    else if (location.pathname !== '/messages') location.assign('/messages');
  }

  function toggleComments() {
    if (!panel.toggle()) clickCommentIcon();
  }

  async function openConversation(name) {
    if (!find('dm-new-conversation-list')) toggleChat();
    if (!name) return;
    const item = await waitFor(() =>
      [...document.querySelectorAll('[data-e2e="dm-new-conversation-item"]')].find(
        (e) => text(find('dm-new-conversation-nickname', e)) === name,
      ),
    );
    item?.click();
  }

  const panel = createCommentPanel(() => !!settings.get('hideComments'), (hidden) => settings.set('hideComments', hidden));

  // --- Nouvelle interface ----------------------------------------------------------------

  let holding = false;
  let heldSince = 0;

  /** Garde la liste des messages ouverte mais invisible, tant que le menu d'accueil la montre. */
  function holdInbox() {
    if (find('dm-new-conversation-list')) {
      if (!holding) document.documentElement.classList.add('ttr-peek');
      holding = true;
      return;
    }
    // Un clic au plus toutes les 5 secondes : la liste met du temps à arriver.
    if (busy || Date.now() - heldSince < 5000 || !find('nav-messages') || document.querySelector(OPEN_DRAWER)) return;
    heldSince = Date.now();
    holding = true;
    document.documentElement.classList.add('ttr-peek');
    find('nav-messages').click();
  }

  async function releaseInbox(keep) {
    if (!holding) return;
    holding = false;
    const since = Date.now() - heldSince;
    heldSince = 0;
    const root = document.documentElement.classList;
    if (!keep) {
      // Ouverte à l'instant, la liste peut ne pas être arrivée : elle surgirait sur la page suivante.
      if (!find('dm-new-conversation-list') && since < 4000) await waitFor(() => find('dm-new-conversation-list'), 1200);
      if (holding) return; // Le menu a été rouvert entre-temps.
      if (find('dm-new-conversation-list')) {
        find('nav-messages')?.click();
        await waitFor(() => !document.querySelector(OPEN_DRAWER), 400);
      }
    }
    if (!holding) root.remove('ttr-peek');
  }

  function inbox() {
    return [...document.querySelectorAll('[data-e2e="dm-new-conversation-item"]')].map((item) => {
      const line = find('dm-new-conversation-nickname', item)?.nextElementSibling;
      const avatar = item.querySelector('img')?.src ?? '';
      return {
        name: text(find('dm-new-conversation-nickname', item)),
        preview: text(line?.querySelector('p')) || text(line),
        time: text(line?.querySelector(':scope > span:last-child')),
        unread: parseInt(text(find('dm-new-conversation-unread', item)), 10) || 0,
        avatar: avatar.startsWith('https://') ? avatar : '',
      };
    }).filter((item) => item.name);
  }

  const home = createHome(post, {
    settings, theme, find, inbox, holdInbox, releaseInbox, preparePicture, toBase64,
    openChat: openConversation,
    toggleDrawer: () => find('dm-new-conversation-list') || toggleChat(),
  });

  const css = `${panel.css}${view.css}${home.css}
    .ttr-stack { position: fixed; top: 14px; left: 50%; transform: translateX(-50%); z-index: 2147483647;
      display: flex; flex-direction: column; gap: 8px; width: min(420px, calc(100vw - 24px)); pointer-events: none; }
    .ttr-banner { pointer-events: auto; display: flex; align-items: center; gap: 12px; width: 100%; box-sizing: border-box;
      padding: 10px 14px; border: 1px solid rgba(255,255,255,.1); border-radius: 16px; background: rgba(32,32,34,.97);
      color: #fff; text-align: left; font: 14px/1.35 "TikTokFont", "Segoe UI", sans-serif; cursor: pointer;
      box-shadow: 0 8px 28px rgba(0,0,0,.5); transition: transform .22s ease-out, opacity .22s ease-out; }
    .ttr-banner:hover { background: rgba(48,48,51,.98); }
    .ttr-banner:focus-visible { outline: 2px solid #fff; }
    .ttr-banner.ttr-off { transform: translateY(-24px); opacity: 0; }
    .ttr-banner img { width: 42px; height: 42px; border-radius: 50%; object-fit: cover; flex: none; }
    .ttr-banner div { min-width: 0; }
    .ttr-banner b, .ttr-banner span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ttr-banner span { color: rgba(255,255,255,.72); }
    html.ttr-peek :is([class*="drawer-enter"], [class*="drawer-exit"]) { visibility: hidden !important; }
    html.ttr-cover [data-e2e="user-page"] { position: relative; isolation: isolate; padding-top: 160px !important; }
    html.ttr-cover [data-e2e="user-page"]::before { content: ""; position: absolute; z-index: -1; pointer-events: none;
      /* Déborde de 80px puis se fait recouper : le flou reste ainsi plein jusqu'aux bords. */
      top: -80px; left: -80px; right: -80px; height: 370px; clip-path: inset(80px);
      background: var(--ttr-cover) center / cover; filter: blur(32px) saturate(1.35) brightness(.8); }
    html.ttr-cover [data-e2e="user-page"]::after { content: ""; position: absolute; z-index: -1; pointer-events: none;
      top: 90px; left: 0; right: 0; height: 121px; background: linear-gradient(transparent, var(--ttr-page, #000)); }
    /* TikTok anime sans arrêt le curseur invisible de la barre, ce qui recalcule la page à chaque image. */
    [data-e2e="anchoring-progress-bar"]:not(:hover, :active) [data-ttr="scrub-head"] { display: none !important; }
    html.ttr-no-progress [data-e2e="anchoring-playback-chrome"]:not(:hover, :active) [data-e2e="anchoring-progress-bar"] {
      display: none !important; }
    /* TikTok agrandit lui-même les vidéos de moins de 1080p, par-dessus notre rendu. */
    video + canvas ~ tt-vod-sr-wrap { display: none !important; }
    html.ttr-clean [data-ttr="nav-space"] { width: 0 !important; min-width: 0 !important; }
    html.ttr-clean:not(.ttr-drawer) [data-ttr="nav"] { transform: translateX(-110%) !important; }
    html.ttr-clean :is([data-e2e="anchoring-description-layer"], [data-e2e="anchoring-scroll-controls"]) {
      opacity: 0 !important; pointer-events: none !important; }
    html.ttr-immersive [data-e2e="anchoring-player-column"] #column-list-container { margin: -16px !important;
      width: calc(100% + 32px) !important; height: calc(100% + 32px) !important; max-width: none !important; max-height: none !important; border-radius: 0 !important; }
    html.ttr-immersive #main-content-video_detail [data-e2e="feed-video"] { position: absolute !important; inset: 0 !important;
      width: 100% !important; height: 100% !important; z-index: 1; }
    html.ttr-immersive #main-content-video_detail [data-e2e="feed-video"] * { border-radius: 0 !important; }
    html.ttr-immersive [data-e2e="recommend-list-item-container"] section[data-e2e="feed-video"] ~ * { opacity: 0 !important; pointer-events: none !important; }
    html.ttr-fast :is([class*="comment-sidebar-transition"], [class*="drawer-enter"], [class*="drawer-exit"], [data-ttr="nav"], [data-ttr="nav"] *,
      [data-e2e="recommend-list-item-container"]) { transition-duration: .14s !important; }
    @media (prefers-reduced-motion: reduce) { .ttr-banner { transition: none; } }
  `;
  let stack;
  let styled = false;

  function addStyles() {
    if (styled) return;
    styled = true;
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }

  function showMessage(message) {
    // Inutile d'annoncer un message de la conversation déjà sous les yeux.
    if (message.name && text(find('dm-new-chat-nickname')) === message.name) return;
    showBanner(message, () => openConversation(message.name));
  }

  function toggleEnhance() {
    const enhance = !settings.get('enhance');
    if (enhance) renderer.retry();
    settings.set('enhance', enhance);
    renderer.update();
    const size = renderer.sourceSize();
    stack?.replaceChildren();
    showBanner({
      name: enhance ? 'Rendu haute précision' : 'Rendu normal',
      preview: size ? `Vidéo reçue en ${size}` : 'Aucune vidéo en cours',
    }, null, 2000);
  }

  function showBanner({ name, preview, avatar }, onClick, duration = 6000) {
    addStyles();
    if (!stack) {
      stack = document.createElement('div');
      stack.className = 'ttr-stack';
      stack.setAttribute('role', 'status');
    }
    // En plein écran, seul le contenu de l'élément affiché est visible.
    const host = document.fullscreenElement ?? document.body;
    if (stack.parentNode !== host) host.append(stack);
    while (stack.childElementCount >= 3) stack.firstChild.remove();

    const banner = document.createElement('button');
    banner.type = 'button';
    banner.className = 'ttr-banner ttr-off';
    if (avatar) {
      const image = document.createElement('img');
      image.src = avatar;
      image.alt = '';
      image.onerror = () => image.remove();
      banner.append(image);
    }
    const body = document.createElement('div');
    const title = document.createElement('b');
    title.textContent = name || 'Rust TikTok';
    const line = document.createElement('span');
    line.textContent = preview;
    body.append(title, line);
    banner.append(body);
    stack.append(banner);
    setTimeout(() => banner.classList.remove('ttr-off'), 20);

    const close = () => {
      banner.classList.add('ttr-off');
      setTimeout(() => banner.remove(), 250);
    };
    let timer = setTimeout(close, duration);
    banner.onmouseenter = () => clearTimeout(timer);
    banner.onmouseleave = () => (timer = setTimeout(close, 2500));
    banner.onclick = () => {
      clearTimeout(timer);
      close();
      onClick?.();
    };
  }

  // Vidéos mises en pause par la réduction de la fenêtre, à relancer ensuite.
  let paused = [];

  function setMinimized(minimized) {
    if (minimized && settings.get('pauseMinimized')) {
      paused = [...document.querySelectorAll('video')].filter((v) => !v.paused);
      paused.forEach((v) => v.pause());
    } else if (!minimized) {
      paused.filter((v) => v.isConnected).forEach((v) => v.play().catch(() => {}));
      paused = [];
    }
  }

  // Appelées par la partie Rust.
  Object.defineProperty(window, '__ttr', {
    value: Object.freeze({
      showMessage,
      openConversation,
      setMinimized,
      setState(state) {
        theme.apply(state.settings);
        settings.setState(state);
        home.update();
        home.colorsChanged();
        localStorage.setItem(EARLY_KEY, JSON.stringify(Object.fromEntries(EARLY.map((key) => [key, state.settings[key]]))));
        panel.update(!!state.mini);
        renderer.update();
      },
      setBackdrop: theme.setPicture,
      setPersona: home.setPersona,
      setPersonaMedia: home.setPersonaMedia,
      cacheCleared: settings.cacheCleared,
      historyPage: past.receive,
      pictureSaved,
      modelLoaded: ({ name, data }) => models.set(name, data),
    }),
  });
  addStyles();
  post({ type: 'ready' });

  addEventListener('keydown', (e) => {
    const ctrl = e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey;
    const key = e.key.toLowerCase();
    let action;
    if (e.key === 'F11') action = () => post({ type: 'fullscreen' });
    else if (ctrl && e.key === ',') action = settings.toggle;
    else if (ctrl && key === 'y' && (settings.isPastOpen() || !settings.isOpen())) action = settings.openPast;
    else if (settings.isOpen()) {
      // Les raccourcis de TikTok ne doivent pas agir derrière le panneau.
      e.stopImmediatePropagation();
      return;
    } else if (ctrl && key === 'b') action = home.toggle;
    else if (home.isOpen()) {
      // De même derrière le menu d'accueil.
      e.stopImmediatePropagation();
      if (e.key !== 'Escape') return;
      action = home.escape;
    } else if (ctrl && key === 'h') action = () => settings.set('cleanMode', !settings.get('cleanMode'));
    else if (ctrl && key === 'j') action = toggleEnhance;
    else if (ctrl && key === 'd') action = () => post({ type: 'mini' });
    else if (ctrl && key === 'm') action = toggleChat;
    else if (ctrl && key === 'e') action = toggleComments;
    else if (ctrl && key === 'o') action = view.turn;
    else if (ctrl && key === 'l') action = view.toggleFill;
    else if (ctrl && key === 's') action = capture;
    if (!action) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) action();
  }, true);

  // --- Bandeau de profil --------------------------------------------------------------
  // TikTok n'envoie pas la bannière mobile au site : on en compose une, floutée, avec la
  // photo de profil. Tout passe par le CSS, sans toucher aux éléments gérés par la page.

  let cover = '';

  function opaqueBackground(element) {
    for (let e = element; e; e = e.parentElement) {
      const color = getComputedStyle(e).backgroundColor;
      if (color !== 'transparent' && !/, 0\)$/.test(color)) return color;
    }
    return '#000';
  }

  function updateCover() {
    const page = settings.get('profileCover') && /^\/@[^/]+\/?$/.test(location.pathname) ? find('user-page') : null;
    const own = page ? home.ownCover() : '';
    const src = own ? '' : page ? (find('user-avatar', page)?.querySelector('img')?.src ?? '') : '';
    const next = own || (src.startsWith('https://') ? src : '');
    if (next === cover) return;
    cover = next;
    addStyles();
    const root = document.documentElement;
    root.classList.toggle('ttr-cover', !!cover);
    if (cover) {
      root.style.setProperty('--ttr-cover', `url(${JSON.stringify(cover)})`);
      root.style.setProperty('--ttr-page', opaqueBackground(page));
    }
  }

  // --- Lecture -----------------------------------------------------------------------

  let nav = null;

  /** Le menu est l'ancêtre fixe de son bouton Messages. */
  function findNav() {
    const button = find('nav-messages') ?? find('nav-foryou') ?? find('nav-explore') ??
      // La page générale des lives a son propre menu ; celui d'un live est géré par home.js.
      (settings.get('interface') === 'beta' && !document.querySelector('.live-room-container') ? find('nav-discover-live') : null);
    if (!(button && nav?.isConnected && nav.contains(button))) {
      nav = button;
      while (nav && getComputedStyle(nav).position !== 'fixed') nav = nav.parentElement;
    }
    if (nav) {
      nav.dataset.ttr = 'nav';
      if (nav.parentElement) nav.parentElement.dataset.ttr = 'nav-space';
    }
    return nav;
  }

  function markScrubHeads() {
    for (const slider of document.querySelectorAll('[data-e2e="anchoring-progress-bar"] [role="slider"]')) {
      const head = slider.parentElement.previousElementSibling;
      if (head && !head.dataset.ttr) head.dataset.ttr = 'scrub-head';
    }
  }

  const fastScroll = createFastScroll(() => !!settings.get('fastMotion'));

  function updateLayout() {
    findNav();
    markScrubHeads();
    fastScroll.equip();
    const root = document.documentElement.classList;
    root.toggle('ttr-fast', !!settings.get('fastMotion'));
    const feed = !!find('anchoring-player-column');
    // Remplir l'écran en plein écran : il ne doit vraiment rester que la vidéo.
    const immersive = !!settings.get('fillScreen') && settings.isFullscreen() &&
      (feed || !!document.querySelector('#main-content-video_detail [data-e2e="feed-video"]'));
    const clean = immersive || (!!(settings.get('cleanMode') || settings.isMini()) && feed);
    root.toggle('ttr-immersive', immersive);
    root.toggle('ttr-clean', clean);
    // Le tiroir des messages est dans le menu : on montre celui-ci le temps de l'ouvrir.
    root.toggle('ttr-drawer', clean && !root.contains('ttr-peek') &&
      !!document.querySelector(OPEN_DRAWER));
    root.toggle('ttr-no-progress', !!settings.get('hideProgress'));
  }

  function updateView() {
    // Sous le bouton des commentaires, et sous le « ... » que le lecteur plein cadre met au-dessus.
    view.update(settings.isMini(), panel.isShown() ? (find('browse-close') ? 110 : 52) : 0);
  }

  view.onChange(() => {
    updateLayout();
    updateView();
    renderer.update();
  });
  // Sans attendre le prochain passage : la vidéo suivante arrive déjà bien cadrée.
  for (const type of ['loadedmetadata', 'playing', 'emptied']) document.addEventListener(type, updateView, true);
  addEventListener('resize', () => requestAnimationFrame(updateView));

  const keptSpeed = () => (settings.get('keepSpeed') ? settings.get('speed') / 100 : 0);

  /** TikTok revient à 1.0x à chaque vidéo : on remet la vitesse choisie, sauf sur les directs. */
  function applySpeed(video) {
    const manual = manualSpeed(video);
    const speed = manual || keptSpeed();
    if (!speed || !Number.isFinite(video.duration) || !(manual || video.closest('[data-e2e="feed-video"]'))) return;
    if (video.playbackRate !== speed) video.playbackRate = speed;
  }

  /** Le lecteur afficherait sinon « 1.0x » à côté d'une vidéo accélérée. */
  function updateSpeedLabel() {
    const video = view.current();
    const speed = (video && manualSpeed(video)) || keptSpeed();
    const control = speed && find('cinema-playback-control-speed');
    if (!control) return;
    const label = `${Number.isInteger(speed) ? speed.toFixed(1) : speed}x`;
    const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement.closest('[role="listbox"]')) continue;
      if (/^\d+(\.\d+)?x$/.test(node.data) && node.data !== label) node.data = label;
    }
  }

  for (const type of ['loadedmetadata', 'play', 'ratechange']) {
    document.addEventListener(type, ({ target }) => {
      if (!(target instanceof HTMLVideoElement)) return;
      // Un autre changement que le retour à 1.0x vient de l'utilisateur (appui long en 2x).
      if (type === 'ratechange' && target.playbackRate !== 1) return;
      applySpeed(target);
    }, true);
  }

  document.addEventListener('click', ({ target }) => {
    const option = target.closest?.('[data-e2e="cinema-playback-panel-speed"] [role="option"]');
    const percent = Math.round(parseFloat(text(option)) * 100);
    if (!(percent >= 25 && percent <= 400)) return;
    document.querySelectorAll('video').forEach((video) => chosenSpeed.delete(video));
    settings.set('speed', percent);
    setTimeout(() => document.querySelectorAll('video').forEach(applySpeed));
  }, true);

  setInterval(() => {
    home.update();
    updateCover();
    updateLayout();
    panel.update(settings.isMini());
    updateView();
    updateSpeedLabel();
    renderer.update();
  }, 250);

  // --- Historique --------------------------------------------------------------------

  const WATCHED_AFTER = 3;
  const watching = { id: '', seconds: 0 };

  /** Petite image de la vidéo : les adresses de TikTok, elles, expirent au bout de quelques jours. */
  async function thumbnail(video) {
    try {
      const scale = 150 / Math.min(video.videoWidth, video.videoHeight);
      const small = new OffscreenCanvas(Math.round(video.videoWidth * scale), Math.round(video.videoHeight * scale));
      small.getContext('2d', { alpha: false }).drawImage(video, 0, 0, small.width, small.height);
      return await toBase64(await small.convertToBlob({ type: 'image/jpeg', quality: 0.7 }));
    } catch {
      return '';
    }
  }

  setInterval(async () => {
    const video = settings.get('history') ? view.current() : null;
    if (!video || video.paused || document.hidden || !Number.isFinite(video.duration)) return;
    const details = feed.describe(video);
    if (!details) return;
    if (details.id !== watching.id) Object.assign(watching, { id: details.id, seconds: 0 });
    if (++watching.seconds === WATCHED_AFTER) post({ type: 'watched', ...details, thumb: await thumbnail(video) });
  }, 1000);

  // Le nom du compte, pour s'y retrouver quand il y en a plusieurs.
  addEventListener('DOMContentLoaded', () => {
    try {
      const { user } = JSON.parse(document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__').textContent)
        .__DEFAULT_SCOPE__['webapp.app-context'];
      if (user?.uniqueId) post({ type: 'profile', name: user.nickName ?? '', handle: user.uniqueId });
    } catch {}
  });

  const REMINDER_STEP = 15;
  let watched = 0;

  setInterval(() => {
    const limit = settings.get('breakReminder') * 60;
    if (!limit) {
      watched = 0;
      return;
    }
    if ([...document.querySelectorAll('video')].some((v) => !v.paused)) watched += REMINDER_STEP;
    if (watched < limit) return;
    watched = 0;
    const time = limit < 3600 ? `${limit / 60} min` : `${limit / 3600} h`;
    showBanner({ name: 'Petite pause ?', preview: `Ça fait ${time} que tu regardes.` }, null, 15000);
  }, REMINDER_STEP * 1000);

  // --- Nouveaux messages -------------------------------------------------------------
  // Le compteur du bouton Messages est tenu à jour par TikTok. Quand il augmente, on lit
  // la liste pour savoir qui écrit. Aucune conversation n'est ouverte ni marquée comme lue.

  const seen = new Map();

  function readList() {
    let latest = null;
    for (const item of document.querySelectorAll('[data-e2e="dm-new-conversation-item"]')) {
      const nickname = find('dm-new-conversation-nickname', item);
      const name = text(nickname);
      if (!name) continue;
      const unread = parseInt(text(find('dm-new-conversation-unread', item)), 10) || 0;
      const increased = unread > (seen.get(name) ?? 0);
      seen.set(name, unread);
      // La liste est triée du plus récent au plus ancien.
      if (!increased || latest) continue;
      const line = [...item.querySelectorAll('p')].find(
        (p) => !nickname.contains(p) && !p.contains(nickname) && text(p),
      );
      const avatar = item.querySelector('img')?.src ?? '';
      latest = {
        name,
        preview: text(line).slice(0, 200) || 'Nouveau message',
        avatar: avatar.startsWith('https://') ? avatar : '',
      };
    }
    return latest;
  }

  const isTyping = () => {
    const e = document.activeElement;
    return !!e && (e.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName));
  };

  /** Charge la liste sans rien montrer : tiroir masqué, copie figée du menu par-dessus. */
  async function peekList() {
    const button = find('nav-messages');
    const nav = findNav();
    // Ne jamais déranger une saisie ou un autre panneau ouvert.
    if (!nav || isTyping() || document.querySelector(OPEN_DRAWER)) return null;

    addStyles();
    const box = nav.getBoundingClientRect();
    const cover = nav.cloneNode(true);
    cover.setAttribute('aria-hidden', 'true');
    cover.inert = true;
    cover.style.cssText = `position:fixed;left:${box.left}px;top:${box.top}px;width:${box.width}px;` +
      `height:${box.height}px;z-index:2147483646;background:#000;pointer-events:none;overflow:hidden`;
    // La copie ne doit pas être prise pour le vrai menu.
    delete cover.dataset.ttr;
    cover.querySelectorAll('[data-e2e]').forEach((e) => e.removeAttribute('data-e2e'));
    document.body.append(cover);
    document.documentElement.classList.add('ttr-peek');
    try {
      button.click();
      await waitFor(() => find('dm-new-conversation-item'), 3000);
      return readList();
    } finally {
      if (find('dm-new-conversation-list')) find('nav-messages')?.click();
      await waitFor(() => !find('dm-new-conversation-list'), 1000);
      await new Promise((resolve) => setTimeout(resolve, 350));
      document.documentElement.classList.remove('ttr-peek');
      cover.remove();
    }
  }

  let total = null;
  let quietUntil = 0;
  let busy = false;

  async function checkMessages() {
    if (busy || !find('nav-messages')) return;
    // Au chargement, le compteur se remplit avec d'anciens messages.
    quietUntil ||= Date.now() + 10000;
    const count = parseInt(text(find('dm-total-unread-count')), 10) || 0;
    if (count !== total) post({ type: 'unread', count });
    const increased = total !== null && count > total && Date.now() > quietUntil;
    total = count;
    if (find('dm-new-conversation-list') && !increased) readList();
    if (!increased || !(settings.get('messageBanners') || settings.get('windowsNotifications'))) return;

    busy = true;
    try {
      await new Promise((resolve) => setTimeout(resolve, 400));
      const message = find('dm-new-conversation-list') ? readList() : await peekList();
      post({ type: 'message', ...(message ?? { name: '', preview: 'Nouveau message', avatar: '' }) });
    } finally {
      busy = false;
    }
  }
  setInterval(checkMessages, 1000);
})();
