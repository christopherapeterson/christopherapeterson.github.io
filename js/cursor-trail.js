// Adapted from Pickaxe's LusionFluidTrail (v2-proxy, 0d0c7c0b).
// Apache-2.0, see LICENSE-APACHE-2.0.txt. Ported from React to a standalone
// module with media preference cleanup and pointer resets when leaving the tab.
// The density field acts like glass. Its edges catch an iridescent glint,
// and gravity pulls the liquid down as the trail evaporates.
const config = {
  SIM_RESOLUTION: 128, // velocity/pressure grid
  DYE_RESOLUTION: 1024, // thickness field (the visible trail)
  DENSITY_DISSIPATION: 4, // how fast the trail evaporates
  VELOCITY_DISSIPATION: 1.2,
  PRESSURE: 0.8,
  PRESSURE_ITERATIONS: 20,
  CURL: 8, // a mild swirl
  GRAVITY: 220, // downward pull on the liquid (the "drip")
  DYE_RADIUS: 0.00014, // thin comet core
  VEL_RADIUS: 0.0014, // wider push into the velocity field
  SPLAT_FORCE: 600,
};

const MAX_DPR = 2;
const IDLE_STOP_MS = 10_000;

const VERTEX = `
precision highp float;
attribute vec2 aPosition;
varying vec2 vUv, vL, vR, vT, vB;
uniform vec2 texelSize;
void main () {
  vUv = aPosition * 0.5 + 0.5;
  vL = vUv - vec2(texelSize.x, 0.0);
  vR = vUv + vec2(texelSize.x, 0.0);
  vT = vUv + vec2(0.0, texelSize.y);
  vB = vUv - vec2(0.0, texelSize.y);
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

const FRAG = {
  splat: `
precision highp float; precision highp sampler2D;
varying vec2 vUv;
uniform sampler2D uTarget;
uniform float aspectRatio;
uniform vec3 color;
uniform vec2 point;
uniform float radius;
void main () {
  vec2 p = vUv - point;
  p.x *= aspectRatio;
  vec3 splat = exp(-dot(p, p) / radius) * color;
  vec3 base = texture2D(uTarget, vUv).xyz;
  gl_FragColor = vec4(base + splat, 1.0);
}`,

  advection: `
precision highp float; precision highp sampler2D;
varying vec2 vUv;
uniform sampler2D uVelocity;
uniform sampler2D uSource;
uniform vec2 texelSize;
uniform float dt;
uniform float dissipation;
void main () {
  vec2 coord = vUv - dt * texture2D(uVelocity, vUv).xy * texelSize;
  vec4 result = texture2D(uSource, coord);
  float decay = 1.0 + dissipation * dt;
  gl_FragColor = result / decay;
}`,

  divergence: `
precision mediump float; precision mediump sampler2D;
varying vec2 vUv, vL, vR, vT, vB;
uniform sampler2D uVelocity;
void main () {
  float L = texture2D(uVelocity, vL).x;
  float R = texture2D(uVelocity, vR).x;
  float T = texture2D(uVelocity, vT).y;
  float B = texture2D(uVelocity, vB).y;
  vec2 C = texture2D(uVelocity, vUv).xy;
  if (vL.x < 0.0) { L = -C.x; }
  if (vR.x > 1.0) { R = -C.x; }
  if (vT.y > 1.0) { T = -C.y; }
  if (vB.y < 0.0) { B = -C.y; }
  float div = 0.5 * (R - L + T - B);
  gl_FragColor = vec4(div, 0.0, 0.0, 1.0);
}`,

  curl: `
precision mediump float; precision mediump sampler2D;
varying vec2 vUv, vL, vR, vT, vB;
uniform sampler2D uVelocity;
void main () {
  float L = texture2D(uVelocity, vL).y;
  float R = texture2D(uVelocity, vR).y;
  float T = texture2D(uVelocity, vT).x;
  float B = texture2D(uVelocity, vB).x;
  float vorticity = R - L - T + B;
  gl_FragColor = vec4(0.5 * vorticity, 0.0, 0.0, 1.0);
}`,

  vorticity: `
