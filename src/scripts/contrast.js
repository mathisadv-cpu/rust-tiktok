// Contraste local : sépare l'image en grandes masses et en relief, pour n'accentuer que le relief.
// Les masses sont suivies par un filtre guidé : contrairement à un simple flou, pas de halo aux contours.

function createLocalContrast(gpu) {
  const HEADER = '#version 300 es\nprecision highp float;\nprecision highp sampler2D;\nout vec4 result;\n';
  /** Côté le plus court, en pixels, de l'image réduite. */
  const SMALL = 180;

  const REDUCE = gpu.compile(`${HEADER}
    uniform sampler2D image;
    uniform vec2 size;
    void main() {
      // Moyenne exacte des points couverts : aucun scintillement sur les détails fins.
      vec2 full = vec2(textureSize(image, 0)), step = full / size, from = floor(gl_FragCoord.xy) * step;
      ivec2 last = textureSize(image, 0) - 1;
      float sum = 0., squares = 0.;
      for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
        float l = dot(texelFetch(image, min(ivec2(from + (vec2(x, y) + .5) * step / 4.), last), 0).rgb, vec3(.2126, .7152, .0722));
        sum += l;
        squares += l * l;
      }
      result = vec4(sum, squares, 0, 16) / 16.;
    }`);
  const BLUR = gpu.compile(`${HEADER}
    uniform sampler2D image;
    uniform vec2 axis;
    void main() {
      ivec2 p = ivec2(gl_FragCoord.xy), last = textureSize(image, 0) - 1;
      vec4 sum = vec4(0);
      for (int i = -6; i <= 6; i++) sum += texelFetch(image, clamp(p + i * ivec2(axis), ivec2(0), last), 0);
      result = sum / 13.;
    }`);
  // La lumière des masses vaut a * lumière + b : a vaut 1 sur un vrai contour, 0 dans une texture.
  const FIT = gpu.compile(`${HEADER}
    uniform sampler2D image;
    void main() {
      vec2 m = texelFetch(image, ivec2(gl_FragCoord.xy), 0).rg;
      float spread = max(m.g - m.r * m.r, 0.), a = spread / (spread + .012);
      result = vec4(a, m.r * (1. - a), 0, 1);
    }`);

  const small = gpu.target(1);
  const fitted = gpu.target(1);
  const half = gpu.target(1);
  const output = gpu.target(1, { filter: gpu.gl.LINEAR });

  return {
    isReady: () => gpu.isReady([REDUCE, BLUR, FIT]),
    /** Une petite texture à lire avec un filtre linéaire. */
    analyze(image, width, height) {
      const scale = Math.min(1, SMALL / Math.min(width, height));
      const size = [Math.round(width * scale), Math.round(height * scale)];
      const blur = (from, to) => {
        gpu.draw(BLUR, { image: from.textures[0], axis: [1, 0] }, half, ...size);
        gpu.draw(BLUR, { image: half.textures[0], axis: [0, 1] }, to, ...size);
      };
      gpu.draw(REDUCE, { image, size }, small, ...size);
      blur(small, output);
      gpu.draw(FIT, { image: output.textures[0] }, fitted, ...size);
      blur(fitted, output);
      return output.textures[0];
    },
  };
}
