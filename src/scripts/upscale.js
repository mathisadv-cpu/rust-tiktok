// Agrandissement x2 par réseau de neurones, exécuté en WebGL2.
//
// Réseau « Anime4K Upscale CNN x2 VL » : Copyright (c) 2019-2021 bloc97, licence MIT (voir THIRD-PARTY.md).
// De ceux essayés, c'est le plus fidèle sur de vraies vidéos TikTok recompressées.

/** Lit un réseau empaqueté par tools/pack-models.py : nombres sur 16 bits, en base64. */
function readModel(packed) {
  const bytes = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  let at = 0;
  const half = () => {
    const bits = view.getUint16((at += 2) - 2, true);
    const exponent = (bits >> 10) & 31;
    const fraction = bits & 1023;
    const size = exponent ? 2 ** (exponent - 15) * (1 + fraction / 1024) : 2 ** -24 * fraction;
    return bits & 0x8000 ? -size : size;
  };
  const groups = view.getUint8(at++); // Textures par couche.
  const depth = view.getUint8(at++); // Couches avant l'assemblage.
  const layer = (inputs) => ({
    weights: Float32Array.from({ length: inputs * 16 }, half),
    bias: Float32Array.from({ length: 4 }, half),
  });
  const all = [];
  for (let i = 0; i < depth; i++) {
    all.push(Array.from({ length: groups }, () => layer(i ? groups * 18 : 9)));
  }
  return { groups, depth, layers: all, last: Array.from({ length: 3 }, () => layer(groups * depth * 2)) };
}

/** `gpu` vient de createGpu (video.js). `upscale` renvoie une texture deux fois plus grande. */
function createUpscaler(gpu, packed) {
  const { gl } = gpu;
  const { groups, depth, layers, last } = readModel(packed);
  const number = (x) => {
    const text = String(Math.fround(x));
    return /[.e]/.test(text) ? text : `${text}.`;
  };
  const vec = (values) => `vec4(${Array.from(values, number)})`;
  const mat = ({ weights }, i) => `mat4(${Array.from(weights.subarray(i * 16, i * 16 + 16), number)})`;
  const offsets = [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => [x, y]));
  const inputs = (count) => Array.from({ length: count }, (_, i) => `uniform sampler2D image${i};`).join('\n');
  const outputs = (count) => Array.from({ length: count }, (_, i) => `layout(location = ${i}) out vec4 result${i};`).join('\n');
  const HEADER = '#version 300 es\nprecision highp float;\nprecision highp sampler2D;\n';

  // Les poids sont écrits en dur : la carte graphique va nettement plus vite qu'avec des uniforms.
  const convolutions = layers.map((parts, index) => {
    const first = index === 0;
    const sources = first ? 1 : groups;
    const body = offsets.flatMap(([x, y], k) => Array.from({ length: sources }, (_, s) => `
      v = texelFetch(image${s}, clamp(p + ivec2(${x}, ${y}), ivec2(0), last), 0);
      ${first ? '' : 'a = max(v, 0.); b = max(-v, 0.);'}
      ${parts.map((part, o) => first
    ? `result${o} += ${mat(part, k)} * v;`
    : `result${o} += ${mat(part, k + 9 * s)} * a + ${mat(part, k + 9 * (s + groups))} * b;`).join('\n')}`));
    return gpu.compile(`${HEADER}${inputs(sources)}${outputs(groups)}
      void main() {
        ivec2 p = ivec2(gl_FragCoord.xy), last = textureSize(image0, 0) - 1;
        vec4 v, a, b;
        ${parts.map((part, o) => `result${o} = ${vec(part.bias)};`).join('\n')}
        ${body.join('')}
      }`);
  });

  // L'assemblage lit toutes les couches, donc plus de textures que WebGL n'en lit d'un coup : on le fait en plusieurs fois.
  const units = Math.min(14, gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) - 2);
  const total = groups * depth;
  const place = (i) => Math.floor(i / groups) * groups * 2 + (i % groups);
  const passes = [];
  for (let from = 0; from < total; from += units) {
    const count = Math.min(units, total - from);
    passes.push({ from, count, program: gpu.compile(`${HEADER}${inputs(count)}${outputs(3)}
      void main() {
        ivec2 p = ivec2(gl_FragCoord.xy);
        vec4 v, a, b;
        ${last.map((part, o) => `result${o} = ${from ? 'vec4(0)' : vec(part.bias)};`).join('\n')}
        ${Array.from({ length: count }, (_, i) => `
          v = texelFetch(image${i}, p, 0); a = max(v, 0.); b = max(-v, 0.);
          ${last.map((part, o) => `result${o} += ${mat(part, place(from + i))} * a + ${mat(part, place(from + i) + groups)} * b;`).join('\n')}`).join('')}
      }`) });
  }

  // Le réseau ne calcule que le détail à ajouter à un agrandissement bicubique.
  const assemble = gpu.compile(`${HEADER}
    uniform sampler2D image;
    ${passes.map((_, i) => ['r', 'g', 'b'].map((c) => `uniform sampler2D ${c}${i};`).join('')).join('\n')}
    out vec4 result;
    vec4 cubic(float t) {
      return vec4(((-.5 * t + 1.) * t - .5) * t, (1.5 * t - 2.5) * t * t + 1., ((-1.5 * t + 2.) * t + .5) * t, (.5 * t - .5) * t * t);
    }
    void main() {
      ivec2 p = ivec2(gl_FragCoord.xy), q = p / 2, last = textureSize(image, 0) - 1;
      vec2 at = (vec2(p) + .5) * .5 - .5, base = floor(at);
      vec4 wx = cubic(at.x - base.x), wy = cubic(at.y - base.y);
      vec3 color = vec3(0);
      for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++)
        color += texelFetch(image, clamp(ivec2(base) + ivec2(x - 1, y - 1), ivec2(0), last), 0).rgb * wx[x] * wy[y];
      int c = (p.x & 1) + 2 * (p.y & 1);
      ${passes.map((_, i) => `color += vec3(texelFetch(r${i}, q, 0)[c], texelFetch(g${i}, q, 0)[c], texelFetch(b${i}, q, 0)[c]);`).join('\n')}
      result = vec4(color, 1.);
    }`);

  const features = Array.from({ length: depth }, () => gpu.target(groups));
  const sums = passes.map(() => gpu.target(3));
  const output = gpu.target(1);

  function upscale(image, width, height) {
    convolutions.forEach((program, i) => {
      const textures = i ? features[i - 1].textures : [image];
      gpu.draw(program, Object.fromEntries(textures.map((t, s) => [`image${s}`, t])), features[i], width, height);
    });
    const all = features.flatMap(({ textures }) => textures);
    passes.forEach(({ from, count, program }, i) => gpu.draw(program,
      Object.fromEntries(all.slice(from, from + count).map((t, s) => [`image${s}`, t])), sums[i], width, height));
    const parts = Object.fromEntries(sums.flatMap(({ textures }, i) => ['r', 'g', 'b'].map((c, s) => [c + i, textures[s]])));
    gpu.draw(assemble, { image, ...parts }, output, width * 2, height * 2);
    return output.textures[0];
  }

  const programs = [...convolutions, ...passes.map(({ program }) => program), assemble];
  return { upscale, isReady: () => gpu.isReady(programs) };
}
