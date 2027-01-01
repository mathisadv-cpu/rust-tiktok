// Nettoyage de la compression par réseau de neurones, exécuté en WebGL2.
//
// Le réseau travaille sur des blocs de 2x2 points et nettoie une image à la fois. Le résultat est
// ensuite mélangé à celui de l'image précédente, recalé, là où les deux concordent : les défauts
// changent à chaque image alors que la scène, elle, ne bouge pas.

/** Lit un réseau empaqueté par tools/train/export.py : nombres sur 16 bits, en base64. */
function readCleaner(packed) {
  const bytes = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
  const [sets, depth] = bytes; // Ensembles de 16 valeurs par point, et nombre de couches.
  const halves = new Uint16Array(bytes.buffer, 2);
  let at = 0;
  const half = () => {
    const bits = halves[at++];
    const exponent = (bits >> 10) & 31;
    const fraction = bits & 1023;
    const size = exponent ? 2 ** (exponent - 15) * (1 + fraction / 1024) : 2 ** -24 * fraction;
    return bits & 0x8000 ? -size : size;
  };
  // Une matrice 4x4 par point du voisinage, texture lue et texture écrite ; puis les constantes.
  const layer = (points, inputs, outputs) => Float32Array.from({ length: (points * inputs * 4 + 1) * outputs * 4 }, half);
  const each = (make) => Array.from({ length: sets }, make);
  return {
    sets, depth,
    head: each(() => layer(9, 3, 4)),
    body: Array.from({ length: depth }, () => each(() => layer(9, 4, 4))),
    tail: layer(1, sets * 4, 3),
  };
}

/**
 * Un seul réseau sert à la fois : ils partagent leurs surfaces de travail. `alone` en donne de
 * séparées, pour le test qui tourne pendant la lecture.
 */