precision highp float; precision highp sampler2D;
varying vec2 vUv, vL, vR, vT, vB;
uniform sampler2D uVelocity;
uniform sampler2D uCurl;
uniform float curl;
uniform float dt;
void main () {
  float L = texture2D(uCurl, vL).x;
  float R = texture2D(uCurl, vR).x;
  float T = texture2D(uCurl, vT).x;
  float B = texture2D(uCurl, vB).x;
  float C = texture2D(uCurl, vUv).x;
  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
  force /= length(force) + 0.0001;
  force *= curl * C;
  force.y *= -1.0;
  vec2 velocity = texture2D(uVelocity, vUv).xy;
  velocity += force * dt;
  velocity = clamp(velocity, vec2(-1000.0), vec2(1000.0));
  gl_FragColor = vec4(velocity, 0.0, 1.0);
}`,

  // pulls the liquid downward where the trail exists, the "drip"
  gravity: `
precision highp float; precision highp sampler2D;
varying vec2 vUv;
uniform sampler2D uVelocity;
uniform sampler2D uDye;
uniform float gravity;
uniform float dt;
void main () {
  vec2 velocity = texture2D(uVelocity, vUv).xy;
  float d = texture2D(uDye, vUv).x;
  velocity.y -= gravity * min(d, 1.5) * dt;
  gl_FragColor = vec4(velocity, 0.0, 1.0);
}`,

  pressure: `
precision mediump float; precision mediump sampler2D;
varying vec2 vUv, vL, vR, vT, vB;
uniform sampler2D uPressure;
uniform sampler2D uDivergence;
void main () {
  float L = texture2D(uPressure, vL).x;
  float R = texture2D(uPressure, vR).x;
  float T = texture2D(uPressure, vT).x;
  float B = texture2D(uPressure, vB).x;
  float divergence = texture2D(uDivergence, vUv).x;
  float pressure = (L + R + B + T - divergence) * 0.25;
  gl_FragColor = vec4(pressure, 0.0, 0.0, 1.0);
}`,

  gradientSubtract: `
precision mediump float; precision mediump sampler2D;
varying vec2 vUv, vL, vR, vT, vB;
uniform sampler2D uPressure;
uniform sampler2D uVelocity;
void main () {
  float L = texture2D(uPressure, vL).x;
  float R = texture2D(uPressure, vR).x;
  float T = texture2D(uPressure, vT).x;
  float B = texture2D(uPressure, vB).x;
  vec2 velocity = texture2D(uVelocity, vUv).xy;
  velocity -= vec2(R - L, T - B);
  gl_FragColor = vec4(velocity, 0.0, 1.0);
}`,

  clear: `
precision mediump float; precision mediump sampler2D;
varying vec2 vUv;
uniform sampler2D uTexture;
uniform float value;
void main () {
  gl_FragColor = value * texture2D(uTexture, vUv);
}`,

  // Premultiplied light on a transparent background.
  display: `
