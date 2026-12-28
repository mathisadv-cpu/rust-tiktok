// Devine si une vidéo est dessinée (anime, dessin animé) ou filmée, pour choisir le bon réseau.

function createContentGuess() {
  const DRAWN = /#?\b(anime|animes|manga|manhwa|animeedit\w*|animeworld|otaku|amv|cartoon|waifu|naruto|onepiece|jujutsu\w*|jjk|demonslayer|bluelock|dragonball|dbz|hxh|hunterxhunter|deathnote|attackontitan|aot|chainsawman|sololeveling|haikyuu|myheroacademia|mha|berserk|bleach|genshin\w*|ghibli|webtoon)\b/i;
  const SIZE = 128;
  const votes = new WeakMap();
  const sample = new OffscreenCanvas(SIZE, SIZE).getContext('2d', { willReadFrequently: true, alpha: false });

  /** Un dessin a de grands aplats presque sans grain, entre des contours francs. */
  function measure(source, width, height) {
    let flat = 0;
    let edges = 0;
    let count = 0;
    // Des morceaux à taille réelle : réduire l'image effacerait le grain qu'on cherche.
    for (const [x, y] of [[0.25, 0.3], [0.7, 0.3], [0.5, 0.5], [0.3, 0.7], [0.7, 0.72]]) {
      sample.drawImage(source, Math.round(x * width - SIZE / 2), Math.round(y * height - SIZE / 2), SIZE, SIZE, 0, 0, SIZE, SIZE);
      const { data } = sample.getImageData(0, 0, SIZE, SIZE);
      const light = (i) => data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722;
      for (let row = 2; row < SIZE - 2; row += 2) for (let column = 2; column < SIZE - 2; column += 2) {
        const i = (row * SIZE + column) * 4;
        const here = light(i);
        if (here < 10 || here > 245) continue; // Bandes noires et zones brûlées ne disent rien.
        const change = Math.abs(light(i + 8) - here) + Math.abs(light(i + SIZE * 8) - here);
        if (change < 1.6) flat++;
        else if (change > 45) edges++;
        count++;
      }
    }
    return count > 2000 ? { flat: flat / count, edges: edges / count } : null;
  }

  return {
    measure,
    /** `hint` : la description de la vidéo. Le choix est figé après quelques images : en changer se verrait. */
    guess(key, source, width, height, hint) {
      let vote = votes.get(key);
      if (!vote || vote.hint !== hint) votes.set(key, vote = { hint, drawn: 0, seen: 0 });
      if (DRAWN.test(hint)) return 'anime';
      if (vote.seen < 5) {
        const stats = measure(source, width, height);
        if (stats) {
          vote.seen++;
          vote.drawn += stats.flat > CONTENT_LIMITS.flat && stats.edges > CONTENT_LIMITS.edges ? 1 : 0;
        }
      }
      return vote.drawn * 2 > vote.seen ? 'anime' : 'real';
    },
  };
}
const CONTENT_LIMITS = { flat: 0.4, edges: 0.025 };
