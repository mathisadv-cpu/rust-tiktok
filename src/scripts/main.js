// Injecté dans la vue principale, après settings.js : raccourcis, bannières de message, ouverture du chat.
(() => {
  if (!/(^|\.)tiktok\.com$/.test(location.hostname)) return;

  const post = (message) => window.ipc.postMessage(JSON.stringify(message));
  const find = (name, root = document) => root.querySelector(`[data-e2e="${name}"]`);
  const settings = createSettingsPanel(post);
  const text = (element) => element?.textContent.trim() ?? '';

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
    // Le bouton de la vidéo visible, car le fil en garde plusieurs en mémoire.
    const icon = [...document.querySelectorAll('[data-e2e="comment-icon"]')].find((e) => {
      const r = e.getBoundingClientRect();
      return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight;
    });
    if (icon) (icon.closest('button, [role="button"]') ?? icon).click();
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

  const css = `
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
    html.ttr-peek [class*="DivDrawerContainer"] { visibility: hidden !important; }
    html.ttr-cover [data-e2e="user-page"] { position: relative; isolation: isolate; padding-top: 160px !important; }
    html.ttr-cover [data-e2e="user-page"]::before { content: ""; position: absolute; z-index: -1; pointer-events: none;
      /* Déborde de 80px puis se fait recouper : le flou reste ainsi plein jusqu'aux bords. */
      top: -80px; left: -80px; right: -80px; height: 370px; clip-path: inset(80px);
      background: var(--ttr-cover) center / cover; filter: blur(32px) saturate(1.35) brightness(.8); }
    html.ttr-cover [data-e2e="user-page"]::after { content: ""; position: absolute; z-index: -1; pointer-events: none;
      top: 90px; left: 0; right: 0; height: 121px; background: linear-gradient(transparent, var(--ttr-page, #000)); }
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

  function showUpdate(version) {
    const preview = settings.get('autoUpdate')
      ? 'Elle s’installera à la fermeture. Clique pour redémarrer maintenant.'
      : 'Clique pour redémarrer et l’installer.';
    showBanner({ name: `Version ${version} prête`, preview }, () => post({ type: 'install-update' }));
  }

  function showBanner({ name, preview, avatar }, onClick) {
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
    title.textContent = name || 'TikTok Rust';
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
    let timer = setTimeout(close, 6000);
    banner.onmouseenter = () => clearTimeout(timer);
    banner.onmouseleave = () => (timer = setTimeout(close, 2500));
    banner.onclick = () => {
      clearTimeout(timer);
      close();
      onClick();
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
      showUpdate,
      openConversation,
      setMinimized,
      setState: settings.setState,
      cacheCleared: settings.cacheCleared,
    }),
  });
  post({ type: 'ready' });

  addEventListener('keydown', (e) => {
    const ctrl = e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey;
    const key = e.key.toLowerCase();
    let action;
    if (e.key === 'F11') action = () => post({ type: 'fullscreen' });
    else if (ctrl && e.key === ',') action = settings.toggle;
    else if (settings.isOpen()) {
      // Les raccourcis de TikTok ne doivent pas agir derrière le panneau.
      e.stopImmediatePropagation();
      return;
    } else if (ctrl && key === 'm') action = toggleChat;
    else if (ctrl && key === 'e') action = toggleComments;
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
    const src = page ? (find('user-avatar', page)?.querySelector('img')?.src ?? '') : '';
    const next = src.startsWith('https://') ? src : '';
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
  setInterval(updateCover, 250);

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
    const nav = button?.closest('[class*="DivSideNavContainer"]');
    // Ne jamais déranger une saisie ou un autre panneau ouvert.
    if (!nav || isTyping() || document.querySelector('[class*="DivDrawerContainer"]')) return null;

    addStyles();
    const box = nav.getBoundingClientRect();
    const cover = nav.cloneNode(true);
    cover.setAttribute('aria-hidden', 'true');
    cover.inert = true;
    cover.style.cssText = `position:fixed;left:${box.left}px;top:${box.top}px;width:${box.width}px;` +
      `height:${box.height}px;z-index:2147483646;background:#000;pointer-events:none;overflow:hidden`;
    // La copie ne doit pas être prise pour le vrai menu.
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
