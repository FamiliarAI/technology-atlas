// The flight's renderer: WebGL2, no library. One scene pass (sky, figure lines, stars, dust)
// into a float target, a small bloom chain, and a final pass to the screen. On paper the stars
// and lines are drawn again, flat, over the page.

import {
  DOWN_FS,
  DUST_FS,
  DUST_VS,
  FINAL_FS,
  LINE_FS,
  LINE_VS,
  SKY_FS,
  STAR_FS,
  STAR_VS,
  TRI_VS,
  UP_FS,
} from './shaders.js';

const BLOOM_LEVELS = 5;
const DUST = 1500;

function program(gl, vs, fs, name) {
  const make = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(`${name}: ${gl.getShaderInfoLog(shader)}`);
    }
    return shader;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, make(gl.VERTEX_SHADER, vs));
  gl.attachShader(prog, make(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`${name}: ${gl.getProgramInfoLog(prog)}`);
  const locations = {};
  const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(prog, i);
    locations[info.name] = gl.getUniformLocation(prog, info.name);
  }
  return { prog, u: locations };
}

export class Engine {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.canvas = canvas;
    this.float = Boolean(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    this.sky = program(gl, TRI_VS, SKY_FS, 'sky');
    this.star = program(gl, STAR_VS, STAR_FS, 'star');
    this.line = program(gl, LINE_VS, LINE_FS, 'line');
    this.dust = program(gl, DUST_VS, DUST_FS, 'dust');
    this.down = program(gl, TRI_VS, DOWN_FS, 'down');
    this.up = program(gl, TRI_VS, UP_FS, 'up');
    this.final = program(gl, TRI_VS, FINAL_FS, 'final');

    // One big triangle covers the screen.
    this.tri = gl.createVertexArray();
    gl.bindVertexArray(this.tri);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.corners = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    // Dust.
    const seeds = new Float32Array(DUST * 4);
    let a = 0x9e3779b9;
    const rand = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = 0; i < seeds.length; i++) seeds[i] = rand();
    this.dustVao = gl.createVertexArray();
    gl.bindVertexArray(this.dustVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(1, 1);

    this.starVao = gl.createVertexArray();
    this.starBuffer = gl.createBuffer();
    gl.bindVertexArray(this.starVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.starBuffer);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16);
    gl.vertexAttribDivisor(2, 1);

    this.lineVao = gl.createVertexArray();
    this.lineBuffer = gl.createBuffer();
    gl.bindVertexArray(this.lineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.stars = 0;
    this.lines = 0;
    this.targets = null;
    this.width = 0;
    this.height = 0;
  }

