// Menu des vidéos déjà regardées. Affiché dans le shadow DOM du panneau de paramètres ; la liste
// reste dans un fichier du PC, lu par morceaux à la demande.
function createHistoryMenu(post) {
  const css = `
    .past-button { left: 60px; }
    @media (max-width: 1100px) { .past-button { left: 16px; bottom: 100px; } }
    .past { width: min(860px, calc(100vw - 32px)); height: min(760px, calc(100vh - 32px)); }
    .past main { flex: 1; padding-top: 4px; }
    .past header { gap: 10px; }
    .past h2 { flex: none; margin-right: auto; }
    .past input[type="search"] { flex: 0 1 260px; min-width: 0; }
    .past .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); gap: 16px 12px; }
    .past .card { position: relative; min-width: 0; }
    .past .card > button:first-child { display: block; width: 100%; padding: 0; border: 0; border-radius: 10px; background: none;
      color: var(--muted); font-size: 12.5px; text-align: left; cursor: pointer; }
    .past .frame { display: block; aspect-ratio: 9 / 14; margin-bottom: 7px; border-radius: 10px; overflow: hidden; background: var(--control); }
    .past img { display: block; width: 100%; height: 100%; object-fit: cover; transition: scale .15s; }
    .past .card:hover img { scale: 1.04; }
    .past b { display: block; color: var(--text); font-size: 13.5px; font-weight: 600; }
    .past :is(b, .desc) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .past .desc { display: block; }
    .past .forget { position: absolute; top: 6px; right: 6px; width: 28px; height: 28px; padding: 6px; border: 0; border-radius: 50%;
      background: rgba(0,0,0,.65); color: #fff; cursor: pointer; opacity: 0; }
    .past .card:hover .forget, .past .forget:focus-visible { opacity: 1; }
    .past .forget svg { width: 16px; height: 16px; }
    .past .empty { padding: 60px 20px; color: var(--muted); text-align: center; }
    .past h3:first-child { margin-top: 4px; }
  `;

  let make, dialog, search, list, clear;
  let query = '';
  let count = 0;
  let more = false;
  let loading = false;
  let day = '';
  let confirming = 0;

  const dayOf = (time) => {
    const date = new Date(time);
    const start = new Date().setHours(0, 0, 0, 0);
    if (time >= start) return 'Aujourd’hui';
    if (time >= start - 86400000) return 'Hier';
    return date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase());
  };

  function ask(offset) {
    loading = true;
    post({ type: 'history', query, offset });
  }

  function restart() {
    query = search.value;
    ask(0);
  }

  function card(entry) {
    const frame = make.element('span', { className: 'frame' });
    if (entry.thumb) frame.append(make.element('img', { src: `data:image/jpeg;base64,${entry.thumb}`, alt: '', loading: 'lazy' }));
    const time = new Date(entry.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    const open = make.element('button', { type: 'button', title: entry.desc }, frame,
      make.element('b', { textContent: entry.author ? `@${entry.author}` : 'Vidéo' }),
      make.element('span', { className: 'desc', textContent: entry.desc || 'Sans description' }), time);
    open.onclick = () => location.assign(`https://www.tiktok.com/@${encodeURIComponent(entry.author || '_')}/video/${entry.id}`);
    const forget = make.element('button', { type: 'button', className: 'forget', title: 'Retirer de l’historique' }, make.icon(make.CROSS));
    forget.setAttribute('aria-label', 'Retirer de l’historique');
    const line = make.element('div', { className: 'card' }, open, forget);
    forget.onclick = () => {
      post({ type: 'forget-history', id: entry.id });
      count--;
      const grid = line.parentElement;
      line.remove();
      if (!grid.childElementCount) {
        grid.previousElementSibling.remove();
        grid.remove();
        day = '';
      }
      if (!list.childElementCount) empty();
    };
    return line;
  }

  function empty() {
    clear.disabled = !query;
    list.replaceChildren(make.element('p', { className: 'empty', textContent: query
      ? 'Aucune vidéo regardée ne correspond.' : 'Les vidéos que tu regardes au moins 3 secondes apparaîtront ici.' }));
  }

  /** Réponse de la partie Rust. */
  function receive(page) {
    // Réponse à une recherche déjà remplacée par une autre.
    if (!dialog?.open || page.query !== query || (page.offset && page.offset !== count)) return;
    loading = false;
    if (!page.offset) {
      list.replaceChildren();
      count = 0;
      day = '';
    }
    more = page.more;
    count += page.entries.length;
    for (const entry of page.entries) {
      if (dayOf(entry.at) !== day) {
        day = dayOf(entry.at);
        list.append(make.element('h3', { textContent: day }), make.element('div', { className: 'grid' }));
      }
      list.lastElementChild.append(card(entry));
    }
    clear.disabled = false;
    if (!count) empty();
    loadMore();
  }

  function loadMore() {
    const area = list.parentElement;
    if (more && !loading && area.scrollTop + area.clientHeight > area.scrollHeight - 500) ask(count);
  }

  function resetClear() {
    clearTimeout(confirming);
    confirming = 0;
    clear.textContent = 'Tout effacer';
    clear.classList.remove('primary');
  }

  /** `tools` : de quoi fabriquer des éléments comme le reste du panneau. */
  function build(tools, close) {
    make = tools;
    search = make.element('input', { type: 'search', placeholder: 'Rechercher' });
    search.setAttribute('aria-label', 'Rechercher dans l’historique');
    let typing = 0;
    search.oninput = () => {
      clearTimeout(typing);
      typing = setTimeout(restart, 200);
    };
    clear = make.element('button', { type: 'button', className: 'action', textContent: 'Tout effacer' });
    clear.onclick = () => {
      if (!confirming) {
        clear.textContent = 'Effacer pour de bon ?';
        clear.classList.add('primary');
        confirming = setTimeout(resetClear, 4000);
        return;
      }
      resetClear();
      post({ type: 'forget-history', id: null });
      search.value = '';
      restart();
    };
    list = make.element('div');
    dialog = make.element('dialog', { className: 'past' },
      make.element('header', {}, make.element('h2', { textContent: 'Historique' }), search, clear, close),
      make.element('main', { onscroll: loadMore }, list));
    dialog.setAttribute('aria-label', 'Historique des vidéos regardées');
    dialog.onmousedown = (e) => {
      if (e.target === dialog) dialog.close();
    };
    // Les vignettes ne restent pas en mémoire.
    dialog.onclose = () => {
      list.replaceChildren();
      resetClear();
    };
    return dialog;
  }

  function open() {
    if (dialog.open) return dialog.close();
    search.value = '';
    dialog.showModal();
    search.focus();
    restart();
  }

  return { css, build, open, receive };
}
