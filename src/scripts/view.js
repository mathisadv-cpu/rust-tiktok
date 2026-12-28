// Sens et cadrage de la vidéo : la tourner quand elle a été publiée couchée, et la faire remplir
// tout l'espace du lecteur, quitte à couper ce qui dépasse.
function createVideoView(isFilled, setFilled) {
  const css = `
    .ttr-view { position: fixed; z-index: 3001; display: flex; flex-direction: column; gap: 10px;
      opacity: 0; pointer-events: none; transition: opacity .15s; }
    .ttr-view.ttr-on, .ttr-view:focus-within { opacity: 1; pointer-events: auto; }
    .ttr-view[hidden] { display: none; }
    .ttr-view button { width: 40px; height: 40px; padding: 9px; border: 0; border-radius: 50%;
      background: rgba(84,84,84,.5); color: #fff; cursor: pointer; }
    .ttr-view button:hover { background: rgba(84,84,84,.85); }
    .ttr-view button:focus-visible { outline: 2px solid #fff; }
    .ttr-view button[aria-pressed="true"] { background: #fff; color: #111; }
    .ttr-view svg { display: block; width: 22px; height: 22px; }
    /* Certaines pages taillent le lecteur aux proportions de la vidéo : on lui donne toute la largeur. */
    html.ttr-room #main-content-video_detail [data-e2e="feed-video"] { flex: 1 1 0 !important; width: 0 !important;
      min-width: 0 !important; max-width: none !important; }
    video[data-ttr-view] { object-fit: contain !important; }
    /* L'agrandisseur de TikTok est dessiné à part et ne suivrait pas la vidéo. */
    video[data-ttr-view] ~ tt-vod-sr-wrap { display: none !important; }
  `;
  const ICONS = {
    turn: 'M12 4V1l5 4-5 4V6a6 6 0 1 0 6 6h2a8 8 0 1 1-8-8zM9 10h6v6H9z',
    fill: 'M3 3h7v2H5v5H3zM14 3h7v7h-2V5h-5zM3 14h2v5h5v2H3zM19 14h2v7h-7v-2h5z',
  };

  /** Par lecteur : l'angle choisi, tant qu'il montre la même vidéo. */
  const turned = new WeakMap();
  /** Par lecteur : la transformation de TikTok, à garder sous la nôtre, et le résultat. */
  const applied = new WeakMap();

  const angleOf = (video) => {
    const choice = turned.get(video);
    return choice?.source === video.currentSrc ? choice.angle : 0;
  };

  /** Le cadre qui coupe ce qui dépasse de la vidéo. */
  function stageOf(video) {
    for (let e = video.parentElement; e && e !== document.body; e = e.parentElement) {
      if (e.clientWidth && e.clientHeight && getComputedStyle(e).overflowX !== 'visible') return e;
    }
    return null;
  }

  function reset(video) {
    if (!applied.delete(video)) return;
    video.style.removeProperty('transform');
    delete video.dataset.ttrView;
  }

  function apply(video) {
    const angle = angleOf(video);
    if (!angle && !isFilled()) return reset(video);
    const stage = stageOf(video);
    const { offsetWidth, offsetHeight, videoWidth, videoHeight } = video;
    if (!stage || !offsetWidth || !offsetHeight || !videoWidth) return;

    let state = applied.get(video);
    if (!state) {
      // TikTok centre parfois la vidéo par une translation. En pourcentage, elle suit la taille.
      const matrix = new DOMMatrix(getComputedStyle(video).transform);
      const percent = (move, length) => `${+(move / length * 100).toFixed(2)}%`;
      state = { base: matrix.e || matrix.f ? `translate(${percent(matrix.e, offsetWidth)}, ${percent(matrix.f, offsetHeight)}) ` : '' };
      applied.set(video, state);
    }
    const lying = angle % 180 !== 0;
    const fit = Math.min(offsetWidth / videoWidth, offsetHeight / videoHeight);
    const [width, height] = lying ? [videoHeight, videoWidth] : [videoWidth, videoHeight];
    const scale = Math[isFilled() ? 'max' : 'min'](stage.clientWidth / width, stage.clientHeight / height);
    const transform = `${state.base}rotate(${angle}deg) scale(${+(scale / fit).toFixed(5)})`;
    if (state.transform !== transform || video.style.getPropertyPriority('transform') !== 'important') {
      video.style.setProperty('transform', transform, 'important');
      video.dataset.ttrView = '';
      state.transform = transform;
    }
    Object.assign(state, { angle, scale, stage });
  }

  /** De quoi dessiner la même chose dans le canvas : null si TikTok décide seul. */
  function get(video) {
    const state = applied.get(video);
    if (!state?.stage?.isConnected) return null;
    const box = state.stage.getBoundingClientRect();
    return { angle: state.angle, scale: state.scale, left: box.left, top: box.top, width: box.width, height: box.height };
  }

  let bar;
  let buttons;
  let current = null;
  let idle = 0;

  function build() {
    bar = document.createElement('div');
    bar.className = 'ttr-view';
    buttons = Object.fromEntries(Object.entries(ICONS).map(([name, shape]) => {
      const button = document.createElement('button');
      button.type = 'button';
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', shape);
      path.setAttribute('fill', 'currentColor');
      path.setAttribute('fill-rule', 'evenodd');
      svg.append(path);
      button.append(svg);
      bar.append(button);
      return [name, button];
    }));
    buttons.turn.title = 'Tourner la vidéo (Ctrl+O)';
    buttons.turn.setAttribute('aria-label', 'Tourner la vidéo');
    buttons.turn.onclick = turn;
    buttons.fill.setAttribute('aria-label', 'Remplir l’écran');
    buttons.fill.onclick = toggleFill;
  }

  function wake() {
    bar?.classList.add('ttr-on');
    clearTimeout(idle);
    idle = setTimeout(() => bar?.classList.remove('ttr-on'), 2500);
  }
  addEventListener('mousemove', wake, { passive: true });

  const visible = (box) => Math.max(0, Math.min(box.right, innerWidth) - Math.max(box.left, 0)) *
    Math.max(0, Math.min(box.bottom, innerHeight) - Math.max(box.top, 0));

  /** `offset` : hauteur déjà prise par d'autres boutons au même endroit. */
  function update(mini, offset) {
    let area = 40000; // Pas de boutons sur les petits aperçus.
    let stage = null;
    current = null;
    for (const video of document.querySelectorAll('video')) {
      const frame = stageOf(video);
      if (!frame) continue;
      const seen = visible(frame.getBoundingClientRect());
      // Les aperçus d'une grille gardent leur cadrage.
      if (frame.clientWidth < 300 || frame.clientHeight < 300 || video.closest('a, [data-e2e="explore-item"]')) {
        reset(video);
        continue;
      }
      apply(video);
      if (seen > area && video.readyState >= 1) [area, stage, current] = [seen, frame, video];
    }
    document.documentElement.classList.toggle('ttr-room', !!current && !mini && (isFilled() || angleOf(current) % 180 !== 0));
    if (!stage || mini) {
      if (bar) bar.hidden = true;
      return;
    }
    if (!bar) build();
    if (!bar.isConnected) document.body.append(bar);
    bar.hidden = false;
    const box = stage.getBoundingClientRect();
    bar.style.left = `${Math.round(Math.min(box.right, innerWidth) - 60)}px`;
    bar.style.top = `${Math.round(Math.max(box.top, 0) + 12 + offset)}px`;
    const filled = isFilled();
    buttons.fill.setAttribute('aria-pressed', filled);
    buttons.fill.title = filled ? 'Voir la vidéo entière (Ctrl+L)' : 'Remplir l’écran (Ctrl+L)';
    buttons.turn.setAttribute('aria-pressed', !!angleOf(current));
  }

  /** Un quart de tour de plus. Ne vaut que pour cette vidéo. Renvoie l'angle, ou null sans vidéo. */
  function turn() {
    if (!current?.isConnected) return null;
    const angle = (angleOf(current) + 90) % 360;
    turned.set(current, { source: current.currentSrc, angle });
    onChange();
    return angle;
  }

  function toggleFill() {
    setFilled(!isFilled());
    onChange();
  }

  let onChange = () => {};
  return { css, update, get, turn, toggleFill, onChange: (action) => { onChange = action; } };
}