function createCleaner(gpu, packed, alone = false) {
  const { gl } = gpu;
  const { sets, depth, head, body, tail } = readCleaner(packed);
  const HEADER = '#version 300 es\nprecision highp float;\nprecision highp sampler2D;\n';
  const list = (count, line) => Array.from({ length: count }, (_, i) => line(i)).join('\n');
  const inputs = (count) => list(count, (i) => `uniform sampler2D image${i};`);
  const outputs = (count) => list(count, (i) => `layout(location = ${i}) out vec4 result${i};`);

  /** Les poids sont dans un bloc : toutes les couches d'une même forme partagent un programme. */
  const convolution = (points, from, to, { active, residual } = {}) => gpu.compile(`${HEADER}${inputs(from)}${outputs(to)}
    layout(std140) uniform Weights { mat4 weights[${points * from * to}]; vec4 bias[${to}]; };
    void main() {
      ivec2 p = ivec2(gl_FragCoord.xy), last = textureSize(image0, 0) - 1;
      vec4 v;
      ${list(to, (o) => `result${o} = bias[${o}]${residual ? ` + texelFetch(image${o}, p, 0)` : ''};`)}
      ${list(points, (k) => `{ ivec2 q = ${points === 1 ? 'p' : `clamp(p + ivec2(${k % 3 - 1}, ${Math.floor(k / 3) - 1}), ivec2(0), last)`};
        ${list(from, (s) => `v = texelFetch(image${s}, q, 0);${active ? ' v = max(v, 0.);' : ''}
          ${list(to, (o) => `result${o} += weights[${(k * from + s) * to + o}] * v;`)}`)} }`)}
    }`);

  const programs = {
    split: gpu.compile(`${HEADER}
      uniform sampler2D image;
      ${outputs(3)}
      void main() {
        ivec2 p = ivec2(gl_FragCoord.xy) * 2, last = textureSize(image, 0) - 1;
        vec3 a = texelFetch(image, min(p, last), 0).rgb, b = texelFetch(image, min(p + ivec2(1, 0), last), 0).rgb;
        vec3 c = texelFetch(image, min(p + ivec2(0, 1), last), 0).rgb, d = texelFetch(image, min(p + 1, last), 0).rgb;
        result0 = vec4(a.r, b.r, c.r, d.r); result1 = vec4(a.g, b.g, c.g, d.g); result2 = vec4(a.b, b.b, c.b, d.b);
      }`),
    // L'image précédente, là où le mouvement l'a menée, et l'écart avec celle-ci.
    follow: gpu.compile(`${HEADER}
      uniform sampler2D image, last, motion;
      uniform vec2 size;
      out vec4 result;
      void main() {
        vec2 pixel = 1. / size, p = gl_FragCoord.xy;
        p += texture(motion, p * pixel).xy * size;
        vec2 c = floor(p - .5) + .5, f = p - c;
        vec2 w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f);
        vec2 w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f);
        vec2 w12 = w1 + w2, p0 = (c - 1.) * pixel, p3 = (c + 2.) * pixel, p12 = (c + w2 / w12) * pixel;
        vec4 sum = vec4(texture(last, vec2(p12.x, p0.y)).rgb, 1.) * w12.x * w0.y;
        sum += vec4(texture(last, vec2(p0.x, p12.y)).rgb, 1.) * w0.x * w12.y;
        sum += vec4(texture(last, p12).rgb, 1.) * w12.x * w12.y;
        sum += vec4(texture(last, vec2(p3.x, p12.y)).rgb, 1.) * w3.x * w12.y;
        sum += vec4(texture(last, vec2(p12.x, p3.y)).rgb, 1.) * w12.x * w3.y;
        vec3 color = clamp(sum.rgb / sum.a, 0., 1.);
        vec3 gap = abs(color - texelFetch(image, ivec2(gl_FragCoord.xy), 0).rgb);
        result = vec4(color, (gap.r + gap.g + gap.b) / 3.);
      }`),
    steady: gpu.compile(`${HEADER}
      uniform sampler2D image, moved;
      out vec4 result;
      void main() {
        ivec2 p = ivec2(gl_FragCoord.xy), edge = textureSize(image, 0) - 1;
        float gap = 0.;
        for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) gap += texelFetch(moved, clamp(p + ivec2(x, y), ivec2(0), edge), 0).a;
        gap /= 25. * .01;
        vec3 now = texelFetch(image, p, 0).rgb;
        result = vec4(mix(now, texelFetch(moved, p, 0).rgb, .6 * exp(-gap * gap)), 1.);
      }`),
    head: convolution(9, 3, 4),
    body: convolution(9, 4, 4, { active: true, residual: true }),
    tail: convolution(1, sets * 4, 3, { active: true }),
    // Le réseau ne calcule que la correction à apporter à l'image reçue.
    join: gpu.compile(`${HEADER}
      uniform sampler2D image, r, g, b;
      out vec4 result;
      void main() {
        ivec2 p = ivec2(gl_FragCoord.xy), q = p / 2;
        int i = (p.x & 1) + 2 * (p.y & 1);
        vec3 fix = vec3(texelFetch(r, q, 0)[i], texelFetch(g, q, 0)[i], texelFetch(b, q, 0)[i]);
        result = vec4(clamp(texelFetch(image, p, 0).rgb + fix, 0., 1.), 1.);
      }`),
  };

  const blocks = { head: head.map(gpu.block), body: body.map((layer) => layer.map(gpu.block)), tail: gpu.block(tail) };
  const surface = (name, count, options) => (alone ? gpu.target(count, options) : gpu.share(name, count, options));
  const now = surface('clean-now', 3);
  const fixed = surface('clean-fixed', 1);
  // Libre dès la fin du nettoyage : l'étape suivante du rendu s'en sert aussi.
  const moved = surface('full', 1);
  // Une couche écrit dans une banque en lisant l'autre.
  const banks = [0, 1].map((bank) => head.map((_, set) => surface(`clean-${bank}-${set}`, 4)));
  // Au-delà de quatre textures à la fois, les cartes ralentissent d'un coup : chaque ensemble est
  // calculé à part, et une couche sur deux les croise pour que l'information circule.
  const crossed = (i, set, slot) => (sets === 2 && i % 2 ? (slot < 2 ? 0 : 4) + set * 2 + slot % 2 : set * 4 + slot);
  // L'image découpée ne sert plus une fois la première couche passée : on écrit par-dessus.
  const fixes = now;
  // Deux résultats en alternance : l'un se dessine pendant que l'autre sert de mémoire.
  const results = [0, 1].map((i) => surface(`clean-result-${i}`, 1, { filter: gl.LINEAR }));
  let turn = 0;
  let remembers = false;

  const named = (textures) => Object.fromEntries(textures.map((t, i) => [`image${i}`, t]));

  return {
    isReady: () => gpu.isReady(Object.values(programs)),
    /** `motion` : d'où vient chaque point depuis l'image précédente ; null si on l'ignore. */
    clean(image, motion, width, height) {
      const [w, h] = [Math.ceil(width / 2), Math.ceil(height / 2)];
      const last = results[turn];
      gpu.draw(programs.split, { image }, now, w, h);
      const seen = named(now.textures);
      let features = banks[0].flatMap((target, set) => {
        gpu.draw(programs.head, { ...seen, Weights: blocks.head[set] }, target, w, h);
        return target.textures;
      });
      for (let i = 0; i < depth; i++) {
        const next = [];
        banks[1 - i % 2].forEach((target, set) => {
          const slots = [0, 1, 2, 3].map((slot) => crossed(i, set, slot));
          gpu.draw(programs.body, { ...named(slots.map((slot) => features[slot])), Weights: blocks.body[i][set] }, target, w, h);
          slots.forEach((slot, k) => { next[slot] = target.textures[k]; });
        });
        features = next;
      }
      gpu.draw(programs.tail, { ...named(features), Weights: blocks.tail }, fixes, w, h);
      const [r, g, b] = fixes.textures;
      const usable = motion && remembers && last.width === width && last.height === height;
      turn = 1 - turn;
      gpu.draw(programs.join, { image, r, g, b }, usable ? fixed : results[turn], width, height);
      if (usable) {
        const cleaned = fixed.textures[0];
        gpu.draw(programs.follow, { image: cleaned, last: last.textures[0], motion, size: [width, height] }, moved, width, height);
        gpu.draw(programs.steady, { image: cleaned, moved: moved.textures[0] }, results[turn], width, height);
      }
      remembers = true;
      return results[turn].textures[0];
    },
    /** Changement de vidéo ou saut : l'image précédente n'a plus de rapport. */
    forget() {
      remembers = false;
    },
    release() {
      [now, fixed, moved, ...banks.flat(), ...results].forEach(gpu.release);
      [...blocks.head, ...blocks.body.flat(), blocks.tail].forEach((handle) => gl.deleteBuffer(handle));
      Object.values(programs).forEach(({ program }) => gl.deleteProgram(program));
    },
  };
}