precision highp float; precision highp sampler2D;
varying vec2 vUv, vL, vR, vT, vB;
uniform sampler2D uTexture;
void main () {
  float dC = texture2D(uTexture, vUv).x;
  float dL = texture2D(uTexture, vL).x;
  float dR = texture2D(uTexture, vR).x;
  float dT = texture2D(uTexture, vT).x;
  float dB = texture2D(uTexture, vB).x;
  vec2 n = vec2(dR - dL, dT - dB);

  float core = clamp(dC, 0.0, 1.0);
  float edge = length(n);
  float rim = pow(min(edge * 2.5, 1.0), 1.25);

  // soap-bubble / lens-coating interference colors, cycling with thickness;
  // the pow deepens saturation so the hues stay pure instead of pastel
  vec3 film = 0.5 + 0.5 * cos(6.2832 * dC * 2.6 + vec3(0.0, 2.1, 4.2));
  film = pow(film, vec3(1.4));

  vec3 light = film * rim * 0.38          // iridescent rim
    + vec3(1.0) * pow(rim, 3.0) * 0.06    // white glint on steep edges
    + vec3(1.0) * core * 0.03;            // faint milky lift in the core

  float a = clamp(max(light.r, max(light.g, light.b)), 0.0, 1.0);
  gl_FragColor = vec4(light, a);
}`,
};

export function installCursorTrail() {
  const canvas = document.createElement('canvas');
  canvas.className = 'cursor-trail';
  canvas.setAttribute('aria-hidden', 'true');
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    depth: false,
    stencil: false,
    antialias: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
  });
  if (!gl || !gl.getExtension('EXT_color_buffer_float')) return;

  const compile = (type, source) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const info = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error(`shader: ${info}`);
    }
    return s;
  };

  const vertexShader = compile(gl.VERTEX_SHADER, VERTEX);
  class Program {
    program;
    uniforms = {};

    constructor(fragSource) {
      this.program = gl.createProgram();
      gl.attachShader(this.program, vertexShader);
      const shader = compile(gl.FRAGMENT_SHADER, fragSource);
      gl.attachShader(this.program, shader);
      gl.deleteShader(shader);
      gl.bindAttribLocation(this.program, 0, 'aPosition');
      gl.linkProgram(this.program);
      if (!gl.getProgramParameter(this.program, gl.LINK_STATUS))
        throw new Error(`link: ${gl.getProgramInfoLog(this.program)}`);
      const n = gl.getProgramParameter(this.program, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const name = gl.getActiveUniform(this.program, i).name;
        this.uniforms[name] = gl.getUniformLocation(this.program, name);
      }
    }

    bind() {
      gl.useProgram(this.program);
    }
  }

  const programs = Object.fromEntries(
    Object.entries(FRAG).map(([key, source]) => [key, new Program(source)])
  );
  gl.deleteShader(vertexShader);

  // Fullscreen quad
  const quadBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, -1, 1, 1, 1, 1, -1]), gl.STATIC_DRAW);
  const indexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 0, 2, 3]), gl.STATIC_DRAW);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(0);

  const blit = target => {
    if (target == null) {
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    } else {
      gl.viewport(0, 0, target.width, target.height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    }
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
  };

  // Framebuffers
  const createFBO = (w, h, internalFormat, format, filtering) => {
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filtering);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filtering);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, gl.HALF_FLOAT, null);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error('Unsupported fluid framebuffer');
    }
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return {
      texture: tex,
      fbo,
      width: w,
      height: h,
      texelSizeX: 1 / w,
      texelSizeY: 1 / h,
      attach(id) {
        gl.activeTexture(gl.TEXTURE0 + id);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        return id;
      },
      dispose() {
        gl.deleteTexture(tex);
        gl.deleteFramebuffer(fbo);
      },
    };
  };

  const createDoubleFBO = (w, h, internalFormat, format, filtering) => {
    const target = {
      width: w,
      height: h,
      texelSizeX: 1 / w,
      texelSizeY: 1 / h,
      read: createFBO(w, h, internalFormat, format, filtering),
      write: createFBO(w, h, internalFormat, format, filtering),
      swap() {
        const t = this.read;
        this.read = this.write;
        this.write = t;
      },
      dispose() {
        this.read.dispose();
        this.write.dispose();
      },
    };
    return target;
  };

  const getResolution = resolution => {
    let aspect = gl.drawingBufferWidth / gl.drawingBufferHeight;
    if (aspect < 1) aspect = 1 / aspect;
    const min = Math.round(resolution);
    const max = Math.min(4096, Math.round(resolution * aspect));
    return gl.drawingBufferWidth > gl.drawingBufferHeight
      ? { width: max, height: min }
      : { width: min, height: max };
  };

  let dye;
  let velocity;
  let divergence;
  let curl;
  let pressure;

  const initFramebuffers = () => {
    dye?.dispose();
    velocity?.dispose();
    divergence?.dispose();
    curl?.dispose();
    pressure?.dispose();
    const simRes = getResolution(config.SIM_RESOLUTION);
    const dyeRes = getResolution(config.DYE_RESOLUTION);
    dye = createDoubleFBO(dyeRes.width, dyeRes.height, gl.R16F, gl.RED, gl.LINEAR);
    velocity = createDoubleFBO(simRes.width, simRes.height, gl.RG16F, gl.RG, gl.LINEAR);
    divergence = createFBO(simRes.width, simRes.height, gl.R16F, gl.RED, gl.NEAREST);
    curl = createFBO(simRes.width, simRes.height, gl.R16F, gl.RED, gl.NEAREST);
    pressure = createDoubleFBO(simRes.width, simRes.height, gl.R16F, gl.RED, gl.NEAREST);
  };

  const resizeCanvas = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const w = Math.max(1, Math.floor(window.innerWidth * dpr));
    const h = Math.max(1, Math.floor(window.innerHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      return true;
    }
    return false;
  };

  resizeCanvas();
  initFramebuffers();

  // Simulation
  const step = dt => {
    gl.disable(gl.BLEND);

    programs.curl.bind();
    gl.uniform2f(programs.curl.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(programs.curl.uniforms.uVelocity, velocity.read.attach(0));
    blit(curl);

    programs.vorticity.bind();
    gl.uniform2f(programs.vorticity.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(programs.vorticity.uniforms.uVelocity, velocity.read.attach(0));
    gl.uniform1i(programs.vorticity.uniforms.uCurl, curl.attach(1));
    gl.uniform1f(programs.vorticity.uniforms.curl, config.CURL);
    gl.uniform1f(programs.vorticity.uniforms.dt, dt);
    blit(velocity.write);
    velocity.swap();

    programs.gravity.bind();
    gl.uniform2f(programs.gravity.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(programs.gravity.uniforms.uVelocity, velocity.read.attach(0));
    gl.uniform1i(programs.gravity.uniforms.uDye, dye.read.attach(1));
    gl.uniform1f(programs.gravity.uniforms.gravity, config.GRAVITY);
    gl.uniform1f(programs.gravity.uniforms.dt, dt);
    blit(velocity.write);
    velocity.swap();

    programs.divergence.bind();
    gl.uniform2f(programs.divergence.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(programs.divergence.uniforms.uVelocity, velocity.read.attach(0));
    blit(divergence);

    programs.clear.bind();
    gl.uniform1i(programs.clear.uniforms.uTexture, pressure.read.attach(0));
    gl.uniform1f(programs.clear.uniforms.value, config.PRESSURE);
    blit(pressure.write);
    pressure.swap();

    programs.pressure.bind();
    gl.uniform2f(programs.pressure.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(programs.pressure.uniforms.uDivergence, divergence.attach(0));
    for (let i = 0; i < config.PRESSURE_ITERATIONS; i++) {
      gl.uniform1i(programs.pressure.uniforms.uPressure, pressure.read.attach(1));
      blit(pressure.write);
      pressure.swap();
    }

    programs.gradientSubtract.bind();
    gl.uniform2f(programs.gradientSubtract.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(programs.gradientSubtract.uniforms.uPressure, pressure.read.attach(0));
    gl.uniform1i(programs.gradientSubtract.uniforms.uVelocity, velocity.read.attach(1));
    blit(velocity.write);
    velocity.swap();

    programs.advection.bind();
    gl.uniform2f(programs.advection.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    const velId = velocity.read.attach(0);
    gl.uniform1i(programs.advection.uniforms.uVelocity, velId);
    gl.uniform1i(programs.advection.uniforms.uSource, velId);
    gl.uniform1f(programs.advection.uniforms.dt, dt);
    gl.uniform1f(programs.advection.uniforms.dissipation, config.VELOCITY_DISSIPATION);
    blit(velocity.write);
    velocity.swap();

    gl.uniform1i(programs.advection.uniforms.uVelocity, velocity.read.attach(0));
    gl.uniform1i(programs.advection.uniforms.uSource, dye.read.attach(1));
    gl.uniform1f(programs.advection.uniforms.dissipation, config.DENSITY_DISSIPATION);
    blit(dye.write);
    dye.swap();
  };

  const render = () => {
    programs.display.bind();
    // texelSize here controls the gradient sampling distance in the dye field
    gl.uniform2f(programs.display.uniforms.texelSize, dye.texelSizeX * 1.5, dye.texelSizeY * 1.5);
    gl.uniform1i(programs.display.uniforms.uTexture, dye.read.attach(0));
    blit(null);
  };

  // Splats
  const splat = (x, y, dx, dy, amount) => {
    const aspect = canvas.width / canvas.height;

    programs.splat.bind();
    gl.uniform2f(programs.splat.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(programs.splat.uniforms.uTarget, velocity.read.attach(0));
    gl.uniform1f(programs.splat.uniforms.aspectRatio, aspect);
    gl.uniform2f(programs.splat.uniforms.point, x, y);
    gl.uniform3f(programs.splat.uniforms.color, dx, dy, 0);
    gl.uniform1f(programs.splat.uniforms.radius, config.VEL_RADIUS);
    blit(velocity.write);
    velocity.swap();

    gl.uniform1i(programs.splat.uniforms.uTarget, dye.read.attach(0));
    gl.uniform3f(programs.splat.uniforms.color, amount, 0, 0);
    gl.uniform1f(programs.splat.uniforms.radius, config.DYE_RADIUS);
    blit(dye.write);
    dye.swap();
  };

  const burst = (x, y) => {
    for (let i = 0; i < 10; i++) {
      const angle = Math.random() * Math.PI * 2;
      const force = 400 + Math.random() * 500;
      splat(x, y, Math.cos(angle) * force, Math.sin(angle) * force, 0.5);
    }
  };

  // Pointer
  const pointer = {
    x: 0.5,
    y: 0.5,
    px: 0.5,
    py: 0.5,
    moved: false,
    inited: false,
  };
  let lastMoveAt = 0;
  let raf = 0;
  let lastTime = 0;

  const updatePointer = (clientX, clientY) => {
    const x = clientX / window.innerWidth;
    const y = 1 - clientY / window.innerHeight;
    if (!pointer.inited) {
      pointer.x = pointer.px = x;
      pointer.y = pointer.py = y;
      pointer.inited = true;
      return;
    }
    pointer.x = x;
    pointer.y = y;
    pointer.moved = true;
  };

  // Interpolate along fast strokes to keep the trail continuous.
  const emitTrail = () => {
    const dx = pointer.x - pointer.px;
    const dy = pointer.y - pointer.py;
    const dist = Math.hypot(dx, dy);
    if (dist === 0) return;
    const steps = Math.min(Math.ceil(dist / 0.004), 24);
    const amount = Math.min(0.18 + dist * 4.0, 0.55);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      splat(
        pointer.px + dx * t,
        pointer.py + dy * t,
        dx * config.SPLAT_FORCE,
        dy * config.SPLAT_FORCE,
        amount
      );
    }
    pointer.px = pointer.x;
    pointer.py = pointer.y;
  };

  // Reset both ends of the stroke when re-entering the window.
  const resetPointer = () => {
    pointer.inited = pointer.moved = false;
  };

  const stop = () => {
    if (!raf) return;
    cancelAnimationFrame(raf);
    raf = 0;
    resetPointer();
    // A hidden tab can pause mid-stroke. Clear the simulation as well as the
    // screen so that the next movement starts with an empty field.
    gl.clearColor(0, 0, 0, 0);
    for (const target of [dye.read.fbo, velocity.read.fbo, pressure.read.fbo, null]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
  };

  const frame = now => {
    if (now - lastMoveAt > IDLE_STOP_MS || document.hidden || gl.isContextLost()) {
      stop();
      return;
    }
    const dt = Math.max(0, Math.min((now - lastTime) / 1000, 1 / 60));
    lastTime = now;
    if (resizeCanvas()) initFramebuffers();
    if (pointer.moved) {
      pointer.moved = false;
      emitTrail();
    }
    step(dt);
    render();
    raf = requestAnimationFrame(frame);
  };

  const onPointer = event => {
    if (event.pointerType !== 'mouse' || gl.isContextLost()) return;
    updatePointer(event.clientX, event.clientY);
    if (event.type === 'pointerdown') {
      if (resizeCanvas()) initFramebuffers();
      burst(pointer.x, pointer.y);
    }
    lastMoveAt = performance.now();
    if (!raf) {
      lastTime = lastMoveAt;
      raf = requestAnimationFrame(frame);
    }
  };

  const onLeave = event => {
    if (!event.relatedTarget) resetPointer();
  };

  document.body.append(canvas);
  window.addEventListener('pointermove', onPointer, { passive: true });
  window.addEventListener('pointerdown', onPointer, { passive: true });
  window.addEventListener('pointerout', onLeave, { passive: true });
  window.addEventListener('blur', resetPointer);
  document.addEventListener('visibilitychange', stop);

  return () => {
    stop();
    window.removeEventListener('pointermove', onPointer);
    window.removeEventListener('pointerdown', onPointer);
    window.removeEventListener('pointerout', onLeave);
    window.removeEventListener('blur', resetPointer);
    document.removeEventListener('visibilitychange', stop);
    dye.dispose();
    velocity.dispose();
    divergence.dispose();
    curl.dispose();
    pressure.dispose();
    gl.deleteBuffer(quadBuffer);
    gl.deleteBuffer(indexBuffer);
    Object.values(programs).forEach(p => gl.deleteProgram(p.program));
    canvas.remove();
  };
}
