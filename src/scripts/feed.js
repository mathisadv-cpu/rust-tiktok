// Ce que TikTok envoie pour ses fils : on y lit de quoi décrire chaque vidéo, et on en retire
// celles que l'utilisateur ne veut pas voir, avant même que la page ne les reçoive.
function createFeed(filters) {
  const FEED = /\/api\/(preload|recommend|following|friends?)\/item_list/;
  const FEED_PAGE = /^\/([a-z]{2}(-[A-Z]{2})?\/?)?(foryou|following|friends)?\/?$/;
  const KNOWN = 400;
  const known = new Map();

  function remember(item) {
    known.delete(item.id);
    known.set(item.id, {
      id: item.id, author: item.author.uniqueId, name: item.author.nickname ?? '', desc: (item.desc ?? '').slice(0, 400),
    });
    if (known.size > KNOWN) known.delete(known.keys().next().value);
  }

  function visit(node, depth = 0) {
    if (!node || typeof node !== 'object' || depth > 8) return;
    if (typeof node.id === 'string' && node.author?.uniqueId && (node.video || node.imagePost)) return remember(node);
    for (const key in node) visit(node[key], depth + 1);
  }

  /** Sans accents ni majuscules, chaque mot entouré d'espaces : « foot » ne doit pas viser « football ». */
  const plain = (text) => ` ${text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}_#@]+/gu, ' ').trim()} `;

  let source = '';
  let words = [];
  function unwanted(item) {
    const { photos, lives, text = '' } = filters();
    if (text !== source) {
      source = text;
      words = text.split(/[,;\n]/).map(plain).filter((word) => word.trim());
    }
    if (photos && item.imagePost) return true;
    if (lives && (item.liveRoom || item.roomInfo || item.live_room)) return true;
    if (!words.length) return false;
    const tags = [...(item.challenges ?? []).map((tag) => tag.title), ...(item.textExtra ?? []).map((tag) => tag.hashtagName)];
    const content = plain([item.desc ?? '', item.author?.nickname ?? '', `@${item.author?.uniqueId ?? ''}`,
      ...tags.filter(Boolean).map((tag) => `#${tag}`)].join(' '));
    // Un mot sans # vaut aussi pour le hashtag du même nom.
    return words.some((word) => content.includes(word) || content.includes(` #${word.trimStart()}`));
  }

  return {
    /** `url` manque pour les données écrites dans la page elle-même. */
    read(data, url) {
      visit(data);
      const list = data?.itemList;
      if (!Array.isArray(list) || !(url ? FEED.test(url) : FEED_PAGE.test(location.pathname))) return;
      const kept = list.filter((item) => !unwanted(item));
      // Une liste vide ferait croire à la page que le fil est fini.
      if (kept.length < list.length) data.itemList = kept.length ? kept : list.slice(-1);
    },
    /** Ce qu'on sait de la vidéo de ce lecteur ; null si TikTok ne dit pas laquelle c'est. */
    describe(video) {
      const id = /-(\d{5,25})$/.exec(video.closest('[id^="xgwrapper"]')?.id)?.[1] ??
        (video.closest('[data-e2e="browse-video"], #main-content-video_detail') && /\/video\/(\d+)/.exec(location.pathname)?.[1]);
      if (!id) return null;
      return known.get(id) ?? { id, author: /^\/@([^/]+)\/video\//.exec(location.pathname)?.[1] ?? '', name: '', desc: '' };
    },
  };
}
