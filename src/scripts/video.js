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
    uniform float sharpness, vivid, seed;
    vec3 load(ivec2 p) {
      return clamp(texelFetch(image, clamp(p, ivec2(0), textureSize(image, 0) - 1), 0).rgb, 0., 1.);
    }
    void main() {
      ivec2 p = ivec2(gl_FragCoord.xy);
      p.y = textureSize(image, 0).y - 1 - p.y;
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

  const VERTEX = `#version 300 es
    void main() { gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2. - 1., 0, 1); }`;

  const refused = new WeakSet();
  let canvas, gl, programs, source, targets;
  let reader = null;
  let video = null;
  let request = 0;
  let layout = null;
  let failures = 0;
  let frames = { seen: 0, missed: 0, last: 0, bad: 0 };

  function compile(fragment) {
    const program = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('shader');
    const uniforms = {};
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const { name } = gl.getActiveUniform(program, i);
      uniforms[name] = gl.getUniformLocation(program, name);
    }
    return { program, uniforms };
  }

  function createTexture() {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, name, gl.NEAREST);
    for (const name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, name, gl.CLAMP_TO_EDGE);
    return texture;
  }

  function initialize() {
    canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
    if (!gl?.getExtension('EXT_color_buffer_float')) throw new Error('webgl');
    canvas.addEventListener('webglcontextlost', () => {
      detach();
      canvas = null;
      failures++;
    }, { once: true });
    programs = { deband: compile(DEBAND), scale: compile(SCALE), finish: compile(FINISH) };
    source = createTexture();
    targets = [0, 1, 2].map(() => ({ texture: createTexture(), buffer: gl.createFramebuffer(), width: 0, height: 0 }));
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

  function draw({ program, uniforms }, input, target, width, height, values) {
    if (target && (target.width !== width || target.height !== height)) {
      gl.bindTexture(gl.TEXTURE_2D, target.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.texture, 0);
      Object.assign(target, { width, height });
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.buffer ?? null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(program);
    gl.bindTexture(gl.TEXTURE_2D, input);
    for (const [name, value] of Object.entries(values)) {
      if (Array.isArray(value)) gl.uniform2fv(uniforms[name], value);
      else gl.uniform1f(uniforms[name], value);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function render() {
    const { videoWidth, videoHeight } = video;
    if (!videoWidth || video.readyState < 2 || !layout) return;
    const { width, height, ratioX, ratioY } = layout;
    // Envoyée directement à WebGL, la vidéo perd les noirs profonds que le navigateur lui donne
    // à l'écran : l'image paraît délavée. Un canvas 2D conserve exactement ses couleurs.
    reader ??= new OffscreenCanvas(videoWidth, videoHeight).getContext('2d', { alpha: false });
    if (reader.canvas.width !== videoWidth || reader.canvas.height !== videoHeight) {
      Object.assign(reader.canvas, { width: videoWidth, height: videoHeight });
    }
    reader.drawImage(video, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, source);
    // Lève une SecurityError si la vidéo vient d'un autre site sans autorisation.
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, reader.canvas);
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });

    const start = (size, pixels, ratio) => (size - pixels * ratio) / 2;
    const { sharpness, vivid } = options();
    draw(programs.deband, source, targets[0], videoWidth, videoHeight, {});
    draw(programs.scale, targets[0].texture, targets[1], width, videoHeight,
      { axis: [1, 0], ratio: ratioX, origin: start(videoWidth, width, ratioX) });
    draw(programs.scale, targets[1].texture, targets[2], width, height,
      { axis: [0, 1], ratio: ratioY, origin: start(videoHeight, height, ratioY) });
    draw(programs.finish, targets[2].texture, null, width, height,
      { sharpness, vivid, seed: Math.random() * 100 });

    if (canvas.previousSibling !== video) video.after(canvas);
    if (canvas.style.cssText !== layout.applied) {
      canvas.style.cssText = layout.css;
      layout.applied = canvas.style.cssText;
    }
  }

  const report = (reason) => console.warn('[TikTok Rust] rendu vidéo arrêté :', reason);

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
  function keepsUp({ presentedFrames }) {
    if (frames.last && !document.hidden) {
      frames.seen++;
      frames.missed += Math.max(0, presentedFrames - frames.last - 1);
    }
    frames.last = presentedFrames;
    if (frames.seen < 150) return true;
    frames.bad = frames.missed > 30 && video.playbackRate <= 1 ? frames.bad + 1 : 0;
    Object.assign(frames, { seen: 0, missed: 0 });
    return frames.bad < 3;
  }

  function onFrame(_, metadata) {
    if (!video) return;
    request = video.requestVideoFrameCallback(onFrame);
    if (!keepsUp(metadata)) {
      report('images perdues');
      failures = 3;
      detach();
      return;
    }
    safely(render);
  }

  const observer = new ResizeObserver(() => video && safely(() => place() && render()));
  const clear = () => canvas?.remove();

  function detach() {
    if (!video) return;
    video.cancelVideoFrameCallback(request);
    video.removeEventListener('emptied', clear);
    observer.disconnect();
    clear();
    video = null;
    layout = null;
  }

  function attach(next) {
    detach();
    if (!canvas) initialize();
    video = next;
    frames = { seen: 0, missed: 0, last: 0, bad: 0 };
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
    // Une vidéo en pause n'envoie plus d'images : si le canvas a été retiré, on le remet ici.
    if (place() || key !== applied || !canvas.isConnected) safely(render);
    applied = key;
  }

  document.addEventListener('playing', update, true);

  return {
    update,
    isActive: () => !!video && !!canvas?.isConnected,
    /** Redonne sa chance au rendu après un arrêt automatique. */
    retry: () => (failures = 0),
    sourceSize: () => {
      const { videoWidth = 0, videoHeight = 0 } = video ?? currentVideo() ?? {};
      return videoWidth ? `${videoWidth} × ${videoHeight}` : '';
    },
  };
}
