// Passage d'une vidéo à l'autre. TikTok y met plus d'une demi-seconde, et un cran de molette
// ne suffit pas toujours à changer de vidéo.
function createFastScroll(isEnabled) {
  const DURATION = 190;
  const equipped = new WeakSet();
  let moving = null;
  // Fin de liste atteinte : la suite arrive du réseau, on avancera dès qu'elle est là.
  let waiting = null;

  const items = (list) => [...list.querySelectorAll(':scope > article')];

  function stop() {
    if (!moving) return;
    cancelAnimationFrame(moving.frame);
    moving.list.style.scrollSnapType = '';
    moving.list.style.scrollBehavior = '';
    moving = null;
  }

  function animate(list, target) {
    const top = Math.max(0, Math.min(target, list.scrollHeight - list.clientHeight));
    stop();
    const from = list.scrollTop;
    if (Math.abs(top - from) < 1) return;
    // L'aimantation de la page lutterait contre l'animation.
    list.style.scrollSnapType = 'none';
    list.style.scrollBehavior = 'auto';
    const started = performance.now();
    const step = (now) => {
      const progress = Math.max(0, Math.min((now - started) / DURATION, 1));
      list.scrollTop = from + (top - from) * (1 - (1 - progress) ** 3);
      if (progress < 1) moving.frame = requestAnimationFrame(step);
      else stop();
    };
    moving = { list, top, frame: requestAnimationFrame(step) };
  }

  function move(list, direction) {
    const position = moving?.list === list ? moving.top : list.scrollTop;
    const all = items(list);
    const distance = (item) => Math.abs(item.offsetTop - position);
    const current = all.reduce((best, item, i) => (distance(item) < distance(all[best]) ? i : best), 0);
    const next = all[current + direction];
    waiting = !next && direction > 0 ? { list, count: all.length, until: performance.now() + 4000 } : null;
    if (next) animate(list, next.offsetTop);
  }

  /** Un élément sous la souris (description, commentaires) peut encore défiler lui-même. */
  function scrollsInside(target, list, direction) {
    for (let e = target; e && e !== list; e = e.parentElement) {
      if (e.scrollHeight <= e.clientHeight + 1 || !/auto|scroll/.test(getComputedStyle(e).overflowY)) continue;
      if (direction > 0 ? e.scrollTop + e.clientHeight < e.scrollHeight - 1 : e.scrollTop > 0) return true;
    }
    return false;
  }

  let lastWheel = 0;
  let lastMove = 0;
  let travelled = 0;
  let consumed = false;

  function onWheel(event) {
    const list = event.currentTarget;
    if (!isEnabled() || event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const direction = Math.sign(event.deltaY);
    if (!direction || scrollsInside(event.target, list, direction)) return;
    event.preventDefault();
    const now = performance.now();
    if (now - lastWheel > 120 || direction !== Math.sign(travelled)) {
      travelled = 0;
      consumed = false;
    }
    lastWheel = now;
    travelled += event.deltaY;
    // Une molette avance par crans de 120. Un pavé tactile envoie un flot continu, avec son
    // élan : un seul changement de vidéo par geste.
    const notch = event.wheelDeltaY % 120 === 0;
    if (now - lastMove < DURATION || (!notch && (consumed || Math.abs(travelled) < 40))) return;
    consumed = true;
    lastMove = now;
    move(list, direction);
  }

  return {
    /** À rappeler régulièrement : TikTok recrée la liste en changeant de page. */
    equip() {
      if (waiting) {
        const { list, count, until } = waiting;
        if (!list.isConnected || performance.now() > until) waiting = null;
        else if (items(list).length > count) move(list, 1);
      }
      const list = document.getElementById('column-list-container');
      if (!list || equipped.has(list)) return;
      equipped.add(list);
      const { scrollTo } = list;
      list.scrollTo = function (...args) {
        const [options] = args;
        if (isEnabled() && options?.behavior === 'smooth' && Number.isFinite(options.top)) animate(list, options.top);
        else {
          if (moving?.list === list) stop();
          scrollTo.apply(list, args);
        }
      };
      list.addEventListener('wheel', onWheel, { passive: false });
    },
  };
}
