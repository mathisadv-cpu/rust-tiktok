/** Appuie sur le bouton de la vidéo visible, car le fil en garde plusieurs en mémoire. */
function clickCommentIcon() {
  const icon = [...document.querySelectorAll('[data-e2e="comment-icon"]')].find((e) => {
    const r = e.getBoundingClientRect();
    return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight;
  });
  if (icon) (icon.closest('button, [role="button"]') ?? icon.querySelector('button') ?? icon).click();
}

// Panneau des commentaires des vidéos ouvertes depuis un profil (publiées, republiées, aimées) ou
// une recherche. TikTok l'y laisse toujours affiché : on ajoute de quoi le masquer, et la vidéo
// prend alors toute la place d'elle-même.
function createCommentPanel(isHidden, setHidden) {
  // TikTok a deux lecteurs : l'un couvre toute la fenêtre, l'autre est une page avec son menu.
  const OVERLAY = '[data-e2e="browse-close"]';
  const LIST = '#column-list-container';
  const PAGE = '#main-content-video_detail';

  const PANEL = `:is(div:has(> div > ${OVERLAY}) > :not(:has(> ${OVERLAY})), ${PAGE} div:has(> div > ${LIST}) > :not(:has(> ${LIST})))`;

  const css = `
    html.ttr-wide ${PANEL} { display: none !important; }
    .ttr-panel { position: fixed; z-index: 3001; width: 40px; height: 40px; padding: 9px; border: 0; border-radius: 50%;
      background: rgba(84,84,84,.5); color: #fff; cursor: pointer; }
    .ttr-panel:hover { background: rgba(84,84,84,.85); }
    .ttr-panel:focus-visible { outline: 2px solid #fff; }
    .ttr-panel[hidden] { display: none; }
    .ttr-panel svg { display: block; width: 22px; height: 22px; }
  `;

  /** La partie vidéo du lecteur ouvert, ou null sur les fils habituels. */
  function stage() {
    const overlay = document.querySelector(OVERLAY)?.parentElement;
    return overlay ?? document.querySelector(`${PAGE} ${LIST}`)?.parentElement ?? null;
  }

  const isClosed = () => isHidden() || !document.querySelector(PANEL);

  let button;

  function build() {
    button = document.createElement('button');
    button.type = 'button';
    button.className = 'ttr-panel';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('fill', 'currentColor');
    path.setAttribute('fill-rule', 'evenodd');
    svg.append(path);
    button.append(svg);
    button.onclick = () => toggle();
  }

  function update(mini) {
    const root = document.documentElement.classList;
    const wide = isHidden() || mini;
    if (root.contains('ttr-wide') !== wide) {
      root.toggle('ttr-wide', wide);
      // Le lecteur calcule la taille de la vidéo quand la fenêtre change.
      dispatchEvent(new Event('resize'));
    }
    const area = mini ? null : stage();
    const box = area?.getBoundingClientRect();
    if (!box?.width) {
      if (button) button.hidden = true;
      return;
    }
    if (!button) build();
    if (!button.isConnected) document.body.append(button);
    const closed = isClosed();
    const label = closed ? 'Afficher les commentaires' : 'Masquer les commentaires';
    if (button.title !== `${label} (Ctrl+E)`) {
      button.title = `${label} (Ctrl+E)`;
      button.setAttribute('aria-label', label);
      // Un écran avec sa colonne de droite, pleine quand elle est affichée.
      button.querySelector('path').setAttribute('d', `M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z` +
        (closed ? 'M4 6v12h10V6zM16 6v12h4V6z' : 'M4 6v12h10V6z'));
    }
    button.hidden = false;
    // Sous le bouton « ... » du lecteur plein cadre, dans le coin libre de l'autre.
    button.style.left = `${Math.round(Math.min(box.right, innerWidth) - 60)}px`;
    button.style.top = document.querySelector(OVERLAY) ? '72px' : '20px';
  }

  /** Renvoie false quand la page n'a pas de panneau fixe. */
  function toggle() {
    if (!stage()) return false;
    const show = isClosed();
    setHidden(!show);
    update(false);
    // Dans une petite fenêtre, TikTok ne crée le panneau que si on le demande.
    if (show) setTimeout(() => !isHidden() && !document.querySelector(PANEL) && clickCommentIcon(), 300);
    return true;
  }

  // Panneau masqué, le bouton des commentaires de la vidéo n'aurait aucun effet visible.
  document.addEventListener('click', ({ target }) => {
    if (!isHidden() || !target.closest?.(PAGE)) return;
    const icon = '[data-e2e="comment-icon"]';
    if (target.closest(icon) || target.closest('button, [role="button"]')?.querySelector(icon)) toggle();
  }, true);

  return { css, update, toggle, isShown: () => !!button && !button.hidden };
}
