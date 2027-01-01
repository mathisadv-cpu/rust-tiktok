// Qualité vidéo : choix de la meilleure source, puis rendu haute précision par la carte graphique.

/** Le lecteur de TikTok descend souvent en 540p ou 720p. On ne lui laisse que la meilleure version. */
function forceBestSource(isEnabled, onData) {
  const canPlay = (codec) => !!window.MediaSource?.isTypeSupported(`video/mp4; codecs="${codec}"`);
  const hevc = canPlay('hvc1.1.6.L120.90');
  const size = ({ PlayAddr }) => Math.min(PlayAddr?.Width || 0, PlayAddr?.Height || 0);

  function keepBest(node, depth = 0) {
    if (!node || typeof node !== 'object' || depth > 8) return;
    const versions = node.bitrateInfo;
    if (Array.isArray(versions)) {
      const best = versions
        .filter((v) => size(v) && (/^h264/i.test(v.CodecType) || (hevc && /^h265/i.test(v.CodecType))))
        .sort((a, b) => size(b) - size(a) || b.Bitrate - a.Bitrate)[0];
      if (best) node.bitrateInfo = [best];
      return;
    }
    for (const key in node) keepBest(node[key], depth + 1);
  }

  // Une erreur ici ne doit jamais empêcher la page de lire ses données.
  function process(data, url) {
    try {
      onData(data, url);
    } catch {}
    try {
      if (isEnabled()) keepBest(data);
    } catch {}
    return data;
  }

  // Le lecteur repose les mêmes questions à chaque vidéo, et chacune bloque la page un instant.
  if (window.MediaSource) {
    const { isTypeSupported } = MediaSource;
    const answers = new Map();
    MediaSource.isTypeSupported = function (type) {
      if (!answers.has(type)) answers.set(type, isTypeSupported.call(MediaSource, type));
      return answers.get(type);
    };
  }

  const { parse } = JSON;
  JSON.parse = function (source, reviver) {
    const data = parse.call(this, source, reviver);
    return typeof source === 'string' && source.includes('"bitrateInfo"') ? process(data) : data;
  };
  const { json } = Response.prototype;
  Response.prototype.json = async function () {
    const data = await json.call(this);
    return this.url.includes('/api/') ? process(data, this.url) : data;
  };
}

/**
 * TikTok agrandit lui-même les petites vidéos, dans un second canvas que le nôtre recouvre : une
 * centaine de Mo pour une image jamais vue. Sans ce canvas, son lecteur s'en passe de lui-même.
 */
function skipHiddenUpscaler(isHidden) {
  const { transferControlToOffscreen } = HTMLCanvasElement.prototype;
  HTMLCanvasElement.prototype.transferControlToOffscreen = function () {
    if (isHidden() && this.closest('tt-vod-sr-wrap')) throw new DOMException('inutile', 'NotSupportedError');
    return transferControlToOffscreen.call(this);
  };
}

/**
 * Redessine la vidéo en cours dans un canvas posé juste au-dessus d'elle. La vidéo d'origine
 * reste dessous : si quelque chose échoue, on retire le canvas et elle réapparaît.
 */