  // stars: [{u, v, ly, lit, glow, n, code, seed, complete}], edges: [[i, j]].
  setStars(stars, edges) {
    const gl = this.gl;
    const data = new Float32Array(stars.length * 8);
    stars.forEach((s, i) => {
      data.set([s.u, s.v, s.ly, s.lit, s.glow, s.n, s.code, s.seed * 0.9 + (s.complete ? 2 : 0)], i * 8);
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, this.starBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    this.stars = stars.length;
    const lines = new Float32Array(edges.length * 8);
    edges.forEach(([a, b], i) => {
      const p = stars[a];
      const q = stars[b];
      lines.set([p.u, p.v, p.ly, p.lit, q.u, q.v, q.ly, q.lit], i * 8);
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, lines, gl.DYNAMIC_DRAW);
    this.lines = edges.length * 2;
  }

  target(width, height) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (this.float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    return { tex, fb, width, height, ok };
  }

  resize(width, height) {
    const gl = this.gl;
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.canvas.width = width;
    this.canvas.height = height;
    for (const t of this.targets || []) {
      gl.deleteTexture(t.tex);
      gl.deleteFramebuffer(t.fb);
    }
    let scene = this.target(width, height);
    if (!scene.ok && this.float) {
      // Float targets refused: fall back to eight bits.
      this.float = false;
      gl.deleteTexture(scene.tex);
      gl.deleteFramebuffer(scene.fb);
      scene = this.target(width, height);
    }
    this.targets = [scene];
    let w = width;
    let h = height;
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      w = Math.max(2, w >> 1);
      h = Math.max(2, h >> 1);
      this.targets.push(this.target(w, h));
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  set(p, values) {
    const gl = this.gl;
    gl.useProgram(p.prog);
    for (const [name, value] of Object.entries(values)) {
      const loc = p.u[name];
      if (loc === undefined || loc === null) continue;
      if (typeof value === 'number') gl.uniform1f(loc, value);
      else gl.uniform2f(loc, value[0], value[1]);
    }
  }

  drawStars(s, flat, alpha) {
    const gl = this.gl;
    const view = {
      uL: s.L,
      uPitch: s.pitch,
      uTanHalf: s.cam.tanHalf,
      uAspect: s.cam.aspect,
      uS: s.cam.S,
      uShake: s.shake,
      uFlat: flat ? 1 : 0,
      uFlatScale: s.flat.scale,
      uFlatOff: s.flat.off,
      uFlatSize: s.flat.star,
    };
    if (this.lines && s.lineAlpha > 0.002) {
      this.set(this.line, { ...view, uAlpha: flat ? alpha : s.lineAlpha });
      gl.bindVertexArray(this.lineVao);
      gl.drawArrays(gl.LINES, 0, this.lines);
    }
    if (this.stars && alpha > 0.002) {
      this.set(this.star, {
        ...view,
        uPxNdc: 2 / this.height,
        uWarp: s.warp,
        uSize: s.dpr,
        uLoupe: s.loupe,
        uPointer: s.pointer,
        uAlpha: alpha,
        uTime: s.time,
      });
      gl.bindVertexArray(this.starVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.stars);
    }
  }

  render(s) {
    const gl = this.gl;
    if (!this.targets) return;
    const [scene, ...bloom] = this.targets;
    const triangle = () => {
      gl.bindVertexArray(this.tri);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    // Scene.
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fb);
    gl.viewport(0, 0, scene.width, scene.height);
    gl.disable(gl.BLEND);
    this.set(this.sky, {
      uRes: [scene.width, scene.height],
      uShake: s.shake,
      uTime: s.time,
      uPitch: s.pitch,
      uTanHalf: s.cam.tanHalf,
      uH: Math.min(10 ** s.L, 2e7),
      uTravel: s.travel,
      uThrust: s.thrust,
      uWarp: s.warp,
      uHeat: s.heat,
      uCore: s.core,
      uHorizon: s.horizon,
      uGrid: s.grid,
      uLimb: s.limb,
    });
    triangle();
    if (!s.paper) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      this.drawStars(s, false, s.skyStars);
      if (s.dust > 0.002) {
        this.set(this.dust, {
          uTravel: s.travel,
          uStreak: s.streak,
          uTanHalf: s.cam.tanHalf,
          uAspect: s.cam.aspect,
          uPxNdc: 2 / this.height,
          uSize: s.dpr,
          uShake: s.shake,
          uAlpha: s.dust,
        });
        gl.bindVertexArray(this.dustVao);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, DUST);
      }
      gl.disable(gl.BLEND);
    }

    // Bloom.
    gl.activeTexture(gl.TEXTURE0);
    let source = scene;
    bloom.forEach((level, i) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, level.fb);
      gl.viewport(0, 0, level.width, level.height);
      gl.useProgram(this.down.prog);
      gl.bindTexture(gl.TEXTURE_2D, source.tex);
      gl.uniform1i(this.down.u.uTex, 0);
      gl.uniform2f(this.down.u.uTexel, 1 / source.width, 1 / source.height);
      gl.uniform1f(this.down.u.uThreshold, i === 0 ? 0.62 : 0);
      triangle();
      source = level;
    });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = bloom.length - 2; i >= 0; i--) {
      const from = bloom[i + 1];
      const to = bloom[i];
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
      gl.viewport(0, 0, to.width, to.height);
      gl.useProgram(this.up.prog);
      gl.bindTexture(gl.TEXTURE_2D, from.tex);
      gl.uniform1i(this.up.u.uTex, 0);
      gl.uniform2f(this.up.u.uTexel, 0.5 / from.width, 0.5 / from.height);
      gl.uniform1f(this.up.u.uGain, 0.9);
      triangle();
    }
    gl.disable(gl.BLEND);

    // To the screen.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.final.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, scene.tex);
    gl.uniform1i(this.final.u.uScene, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bloom[0].tex);
    gl.uniform1i(this.final.u.uBloom, 1);
    gl.uniform2f(this.final.u.uRes, this.width, this.height);
    gl.uniform1f(this.final.u.uBloomAmt, s.bloom);
    gl.uniform1f(this.final.u.uAberr, s.aberration);
    gl.uniform1f(this.final.u.uTime, s.time);
    gl.uniform1f(this.final.u.uFlood, s.flood);
    gl.uniform1f(this.final.u.uGrain, s.grain);
    gl.uniform1f(this.final.u.uHaze, s.haze);
    triangle();
    gl.activeTexture(gl.TEXTURE0);

    if (s.paper && s.inkStars > 0.002) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      this.drawStars({ ...s, lineAlpha: 1 }, true, s.inkStars);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
  }

  // The context is left alive: the same canvas may be mounted again (React's strict mode does).
  dispose() {
    const gl = this.gl;
    for (const t of this.targets || []) {
      gl.deleteTexture(t.tex);
      gl.deleteFramebuffer(t.fb);
    }
    this.targets = null;
    this.width = 0;
    this.height = 0;
  }
}
