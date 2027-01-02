// Nouvelle interface (bêta) : un menu d'accueil par-dessus TikTok, et une barre flottante pendant
// les vidéos. Elle vit dans un shadow DOM et n'agit sur TikTok que par ses propres liens.

/** Demande à TikTok les listes que son site affiche déjà. Lecture seule. */
function createTikTokData() {
  const KEPT = /^(aid|app_language|app_name|browser_.*|channel|cookie_enabled|device_.*|language|odinId|os|priority_region|region|screen_.*|tz_name|webcast_language|WebIdLastTime|data_collection_enabled|user_is_login)$/;
  let common = null;
  let ready;
  const started = new Promise((resolve) => (ready = resolve));

  // Ces paramètres décrivent le navigateur : on reprend ceux de la première demande de la page,
  // qui prouve aussi que TikTok est prêt à signer les suivantes.
  const observer = new PerformanceObserver((list) => {
    for (const { name } of list.getEntries()) {
      // Les lives sont une autre application de TikTok, avec ses propres demandes.
      const ours = /\/live\/?$/.test(location.pathname)
        ? name.startsWith('https://webcast.tiktok.com/webcast/feed/')
        : name.startsWith('https://www.tiktok.com/api/') && name.includes('odinId=');
      if (!ours) continue;
      common = Object.fromEntries([...new URL(name).searchParams].filter(([key]) => KEPT.test(key)));
      observer.disconnect();
      ready();
      return;
    }
  });
  observer.observe({ type: 'resource', buffered: true });

  async function call(path, parameters, host = 'https://www.tiktok.com') {
    await started;
    const response = await fetch(`${host}${path}?${new URLSearchParams({ ...common, ...parameters })}`, { credentials: 'include' });
    const data = JSON.parse(await response.text());
    const status = data.statusCode ?? data.status_code ?? 0;
    // Le profil répond quand même sous ce code, mais jamais sans contenu.
    if (status && !data.userInfo) throw new Error(`${path} : ${status}`);
    return data;
  }

  const https = (url) => (typeof url === 'string' && url.startsWith('https://') ? url : '');
  const person = ({ user, stats }) => ({
    id: user.uniqueId, name: user.nickname || user.uniqueId, avatar: https(user.avatarThumb || user.avatarMedium),
    live: !!user.roomId && user.roomId !== '0', followers: stats?.followerCount ?? 0,
  });
  const posts = (data) => (data.itemList ?? []).filter((item) => item.author?.uniqueId).map((item) => ({
    id: item.id, author: item.author.uniqueId, name: item.author.nickname ?? '', desc: item.desc ?? '', photo: !!item.imagePost,
    cover: https(item.video?.cover) || https(item.imagePost?.cover?.imageURL?.urlList?.[0]), likes: Number(item.stats?.diggCount ?? 0),
  }));

  const webcast = (path, parameters) => call(`/webcast/${path}`, parameters, 'https://webcast.tiktok.com');
  const roomsOf = ({ data }) => (data ?? []).map((entry) => entry.data).filter((room) => room?.owner?.display_id).map((room) => ({
    id: room.owner.display_id, name: room.owner.nickname || room.owner.display_id, title: room.title ?? '', viewers: room.user_count ?? 0,
    avatar: https(room.owner.avatar_thumb?.url_list?.[0]), cover: https(room.cover?.url_list?.[0]) || https(room.owner.avatar_large?.url_list?.[0]),
  }));

  return {
    user() {
      // Les pages des lives n'écrivent pas toutes le compte : on garde alors celui du fil.
      const KEY = 'ttr-user';
      try {
        const { user } = JSON.parse(document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__').textContent)
          .__DEFAULT_SCOPE__['webapp.app-context'];
        const found = user?.uniqueId ? { id: user.uniqueId, name: user.nickName || user.uniqueId, secUid: user.secUid, avatar: https(user.avatarUri?.[0]) } : null;
        if (found) sessionStorage.setItem(KEY, JSON.stringify(found));
        else sessionStorage.removeItem(KEY);
        return found;
      } catch {
        return JSON.parse(sessionStorage.getItem(KEY));
      }
    },
    async stats({ id, secUid }) {
      const { stats } = (await call('/api/user/detail/', { uniqueId: id, secUid })).userInfo;
      return { followers: stats.followerCount, following: stats.followingCount, likes: stats.heartCount ?? stats.heart };
    },
    async lives() {
      return roomsOf(await webcast('feed/', { channel_id: 42, content_type: 1, hidden_banner: true, max_time: 0, req_from: 'pc_web_side_follow_default' }));
    },
    /**
     * Les lives les plus regardés. TikTok ne publie pas de classement : on réunit ceux de toutes
     * ses rubriques, plus de 200, et on garde les premiers.
     */
    async topLives(count) {
      const found = new Map();
      const keep = (answer) => roomsOf(answer).forEach((room) => found.set(room.id, room));
      const theme = (tag) => async () => {
        // Rubriques très fournies : une deuxième page ramène d'autres lives.
        const query = { channel_id: 1222001, related_live_tag: tag, req_from: 'webapp_taxonomy_drawer_enter_feed' };
        const first = await webcast('feed/', { ...query, max_time: 0 });
        keep(first);
        if (first.extra?.has_more) keep(await webcast('feed/', { ...query, max_time: first.extra.max_time }));
      };
      const game = (tag) => async () => keep(await webcast('feed/', { channel_id: 1111006, related_live_tag: tag, max_time: 0, req_from: 'pc_web_game_sub_feed_refresh' }));
      const jobs = [
        async () => keep(await webcast('feed/', { channel_id: 86, content_type: 0, max_time: 0, req_from: 'pc_web_suggested_host' })),
        async () => keep(await webcast('feed/', { channel_id: 87, related_live_tag: '', max_time: 0, req_from: 'live_mt_pc_web_rec_tab_refresh' })),
        ...['chatting', 'outdoor', 'mix_talent', 'dance', 'music', 'fashion', 'lifestyle'].map(theme),
        async () => {
          const { data } = await webcast('feed/drawer_tabs/', { scene: 0 });
          const games = (data ?? []).flatMap((group) => group.sub_tabs ?? []).filter((tab) => tab.rank_type);
          jobs.push(...games.sort((a, b) => b.viewer_count - a.viewer_count).slice(0, 10).map((tab) => game(tab.tab_type)));
        },
      ].reverse();
      // Quelques demandes à la fois. Une rubrique en panne ne doit pas faire perdre les autres.
      await Promise.all(Array.from({ length: 5 }, async () => {
        while (jobs.length) await jobs.pop()().catch(() => {});
      }));
      if (!found.size) throw new Error('aucun live reçu');
      return [...found.values()].sort((a, b) => b.viewers - a.viewers).slice(0, count);
    },
    async stories() {
      return ((await call('/api/story/user_list/', { count: 20, cursor: 0, storyFeedScene: 3, isNonPersonalized: false })).storyUsers ?? []).map(person);
    },
    /** Les abonnés qu'on suit aussi. La liste arrive par morceaux, donnés au fur et à mesure. */
    async friends(onPart) {
      const found = new Map();
      let cursor = 0;
      for (let page = 0; page < 8; page++) {
        const data = await call('/api/user/list/', { scene: 67, count: 30, minCursor: cursor, maxCursor: 0 });
        for (const entry of data.userList ?? []) if (entry.user?.relation === 2) found.set(entry.user.uniqueId, person(entry));
        onPart([...found.values()]);
        if (!data.hasMore || !data.minCursor || data.minCursor === cursor) break;
        cursor = data.minCursor;
      }
      return [...found.values()];
    },
    friendPosts: async () => posts(await call('/api/friends/item_list/', { count: 9, coverFormat: 2, level: 1, pullType: 1, unviewedCursor: 0, viewedCursor: 0 })),
    picks: async () => posts(await call('/api/recommend/item_list/', { count: 12, coverFormat: 2, from_page: 'fyp' })),
    /** Une des listes du compte connecté ; `cursor` vient de la réponse précédente. */
    async mine({ secUid }, kind, cursor = 0) {
      const path = { videos: 'post', reposts: 'repost', saved: 'user/collect', likes: 'favorite' }[kind];
      const answer = await call(`/api/${path}/item_list/`, { secUid, count: 30, cursor, coverFormat: 2 });
      return { items: posts(answer), cursor: answer.cursor, more: !!answer.hasMore };
    },
    activity: async () => ((await call('/api/inbox/notice_count/', {})).notice_count ?? []).reduce((sum, { count }) => sum + (count > 0 ? count : 0), 0),
  };
}

const HOME_ICONS = {
  home: 'M12 3 2.5 11h2.7v9h5.3v-6h3v6h5.3v-9h2.7z',
  play: 'M7 4.3v15.4a1 1 0 0 0 1.5.9l13-7.7a1 1 0 0 0 0-1.8l-13-7.7a1 1 0 0 0-1.5.9z',
  friends: 'M9 11.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm7.5 0a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM9 13.5c-4 0-7 2-7 4.8V20h14v-1.7c0-2.8-3-4.8-7-4.8zm7.5 0c-.5 0-1 0-1.4.1 1.8 1.1 2.9 2.7 2.9 4.7V20h4v-1.7c0-2.7-2.3-4.8-5.5-4.8z',
  follow: 'M10 11.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-4.4 0-7.5 2-7.5 5V20h11.6a5.6 5.6 0 0 1 .7-5.6c-1.3-.6-3-.9-4.8-.9zm11.3 1.3-4 4-1.9-1.9-1.3 1.3 3.2 3.2 5.3-5.3z',
  explore: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.6 5.4-2.7 6.5-6.5 2.7 2.7-6.5zM12 10.8a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4z',
  live: 'M12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6zM7.4 7.4 6 6a8.5 8.5 0 0 0 0 12l1.4-1.4a6.5 6.5 0 0 1 0-9.2zm9.2 0a6.5 6.5 0 0 1 0 9.2L18 18a8.5 8.5 0 0 0 0-12zM4.6 4.6 3.2 3.2a12.4 12.4 0 0 0 0 17.6l1.4-1.4a10.4 10.4 0 0 1 0-14.8zm14.8 0a10.4 10.4 0 0 1 0 14.8l1.4 1.4a12.4 12.4 0 0 0 0-17.6z',
  messages: 'M4 3.5h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-7.5L7 22.5v-4H4a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2zm3.5 6.2a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zm4.5 0a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zm4.5 0a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z',
  bell: 'M12 2a7 7 0 0 0-7 7v4.5L3 17v1h18v-1l-2-3.5V9a7 7 0 0 0-7-7zm-3 17.5a3 3 0 0 0 6 0z',
  person: 'M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10zm0 2c-5 0-9 2.5-9 6v2h18v-2c0-3.5-4-6-9-6z',
  history: 'M13 3a9 9 0 0 0-9 9H1l4 4 4-4H6a7 7 0 1 1 2 4.9l-1.4 1.4A9 9 0 1 0 13 3zM12 7.5v5l4.2 2.5.8-1.3-3.5-2.1V7.5z',
  settings: 'M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6a.5.5 0 0 0 .1-.7l-2-3.4a.5.5 0 0 0-.6-.2l-2.5 1a7.3 7.3 0 0 0-1.7-1l-.4-2.7a.5.5 0 0 0-.5-.4h-4a.5.5 0 0 0-.5.4L9 5.1a7.3 7.3 0 0 0-1.7 1l-2.5-1a.5.5 0 0 0-.6.2l-2 3.4a.5.5 0 0 0 .1.7L4.5 11a7.6 7.6 0 0 0 0 2l-2.1 1.6a.5.5 0 0 0-.1.7l2 3.4c.1.2.4.3.6.2l2.5-1a7.3 7.3 0 0 0 1.7 1l.4 2.7c0 .2.2.4.5.4h4c.3 0 .5-.2.5-.4l.4-2.7a7.3 7.3 0 0 0 1.7-1l2.5 1c.2.1.5 0 .6-.2l2-3.4a.5.5 0 0 0-.1-.7zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z',
  search: 'M10.5 3a7.5 7.5 0 1 0 4.6 13.4l4.7 4.7 1.4-1.4-4.7-4.7A7.5 7.5 0 0 0 10.5 3zm0 2a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11z',
  plus: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 5v4h4v2h-4v4h-2v-4H7v-2h4V7z',
  gift: 'M20 7h-2.2A3.2 3.2 0 0 0 12 4.3 3.2 3.2 0 0 0 6.2 7H4a2 2 0 0 0-2 2v3h9V9h2v3h9V9a2 2 0 0 0-2-2zM9 7a1.2 1.2 0 1 1 1.2-1.2V7zm6 0h-1.2V5.8A1.2 1.2 0 1 1 15 7zM3 14v5a2 2 0 0 0 2 2h6v-7zm10 0v7h6a2 2 0 0 0 2-2v-5z',
  swap: 'M7 4 2.5 8.5 7 13v-3.5h9v-2H7zm10 7v3.5H8v2h9V20l4.5-4.5z',
};

/**
 * `tools` vient de main.js : `post`, `settings`, `theme`, `find`, `inbox` (liste des messages),
 * `openChat(nom)`, `toggleDrawer`, `preparePicture` et `toBase64`.
 */
function createHome(post, tools) {
  const { settings, theme, find } = tools;
  const data = createTikTokData();
  const OPEN_KEY = 'ttr-home-closed';
  const AFTER_KEY = 'ttr-after';
  const LIVE_KEY = 'ttr-live';
  const SLOTS = { avatar: null, banner: null, background: null };
  const MAX_FILE = 15 * 1024 * 1024;

  let edge, rooms, livebar, backLabel;
  let host, home, sky, stage, center, tabs, mark, dock, left, right, bells = [], messageBadges = [], gears = [];
  let user = null;
  let open = false;
  let section = 'home';
  let persona = { name: '', bio: '', color1: '', color2: '', frame: 'ring', dim: 45, blur: 0 };
  let asked = false;
  let held = [];
  let refreshTimer = 0;
  const cache = {};

  const isBeta = () => settings.get('interface') === 'beta' && window === top;
  const name = () => persona.name || user?.name || 'toi';

  // --- Petits outils -------------------------------------------------------------------

  function h(tag, properties = {}, ...children) {
    const { style, dataset, aria, ...rest } = properties;
    const e = Object.assign(document.createElement(tag), rest);
    for (const [key, value] of Object.entries(style ?? {})) e.style.setProperty(key, value);
    Object.assign(e.dataset, dataset);
    for (const [key, value] of Object.entries(aria ?? {})) e.setAttribute(`aria-${key}`, value);
    e.append(...children.filter((child) => child !== null && child !== undefined));
    return e;
  }

  function icon(key) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', HOME_ICONS[key]);
    svg.append(path);
    return svg;
  }

  const button = (properties, ...children) => h('button', { type: 'button', ...properties }, ...children);
  const split = (text) => h('span', { className: 'split', textContent: text, dataset: { text } });
  const short = (n) => new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

  function picture(src) {
    const image = h('img', { alt: '', loading: 'lazy', decoding: 'async', draggable: false });
    image.onerror = () => image.remove();
    if (src) image.src = src;
    return image;
  }
  const face = (src, kind = '') => h('span', { className: `face ${kind}` }, src ? picture(src) : null);

  /** Entrée en cascade. */
  const rise = (elements, from = 0) => elements.map((e, i) => {
    e.classList.add('rise');
    e.style.setProperty('--i', Math.min(from + i, 16));
    return e;
  });

  function countUp(element, value) {
    const started = performance.now();
    const step = (now) => {
      const progress = Math.min(1, (now - started) / 900);
      element.textContent = short(Math.round(value * (1 - (1 - progress) ** 4)));
      if (progress < 1 && element.isConnected) requestAnimationFrame(step);
    };
    if (settings.get('homeEffects')) requestAnimationFrame(step);
    else element.textContent = short(value);
  }

  // --- Passage entre le menu et TikTok ----------------------------------------------------

  function burst(event) {
    if (!settings.get('homeEffects') || !event?.clientX) return;
    for (let i = 0; i < 2; i++) {
      const ring = h('i', { className: 'ring', style: { left: `${event.clientX}px`, top: `${event.clientY}px` } });
      // Retiré par minuterie : sans animation, `animationend` n'arriverait pas.
      setTimeout(() => ring.remove(), 900);
      home.after(ring);
    }
  }

  /**
   * Les lives et l'espace créateur sont d'autres applications de TikTok : elles ne connaissent pas
   * les pages du fil, et y passer sans recharger laisserait un affichage cassé.
   */
  const elsewhere = () => /^\/(live|tiktokstudio)(\/|$)/.test(location.pathname) || onLive() || !!document.getElementById('tiktok-live-main-container-id');

  /** Change de page sans la recharger, comme un clic sur un lien de TikTok. */
  function visit(path) {
    // Sans compte, TikTok répond à ce raccourci par une vérification : on charge la page normalement.
    if (!user || elsewhere() || !find('nav-foryou')) return location.assign(path);
    history.pushState({ key: 'ttr', idx: (history.state?.idx ?? 0) + 1 }, '', path);
    dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  }

  function openPost({ author, id, photo }) {
    const path = `/@${encodeURIComponent(author)}/${photo ? 'photo' : 'video'}/${id}`;
    visit(path);
    // Si TikTok n'a pas suivi, on charge la page normalement.
    setTimeout(() => {
      if (location.pathname === decodeURI(path) && !document.querySelector(`#main-content-video_detail, [data-e2e="browse-video"], [id$="-${id}"]`)) location.assign(path);
    }, 3000);
  }

  /** TikTok laisse parfois une page vide après un changement : on la charge alors normalement. */
  let settling = 0;
  function settle(path) {
    clearTimeout(settling);
    const same = () => (location.pathname === '/' ? '/foryou' : location.pathname) === path;
    const isShown = (e) => e.offsetWidth > 40 && e.offsetHeight > 15;
    settling = setTimeout(() => {
      if (document.hidden || open || !same() || [...document.querySelectorAll('[role="dialog"], [class*="captcha"]')].some(isShown)) return;
      const filled = [...document.querySelectorAll('video, :is(main, [id^="main-content"]) :is(img, p, h1, h2, h3)')].some(isShown);
      if (!filled) location.assign(path);
    }, 7000);
  }

  function clickNav(key, path) {
    if (path) settle(path);
    // Sur les pages des lives, ces liens n'existent pas ou ne mènent pas au fil.
    if (path && elsewhere()) return location.assign(path);
    const target = find(`nav-${key}`);
    if (target) (target.closest('a, button') ?? target).click();
    else if (path) visit(path);
    else later(key);
  }

  /** Ouvre un panneau du menu de TikTok depuis une page qui ne l'a pas : on passe par le fil. */
  function later(key) {
    sessionStorage.setItem(AFTER_KEY, JSON.stringify({ key, until: Date.now() + 15000 }));
    location.assign('/foryou');
  }

  let triedAt = 0;
  function finishLater() {
    const { key, until } = JSON.parse(sessionStorage.getItem(AFTER_KEY)) ?? {};
    if (!key || elsewhere()) return;
    if (Date.now() > until || document.querySelector('[class*="drawer-enter"]')) sessionStorage.removeItem(AFTER_KEY);
    // Un clic arrivé trop tôt se perd : on recommence tant que le panneau ne s'ouvre pas.
    else if (find(`nav-${key}`) && Date.now() - triedAt > 1500) {
      triedAt = Date.now();
      PLACES[key]?.();
    }
  }

  const PLACES = {
    foryou: () => clickNav('foryou', '/foryou'),
    following: () => clickNav('following', '/following'),
    friends: () => clickNav('friends', '/friends'),
    explore: () => clickNav('explore', '/explore'),
    upload: () => clickNav('upload', '/tiktokstudio/upload'),
    activity: () => clickNav('activity'),
    messages: () => (find('nav-messages') ? tools.toggleDrawer(true) : later('messages')),
    profile: () => (user ? visit(`/@${user.id}`) : login()),
  };

  function login() {
    const target = find('nav-login-button') ?? find('top-login-button');
    if (target) target.click();
    else location.assign('/login');
  }

  let going = false;
  async function go(action, event) {
    // Un double clic ouvrirait deux pages à la fois.
    if (going) return;
    going = true;
    setTimeout(() => (going = false), 700);
    // Déjà derrière le menu : recliquer sur son lien viderait la page pour tout recharger.
    if (open && action === PLACES[currentPlace()] && !sessionStorage.getItem(LIVE_KEY)) return resume(event);
    burst(event);
    await hide(action === PLACES.messages);
    // Même sans menu ouvert : la page demandée ne doit pas être recouverte en arrivant.
    sessionStorage.setItem(OPEN_KEY, '1');
    action();
    mirror();
  }

  async function show(next = section) {
    if (!isBeta() || settings.isMini()) return;
    if (elsewhere()) {
      // Le menu s'ouvre sur le fil, et garde de quoi revenir au live.
      if (onLive()) sessionStorage.setItem(LIVE_KEY, location.pathname);
      sessionStorage.removeItem(OPEN_KEY);
      location.assign('/foryou');
      return;
    }
    build();
    sessionStorage.removeItem(OPEN_KEY);
    if (!open) {
      open = true;
      held = [...document.querySelectorAll('video')].filter((video) => !video.paused);
      held.forEach((video) => video.pause());
      home.hidden = false;
      home.classList.add('coming');
      home.getBoundingClientRect();
      home.classList.remove('coming', 'away');
      renderSky();
      backLabel.textContent = sessionStorage.getItem(LIVE_KEY) ? 'Reprendre le live' : 'Reprendre la vidéo';
      // La page n'est masquée qu'une fois recouverte : elle ne coûte alors plus rien à dessiner.
      setTimeout(() => open && document.documentElement.classList.add('ttr-home'), 420);
      clearInterval(refreshTimer);
      refreshTimer = setInterval(() => !document.hidden && refresh(), 60000);
    }
    render(next);
    refresh();
    mirror();
  }

  async function hide(keepDrawer = false) {
    if (!open) return;
    open = false;
    sessionStorage.setItem(OPEN_KEY, '1');
    sessionStorage.removeItem(LIVE_KEY);
    clearInterval(refreshTimer);
    document.documentElement.classList.remove('ttr-home');
    home.classList.add('away');
    const closing = home;
    setTimeout(() => {
      if (open || closing !== home) return;
      home.hidden = true;
      // Un GIF caché continuerait d'occuper la mémoire et le processeur.
      sky.replaceChildren();
      center.replaceChildren();
    }, 520);
    mirror();
    await tools.releaseInbox(keepDrawer);
  }

  /** Retour à la vidéo qui jouait avant d'ouvrir le menu. */
  async function resume(event) {
    burst(event);
    const live = sessionStorage.getItem(LIVE_KEY);
    await hide();
    sessionStorage.removeItem(LIVE_KEY);
    if (live) return location.assign(live);
    const videos = held.filter((video) => video.isConnected);
    held = [];
    const middle = [...document.querySelectorAll('video')].find((video) => {
      const box = video.getBoundingClientRect();
      return box.height > 100 && box.top < innerHeight / 2 && box.bottom > innerHeight / 2;
    });
    for (const video of videos.length ? videos : [middle]) video?.play().catch(() => {});
  }

  // --- Lives ---------------------------------------------------------------------------------

  const onLive = () => /^\/@[^/]+\/live\/?$/.test(location.pathname);
  const liveOption = (key) => localStorage.getItem(`ttr-live-${key}`) !== '0';
  let ambient = null;
  let moved = 0;
  let edgeUntil = 0;
  let shownRooms = '';

  addEventListener('pointermove', ({ clientX }) => {
    moved = Date.now();
    if (!host) return;
    // Sortir du bord ne referme pas aussitôt : la souris peut dépasser d'un rien.
    const limit = dock.classList.contains('away') ? 18 : rooms.classList.contains('away') ? 90 : 390;
    if (clientX <= limit) edgeUntil = Infinity;
    else if (edgeUntil === Infinity) edgeUntil = Date.now() + 350;
    if (clientX <= 18 || (edgeUntil !== 0 && edgeUntil !== Infinity)) placeDock();
    if (onLive() && livebar.classList.contains('away')) mirror();
  }, { capture: true, passive: true });
  // La souris a quitté la fenêtre.
  addEventListener('pointerout', ({ relatedTarget }) => {
    if (!relatedTarget && edgeUntil === Infinity) edgeUntil = Date.now() + 700;
  }, true);

  function placeDock() {
    const floating = onLive() || !document.querySelector('[data-ttr="nav-space"]');
    const gone = open || settings.isMini() || settings.isFullscreen() || document.documentElement.classList.contains('ttr-clean');
    const wanted = !gone && (!floating || Date.now() < edgeUntil || dock.matches(':focus-within'));
    dock.classList.toggle('away', !wanted);
    edge.hidden = gone || !floating;
    edge.classList.toggle('out', wanted);
    rooms.classList.toggle('away', !wanted || !onLive());
  }

  function toggleLive(key) {
    localStorage.setItem(`ttr-live-${key}`, liveOption(key) ? '0' : '1');
    mirror();
  }

  /** La liste que TikTok tient dans son menu : d'abord les comptes suivis, puis ses suggestions. */
  function readRooms() {
    return [...document.querySelectorAll('[data-e2e="live-side-nav-item"]')].map((item) => {
      const path = item.querySelector('a')?.getAttribute('href') ?? '';
      const names = [...item.querySelectorAll('a *')].filter((e) => !e.childElementCount).map((e) => e.textContent.trim()).filter(Boolean);
      const id = decodeURIComponent(/@([^/?]+)/.exec(path)?.[1] ?? '');
      return { id, name: id, title: '', viewers: find('person-count', item)?.textContent.trim() ?? '', avatar: [...item.querySelectorAll('img')].map((i) => i.src).find((src) => src.startsWith('https://')) ?? '', names };
    }).filter(({ id }) => id);
  }

  let topAsked = 0;
  function showTopRooms() {
    const list = rooms.querySelector('.list');
    if (shownRooms !== 'top') {
      shownRooms = 'top';
      topAsked = 0;
      list.replaceChildren(...wait('bar', 6));
    }
    if (Date.now() - topAsked < 60000) return;
    topAsked = Date.now();
    const draw = (children) => shownRooms === 'top' && list.replaceChildren(...children);
    loadTop((found) => draw(found.map((room, i) => ranked(liveLine)(room, i))),
      () => draw([empty('Le top n’a pas pu être chargé.', 'Réessayer', () => { topAsked = 0; showTopRooms(); })]));
  }

  function updateLive() {
    const root = document.documentElement;
    const live = isBeta() && !settings.isMini() && onLive();
    root.classList.toggle('ttr-live', live);
    livebar.hidden = !live;
    if (!live) return;
    root.classList.toggle('ttr-calm', !settings.get('homeEffects'));
    root.classList.toggle('ttr-no-chat', !liveOption('chat'));
    root.classList.toggle('ttr-no-gifts', !liveOption('gifts'));
    const nav = find('nav-discover-live');
    for (let e = nav; e; e = e.parentElement) {
      if (!e.parentElement?.querySelector('.live-room-container')) continue;
      e.dataset.ttr = 'live-nav';
      break;
    }
    const chat = find('public-screen-container');
    const width = chat?.offsetWidth ?? 0;
    if (width) root.style.setProperty('--ttr-chat', `${width + 12}px`);
    host.style.setProperty('--chat', liveOption('chat') && width ? `${width + 12}px` : '0px');
    livebar.classList.toggle('away', settings.isFullscreen() || (Date.now() - moved > 2600 && !livebar.matches(':hover, :focus-within')));
    for (const e of livebar.querySelectorAll('[data-option]')) e.setAttribute('aria-pressed', liveOption(e.dataset.option));
    if (side() === 'top') {
      // Seulement quand la liste est ouverte : le classement coûte une vingtaine de demandes.
      if (!rooms.classList.contains('away')) showTopRooms();
      return;
    }
    const found = readRooms();
    const key = JSON.stringify(found);
    if (key !== shownRooms) {
      shownRooms = key;
      rooms.querySelector('.list').replaceChildren(...(found.length ? found.map((room) => {
        const label = room.names.find((text) => text !== room.id && text !== 'LIVE' && text !== room.viewers) ?? '';
        return button({ className: 'line', onclick: () => openLive(room) }, face(room.avatar, 'live'),
          h('span', {}, h('b', { textContent: label || room.id }), h('small', { textContent: `@${room.id}` })), h('em', { textContent: room.viewers }));
      }) : [empty('Aucun autre live pour le moment.')]));
    }
  }

  // La lumière d'ambiance : une vignette du direct, floutée et étirée derrière la page.
  setInterval(() => {
    if (document.hidden || !document.documentElement.classList.contains('ttr-live') || !settings.get('homeEffects') || settings.isFullscreen()) {
      if (ambient) ambient.style.display = 'none';
      return;
    }
    if (!ambient) {
      ambient = h('canvas', { className: 'ttr-ambient', width: 48, height: 27 });
      ambient.getContext('2d', { alpha: false }).fillRect(0, 0, 48, 27);
    }
    if (!ambient.isConnected) document.body.prepend(ambient);
    ambient.style.display = '';
    const video = document.querySelector('[data-e2e="live-room-content"] video');
    if (!video || video.readyState < 2 || video.paused) return;
    const context = ambient.getContext('2d');
    // Mélangée à la précédente, l'image glisse d'une couleur à l'autre au lieu de clignoter.
    context.globalAlpha = 0.3;
    context.drawImage(video, 0, 0, 48, 27);
  }, 200);

  // Menu ouvert, rien ne doit jouer derrière.
  document.addEventListener('play', ({ target }) => {
    if (!open || !(target instanceof HTMLVideoElement)) return;
    target.pause();
    if (!held.includes(target)) held = [target];
  }, true);

  // --- Morceaux d'interface ----------------------------------------------------------------

  const wait = (className, count) => Array.from({ length: count }, () => h('div', { className: `wait ${className}` }));
  const empty = (text, label, action) => h('div', { className: 'empty' }, text, label ? button({ className: 'pill strong', textContent: label, onclick: action }) : null);
  const needLogin = (text) => empty(text, 'Se connecter', (e) => go(login, e));

  const postCard = (item) => button({ className: 'post', title: item.desc, onclick: (e) => go(() => openPost(item), e) },
    picture(item.cover), h('span', {}, h('b', { textContent: item.desc || `@${item.author}` }), h('small', { textContent: `@${item.author} · ♥ ${short(item.likes)}` })));

  const openLive = ({ id }) => location.assign(`https://www.tiktok.com/@${encodeURIComponent(id)}/live`);
  const liveCard = (room) => button({ className: 'post', title: room.title, onclick: (e) => go(() => openLive(room), e) },
    picture(room.cover), h('span', { className: 'tag' }, h('i', { className: 'pulse' }), short(room.viewers)),
    h('span', {}, h('b', { textContent: room.name }), h('small', { textContent: room.title || `@${room.id}` })));

  const messageLine = (item) => button({ className: `line ${item.unread ? 'new' : ''}`, onclick: (e) => openMessage(item, e) },
    face(item.avatar), h('span', {}, h('b', { textContent: item.name }), h('small', { textContent: item.preview })),
    h('em', {}, item.time, item.unread ? h('u', { textContent: item.unread }) : null));

  const liveLine = (room) => button({ className: 'line', title: room.title, onclick: (e) => go(() => openLive(room), e) },
    face(room.avatar, 'live'), h('span', {}, h('b', { textContent: room.name }), h('small', { textContent: room.title || 'En direct' })),
    h('em', { textContent: short(room.viewers) }));

  /** Ajoute sa place dans le classement à une ligne ou à une carte. */
  const ranked = (make) => (room, i) => {
    const e = make(room);
    e.prepend(h('strong', { className: `rank ${i < 3 ? 'first' : ''}`, textContent: i + 1 }));
    return e;
  };

  async function openMessage(item, event) {
    burst(event);
    await hide(true);
    tools.openChat(item.name);
  }

  function media(slot) {
    const chosen = SLOTS[slot];
    if (!chosen) return null;
    if (!chosen.kind.startsWith('video/')) return h('img', { src: chosen.url, alt: '', draggable: false });
    const video = h('video', { src: chosen.url, muted: true, loop: true, autoplay: true, playsInline: true, disablePictureInPicture: true });
    video.play().catch(() => {});
    return video;
  }

  function portrait() {
    return h('div', { className: 'portrait', dataset: { frame: persona.frame } }, media('avatar') ?? (user?.avatar ? picture(user.avatar) : h('span', { className: 'nobody' }, icon('person'))));
  }

  function hero(editing) {
    const hour = new Date().getHours();
    const hello = hour < 5 ? 'Bonne nuit' : hour < 18 ? 'Salut' : 'Bonsoir';
    const stats = h('div', { className: 'stats' });
    const cover = h('div', { className: 'cover' }, media('banner'));
    const fill = (values) => {
      const parts = [['Abonnés', values.followers], ['Abonnements', values.following], ['J’aime', values.likes]];
      stats.replaceChildren(...parts.map(([label, value]) => {
        const number = h('b');
        countUp(number, Number(value) || 0);
        return h('span', {}, number, ` ${label}`);
      }));
    };
    if (user) load('stats', () => data.stats(user), fill, () => stats.replaceChildren(), 600000);
    return h('section', { className: `hero ${SLOTS.banner ? 'own' : ''}` }, cover, portrait(),
      h('div', { className: 'who' }, h('h1', { textContent: editing ? name() : `${hello} ${name()}` }),
        h('p', { textContent: persona.bio || (user ? `@${user.id}` : 'Connecte-toi pour retrouver tes amis et tes messages.') }), stats),
      editing ? null : button({ className: 'pill ghost glass', textContent: user ? 'Personnaliser' : 'Se connecter', onclick: (e) => (user ? render('space') : go(login, e)) }));
  }

  function tile(key, title, text, tint, extra = '') {
    const e = button({ className: `tile glass ${extra}`, onclick: (event) => go(PLACES[key], event) },
      h('span', { className: 'sign' }, icon({ foryou: 'play', following: 'follow', upload: 'plus', profile: 'person', activity: 'bell' }[key] ?? key)),
      h('span', {}, h('b', { textContent: title }), h('small', { textContent: text })));
    if (tint) e.style.setProperty('--tint', tint);
    // La carte s'incline vers la souris, et sa lumière la suit.
    e.onpointermove = ({ clientX, clientY }) => {
      if (!settings.get('homeEffects')) return;
      const box = e.getBoundingClientRect();
      const [x, y] = [(clientX - box.left) / box.width, (clientY - box.top) / box.height];
      e.style.cssText = `${tint ? `--tint:${tint};` : ''}--x:${x * 100}%;--y:${y * 100}%;--rx:${(0.5 - y) * 11}deg;--ry:${(x - 0.5) * 13}deg`;
    };
    e.onpointerleave = () => ['--rx', '--ry'].forEach((property) => e.style.removeProperty(property));
    return e;
  }

  const title = (text, hint) => h('h2', { className: 'title' }, text, hint ? h('small', { textContent: hint }) : null);

  // --- Données ------------------------------------------------------------------------------

  /** Montre tout de suite ce qu'on a déjà, et ne redemande qu'après `lifetime`. */
  async function load(key, get, display, fail, lifetime = 50000) {
    const known = cache[key];
    if (known?.value) display(known.value);
    if (known && (known.pending || Date.now() - known.at < lifetime)) {
      if (known.pending) known.pending.then(display, fail);
      return;
    }
    const pending = get();
    cache[key] = { ...known, pending };
    try {
      const value = await pending;
      cache[key] = { value, at: Date.now() };
      display(value);
    } catch (error) {
      console.warn('[Rust TikTok] accueil :', key, error);
      delete cache[key];
      if (!known?.value) fail?.();
    }
  }

  const replace = (area, children) => {
    // Au deuxième passage, pas de nouvelle entrée en scène : la liste clignoterait.
    area.replaceChildren(...(area.dataset.filled ? children : rise(children)));
    area.dataset.filled = '1';
  };

  const TOP = 15;
  /** Une vingtaine de demandes à TikTok : on garde le classement quelques minutes. */
  const TOP_KEY = 'ttr-top';
  function loadTop(display, fail) {
    // Chaque live est une nouvelle page : le classement y suit, sans tout redemander.
    cache.top ??= JSON.parse(sessionStorage.getItem(TOP_KEY)) ?? undefined;
    load('top', async () => {
      const value = await data.topLives(TOP);
      sessionStorage.setItem(TOP_KEY, JSON.stringify({ value, at: Date.now() }));
      return value;
    }, display, fail, 180000);
  }

  /** Ce que montre le panneau des lives : « follow » (comptes suivis) ou « top ». */
  const SIDE_KEY = 'ttr-live-side';
  const side = () => (localStorage.getItem(SIDE_KEY) === 'top' ? 'top' : 'follow');

  /** Les deux onglets du panneau. `change` redessine la liste. */
  function sideTabs(change) {
    const choices = [['follow', 'En live'], ['top', 'Top live']].map(([key, label]) => button({ dataset: { side: key }, title: key === 'top' ? `Les ${TOP} lives les plus regardés` : 'Les comptes que tu suis',
      onclick: () => {
        localStorage.setItem(SIDE_KEY, key);
        mirror();
        change();
      } }, label));
    return h('div', { className: 'switch', role: 'group', aria: { label: 'Lives affichés' } }, ...choices);
  }

  function showLives() {
    const list = right.querySelector('.list');
    if (list.dataset.side !== side()) {
      list.dataset.side = side();
      delete list.dataset.filled;
      list.replaceChildren(...wait('bar', 5));
    }
    const current = (action) => (value) => list.dataset.side === 'top' && action(value);
    if (side() === 'top') {
      return loadTop(current((rooms) => replace(list, rooms.map(ranked(liveLine)))),
        current(() => replace(list, [empty('Le top n’a pas pu être chargé.', 'Réessayer', showLives)])));
    }
    if (!user) return replace(list, [needLogin('Les lives des comptes que tu suis apparaîtront ici.')]);
    load('lives', data.lives, (rooms) => list.dataset.side === 'follow' && replace(list, rooms.length ? rooms.map(liveLine) : [empty('Personne n’est en live pour le moment.')]),
      () => list.dataset.side === 'follow' && replace(list, [empty('Les lives n’ont pas pu être chargés.')]));
  }

  let shownMessages = '';
  function showMessages() {
    if (!open) return;
    const list = left.querySelector('.list');
    if (!user) {
      shownMessages = '';
      return replace(list, [needLogin('Tes conversations apparaîtront ici.')]);
    }
    const items = tools.inbox();
    const key = JSON.stringify(items);
    if (!items.length || key === shownMessages) return;
    shownMessages = key;
    replace(list, items.map(messageLine));
  }

  function refresh() {
    showLives();
    showMessages();
    if (user) load('activity', data.activity, (count) => bells.forEach((badge) => setBadge(badge, count)), null, 50000);
  }

  function setBadge(badge, count) {
    badge.hidden = !count;
    const text = count > 99 ? '99+' : String(count || '');
    if (badge.textContent !== text) badge.textContent = text;
  }

  // --- Sections -----------------------------------------------------------------------------

  const SECTIONS = {
    home: ['Accueil', renderHome],
    friends: ['Amis', renderFriends],
    lives: ['Lives', renderLives],
    space: ['Mon espace', renderSpace],
  };

  function renderHome(area) {
    const row = h('div', { className: 'row' }, ...wait('post', 7));
    const pals = h('div', { className: 'row' });
    const story = h('section', { hidden: true }, title('Stories'), pals);
    area.append(...rise([hero(false),
      h('section', { className: 'tiles' },
        tile('foryou', 'Pour toi', 'Lancer le fil', 'var(--a)', 'main'),
        tile('following', 'Suivis', 'Leurs vidéos', '#8b5cf6'),
        tile('explore', 'Explorer', 'Les tendances', 'var(--b)'),
        tile('activity', 'Activité', 'J’aime, commentaires', '#ff8a3d'),
        tile('profile', 'Mon profil', 'Tes vidéos et tes likes', '#3b82f6'),
        tile('upload', 'Publier', 'Une vidéo', '#10b981'),
        tile('messages', 'Messages', 'Toutes tes discussions', '#ec4899')),
      story, h('section', {}, title('À regarder maintenant'), row)]));
    load('picks', data.picks, (items) => replace(row, items.length ? items.map(postCard) : [empty('Rien à proposer pour le moment.')]),
      () => replace(row, [empty('Les vidéos n’ont pas pu être chargées.')]), 300000);
    if (user) loadStories(story, pals);
  }

  function loadStories(area, pals) {
    load('stories', data.stories, (people) => {
      area.hidden = !people.length;
      replace(pals, people.map((person) => button({ className: 'pal', title: `@${person.id}`, onclick: (e) => go(() => visit(`/@${person.id}`), e) },
        face(person.avatar, 'story'), h('span', { textContent: person.name }))));
    }, null, 300000);
  }

  function renderFriends(area) {
    if (!user) return area.append(needLogin('Connecte-toi pour voir tes amis.'));
    const pals = h('div', { className: 'row' });
    const story = h('section', { hidden: true }, title('Stories'), pals);
    const grid = h('div', { className: 'grid' }, ...wait('post', 6));
    const list = h('div', { className: 'friends' }, ...wait('bar', 6));
    const filter = h('input', { type: 'search', placeholder: 'Chercher un ami', aria: { label: 'Chercher un ami' } });
    const count = h('small');
    let people = [];
    const draw = () => {
      const wanted = filter.value.trim().toLowerCase();
      const shown = people.filter((p) => `${p.name} ${p.id}`.toLowerCase().includes(wanted));
      count.textContent = people.length ? String(people.length) : '';
      replace(list, shown.length ? shown.map(friendCard) : [empty(wanted ? 'Aucun ami à ce nom.' : 'Tes amis sont les comptes que tu suis et qui te suivent.')]);
    };
    filter.oninput = draw;
    area.append(...rise([story,
      h('section', {}, h('h2', { className: 'title' }, 'Leurs dernières vidéos',
        button({ className: 'pill', textContent: 'Tout regarder', style: { 'margin-left': 'auto', 'font-size': '13px' }, onclick: (e) => go(PLACES.friends, e) })), grid),
      h('section', {}, h('h2', { className: 'title' }, 'Mes amis', count,
        h('label', { className: 'find glass', style: { 'margin-left': 'auto', 'font-size': '14px', 'font-weight': '400' } }, icon('search'), filter)), list)]));
    loadStories(story, pals);
    load('friendPosts', data.friendPosts, (items) => replace(grid, items.length ? items.map(postCard) : [empty('Pas de nouvelle vidéo de tes amis.')]),
      () => replace(grid, [empty('Leurs vidéos n’ont pas pu être chargées.')]), 300000);
    const receive = (found) => {
      people = found;
      if (list.isConnected || !found.length) draw();
    };
    load('friends', () => data.friends((part) => part.length && receive(part)), receive, () => replace(list, [empty('La liste n’a pas pu être chargée.')]), 600000);
  }

  function friendCard(person) {
    const knows = tools.inbox().some((item) => item.name === person.name);
    const visitProfile = (e) => go(() => (person.live ? openLive(person) : visit(`/@${person.id}`)), e);
    return h('div', { className: 'friend glass' },
      button({ className: `face ${person.live ? 'live' : ''}`, onclick: visitProfile, aria: { label: `Profil de ${person.name}` } }, picture(person.avatar)),
      h('span', {}, h('b', { textContent: person.name }), h('small', { textContent: person.live ? 'En live' : `@${person.id}` })),
      knows ? button({ className: 'round', title: 'Écrire', onclick: (e) => openMessage(person, e), aria: { label: `Écrire à ${person.name}` } }, icon('messages')) : null,
      button({ className: 'round', title: 'Profil', onclick: (e) => go(() => visit(`/@${person.id}`), e), aria: { label: `Profil de ${person.name}` } }, icon('person')));
  }

  function renderLives(area) {
    const grid = h('div', { className: 'grid big' }, ...wait('post', user ? 4 : 0));
    const best = h('div', { className: 'grid big' }, ...wait('post', 8));
    area.append(...rise([h('section', {}, title('En live', 'parmi les comptes que tu suis'), grid),
      h('section', {}, title('Top live', `les ${TOP} plus regardés parmi ceux que TikTok propose`), best)]));
    const showTop = () => loadTop((rooms) => replace(best, rooms.map(ranked(liveCard))),
      () => replace(best, [empty('Le top n’a pas pu être chargé.', 'Réessayer', showTop)]));
    showTop();
    if (!user) return replace(grid, [needLogin('Connecte-toi pour voir qui est en live.')]);
    load('lives', data.lives, (rooms) => replace(grid, rooms.length ? rooms.map(liveCard) : [empty('Personne n’est en live pour le moment.')]),
      () => replace(grid, [empty('Les lives n’ont pas pu être chargés.')]));
  }

  // --- Mon espace -----------------------------------------------------------------------------

  let saving = 0;
  function change(values) {
    Object.assign(persona, values);
    applyColors();
    clearTimeout(saving);
    saving = setTimeout(() => post({ type: 'save-persona', persona }), 400);
  }

  async function chooseMedia(slot, file) {
    // Une image fixe est réduite ; un GIF ou une vidéo garde son mouvement, donc son poids.
    const still = /^image\/(png|jpeg|bmp|avif)$/.test(file.type);
    if (!still && !/^(image\/(gif|webp)|video\/(mp4|webm))$/.test(file.type)) throw new Error('Choisis un GIF, une image, ou une vidéo MP4 ou WebM.');
    if (!still && file.size > MAX_FILE) throw new Error('Ce fichier est trop lourd : 15 Mo au maximum.');
    const content = still ? await tools.preparePicture(file) : await tools.toBase64(file);
    const chosen = { slot, kind: still ? 'image/webp' : file.type, data: content };
    receiveMedia(chosen);
    post({ type: 'set-persona-media', ...chosen });
  }

  const LISTS = { videos: 'Vidéos', reposts: 'Republications', saved: 'Favoris', likes: 'J’aime' };
  let shownList = 'videos';

  /** Vidéos, republications, favoris et J'aime du compte, sans passer par la page de TikTok. */
  function myLists() {
    const grid = h('div', { className: 'grid small' });
    const next = h('div', { className: 'next' });
    const names = h('div', { className: 'pair lists' }, ...Object.entries(LISTS).map(([key, label]) => button({
      className: 'pill', textContent: label, dataset: { list: key }, onclick: () => choose(key),
    })));
    async function add(kind, cursor) {
      next.replaceChildren();
      const waiting = wait('post', cursor ? 4 : 8);
      grid.append(...waiting);
      try {
        const page = await data.mine(user, kind, cursor);
        if (kind !== shownList || !grid.isConnected) return;
        waiting.forEach((e) => e.remove());
        grid.append(...rise(page.items.map(postCard)));
        if (!grid.childElementCount) grid.append(empty('Cette liste est vide.'));
        if (page.more && page.items.length) next.append(button({ className: 'pill', textContent: 'Voir plus', onclick: () => add(kind, page.cursor) }));
      } catch (error) {
        console.warn('[Rust TikTok] accueil :', kind, error);
        if (kind !== shownList) return;
        waiting.forEach((e) => e.remove());
        next.append(empty('La liste n’a pas pu être chargée.', 'Réessayer', () => add(kind, cursor)));
      }
    }
    function choose(key) {
      shownList = key;
      for (const e of names.children) e.setAttribute('aria-pressed', e.dataset.list === key);
      grid.replaceChildren();
      add(key, 0);
    }
    // Après l'affichage : une réponse reçue avant serait ignorée.
    setTimeout(() => grid.isConnected && choose(shownList));
    return h('section', {}, names, grid, next);
  }

  function renderSpace(area) {
    const preview = h('div');
    const message = h('p', { className: 'note', role: 'status', textContent: 'Tout reste sur ton PC : TikTok et les autres ne voient rien de ces changements.' });
    const redraw = () => preview.replaceChildren(hero(true));
    const field = (label, hint, ...controls) => h('div', { className: 'field' }, h('span', {}, label, hint ? h('small', { textContent: hint }) : null), h('span', { className: 'pair' }, ...controls));
    const text = (key, placeholder, maxLength) => {
      const input = h('input', { type: 'text', value: persona[key], placeholder, maxLength, spellcheck: false, aria: { label: placeholder } });
      input.oninput = () => {
        change({ [key]: input.value });
        const line = preview.querySelector(key === 'name' ? 'h1' : 'p');
        line.textContent = key === 'name' ? name() : persona.bio || (user ? `@${user.id}` : '');
      };
      return input;
    };
    const file = (slot) => {
      const input = h('input', { type: 'file', accept: 'image/*,video/mp4,video/webm', hidden: true });
      const remove = button({ className: 'pill', textContent: 'Retirer', hidden: !SLOTS[slot] });
      input.onchange = async () => {
        const [chosen] = input.files;
        input.value = '';
        if (!chosen) return;
        try {
          await chooseMedia(slot, chosen);
          remove.hidden = false;
          message.textContent = 'Enregistré sur ton PC.';
        } catch (error) {
          message.textContent = error.message?.startsWith('C') ? error.message : 'Ce fichier est illisible. Essaie avec un autre.';
        }
        redraw();
      };
      remove.onclick = () => {
        receiveMedia({ slot, data: '' });
        post({ type: 'set-persona-media', slot, kind: '', data: '' });
        remove.hidden = true;
        redraw();
      };
      return [input, remove, button({ className: 'pill strong', textContent: 'Choisir', onclick: () => input.click() })];
    };
    const color = (key, fallback) => {
      const input = h('input', { type: 'color', value: persona[key] || fallback, aria: { label: key === 'color1' ? 'Première couleur' : 'Deuxième couleur' } });
      input.oninput = () => change({ [key]: input.value });
      return input;
    };
    const range = (key, max) => {
      const input = h('input', { type: 'range', min: 0, max, value: persona[key], aria: { label: key === 'dim' ? 'Assombrir le fond' : 'Flou du fond' } });
      input.oninput = () => change({ [key]: Number(input.value) });
      return input;
    };
    const frames = h('span', { className: 'pair frames' }, ...Object.entries({ none: 'Aucun', ring: 'Anneau', glow: 'Lueur', glitch: 'Glitch' }).map(([key, label]) => {
      const e = button({ className: 'pill', textContent: label, aria: { pressed: persona.frame === key } });
      e.onclick = () => {
        change({ frame: key });
        for (const other of frames.children) other.setAttribute('aria-pressed', other === e);
        redraw();
      };
      return e;
    }));
    const colors = [color('color1', palette().a), color('color2', palette().b)];
    const reset = button({ className: 'pill', textContent: 'D’origine' });
    reset.onclick = () => {
      change({ color1: '', color2: '' });
      [colors[0].value, colors[1].value] = [palette().a, palette().b];
    };
    redraw();
    area.append(h('div', { className: 'studio' }, ...rise([
      h('section', {}, title('Mon espace', 'visible par toi seul'), preview, message, user ? myLists() : needLogin('Connecte-toi pour voir tes vidéos, tes favoris et tes J’aime.')),
      h('section', { className: 'form glass' },
        field('Nom', 'À la place de ton pseudo', text('name', user?.name ?? 'Ton nom', 40)),
        field('Phrase', 'Sous ton nom', text('bio', 'Ton humeur du moment', 160)),
        field('Photo', 'Image, GIF ou vidéo', ...file('avatar')),
        h('div', { className: 'field' }, h('span', {}, 'Cadre'), frames),
        field('Bannière', 'Aussi sur ta page de profil', ...file('banner')),
        field('Fond du menu', 'Ton GIF derrière tout', ...file('background')),
        field('Assombrir le fond', '', range('dim', 90)),
        field('Flou du fond', '', range('blur', 40)),
        field('Couleurs', '', reset, ...colors))])));
  }

  function render(next) {
    section = next;
    const [, draw] = SECTIONS[next];
    stage.classList.toggle('wide', next === 'lives' || next === 'space');
    center.replaceChildren();
    center.scrollTop = 0;
    draw(center);
    for (const tab of tabs.querySelectorAll('button')) tab.setAttribute('aria-current', tab.dataset.section === next);
    requestAnimationFrame(moveMark);
  }

  function moveMark() {
    const tab = tabs.querySelector('[aria-current="true"]');
    if (!tab?.offsetWidth) return;
    mark.style.width = `${tab.offsetWidth}px`;
    mark.style.transform = `translateX(${tab.offsetLeft}px)`;
  }

  // --- Couleurs, fond et profil -----------------------------------------------------------------

  function palette() {
    const p = theme.palette() ?? buildPalette({ theme: 'original' });
    // Sans thème, les deux couleurs de TikTok ; sinon, l'accent du thème et une teinte voisine.
    const plain = (settings.get('theme') ?? 'original') === 'original';
    return { p, a: p.accent, b: plain ? '#25f4ee' : mixHex(p.accent, p.light ? '#3b2bff' : '#7df9ff', 0.55) };
  }

  function applyColors() {
    if (!host) return;
    const { p, a, b } = palette();
    const first = persona.color1 || a;
    const font = FONTS[settings.get('font')]?.[1];
    const values = {
      a: first, b: persona.color2 || b, bg: p.light ? p.background : mixHex(p.background, '#0a0a12', 0.5), ink: p.ink, text: p.text,
      muted: `color-mix(in srgb, ${p.ink} 64%, transparent)`, 'on-a': contrast(first, '#ffffff') >= 3 ? '#ffffff' : '#000000',
      font: font ? `${font}, "Segoe UI", sans-serif` : 'TikTokDisplayFont, TikTokFont, "Segoe UI Variable Display", "Segoe UI", sans-serif',
      'sky-dim': SLOTS.background ? persona.dim / 100 : 0.18, 'sky-blur': `${persona.blur}px`,
    };
    document.documentElement.style.setProperty('--ttr-live-bg', p.light ? p.background : mixHex(p.background, '#08080c', 0.5));
    document.documentElement.style.setProperty('--ttr-live-glass', `color-mix(in srgb, ${p.background} ${p.light ? 82 : 62}%, transparent)`);
    for (const [key, value] of Object.entries(values)) host.style.setProperty(`--${key}`, value);
  }

  function renderSky() {
    if (!sky) return;
    applyColors();
    const own = media('background');
    sky.replaceChildren(own ? h('div', { className: 'scene' }, own) : h('div', {}, ...Array.from({ length: 3 }, () => h('div', { className: 'blob' }))), h('div', { className: 'shade' }));
  }

  function receiveMedia({ slot, kind, data: content }) {
    if (!(slot in SLOTS)) return;
    if (SLOTS[slot]) URL.revokeObjectURL(SLOTS[slot].url);
    SLOTS[slot] = null;
    if (content) {
      const bytes = Uint8Array.from(atob(content), (c) => c.charCodeAt(0));
      SLOTS[slot] = { kind, url: URL.createObjectURL(new Blob([bytes], { type: kind })) };
    }
    if (!open) return;
    if (slot === 'background') renderSky();
    else if (section === 'home') center.querySelector('.hero')?.replaceWith(hero(false));
  }

  // --- Construction -------------------------------------------------------------------------------

  function round(key, label, onclick, className = '') {
    return button({ className: `round ${className}`, onclick, aria: { label } }, icon(key));
  }

  function build() {
    if (host) {
      // TikTok peut reconstruire la page : on se remet en place si besoin.
      if (!host.isConnected) document.documentElement.append(host);
      return;
    }
    user = data.user();
    host = h('div');
    const shadow = host.attachShadow({ mode: 'closed' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(HOME_CSS);
    shadow.adoptedStyleSheets = [sheet];
    const badge = (list) => {
      const e = h('span', { className: 'count', hidden: true });
      list.push(e);
      return e;
    };

    sky = h('div', { className: 'sky', aria: { hidden: 'true' } });
    mark = h('i');
    tabs = h('nav', { className: 'tabs glass', aria: { label: 'Menu' } }, mark, ...Object.entries(SECTIONS).map(([key, [label]]) =>
      button({ textContent: label, dataset: { section: key }, onclick: () => render(key) })));
    const search = h('input', { type: 'search', placeholder: 'Rechercher', aria: { label: 'Rechercher sur TikTok' } });
    const form = h('form', { className: 'find glass' }, icon('search'), search);
    form.onsubmit = (e) => {
      e.preventDefault();
      const query = search.value.trim();
      if (!query) return;
      search.value = '';
      go(() => visit(`/search?q=${encodeURIComponent(query)}`));
    };
    const bell = round('bell', 'Activité', (e) => go(PLACES.activity, e), 'glass');
    bell.append(badge(bells));
    const gear = round('settings', 'Paramètres (Ctrl+,)', () => settings.toggle(), 'glass gear');
    gear.append(badge(gears));
    const past = round('history', 'Vidéos déjà vues (Ctrl+Y)', () => settings.openPast(), 'glass');
    for (const e of [bell, gear, past]) e.title = e.getAttribute('aria-label');

    const panel = (className, label, mainIcon) => h('aside', { className: `side glass ${className}` }, h('header', {}, mainIcon, h('h2', { textContent: label })),
      h('div', { className: 'list' }, ...wait('bar', 5)));
    left = panel('left', 'Messages', icon('messages'));
    left.querySelector('header').append(button({ className: 'pill', textContent: 'Ouvrir', onclick: (e) => go(PLACES.messages, e) }));
    right = panel('right', '', h('i', { className: 'pulse' }));
    right.querySelector('h2').replaceWith(sideTabs(showLives));
    center = h('div', { className: 'scroll' });
    stage = h('main', { className: 'stage' }, left, center, right);

    const classic = () => button({ className: 'swap glass', title: 'Revenir à l’interface d’origine', onclick: () => settings.set('interface', 'classic') }, icon('swap'), 'Interface classique');
    const back = button({ className: 'swap glass back', onclick: resume }, icon('play'), backLabel = h('span', { textContent: 'Reprendre la vidéo' }));
    home = h('div', { className: 'home away', hidden: true }, sky,
      h('header', { className: 'top' }, h('div', { className: 'brand' }, split('Rust TikTok')), tabs, h('div', { className: 'tools' }, form, bell, past, gear)),
      stage, h('footer', { className: 'foot' }, classic(), h('span', { textContent: 'Interface bêta · Ctrl + B ouvre et ferme ce menu' }), back));
    home.setAttribute('aria-label', 'Menu de Rust TikTok');
    home.setAttribute('role', 'region');

    const place = (key, label, className) => {
      const e = round({ foryou: 'play', following: 'follow', activity: 'bell', profile: 'person' }[key] ?? key, label, (event) => go(PLACES[key], event), className);
      e.dataset.place = key;
      return e;
    };
    const chat = place('messages', 'Messages');
    chat.append(badge(messageBadges));
    const news = place('activity', 'Activité');
    news.append(badge(bells));
    const dockGear = round('settings', 'Paramètres', () => settings.toggle(), 'gear');
    dockGear.append(badge(gears));
    dock = h('nav', { className: 'dock glass away', hidden: true, aria: { label: 'Navigation' } }, round('home', 'Menu (Ctrl+B)', () => show('home')), h('hr'),
      place('foryou', 'Pour toi'), place('following', 'Suivis'), place('friends', 'Amis'), place('explore', 'Explorer', 'extra'), chat, news, place('profile', 'Mon profil'),
      h('hr', { className: 'extra' }), round('history', 'Vidéos déjà vues', () => settings.openPast(), 'extra'), dockGear,
      round('swap', 'Interface classique', () => settings.set('interface', 'classic')));
    edge = h('div', { className: 'edge', hidden: true });
    rooms = h('aside', { className: 'rooms glass away', aria: { label: 'Lives en cours' } }, h('header', {}, h('i', { className: 'pulse' }), sideTabs(updateLive)), h('div', { className: 'list' }));
    shownRooms = '';
    const option = (key, label, sign) => button({ dataset: { option: key }, title: `Afficher ou masquer : ${label}`, aria: { label }, onclick: () => toggleLive(key) }, icon(sign), label);
    livebar = h('div', { className: 'livebar glass away', hidden: true, role: 'toolbar', aria: { label: 'Live' } },
      button({ title: 'Ouvrir le menu (Ctrl+B)', aria: { label: 'Menu' }, onclick: () => show('home') }, icon('home'), 'Menu'),
      option('chat', 'Chat', 'messages'), option('gifts', 'Cadeaux', 'gift'));
    shadow.append(home, h('div', { className: 'fx' }, edge, dock, rooms, livebar));
    document.documentElement.append(host);
    addEventListener('resize', () => open && moveMark());

    if (settings.get('homeEffects') && !sessionStorage.getItem('ttr-intro')) {
      const intro = h('div', { className: 'intro', aria: { hidden: 'true' } }, split('Rust TikTok'));
      home.append(intro);
      setTimeout(() => intro.remove(), 1500);
    }
    sessionStorage.setItem('ttr-intro', '1');
    applyColors();
  }

  function currentPlace() {
    const path = location.pathname;
    return { '/foryou': 'foryou', '/': 'foryou', '/following': 'following', '/friends': 'friends', '/explore': 'explore', '/messages': 'messages' }[path] ??
      (user && path.toLowerCase() === `/@${user.id}`.toLowerCase() ? 'profile' : '');
  }

  /** Accorde la barre, les pastilles et la page à la situation. Appelé plusieurs fois par seconde. */
  function mirror() {
    const beta = isBeta();
    const root = document.documentElement.classList;
    root.toggle('ttr-beta', beta && !settings.isMini());
    root.toggle('ttr-own-cover', beta && ownCover() !== '');
    if (!beta) {
      if (host) leave();
      return;
    }
    build();
    home.classList.toggle('fx', !!settings.get('homeEffects'));
    home.style.display = settings.isMini() ? 'none' : '';
    dock.parentElement.className = settings.get('homeEffects') ? 'fx' : '';
    dock.hidden = false;
    for (const e of [...right.querySelectorAll('[data-side]'), ...rooms.querySelectorAll('[data-side]')]) if (e.tagName === 'BUTTON') e.setAttribute('aria-pressed', e.dataset.side === side());
    updateLive();
    placeDock();
    finishLater();
    const here = currentPlace();
    for (const e of dock.querySelectorAll('[data-place]')) e.setAttribute('aria-current', e.dataset.place === here);
    messageBadges.forEach((e) => setBadge(e, parseInt(find('dm-total-unread-count')?.textContent, 10) || 0));
    gears.forEach((e) => (e.hidden = !settings.isUpdateReady()));
    // Une vérification de TikTok attend une réponse : le menu ne doit pas la cacher.
    if (open && [...document.querySelectorAll('[class*="captcha"], [id*="captcha"]')].some((e) => e.offsetHeight > 100)) {
      hide();
      return;
    }
    if (open && user) {
      tools.holdInbox();
      showMessages();
    }
  }

  /** Retour à l'interface classique : il ne doit rien rester. */
  function leave() {
    const wasOpen = open;
    if (open) hide();
    const old = host;
    host = null;
    Object.keys(cache).forEach((key) => delete cache[key]);
    [bells, messageBadges, gears] = [[], [], []];
    shownMessages = '';
    dock.hidden = true;
    edge.hidden = true;
    livebar.hidden = true;
    rooms.classList.add('away');
    document.documentElement.classList.remove('ttr-live', 'ttr-no-chat', 'ttr-no-gifts', 'ttr-calm');
    ambient?.remove();
    ambient = null;
    edgeUntil = 0;
    setTimeout(() => old.remove(), 540);
    sessionStorage.removeItem(OPEN_KEY);
    if (wasOpen) held.filter((video) => video.isConnected).forEach((video) => video.play().catch(() => {}));
    held = [];
  }

  let lastInterface;
  function update() {
    if (!document.body || settings.get('interface') === undefined) return;
    const beta = isBeta();
    if (beta && !asked) {
      asked = true;
      post({ type: 'persona' });
    }
    if (beta && lastInterface !== 'beta') {
      // Le nom et la photo du compte sont écrits dans la page, parfois après nos réglages.
      if (document.readyState === 'loading') return;
      lastInterface = 'beta';
      mirror();
      if (!sessionStorage.getItem(OPEN_KEY) && !elsewhere() && !sessionStorage.getItem(AFTER_KEY)) show('home');
    } else if (!beta) lastInterface = 'classic';
    mirror();
  }

  function ownCover() {
    const banner = SLOTS.banner;
    const mine = user && location.pathname.toLowerCase().replace(/\/$/, '') === `/@${user.id}`.toLowerCase();
    return mine && banner?.kind.startsWith('image/') ? banner.url : '';
  }

  return {
    css: HOME_PAGE_CSS,
    update,
    ownCover: () => (isBeta() ? ownCover() : ''),
    isOpen: () => open,
    toggle: () => isBeta() && (open ? resume() : show('home')),
    /** Échap : revient à l'accueil, puis à la vidéo. */
    escape: () => (section === 'home' ? resume() : render('home')),
    colorsChanged: applyColors,
    setPersona(next) {
      persona = { ...persona, ...next };
      applyColors();
      if (open) render(section);
    },
    setPersonaMedia: receiveMedia,
  };
}
