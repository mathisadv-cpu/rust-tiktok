// Choix et réglage du nettoyage par IA : quel réseau, à quel niveau, et ce que la carte peut tenir.

const CLEAN_LEVELS = ['fast', 'quality', 'ultra'];
/** Temps accordé au nettoyage d'une image, en millisecondes : la moitié d'une image à 60 par seconde. */
const CLEAN_BUDGET = 8;

/** Le meilleur niveau qui tient dans le temps accordé. */
const adviseLevel = (times, budget = CLEAN_BUDGET) => CLEAN_LEVELS.findLast((level) => times[level] <= budget) ?? 'off';

function createEnhancer(gpu, loadModel) {
  const { gl } = gpu;
  const cleaners = new Map();
  let guide = null;
  let pyramids = null;
  let turn = 0;
  let last = null;
  let used = '';

  /** Null tant que le réseau n'est pas arrivé ou que ses programmes se préparent. */
  function cleaner(name) {
    if (!cleaners.has(name)) {
      const packed = loadModel(name);
      if (!packed) return null;
      cleaners.set(name, createCleaner(gpu, packed));
    }
    const found = cleaners.get(name);
    return found.isReady() ? found : null;
  }

  function forget() {
    last = null;
    for (const c of cleaners.values()) c.forget();
  }

  /** `time` : position dans la vidéo, ou null si on redessine la même image. */
  function clean(image, width, height, time, { level, content, multi }) {
    const name = `${content}-${level}`;
    if (last && time === null && last.name === name && last.multi === multi && last.width === width && last.height === height) return last.texture;
    const found = cleaner(name);
    if (!found) return null;
    if (used !== name) forget();
    used = name;
    let motion = null;
    if (multi) {
      guide ??= createInterpolator(gpu);
      if (guide.isReady()) {
        pyramids ??= [guide.createPyramid(), guide.createPyramid()];
        turn = 1 - turn;
        guide.describe(image, width, height, pyramids[turn]);
        const gap = last && time !== null ? time - last.time : -1;
        // Boucle, saut ou autre vidéo : l'image précédente n'a plus de rapport.
        if (gap > 0 && gap < 0.2 && last.multi && last.width === width && last.height === height) {
          motion = guide.follow(pyramids[turn], pyramids[1 - turn]);
        }
      }
    }
    const texture = found.clean(image, motion, width, height);
    last = { name, multi: multi && !!pyramids, width, height, time: time ?? last?.time ?? 0, texture };
    return texture;
  }

  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  /** Attend la carte graphique sans bloquer la page. */
  async function finished() {
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    while (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) await pause(1);
    gl.deleteSync(fence);
  }

  /**
   * Chronomètre chaque niveau sur une image 1080 × 1920, pendant que la vidéo continue :
   * c'est ce que la carte peut faire en plus de tout le reste.
   */
  async function measure() {
    const [width, height] = [1080, 1920];
    const blank = gpu.target(1, { filter: gl.LINEAR });
    const fill = gpu.compile(`#version 300 es
      precision highp float; out vec4 result; void main() { result = vec4(fract(gl_FragCoord.xy * .01), .5, 1); }`);
    const times = {};
    try {
      for (const level of CLEAN_LEVELS) {
        let packed = null;
        for (let i = 0; i < 100 && !(packed = loadModel(`real-${level}`)); i++) await pause(50);
        if (!packed) throw new Error('réseau absent');
        const test = createCleaner(gpu, packed, true);
        try {
          for (let i = 0; i < 300 && !test.isReady(); i++) await pause(20);
          gpu.draw(fill, {}, blank, width, height);
          const first = performance.now();
          test.clean(blank.textures[0], null, width, height); // La première image prépare la mémoire.
          await finished();
          const warmup = performance.now() - first;
          if (warmup > 250) { // Carte beaucoup trop lente : la suite figerait l'app.
            times[level] = warmup;
            break;
          }
          const rounds = [];
          for (let round = 0; round < 9; round++) {
            const start = performance.now();
            for (let i = 0; i < 2; i++) test.clean(blank.textures[0], null, width, height);
            await finished();
            rounds.push((performance.now() - start) / 2);
          }
          times[level] = rounds.sort((a, b) => a - b)[4];
        } finally {
          test.release();
        }
        if (times[level] > CLEAN_BUDGET * 3) break; // Inutile d'insister avec plus lourd.
      }
    } finally {
      gpu.release(blank);
    }
    return times;
  }

  return { clean, forget, measure };
}