function createVideoRenderer(options) {
  /** « x4 » : quatre fois plus d'images. « f120 » : 120 images par seconde. */
  function parseRate(choice = '') {
    if (choice === 'screen') return { fps: 1000 };
    const value = Number(choice.slice(1));
    return value ? (choice[0] === 'x' ? { times: value } : { fps: value }) : null;
  }

  const HEADER = `#version 300 es
    precision highp float;
    uniform sampler2D image;
    out vec4 result;
    const vec3 LUMA = vec3(.2126, .7152, .0722);
    float hash(vec2 p) {
      vec3 q = fract(vec3(p.xyx) * .1031);
      q += dot(q, q.yzx + 33.33);
      return fract((q.x + q.y) * q.z);
    }`;

  // 1. Lisse les dégradés en escalier. Un point n'est touché que si tout son voisinage est presque uni.
  const DEBAND = `${HEADER}
    void main() {
      ivec2 p = ivec2(gl_FragCoord.xy), last = textureSize(image, 0) - 1;
      vec3 color = texelFetch(image, p, 0).rgb;
      for (int i = 1; i <= 2; i++) {
        float angle = hash(gl_FragCoord.xy + float(i) * 17.) * 6.2832;
        float radius = (.35 + .65 * hash(gl_FragCoord.yx + float(i) * 41.)) * 12. * float(i);
        ivec2 a = ivec2(vec2(cos(angle), sin(angle)) * radius), b = ivec2(-a.y, a.x);
        vec3 s0 = texelFetch(image, clamp(p + a, ivec2(0), last), 0).rgb;
        vec3 s1 = texelFetch(image, clamp(p - a, ivec2(0), last), 0).rgb;
        vec3 s2 = texelFetch(image, clamp(p + b, ivec2(0), last), 0).rgb;
        vec3 s3 = texelFetch(image, clamp(p - b, ivec2(0), last), 0).rgb;
        vec3 far = max(max(abs(s0 - color), abs(s1 - color)), max(abs(s2 - color), abs(s3 - color)));
        color = mix((s0 + s1 + s2 + s3) * .25, color, step(vec3(2.6 / 255.), far));
      }
      result = vec4(color, 1.);
    }`;

  // 2 et 3. Mise à l'échelle Lanczos, un axe à la fois. Le filtre s'élargit quand on réduit.
  const SCALE = `${HEADER}
    uniform vec2 axis;
    uniform float origin, ratio;
    float lanczos(float x) {
      x = abs(x) * 3.14159265;
      return x < 1e-4 ? 1. : x >= 9.42477796 ? 0. : 3. * sin(x) * sin(x / 3.) / (x * x);
    }
    void main() {
      ivec2 dir = ivec2(axis), p = ivec2(gl_FragCoord.xy), last = textureSize(image, 0) - 1;
      float center = origin + dot(gl_FragCoord.xy, axis) * ratio - .5, first = floor(center);
      float wide = clamp(ratio, 1., 5.);
      int reach = int(ceil(3. * wide));
      vec3 sum = vec3(0.), low = vec3(1e3), high = vec3(-1e3);
      float total = 0.;
      for (int i = 1 - reach; i <= reach; i++) {
        float at = first + float(i), weight = lanczos((at - center) / wide);
        ivec2 q = p * (1 - dir) + int(at) * dir;
        vec3 color = texelFetch(image, clamp(q, ivec2(0), last), 0).rgb;
        sum += color * weight;
        total += weight;
        if (i == 0 || i == 1) { low = min(low, color); high = max(high, color); }
      }
      sum /= total;
      // En agrandissant, Lanczos dessinerait un liseré autour des contours.
      if (ratio < 1.) sum = mix(sum, clamp(sum, low, high), .85);
      result = vec4(sum, 1.);
    }`;

  // 4. Netteté adaptative (principe du CAS d'AMD) sur la luminance seule : les couleurs ne bougent pas.
  const FINISH = `${HEADER}
    uniform sampler2D masses;
    uniform float sharpness, relief, vivid, seed, flip;
    vec3 load(ivec2 p) {
      return clamp(texelFetch(image, clamp(p, ivec2(0), textureSize(image, 0) - 1), 0).rgb, 0., 1.);
    }
    void main() {
      ivec2 p = ivec2(gl_FragCoord.xy);
      if (flip > .5) p.y = textureSize(image, 0).y - 1 - p.y;
      vec3 color = load(p);
      float e = dot(color, LUMA);
      float n = dot(load(p - ivec2(0, 1)), LUMA), s = dot(load(p + ivec2(0, 1)), LUMA);
      float w = dot(load(p - ivec2(1, 0)), LUMA), t = dot(load(p + ivec2(1, 0)), LUMA);
      float low = min(e, min(min(n, s), min(w, t))), high = max(e, max(max(n, s), max(w, t)));
      float contrast = high - low;
      float amount = sqrt(clamp(min(low, 1. - high) / max(high, 1e-4), 0., 1.));
      // Rien sur les zones unies : on n'y ferait ressortir que les défauts de compression.
      amount *= -sharpness * smoothstep(.01, .05, contrast);
      float sharp = (e + (n + s + w + t) * amount) / (1. + 4. * amount);
      sharp = clamp(sharp, low - contrast * .15, high + contrast * .15);
      color += sharp - e;
      if (relief > 0.) {
        vec2 fit = texture(masses, (vec2(p) + .5) / vec2(textureSize(image, 0))).rg;
        float detail = e - (fit.x * e + fit.y);
        // Moins près du noir et du blanc : les noirs restent noirs et rien ne brûle.
        float room = smoothstep(.01, .18, e) * smoothstep(1., .8, e);
        detail *= relief * room / (1. + 6. * abs(detail));
        // On multiplie au lieu d'ajouter : la teinte et la saturation ne bougent pas.
        color *= 1. + detail / max(e, .05);
      }
      float saturation = max(color.r, max(color.g, color.b)) - min(color.r, min(color.g, color.b));
      color = mix(vec3(dot(color, LUMA)), color, 1. + vivid * (1. - clamp(saturation, 0., 1.)));
      // Le tramage évite de recréer des bandes en repassant sur 8 bits.
      float noise = hash(gl_FragCoord.xy + seed) - hash(gl_FragCoord.yx + seed + 71.);
      result = vec4(clamp(color + noise / 255., 0., 1.), 1.);
    }`;

  const refused = new WeakSet();
  let player = null;
  const BENCH_KEY = 'ttr-card';
  /** Au-delà, en millisecondes, une surface qui ne sert plus est rendue. */
  const IDLE = 4000;
  let canvas, gl, gpu, programs, targets,
    source = null,
    painted = 0,
    asleep = true,
    upscaler, interpolator, enhancer, contrast;
  const content = createContentGuess();
  let reader = null;
  let video = null;
  let request = 0;
  let layout = null;
  let failures = 0;
  let frames = { seen: 0, missed: 0, last: 0, time: 0, from: 0, bad: 0 };
  /** Ce qu'il a fallu couper parce que le PC ne suivait pas. */
  let shed = { frames: false, ai: false, clean: 0 };
  let usesAi = false;
  let cleaning = null;
  /** Temps de chaque niveau sur cette carte ; null avant le test. */
  let bench = savedBench();
  let benching = null;

  function initialize() {
    canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
    if (!gl?.getExtension('EXT_color_buffer_float')) throw new Error('webgl');
    canvas.addEventListener('webglcontextlost', () => {
      detach();
      canvas = upscaler = interpolator = enhancer = contrast = source = gpu = null;
      failures++;
    }, { once: true });
    gpu = createGpu(gl);
    programs = { deband: gpu.compile(DEBAND), scale: gpu.compile(SCALE), finish: gpu.compile(FINISH) };
    targets = [gpu.share('full', 1), gpu.target(), gpu.target()];
    enhancer = createEnhancer(gpu, options().loadModel);
    player = createPlayer();
  }

  /** Place le canvas sur les pixels exacts de l'écran : un demi-pixel d'écart suffit à flouter. */
  function place() {
    const view = options().view(video);
    if (view) return placeView(view);
    const box = video.getBoundingClientRect();
    const { videoWidth, videoHeight, offsetWidth, offsetHeight } = video;
    if (!(box.width && box.height && offsetWidth && videoWidth)) return false;
    const style = getComputedStyle(video);
    const scales = [box.width / videoWidth, box.height / videoHeight];
    const fit = style.objectFit;
    const [scaleX, scaleY] = fit === 'fill' ? scales : Array(2).fill(Math[fit === 'cover' ? 'max' : 'min'](...scales));
    const ratio = devicePixelRatio;
    const width = Math.round(Math.min(box.width, videoWidth * scaleX) * ratio);
    const height = Math.round(Math.min(box.height, videoHeight * scaleY) * ratio);
    const snap = (start, length, pixels) => (Math.round((start + length / 2) * ratio - pixels / 2) / ratio - start);
    // Seul l'agrandissement du cadre vaut aussi pour le canvas : TikTok agrandit parfois la vidéo
    // elle-même, comme dans l'aperçu des lives, et le canvas posé à côté n'en hérite pas.
    const around = video.offsetParent;
    // offsetWidth est arrondi : un écart infime n'est pas une vraie transformation.
    const stretch = around?.offsetWidth ? around.getBoundingClientRect().width / around.offsetWidth : 1;
    const zoom = Math.abs(stretch - 1) < 0.01 ? 1 : stretch;
    // La vidéo peut être centrée par une transformation, que offsetLeft ignore.
    const parent = video.offsetParent;
    const frame = (parent ?? document.documentElement).getBoundingClientRect();
    const left = (box.left - frame.left) / zoom - (parent?.clientLeft ?? 0);
    const top = (box.top - frame.top) / zoom - (parent?.clientTop ?? 0);
    const next = {
      width, height,
      ratioX: 1 / (scaleX * ratio), ratioY: 1 / (scaleY * ratio),
      css: `position:absolute;margin:0;padding:0;border:0;max-width:none;max-height:none;pointer-events:none;` +
        `left:${left + snap(box.left, box.width, width) / zoom}px;` +
        `top:${top + snap(box.top, box.height, height) / zoom}px;` +
        `width:${width / ratio / zoom}px;height:${height / ratio / zoom}px;` +
        `border-radius:${style.borderRadius};z-index:${style.zIndex};transform:none;`,
    };
    return setLayout(next);
  }

  function setLayout(next) {
    const changed = !layout || Object.keys(next).some((key) => next[key] !== layout[key]);
    layout = next;
    return changed;
  }

  /** Vidéo tournée ou agrandie par view.js : on ne calcule que ce que son cadre laisse voir. */
  function placeView({ angle, scale, ...box }) {
    const { videoWidth, videoHeight } = video;
    if (!(box.width && box.height && videoWidth)) return false;
    const ratio = devicePixelRatio;
    const lying = angle % 180 !== 0;
    const [roomX, roomY] = lying ? [box.height, box.width] : [box.width, box.height];
    const width = Math.round(Math.min(roomX, videoWidth * scale) * ratio);
    const height = Math.round(Math.min(roomY, videoHeight * scale) * ratio);
    // Le centre est placé pour que les bords, une fois tournés, tombent pile entre deux pixels.
    const center = (start, length, pixels) => (Math.round((start + length / 2) * ratio - pixels / 2) + pixels / 2) / ratio;
    const [shownX, shownY] = lying ? [height, width] : [width, height];
    const frame = (video.offsetParent ?? document.documentElement).getBoundingClientRect();
    return setLayout({
      width, height,
      ratioX: 1 / (scale * ratio), ratioY: 1 / (scale * ratio),
      css: `position:absolute;margin:0;padding:0;border:0;max-width:none;max-height:none;pointer-events:none;` +
        `left:${center(box.left, box.width, shownX) - frame.left - width / ratio / 2}px;` +
        `top:${center(box.top, box.height, shownY) - frame.top - height / ratio / 2}px;` +
        `width:${width / ratio}px;height:${height / ratio}px;` +
        `border-radius:0;z-index:${getComputedStyle(video).zIndex};transform:${angle ? `rotate(${angle}deg)` : 'none'};`,
    });
  }

  /** L'IA ne sert d'office qu'à agrandir : réduire ensuite son image perd en fidélité. */
  function wantsAi(mode, ratio) {
    if (shed.ai || mode === 'off' || (mode === 'auto' && ratio > 0.95)) return false;
    upscaler ??= createUpscaler(gpu, UPSCALE_MODEL);
    return upscaler.isReady(); // La préparation prend un moment : d'ici là, rendu habituel.
  }

  /** Niveau de nettoyage voulu, moins ce qu'il a fallu alléger. */
  function cleanLevel(choice) {
    if (choice === 'auto') {
      if (!bench) test();
      // La génération d'images a besoin de la carte bien plus souvent : on lui laisse de la place.
      choice = bench ? adviseLevel(bench, parseRate(options().frames) && !shed.frames ? CLEAN_BUDGET / 2 : CLEAN_BUDGET) : 'off';
    }
    return CLEAN_LEVELS[CLEAN_LEVELS.indexOf(choice) - shed.clean];
  }

  /** Le test se voit un peu : on garde son résultat une semaine. */
  function savedBench() {
    try {
      const { times, at } = JSON.parse(localStorage.getItem(BENCH_KEY));
      return Date.now() - at < 7 * 24 * 3600 * 1000 ? times : null;
    } catch {
      return null;
    }
  }

  function test() {
    benching ??= enhancer.measure()
      .then((times) => {
        bench = times;
        localStorage.setItem(BENCH_KEY, JSON.stringify({ times, at: Date.now() }));
      })
      .catch((error) => {
        report(error);
        bench ??= {};
      })
      .finally(() => (benching = null));
    return benching;
  }

  /** Dessine l'image en cours dans `target`, ou dans le canvas s'il vaut null. */
  function paint(target, metadata) {
    const { videoWidth, videoHeight } = video;
    const { width, height, ratioX, ratioY } = layout;
    // Envoyée directement à WebGL, la vidéo perd les noirs profonds que le navigateur lui donne
    // à l'écran : l'image paraît délavée. Un canvas 2D conserve exactement ses couleurs.
    reader ??= new OffscreenCanvas(videoWidth, videoHeight).getContext('2d', { alpha: false });
    if (reader.canvas.width !== videoWidth || reader.canvas.height !== videoHeight) {
      Object.assign(reader.canvas, { width: videoWidth, height: videoHeight });
    }
    reader.drawImage(video, 0, 0);
    painted = performance.now();
    asleep = false;
    if (source?.width !== videoWidth || source.height !== videoHeight) {
      gl.deleteTexture(source?.handle ?? null);
      source = { handle: gpu.texture(), width: videoWidth, height: videoHeight };
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, source.handle);
    // Lève une SecurityError si la vidéo vient d'un autre site sans autorisation.
    // Pas de mémoire de taille fixe ici : le navigateur ferait passer chaque image par la RAM.
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, reader.canvas);

    const { sharpness, vivid, ai, clean, contentType, multi, relief, hint } = options();
    // En accéléré, les images passent trop vite pour qu'on les voie, et il y en a bien plus.
    const level = video.playbackRate > 2 ? undefined : cleanLevel(clean);
    let received = source.handle;
    cleaning = null;
    if (level) {
      const type = contentType === 'auto' ? content.guess(video, reader.canvas, videoWidth, videoHeight, hint(video)) : contentType;
      const cleaned = enhancer.clean(source.handle, videoWidth, videoHeight, metadata?.mediaTime ?? null, { level, content: type, multi });
      if (cleaned) {
        received = cleaned;
        cleaning = { level, type };
      }
    }
    gpu.draw(programs.deband, { image: received }, targets[0], videoWidth, videoHeight);
    let image = targets[0].textures[0];
    usesAi = wantsAi(ai, Math.min(ratioX, ratioY));
    const factor = usesAi ? 2 : 1;
    if (usesAi) image = upscaler.upscale(image, videoWidth, videoHeight);
    const axis = (x, size, pixels, ratio) =>
      ({ axis: [x, 1 - x], ratio: ratio * factor, origin: (size - pixels * ratio) * factor / 2 });
    gpu.draw(programs.scale, { image, ...axis(1, videoWidth, width, ratioX) }, targets[1], width, videoHeight * factor);
    gpu.draw(programs.scale, { image: targets[1].textures[0], ...axis(0, videoHeight, height, ratioY) }, targets[2], width, height);
    contrast ??= createLocalContrast(gpu);
    const embossed = relief > 0 && contrast.isReady();
    // Sans relief, n'importe quelle texture convient : elle n'est pas lue.
    const masses = embossed ? contrast.analyze(targets[2].textures[0], width, height) : source.handle;
    gpu.draw(programs.finish, { image: targets[2].textures[0], masses, relief: embossed ? relief : 0, sharpness, vivid, seed: Math.random() * 100, flip: target ? 0 : 1 },
      target, width, height);
  }

  /** `metadata` manque quand on redessine sans nouvelle image. */
  function render(metadata) {
    if (!video.videoWidth || video.readyState < 2 || !layout) return;
    const { width, height } = layout;
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    if (wantsFrames()) player.add(metadata);
    else {
      player.reset();
      paint(null, metadata);
    }

    if (canvas.previousSibling !== video) video.after(canvas);
    if (canvas.style.cssText !== layout.applied) {
      canvas.style.cssText = layout.css;
      layout.applied = canvas.style.cssText;
    }
  }

  /** Coupe le plus lourd d'abord. Faux s'il ne reste rien à couper. */
  function lighten() {
    const part = player.isRunning() ? 'frames' : usesAi ? 'ai' : cleaning ? 'clean' : null;
    if (!part) return false;
    // Le nettoyage descend d'un niveau à la fois, avant de s'arrêter.
    shed[part] = part === 'clean' ? shed.clean + 1 : true;
    report({ frames: 'génération d’images trop lourde', ai: 'agrandissement trop lourd', clean: 'nettoyage trop lourd' }[part]);
    // Le temps que l'effet se voie, on repart d'une mesure neuve.
    Object.assign(frames, { seen: 0, missed: 0, from: 0, bad: 0 });
    return true;
  }

  function wantsFrames() {
    if (shed.frames || !parseRate(options().frames)) return false;
    interpolator ??= createInterpolator(gpu);
    return interpolator.isReady();
  }

  /**
   * Joue les images avec une image de retard, le temps de connaître la suivante, et dessine
   * entre les deux celles qui manquent.
   */
  function createPlayer() {
    const slots = Array.from({ length: 4 }, () => ({ color: gpu.target(1, { filter: gl.LINEAR, format: gl.RGBA8 }) }));
    let queue = [];
    let next = 0;
    let clock = null; // Écart entre l'heure de la vidéo et celle de la page, en secondes.
    let interval = 0;
    let tick = 0;
    let shown = '';
    let pace = { from: 0, drawn: 0, turns: 0, slow: 0 };
    let hertz = 0;
    let rate = 0;

    function reset() {
      cancelAnimationFrame(tick);
      queue = [];
      clock = null;
      tick = interval = rate = 0;
      shown = '';
      pace = { from: 0, drawn: 0, turns: 0, slow: 0 };
    }

    function add(metadata) {
      const { width, height } = layout;
      const last = queue.at(-1);
      const time = metadata?.mediaTime ?? last?.time ?? video.currentTime;
      const gap = last ? time - last.time : 0;
      // Retour en arrière, boucle, longue pause ou fenêtre redimensionnée : on repart de zéro.
      if (!metadata || gap <= 0 || gap > 0.2 || last.color.width !== width || last.color.height !== height) {
        queue = [];
        clock = null;
        shown = '';
      }
      const slot = slots[next++ % slots.length];
      slot.pyramid ??= interpolator.createPyramid();
      slot.motion ??= interpolator.createMotion();
      slot.time = time;
      paint(slot.color, metadata);
      interpolator.describe(slot.color.textures[0], width, height, slot.pyramid);
      const previous = queue.at(-1);
      if (previous) {
        interpolator.measure(previous.pyramid, slot.pyramid, slot.motion);
        interval = interval ? interval + (gap - interval) * 0.15 : gap;
      }
      queue.push(slot);
      if (queue.length > 3) queue.shift();
      if (metadata) {
        const measured = time - metadata.expectedDisplayTime / 1000 * video.playbackRate;
        // Les images arrivent par à-coups : on lisse, sauf après un vrai saut.
        clock = clock === null || Math.abs(measured - clock) > 0.1 ? measured : clock + (measured - clock) * 0.1;
      }
      if (queue.length === 1) show(slot, slot, 0);
      if (!tick) tick = requestAnimationFrame(play);
    }

    function show(from, to, t) {
      const key = `${from.time} ${to.time} ${t.toFixed(3)}`;
      if (key === shown) return;
      shown = key;
      pace.drawn++;
      interpolator.draw(from.color.textures[0], to.color.textures[0], to.motion, t, null, layout.width, layout.height, true);
    }

    function play(now) {
      tick = 0;
      if (!video || !queue.length || !layout) return;
      safely(() => {
        const speed = video.playbackRate;
        // Quelques millisecondes de marge : une image un peu tardive ne doit pas figer la lecture.
        let time = clock === null ? Infinity : clock + now / 1000 * speed - interval - 0.006 * speed;
        let { times, fps } = parseRate(options().frames) ?? { times: 1 };
        // Moins d'images que la vidéo n'en a déjà : autant montrer les siennes.
        // Au ralenti, chaque image dure plus longtemps : il en faut d'autant plus entre deux.
        if (times && speed < 1) times = Math.round(times / speed);
        if (fps && interval && fps <= speed / interval * 1.05) [times, fps] = [1, undefined];
        if (fps) time = Math.floor(time * fps / speed + 0.01) * speed / fps;
        let i = 1;
        while (i < queue.length - 1 && queue[i].time <= time) i++;
        const [from, to] = [queue[i - 1], queue[i]];
        if (to) {
          let t = Math.min(1, Math.max(0, (time - from.time) / (to.time - from.time)));
          if (times) t = Math.floor(t * times + 0.02) / times;
          show(from, to, t);
        }
        watch(now, times, fps);
        const finished = video.paused && queue.at(-1).time <= time;
        if (!finished) tick = requestAnimationFrame(play);
      });
    }

    /** Compte les images vraiment dessinées ; coupe la génération si le compte n'y est pas. */
    function watch(now, times, fps) {
      pace.turns++;
      if (!pace.from || video.paused || now - pace.from > 3000) {
        Object.assign(pace, { from: now, drawn: 0, turns: 0 });
        return;
      }
      const seconds = (now - pace.from) / 1000;
      if (seconds < 1) return;
      const screen = pace.turns / seconds;
      hertz = Math.max(screen, hertz * 0.98);
      rate = pace.drawn / seconds;
      const source = video.playbackRate / (interval || 1);
      const wanted = Math.min(hertz, fps ?? source * times);
      pace.slow = rate < wanted * 0.7 && !document.hidden ? pace.slow + 1 : 0;
      // Page au ralenti : la fréquence de l'écran n'a pas pu être mesurée, mais le retard est évident.
      if (screen < 25) pace.slow++;
      Object.assign(pace, { from: now, drawn: 0, turns: 0 });
      if (pace.slow >= 4) {
        shed.frames = true;
        report('génération d’images trop lourde');
        render();
      }
    }

    return { add, reset, isRunning: () => queue.length > 0, stats: () => ({ rate, hertz, source: interval ? video.playbackRate / interval : 0 }) };
  }

  const report = (reason) => console.warn('[Rust TikTok] rendu vidéo :', reason);

  function safely(action) {
    try {
      action();
    } catch (error) {
      report(error);
      if (video) refused.add(video);
      reader = null; // Une vidéo interdite rend ce canvas illisible pour les suivantes.
      detach();
    }
  }

  /** Un PC trop lent saute des images : mieux vaut alors le rendu normal, fluide. */
  function keepsUp({ presentedFrames, mediaTime }) {
    const now = performance.now();
    const jump = (mediaTime - frames.time) / Math.max(1, video.playbackRate);
    if (frames.last && !document.hidden && jump > 0 && jump < 2) {
      frames.seen++;
      // Quand toute la page rame, le navigateur ne compte aucune perte : on regarde aussi les sauts.
      frames.missed += Math.max(0, presentedFrames - frames.last - 1, Math.round(jump / 0.07) - 1);
    }
    Object.assign(frames, { last: presentedFrames, time: mediaTime });
    frames.from ||= now;
    if (now - frames.from < 3000) return true;
    const lost = frames.missed / (frames.missed + frames.seen || 1);
    frames.bad = lost > 0.17 && video.playbackRate <= 1 ? frames.bad + (lost > 0.5 ? 2 : 1) : 0;
    Object.assign(frames, { seen: 0, missed: 0, from: now });
    return frames.bad < 3;
  }

  function onFrame(_, metadata) {
    if (!video) return;
    request = video.requestVideoFrameCallback(onFrame);
    if (!keepsUp(metadata) && !lighten()) {
      report('images perdues');
      failures = 3;
      detach();
      return;
    }
    safely(() => render(metadata));
  }

  const observer = new ResizeObserver(() => video && safely(() => place() && render()));
  function clear() {
    canvas?.remove();
    player?.reset();
    enhancer?.forget();
  }

  function detach() {
    if (!video) return;
    video.cancelVideoFrameCallback(request);
    video.removeEventListener('emptied', clear);
    observer.disconnect();
    clear();
    player?.reset();
    video = null;
    layout = null;
  }

  function attach(next) {
    detach();
    if (!canvas) initialize();
    video = next;
    frames = { seen: 0, missed: 0, last: 0, time: 0, from: 0, bad: 0 };
    enhancer.forget();
    // Nouvelle source dans le même lecteur : ne pas laisser l'ancienne image dessus.
    video.addEventListener('emptied', clear);
    observer.observe(video);
    place();
    request = video.requestVideoFrameCallback(onFrame);
    render();
  }

  function visibleArea(element) {
    const view = options().view(element);
    // Une vidéo agrandie déborde de son cadre, qui la coupe.
    const box = view ? new DOMRect(view.left, view.top, view.width, view.height) : element.getBoundingClientRect();
    return Math.max(0, Math.min(box.right, innerWidth) - Math.max(box.left, 0)) *
      Math.max(0, Math.min(box.bottom, innerHeight) - Math.max(box.top, 0));
  }

  function currentVideo() {
    let best = null;
    let area = 400; // Les aperçus au survol n'en valent pas la peine.
    for (const candidate of document.querySelectorAll('video')) {
      if (refused.has(candidate) || candidate.readyState < 2) continue;
      // À défaut de lecture en cours, on garde la vidéo mise en pause.
      const visible = visibleArea(candidate) * (candidate.paused ? 0.01 : 1);
      if (visible > area) [best, area] = [candidate, visible];
    }
    return best;
  }

  /**
   * Rend la mémoire de la carte graphique. L'image affichée reste dans le canvas : en pause, derrière
   * le menu ou fenêtre réduite, le reste ne sert à rien et se recrée en une image.
   */
  function rest() {
    if (!gpu || asleep || benching) return;
    if (performance.now() - painted < IDLE) {
      // Lecture en cours : seulement ce que cette vidéo n'utilise pas, comme un autre réseau.
      if (gpu.sweep(IDLE)) enhancer.forget();
      return;
    }
    asleep = true;
    player.reset();
    enhancer.forget();
    gpu.sweep(0);
    gl.deleteTexture(source?.handle ?? null);
    source = reader = null;
    if (!video) Object.assign(canvas, { width: 1, height: 1 });
    gl.flush();
  }

  let applied = '';

  function update() {
    rest();
    if (document.hidden) return;
    const { enabled, ...look } = options();
    const wanted = enabled && failures < 3 ? currentVideo() : null;
    if (wanted !== video) {
      if (!wanted) detach();
      else {
        try {
          attach(wanted);
        } catch (error) {
          report(error);
          refused.add(wanted);
          reader = null;
          if (!programs?.finish) failures = 3;
          detach();
        }
      }
      return;
    }
    if (!video) return;
    const key = JSON.stringify(look);
    if (key !== applied) shed = { frames: false, ai: false, clean: 0 };
    // Une vidéo en pause n'envoie plus d'images : si le canvas a été retiré, on le remet ici.
    if (place() || key !== applied || !canvas.isConnected) safely(render);
    applied = key;
  }

  document.addEventListener('playing', update, true);

  /** L'image de `target` à sa taille d'origine, avec le rendu amélioré s'il est actif. */
  function capture(target) {
    const { videoWidth: width, videoHeight: height } = target;
    if (!width || target.readyState < 2) return null;
    const picture = new OffscreenCanvas(width, height);
    const context = picture.getContext('2d', { alpha: false });
    if (target === video && layout) {
      const shown = layout;
      try {
        layout = { ...shown, width, height, ratioX: 1, ratioY: 1 };
        Object.assign(canvas, { width, height });
        paint(null, null);
        context.drawImage(canvas, 0, 0);
        return picture;
      } catch (error) {
        report(error);
      } finally {
        layout = shown;
        safely(render);
      }
    }
    context.drawImage(target, 0, 0);
    return picture;
  }

  return {
    update,
    capture,
    isActive: () => !!video && !!canvas?.isConnected,
    /** Redonne sa chance au rendu après un arrêt automatique. */
    retry: () => {
      failures = 0;
      shed = { frames: false, ai: false, clean: 0 };
    },
    /** Chronomètre la carte graphique ; null si le rendu n'a pas encore démarré. */
    test: () => (gpu ? test().then(() => ({ times: bench, advice: adviseLevel(bench) })) : null),
    /** De quoi expliquer dans les paramètres ce qui se passe vraiment. */
    status: () => video && {
      from: [video.videoWidth, video.videoHeight], to: [layout.width, layout.height],
      ai: usesAi, cleaning, bench, shed, running: player.isRunning(), ...player.stats(),
    },
    sourceSize: () => {
      const { videoWidth = 0, videoHeight = 0 } = video ?? currentVideo() ?? {};
      return videoWidth ? `${videoWidth} × ${videoHeight}` : '';
    },
  };
}
