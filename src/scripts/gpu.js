// Petite couche commune au-dessus de WebGL2, pour video.js, upscale.js et frames.js.

function createGpu(gl) {
  const VERTEX = `#version 300 es
    void main() { gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2. - 1., 0, 1); }`;

  function compile(fragment) {
    const program = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    // Demander le résultat ici attendrait la compilation : on le fait au premier dessin.
    return { program, uniforms: null };
  }

  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  /** Vrai quand ces programmes peuvent servir sans bloquer la page. */
  const isReady = (shaders) => !parallel ||
    shaders.every(({ program, uniforms }) => uniforms || gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR));

  function prepare(shader) {
    if (!gl.getProgramParameter(shader.program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(`shader : ${gl.getProgramInfoLog(shader.program)}`);
    }
    shader.uniforms = {};
    for (let i = 0; i < gl.getProgramParameter(shader.program, gl.ACTIVE_UNIFORMS); i++) {
      const { name, type } = gl.getActiveUniform(shader.program, i);
      shader.uniforms[name] = { at: gl.getUniformLocation(shader.program, name), type };
    }
    for (let i = 0; i < gl.getProgramParameter(shader.program, gl.ACTIVE_UNIFORM_BLOCKS); i++) {
      gl.uniformBlockBinding(shader.program, i, i);
      shader.uniforms[gl.getActiveUniformBlockName(shader.program, i)] = { block: i };
    }
  }

  function texture(filter = gl.NEAREST, levels = 1) {
    const handle = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, handle);
    for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, name, filter);
    for (const name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, name, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, levels - 1);
    return handle;
  }

  // Les surfaces pèsent lourd : on garde l'heure de leur dernier usage pour rendre celles qui dorment.
  const targets = new Set();
  const shared = new Map();

  /** Une surface de dessin de `count` textures, créées au premier usage. */
  function target(count = 1, { filter = gl.NEAREST, format = gl.RGBA16F, levels = false } = {}) {
    return { textures: Array(count).fill(null), buffer: null, filter, format, levels, width: 0, height: 0, used: 0 };
  }

  /** Une surface de travail commune à tous ceux qui la demandent sous ce nom : son contenu ne dure pas. */
  function share(name, count, options) {
    if (!shared.has(name)) shared.set(name, target(count, options));
    return shared.get(name);
  }

  function release(target) {
    target.textures.forEach((handle) => gl.deleteTexture(handle));
    gl.deleteFramebuffer(target.buffer);
    target.textures.fill(null);
    Object.assign(target, { buffer: null, width: 0, height: 0 });
    targets.delete(target);
  }

  /** Rend la mémoire de ce qui n'a pas servi depuis `age` millisecondes. Vrai s'il y en avait. */
  function sweep(age) {
    const limit = performance.now() - age;
    const idle = [...targets].filter(({ used }) => used < limit);
    idle.forEach(release);
    return idle.length > 0;
  }

  /**
   * Une texture vide. Pas de `texStorage2D`, pourtant plus léger pour la carte graphique : le
   * navigateur en garde une copie dans la RAM.
   */
  function storage(filter, format, width, height, levels) {
    gl.activeTexture(gl.TEXTURE0);
    const handle = texture(filter, levels);
    gl.texImage2D(gl.TEXTURE_2D, 0, format, width, height, 0, gl.RGBA, format === gl.RGBA8 ? gl.UNSIGNED_BYTE : gl.HALF_FLOAT, null);
    return handle;
  }

  function resize(target, width, height) {
    target.used = performance.now();
    if (target.width === width && target.height === height) return;
    release(target);
    target.buffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.buffer);
    const levels = target.levels ? Math.floor(Math.log2(Math.max(width, height))) + 1 : 1;
    gl.drawBuffers(target.textures.map((_, i) => {
      const slot = gl.COLOR_ATTACHMENT0 + i;
      target.textures[i] = storage(target.filter, target.format, width, height, levels);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, slot, gl.TEXTURE_2D, target.textures[i], 0);
      return slot;
    }));
    Object.assign(target, { width, height });
    targets.add(target);
  }

  /** Des constantes trop nombreuses pour de simples uniforms, à passer sous le nom de leur bloc. */
  function block(values) {
    const handle = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, handle);
    gl.bufferData(gl.UNIFORM_BUFFER, values, gl.STATIC_DRAW);
    return handle;
  }

  /** Dessine sur toute la surface. `target` vaut null pour le canvas. */
  function draw(shader, values, target, width, height) {
    if (target) resize(target, width, height);
    if (!shader.uniforms) prepare(shader);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.buffer ?? null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(shader.program);
    let unit = 0;
    for (const [name, value] of Object.entries(values)) {
      const uniform = shader.uniforms[name];
      if (!uniform) continue; // Retiré par le compilateur, car inutilisé.
      if ('block' in uniform) gl.bindBufferBase(gl.UNIFORM_BUFFER, uniform.block, value);
      else if (uniform.type === gl.SAMPLER_2D) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, value);
        gl.uniform1i(uniform.at, unit++);
      } else if (Array.isArray(value)) gl.uniform2fv(uniform.at, value);
      else gl.uniform1f(uniform.at, value);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  return { gl, compile, isReady, texture, target, share, release, sweep, block, draw };
}
