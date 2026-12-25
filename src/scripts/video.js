// Qualité vidéo : choix de la meilleure source, puis rendu haute précision par la carte graphique.

/** Le lecteur de TikTok descend souvent en 540p ou 720p. On ne lui laisse que la meilleure version. */
function forceBestSource(isEnabled) {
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
  function process(data) {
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
    return this.url.includes('/api/') ? process(data) : data;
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
    uniform float sharpness, vivid, seed, flip;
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
      float saturation = max(color.r, max(color.g, color.b)) - min(color.r, min(color.g, color.b));
      color = mix(vec3(dot(color, LUMA)), color, 1. + vivid * (1. - clamp(saturation, 0., 1.)));
      // Le tramage évite de recréer des bandes en repassant sur 8 bits.
      float noise = hash(gl_FragCoord.xy + seed) - hash(gl_FragCoord.yx + seed + 71.);
      result = vec4(clamp(color + noise / 255., 0., 1.), 1.);
    }`;

  const refused = new WeakSet();
  let player = null;
  let canvas, gl, gpu, programs, source, targets, upscaler, interpolator;
  let reader = null;
  let video = null;
  let request = 0;
  let layout = null;
  let failures = 0;
  let frames = { seen: 0, missed: 0, last: 0, time: 0, from: 0, bad: 0 };
  /** Ce qu'il a fallu couper parce que le PC ne suivait pas. */
  let shed = { frames: false, ai: false };
  let usesAi = false;

  function initialize() {
    canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
    if (!gl?.getExtension('EXT_color_buffer_float')) throw new Error('webgl');
    canvas.addEventListener('webglcontextlost', () => {
      detach();
      canvas = upscaler = interpolator = null;
      failures++;
    }, { once: true });
    gpu = createGpu(gl);
    programs = { deband: gpu.compile(DEBAND), scale: gpu.compile(SCALE), finish: gpu.compile(FINISH) };
    source = gpu.texture();
    targets = [0, 1, 2].map(() => gpu.target());
    player = createPlayer();
  }

  /** Place le canvas sur les pixels exacts de l'écran : un demi-pixel d'écart suffit à flouter. */
  function place() {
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
    // offsetWidth est arrondi : un écart infime n'est pas une vraie transformation.
    const stretch = box.width / offsetWidth;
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
    const changed = !layout || Object.keys(next).some((key) => next[key] !== layout[key]);
    layout = next;
    return changed;
  }

  /** L'IA ne sert d'office qu'à agrandir : réduire ensuite son image perd en fidélité. */
  function wantsAi(mode, ratio) {
    if (shed.ai || mode === 'off' || (mode === 'auto' && ratio > 0.95)) return false;
    upscaler ??= createUpscaler(gpu, UPSCALE_MODEL);
    return upscaler.isReady(); // La préparation prend un moment : d'ici là, rendu habituel.
  }

  /** Dessine l'image en cours dans `target`, ou dans le canvas s'il vaut null. */
  function paint(target) {
    const { videoWidth, videoHeight } = video;
    const { width, height, ratioX, ratioY } = layout;
    // Envoyée directement à WebGL, la vidéo perd les noirs profonds que le navigateur lui donne
    // à l'écran : l'image paraît délavée. Un canvas 2D conserve exactement ses couleurs.
    reader ??= new OffscreenCanvas(videoWidth, videoHeight).getContext('2d', { alpha: false });
    if (reader.canvas.width !== videoWidth || reader.canvas.height !== videoHeight) {
      Object.assign(reader.canvas, { width: videoWidth, height: videoHeight });
    }
    reader.drawImage(video, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, source);
    // Lève une SecurityError si la vidéo vient d'un autre site sans autorisation.
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, reader.canvas);

    const { sharpness, vivid, ai } = options();
    gpu.draw(programs.deband, { image: source }, targets[0], videoWidth, videoHeight);
    let image = targets[0].textures[0];
    usesAi = wantsAi(ai, Math.min(ratioX, ratioY));
    const factor = usesAi ? 2 : 1;
    if (usesAi) image = upscaler.upscale(image, videoWidth, videoHeight);
    const axis = (x, size, pixels, ratio) =>
      ({ axis: [x, 1 - x], ratio: ratio * factor, origin: (size - pixels * ratio) * factor / 2 });
    gpu.draw(programs.scale, { image, ...axis(1, videoWidth, width, ratioX) }, targets[1], width, videoHeight * factor);
    gpu.draw(programs.scale, { image: targets[1].textures[0], ...axis(0, videoHeight, height, ratioY) }, targets[2], width, height);
    gpu.draw(programs.finish, { image: targets[2].textures[0], sharpness, vivid, seed: Math.random() * 100, flip: target ? 0 : 1 },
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
      paint(null);
    }

    if (canvas.previousSibling !== video) video.after(canvas);
    if (canvas.style.cssText !== layout.applied) {
      canvas.style.cssText = layout.css;
      layout.applied = canvas.style.cssText;
    }
  }

  /** Coupe le plus lourd d'abord. Faux s'il ne reste rien à couper. */
  function lighten() {
    const part = player.isRunning() ? 'frames' : usesAi ? 'ai' : null;
    if (!part) return false;
    shed[part] = true;
    report(part === 'ai' ? 'IA trop lourde' : 'génération d’images trop lourde');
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
      paint(slot.color);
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

  const report = (reason) => console.warn('[TikTok Rust] rendu vidéo :', reason);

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
    // Nouvelle source dans le même lecteur : ne pas laisser l'ancienne image dessus.
    video.addEventListener('emptied', clear);
    observer.observe(video);
    place();
    request = video.requestVideoFrameCallback(onFrame);
    render();
  }

  function visibleArea(element) {
    const box = element.getBoundingClientRect();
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

  let applied = '';

  function update() {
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
    if (key !== applied) shed = { frames: false, ai: false };
    // Une vidéo en pause n'envoie plus d'images : si le canvas a été retiré, on le remet ici.
    if (place() || key !== applied || !canvas.isConnected) safely(render);
    applied = key;
  }

  document.addEventListener('playing', update, true);

  return {
    update,
    isActive: () => !!video && !!canvas?.isConnected,
    /** Redonne sa chance au rendu après un arrêt automatique. */
    retry: () => {
      failures = 0;
      shed = { frames: false, ai: false };
    },
    /** De quoi expliquer dans les paramètres ce qui se passe vraiment. */
    status: () => video && {
      from: [video.videoWidth, video.videoHeight], to: [layout.width, layout.height],
      ai: usesAi, shed, running: player.isRunning(), ...player.stats(),
    },
    sourceSize: () => {
      const { videoWidth = 0, videoHeight = 0 } = video ?? currentVideo() ?? {};
      return videoWidth ? `${videoWidth} × ${videoHeight}` : '';
    },
  };
}
