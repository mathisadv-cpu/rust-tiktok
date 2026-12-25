// Adapte le site complet de TikTok à un écran de téléphone. Sa version mobile renvoie vers
// l'app officielle dès qu'on ouvre les commentaires ou les messages : on part donc de l'autre.
(() => {
  if (window.ttrPhone) return;
  const root = document.documentElement;
  if (!root) return;
  window.ttrPhone = true;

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

    /* Fenêtres prévues pour un grand écran, comme la connexion. */
    [role="dialog"], [data-e2e="login-modal"] { max-width: 100vw !important; }
  `;

  function update() {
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
