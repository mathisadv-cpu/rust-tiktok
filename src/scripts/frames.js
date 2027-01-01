// Génération d'images : mesure le mouvement entre deux images, puis dessine celles du milieu.

function createInterpolator(gpu) {
  const { gl } = gpu;
  const HEADER = '#version 300 es\nprecision highp float;\nprecision highp sampler2D;\n';

  /** Côté le plus court, en pixels, de l'image où le mouvement est mesuré. */
  const FINEST = 270;
  const LEVELS = 6;

  // Luminance réduite. Le filtre linéaire lit quatre points d'un coup.
  const REDUCE = gpu.compile(`${HEADER}
    uniform sampler2D image;
    uniform vec2 size;
    uniform float color;
    out vec4 result;
    void main() {
      vec2 at = gl_FragCoord.xy / size, spread = .25 / size;
      vec4 sum = texture(image, at + spread * vec2(-1, -1)) + texture(image, at + spread * vec2(1, -1))
        + texture(image, at + spread * vec2(-1, 1)) + texture(image, at + spread);
      sum *= .25;
      result = vec4(color > .5 ? dot(sum.rgb, vec3(.2126, .7152, .0722)) : sum.r, 0, 0, 1);
    }`);

  // Mouvement de `from` vers `to`, en fraction d'image. On compare de petits blocs à plusieurs
  // endroits plausibles : ce qu'ont trouvé les voisins au niveau précédent, l'immobilité, puis tout autour.
  const SEARCH = gpu.compile(`${HEADER}
    uniform sampler2D from, to, guess;
    uniform vec2 size;
    uniform float first, reach;
    out vec4 result;
    vec2 at, texel;
    float block[25];
    float mean;

    float cost(vec2 motion) {
      float values[25];
      float other = 0.;
      for (int i = 0; i < 25; i++) {
        values[i] = texture(to, at + motion + vec2(i % 5 - 2, i / 5 - 2) * texel).r;
        other += values[i];
      }
      other /= 25.;
      // Écart de texture surtout, et un peu de luminosité : un flash ne doit pas passer pour un mouvement.
      float sum = 0.;
      for (int i = 0; i < 25; i++) {
        float d = values[i] - block[i];
        sum += .35 * abs(d) + .65 * abs(d - other + mean);
      }
      vec2 end = abs(at + motion - .5);
      return sum / 25. + .05 * step(.5, max(end.x, end.y));
    }

    void main() {
      at = gl_FragCoord.xy / size;
      texel = 1. / size;
      mean = 0.;
      for (int i = 0; i < 25; i++) {
        block[i] = texture(from, at + vec2(i % 5 - 2, i / 5 - 2) * texel).r;
        mean += block[i];
      }
      mean /= 25.;

      vec2 best = vec2(0), middle = vec2(0);
      float lowest = cost(best) - .0015;
      if (first < .5) {
        vec2 wide = 1. / vec2(textureSize(guess, 0));
        middle = texture(guess, at).xy;
        for (int i = 0; i < 9; i++) {
          vec2 candidate = texture(guess, at + vec2(i % 3 - 1, i / 3 - 1) * wide * 1.5).xy;
          float c = cost(candidate) + .0015 * min(length((candidate - middle) * size), 4.);
          if (c < lowest) { lowest = c; best = candidate; }
        }
      }
      for (float s = reach; s > .2; s *= .5) {
        vec2 center = best;
        for (int i = 0; i < 9; i++) {
          if (i == 4) continue;
          vec2 candidate = center + vec2(i % 3 - 1, i / 3 - 1) * s * texel;
          float c = cost(candidate) + .0006 * s;
          if (c < lowest) { lowest = c; best = candidate; }
        }
      }
      result = vec4(best, lowest, 1);
    }`);

  // Un vecteur isolé est une erreur : on garde celui qui s'accorde le mieux avec ses voisins.
  const SMOOTH = gpu.compile(`${HEADER}
    uniform sampler2D image;
    out vec4 result;
    void main() {
      ivec2 p = ivec2(gl_FragCoord.xy), last = textureSize(image, 0) - 1;
      vec3 near[9];
      for (int i = 0; i < 9; i++) near[i] = texelFetch(image, clamp(p + ivec2(i % 3 - 1, i / 3 - 1), ivec2(0), last), 0).xyz;
      float lowest = 1e9;
      vec3 best = near[4];
      for (int i = 0; i < 9; i++) {
        float sum = 0.;
        for (int j = 0; j < 9; j++) sum += distance(near[i].xy, near[j].xy);
        if (i == 4) sum *= .9;
        if (sum < lowest) { lowest = sum; best = near[i]; }
      }
      result = vec4(best.xy, near[4].z, 1);
    }`);

  // Assemble les deux sens, et note partout si l'aller et le retour se contredisent.
  const PAIR = gpu.compile(`${HEADER}
    uniform sampler2D forward, backward;
    layout(location = 0) out vec4 motion;
    layout(location = 1) out vec4 trust;
    void main() {
      vec2 size = vec2(textureSize(forward, 0)), at = gl_FragCoord.xy / size;
      vec3 f = texture(forward, at).xyz, b = texture(backward, at).xyz;
      float ef = length((f.xy + texture(backward, at + f.xy).xy) * size);
      float eb = length((b.xy + texture(forward, at + b.xy).xy) * size);
      motion = vec4(f.xy, b.xy);
      // Confiances aller et retour, puis de quoi repérer un changement de plan.
      trust = vec4(exp(-ef * .7 - f.z * 12.), exp(-eb * .7 - b.z * 12.), step(.045, max(f.z, b.z)), 1);
    }`);

  const DRAW = gpu.compile(`${HEADER}
    uniform sampler2D before, after, motion, trust;
    uniform float t, flip;
    uniform vec2 size;
    out vec4 result;
    vec2 pixel;

    // Catmull-Rom en 5 lectures : un simple filtre linéaire rendrait une image sur deux plus floue.
    vec3 read(sampler2D image, vec2 at) {
      vec2 p = at * size, c = floor(p - .5) + .5, f = p - c;
      vec2 w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f);
      vec2 w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f);
      vec2 w12 = w1 + w2, p0 = (c - 1.) * pixel, p3 = (c + 2.) * pixel, p12 = (c + w2 / w12) * pixel;
      vec4 sum = vec4(texture(image, vec2(p12.x, p0.y)).rgb, 1.) * w12.x * w0.y;
      sum += vec4(texture(image, vec2(p0.x, p12.y)).rgb, 1.) * w0.x * w12.y;
      sum += vec4(texture(image, p12).rgb, 1.) * w12.x * w12.y;
      sum += vec4(texture(image, vec2(p3.x, p12.y)).rgb, 1.) * w3.x * w12.y;
      sum += vec4(texture(image, vec2(p12.x, p3.y)).rgb, 1.) * w12.x * w3.y;
      return sum.rgb / sum.a;
    }

    void main() {
      pixel = 1. / size;
      vec2 at = gl_FragCoord.xy * pixel, view = at;
      if (flip > .5) at.y = 1. - at.y;
      bool late = t >= .5;
      // Changement de plan : rien à inventer, on montre l'image la plus proche.
      if (t <= 0. || t >= 1. || textureLod(trust, vec2(.5), 20.).z > .45) {
        result = vec4(late ? texture(after, at).rgb : texture(before, at).rgb, 1.);
        return;
      }
      // D'où vient ce point ? On remonte le mouvement de chaque image jusqu'à lui.
      vec2 a = at, b = at;
      for (int i = 0; i < 3; i++) {
        a = at - t * texture(motion, a).xy;
        b = at - (1. - t) * texture(motion, b).zw;
      }
      vec2 f = texture(motion, a).xy, g = texture(motion, b).zw;
      vec3 a1 = read(before, a), a2 = read(after, a + f), b1 = read(after, b), b2 = read(before, b + g);
      vec2 sure = vec2(texture(trust, a).x, texture(trust, b).y);
      sure *= exp(-9. * vec2(dot(abs(a1 - a2), vec3(1. / 3.)), dot(abs(b1 - b2), vec3(1. / 3.))));
      sure = sure * sure + 1e-5;
      vec3 moved = (mix(a1, a2, t) * sure.x + mix(b2, b1, t) * sure.y) / (sure.x + sure.y);

      // Texte et logos incrustés : ce qui n'a pas bougé reste net et à sa place.
      vec3 still0 = texture(before, at).rgb, still1 = texture(after, at).rgb;
      float change = 0.;
      for (int i = 0; i < 9; i++) {
        vec2 q = at + vec2(i % 3 - 1, i / 3 - 1) * pixel * 1.5;
        change = max(change, dot(abs(texture(before, q).rgb - texture(after, q).rgb), vec3(1. / 3.)));
      }
      float fixedPart = 1. - smoothstep(.012, .035, change);

      // Mouvement introuvable alentour (texte remplacé, objet qui surgit) : la vraie image la plus proche.
      float known = max(textureLod(trust, a, 2.).x, textureLod(trust, b, 2.).y);
      moved = mix(late ? still1 : still0, moved, smoothstep(.05, .2, known));
      result = vec4(mix(moved, mix(still0, still1, t), fixedPart), 1.);
    }`);

  const linear = { filter: gl.LINEAR };
  const flows = [0, 1].map(() => Array.from({ length: LEVELS }, () => [gpu.target(1, linear), gpu.target(1, linear)]));

  function search(from, to, way) {
    let guess = null;
    for (let i = LEVELS - 1; i >= 0; i--) {
      const { width, height, textures } = from[i];
      const [raw, clean] = flows[way][i];
      gpu.draw(SEARCH, {
        from: textures[0], to: to[i].textures[0], guess: guess ?? textures[0],
        size: [width, height], first: guess ? 0 : 1, reach: guess ? 1 : 4,
      }, raw, width, height);
      gpu.draw(SMOOTH, { image: raw.textures[0] }, clean, width, height);
      guess = clean.textures[0];
    }
    return guess;
  }

  return {
    isReady: () => gpu.isReady([REDUCE, SEARCH, SMOOTH, PAIR, DRAW]),
    /** Luminances réduites d'une image, à garder tant qu'elle sert. */
    createPyramid: () => Array.from({ length: LEVELS }, () => gpu.target(1, linear)),
    createMotion: () => gpu.target(2, { ...linear, levels: true }),

    describe(image, width, height, pyramid) {
      const scale = Math.min(1, FINEST / Math.min(width, height));
      let input = image;
      let steps = [Math.round(width * scale), Math.round(height * scale)];
      pyramid.forEach((level, i) => {
        gpu.draw(REDUCE, { image: input, size: steps, color: i ? 0 : 1 }, level, ...steps);
        input = level.textures[0];
        steps = steps.map((n) => Math.max(8, Math.ceil(n / 2)));
      });
    },

    /** Mouvement dans un seul sens : où retrouver dans `to` chaque point de `from`. */
    follow: (from, to) => search(from, to, 0),

    measure(before, after, motion) {
      const forward = search(before, after, 0);
      const backward = search(after, before, 1);
      const { width, height } = before[0];
      gpu.draw(PAIR, { forward, backward }, motion, width, height);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, motion.textures[1]);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST);
      gl.generateMipmap(gl.TEXTURE_2D);
    },

    /** Image à l'instant `t`, entre 0 (avant) et 1 (après). */
    draw(before, after, motion, t, target, width, height, flip = false) {
      gpu.draw(DRAW, {
        before, after, motion: motion.textures[0], trust: motion.textures[1], t, flip: flip ? 1 : 0, size: [width, height],
      }, target, width, height);
    },
  };
}
