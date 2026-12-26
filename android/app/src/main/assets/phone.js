// Adapte le site complet de TikTok à un écran de téléphone. Sa version mobile renvoie vers
// l'app officielle dès qu'on ouvre les commentaires ou les messages : on part donc de l'autre.
(() => {
  if (window.ttrPhone) return;
  const root = document.documentElement;
  if (!root) return;
  window.ttrPhone = true;

  // Lecteurs des vidéos ouvertes depuis un profil. TikTok y laisse les commentaires à droite, hors
  // de l'écran d'un téléphone : ils deviennent un panneau, ouvert et fermé par notre bouton.
  const OVERLAY = '[data-e2e="browse-close"]';
  const PAGE = '#main-content-video_detail';
  const LIST = '#column-list-container';
  const PANEL = `:is(div:has(> div > ${OVERLAY}) > :not(:has(> ${OVERLAY})), ${PAGE} div:has(> div > ${LIST}) > :not(:has(> ${LIST})))`;

  const style = document.createElement('style');
  style.textContent = `
    /* Le menu de TikTok est remplacé par la barre de l'app. */
    [data-ttr="nav-space"] { display: none !important; }
    html, body { overscroll-behavior: none; -webkit-tap-highlight-color: transparent; }
    body { padding-right: 0 !important; }
    main { min-width: 0 !important; width: 100% !important; margin: 0 !important; }

    /* Vidéo sur tout l'écran. */
    [data-e2e="anchoring-player-column"] { padding: 0 !important; width: 100% !important; }
    #column-list-container, [data-e2e="recommend-list-item-container"], [data-e2e="recommend-list-item-container"] :is(section, video, canvas) { border-radius: 0 !important; }
    [data-e2e="anchoring-scroll-controls"] { display: none !important; }

    /* Commentaires : un panneau qui monte du bas. */
    aside:has([data-e2e="comment-sidebar"]) { position: fixed !important; inset: auto 0 0 0 !important; width: 100% !important; max-width: none !important;
      height: 72% !important; z-index: 900; }
    aside:has([data-e2e="comment-sidebar"]) > div { width: 100% !important; max-width: none !important; height: 100% !important; }
    [data-e2e="comment-sidebar"] { width: 100% !important; max-width: none !important; min-width: 0 !important; height: 100% !important; margin: 0 !important;
      border-radius: 16px 16px 0 0 !important; box-shadow: 0 -8px 32px #000a; }

    ${PAGE}, ${PAGE} ${LIST}, ${PAGE} div:has(> div > ${LIST}), ${PAGE} div:has(> ${LIST}) { min-width: 0 !important; padding: 0 !important; margin: 0 !important; }
    ${PAGE} [data-e2e="recommend-list-item-container"] { width: 100% !important; padding: 0 !important; }
    ${PAGE} [data-e2e="feed-video"] { min-width: 0 !important; }
    ${PANEL} { display: none !important; }
    html.ttr-sheet ${PANEL} { display: flex !important; position: fixed !important; inset: auto 0 0 0 !important; width: 100% !important;
      min-width: 0 !important; max-width: none !important; height: 72% !important; margin: 0 !important; z-index: 900; overflow: hidden auto;
      background: #121212; border-radius: 16px 16px 0 0; box-shadow: 0 -8px 32px #000a; }
    html.ttr-sheet ${PANEL} > * { width: 100% !important; min-width: 0 !important; max-width: none !important; }
    html.ttr-sheet ${PANEL} > :first-child { flex: 1 !important; }
    /* Le bouton des réglages de l'app est déjà dans ce coin. */
    ${OVERLAY} { top: 72px !important; left: 12px !important; }
    .ttr-panel { position: fixed; top: 72px; right: 12px; z-index: 3001; width: 44px; height: 44px; padding: 11px; border: 0;
      border-radius: 50%; background: rgba(84,84,84,.6); color: #fff; }
    .ttr-panel[hidden] { display: none; }
    .ttr-panel svg { display: block; width: 22px; height: 22px; }

    /* Fenêtres prévues pour un grand écran, comme la connexion. */
    [role="dialog"], [data-e2e="login-modal"] { max-width: 100vw !important; }
  `;

  const ICONS = {
    open: 'M12 3c5 0 9 3.4 9 7.7 0 2.6-1.5 4.9-3.8 6.3-1 .9-2.7 2.5-4.7 4v-2.6H12c-5 0-9-3.4-9-7.7S7 3 12 3z',
    close: 'M18.3 5.7 12 12l6.3 6.3-1.4 1.4L10.6 13.4l-6.3 6.3-1.4-1.4L9.2 12 2.9 5.7l1.4-1.4 6.3 6.3 6.3-6.3z',
  };
  let button;

  function showSheet(open) {
    root.classList.toggle('ttr-sheet', open);
    // Sur un petit écran, TikTok ne crée le panneau que quand on le demande.
    if (open) setTimeout(() => {
      if (!root.classList.contains('ttr-sheet') || document.querySelector(PANEL)) return;
      const icon = [...document.querySelectorAll(`${PAGE} [data-e2e="comment-icon"]`)].find((e) => {
        const box = e.getBoundingClientRect();
        return box.height > 0 && box.top >= 0 && box.bottom <= innerHeight;
      });
      (icon?.querySelector('button') ?? icon?.closest('button') ?? icon)?.click();
    }, 300);
    if (!button) return;
    button.setAttribute('aria-label', open ? 'Fermer les commentaires' : 'Afficher les commentaires');
    button.querySelector('path').setAttribute('d', ICONS[open ? 'close' : 'open']);
  }

  function updateSheet() {
    const viewer = !!document.querySelector(`${OVERLAY}, ${PAGE} ${LIST}`);
    if (!viewer && root.classList.contains('ttr-sheet')) showSheet(false);
    if (viewer && !button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'ttr-panel';
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('fill', 'currentColor');
      svg.append(path);
      button.append(svg);
      button.onclick = () => showSheet(!root.classList.contains('ttr-sheet'));
      showSheet(false);
    }
    if (!button) return;
    if (viewer && !button.isConnected) document.body.append(button);
    if (button.hidden === viewer) button.hidden = !viewer;
  }

  // Le panneau déjà créé, TikTok le supprimerait au second appui sur l'icône : on le remontre.
  document.addEventListener('click', (event) => {
    const { target } = event;
    const icon = '[data-e2e="comment-icon"]';
    if (!target.closest?.(PAGE)) return;
    if (!target.closest(icon) && !target.closest('button, [role="button"]')?.querySelector(icon)) return;
    if (document.querySelector(PANEL)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    showSheet(true);
  }, true);

  function update() {
    updateSheet();
    if (!style.isConnected) root.append(style);
    // Le menu est l'ancêtre fixe de ses boutons.
    const link = document.querySelector('[data-e2e="nav-foryou"]');
    if (link && !link.closest('[data-ttr="nav-space"]')) {
      let nav = link;
      while (nav && getComputedStyle(nav).position !== 'fixed') nav = nav.parentElement;
      if (nav?.parentElement) nav.parentElement.dataset.ttr = 'nav-space';
    }
    // Les messages tiennent sur deux colonnes : page plus large, réduite pour entrer dans l'écran.
    const meta = document.querySelector('meta[name="viewport"]');
    const wide = location.pathname.startsWith('/messages') && innerWidth < innerHeight;
    const wanted = wide || (meta?.dataset.ttr && location.pathname.startsWith('/messages'))
      ? 'width=700' : 'width=device-width, initial-scale=1';
    if (meta && meta.content !== wanted) {
      meta.content = wanted;
      if (wide) meta.dataset.ttr = 'wide';
      else delete meta.dataset.ttr;
    }
  }

  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      update();
    }, 60);
  }).observe(root, { childList: true, subtree: true });
  update();

  /** Bouton retour : ferme d'abord ce qui est ouvert par-dessus la page. */
  window.ttrBack = () => {
    if (root.classList.contains('ttr-sheet')) {
      showSheet(false);
      return true;
    }
    const login = document.querySelector('[data-e2e="login-modal"]');
    const close = login
      ? login.querySelector('[data-e2e="modal-close-inner-button"], [class*="DivSkip"], [class*="CloseButton"]')
      : document.querySelector('aside:has([data-e2e="comment-sidebar"]) button[aria-label="exit"]');
    close?.click();
    return !!close;
  };

  window.ttrGo = (name, path) => {
    const link = document.querySelector(`[data-e2e="nav-${name}"]`);
    if (link) link.click();
    else location.href = path;
  };
})();
