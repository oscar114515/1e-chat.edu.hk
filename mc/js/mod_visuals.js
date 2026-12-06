'use strict';
// ===========================================================================
// 模組「真素材」渲染層
//   Verity : 官方 jar 抽出的 16 張臉部貼圖（黃球、兩點眼、官方表情），逐幀切換。
//   AS     : 授權 .mcpack 內 22 組官方粒子 sprite sheet，逐幀播放，唔係自畫粒子。
// 全部經引擎既有嘅 Renderer.drawModel / ETEX 通道畫，唔改引擎、唔改存檔。
// ===========================================================================
(function () {
  const V = window.VERITY_VISUAL || { tex: {}, sounds: {}, faces: [] };
  const A = window.AS_VISUAL || { fx: {}, cell: 64 };
  const E = window.ETEX || (window.ETEX = {});
  for (const k in V.tex) E['verity/' + k] = V.tex[k];
  for (const k in A.fx) E['asfx/' + k] = A.fx[k].url;

  const sprites = [];
  const MAX_SPRITES = 170;
  let verityState = null;
  let seq = 0;

  function modOn(id) {
    try { return typeof Mods !== 'undefined' && !!Mods.loadedFor(id); } catch (e) { return false; }
  }

  // 黃球顯示開關（可即時關掉「一直顯示」；用 /verity hide | show 切換，設定會記住）
  const VKEY = 'opusmc:verity:visible';
  function verityVisible() { try { return localStorage.getItem(VKEY) !== '0'; } catch (e) { return true; } }
  function setVerityVisible(v) {
    try { localStorage.setItem(VKEY, v ? '1' : '0'); } catch (e) { }
    if (!v) verityState = null;
    return !!v;
  }

  // ------------------------------------------------------------- billboard
  // 一個 quad（pos3 / uv2 / normal3），用引擎共用嘅 quadIdx。UV 可裁剪 sprite sheet 嘅某一幀。
  function modelFor(r, u0, u1) {
    const key = '__mv_bb_' + u0.toFixed(5) + '_' + u1.toFixed(5);
    if (r.models[key]) return key;
    const gl = r.gl;
    const v = new Float32Array([
      -1, -1, 0, u0, 1, 0, 0, 1,
       1, -1, 0, u1, 1, 0, 0, 1,
       1,  1, 0, u1, 0, 0, 0, 1,
      -1,  1, 0, u0, 0, 0, 0, 1,
    ]);
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 32, 20);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, r.quadIdx);
    gl.bindVertexArray(null);
    r.models[key] = { parts: [{ name: 'b', pivot: [0, 0, 0], mesh: { vao, n: 4 } }] };
    return key;
  }

  function matFor(pos, R, U, s, roll) {
    const c = Math.cos(roll || 0), sn = Math.sin(roll || 0);
    const rx = R[0] * c - U[0] * sn, ry = R[1] * c - U[1] * sn, rz = R[2] * c - U[2] * sn;
    const ux = U[0] * c + R[0] * sn, uy = U[1] * c + R[1] * sn, uz = U[2] * c + R[2] * sn;
    const fx = R[1] * U[2] - R[2] * U[1], fy = R[2] * U[0] - R[0] * U[2], fz = R[0] * U[1] - R[1] * U[0];
    const m = new Float32Array(16);
    m[0] = rx * s; m[1] = ry * s; m[2] = rz * s; m[3] = 0;
    m[4] = ux * s; m[5] = uy * s; m[6] = uz * s; m[7] = 0;
    m[8] = fx * s; m[9] = fy * s; m[10] = fz * s; m[11] = 0;
    m[12] = pos[0]; m[13] = pos[1]; m[14] = pos[2]; m[15] = 1;
    return m;
  }

  function drawOne(r, env, texKey, u0, u1, pos, R, U, size, roll, alpha) {
    if (!texKey) return;
    const name = modelFor(r, u0, u1);
    const m = matFor(pos, R, U, size, roll);
    r.drawModel(name, texKey, m, null, [0, 0], env, { bright: true, alpha: alpha == null ? 1 : alpha });
  }

  // ------------------------------------------------------------- AS sprites
  function spawn(fx, x, y, z, o) {
    if (!modOn('as') || !A.fx[fx]) return;
    o = o || {};
    if (sprites.length >= MAX_SPRITES) sprites.shift();
    const n = A.fx[fx].frames;
    sprites.push({
      id: ++seq, fx, n,
      x, y, z,
      vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0,
      grav: o.grav == null ? 0 : o.grav,
      size: o.size || 0.28, grow: o.grow || 0,
      life: o.life || (n * 2.4), age: 0,
      fps: o.fps || 2.2, roll: o.roll || 0, spin: o.spin || 0,
      alpha: o.alpha == null ? 1 : o.alpha, fade: o.fade !== false,
    });
  }

  function tick() {
    for (let i = sprites.length - 1; i >= 0; i--) {
      const s = sprites[i];
      s.age++;
      s.x += s.vx; s.y += s.vy; s.z += s.vz;
      s.vy -= s.grav;
      s.vx *= 0.94; s.vz *= 0.94;
      s.size += s.grow;
      s.roll += s.spin;
      if (s.age >= s.life) sprites.splice(i, 1);
    }
  }

  // -------------------------------------------------------------- Verity
  const PAIR = {
    neutral: ['neutral', 'neutral_talking'],
    happy: ['happy', 'happy_talking'],
    serious: ['serious_1', 'serious_talking'],
    serious2: ['serious_2', 'serious_talking'],
    serious3: ['serious_3', 'serious_talking'],
    evil: ['evil', 'evil_talking'],
    crazy: ['crazy', 'crazy_talking'],
    hurt: ['hurt', 'hurt'],
    sleep: ['happy_sleep', 'happy_sleep'],
    smile: ['smiling_evil', 'smiling_evil'],
    blank: ['noface', 'noface'],
  };
  function faceFor(expr, talking, t) {
    const p = PAIR[expr] || PAIR.neutral;
    // 講嘢：官方 talking 幀同普通幀交替，形成官方嘴型動畫
    return talking ? ((Math.floor(t / 4) % 2) ? p[1] : p[0]) : p[0];
  }
  function setVerity(st) { verityState = st; }

  const blips = [];
  function verityBlip() {
    if (!modOn('verity') || !V.sounds) return;
    const keys = Object.keys(V.sounds);
    if (!keys.length) return;
    const k = keys[Math.floor(Math.random() * 3)] || keys[0];
    try {
      let a = blips[k];
      if (!a) { a = blips[k] = new Audio(V.sounds[k]); a.volume = 0.34; }
      a.currentTime = 0;
      const p = a.play(); if (p && p.catch) p.catch(function () { });
    } catch (e) { }
  }

  // ----------------------------------------------------------------- draw
  function draw(g, env) {
    const r = g.renderer;
    if (!r || !r.gl || !r.models) return;
    const p = g.player;
    const yaw = p ? (p.yaw || 0) : 0, pitch = p ? (p.pitch || 0) : 0;
    const R = [Math.cos(yaw), 0, -Math.sin(yaw)];
    const U = [Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch), Math.cos(yaw) * Math.sin(pitch)];
    const gl = r.gl;
    const oldCull = gl.isEnabled(gl.CULL_FACE), oldBlend = gl.isEnabled(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    try {
      // Actions & Stuff：官方逐幀粒子
      if (modOn('as')) for (const s of sprites) {
        const tex = r.etex('asfx/' + s.fx);
        if (!tex) continue;
        const fi = Math.min(s.n - 1, Math.floor(s.age / s.fps) % s.n);
        const u0 = fi / s.n, u1 = (fi + 1) / s.n;
        const a = s.fade ? Math.max(0, Math.min(1, (s.life - s.age) / Math.min(9, s.life))) : 1;
        drawOne(r, env, tex, u0, u1, [s.x, s.y, s.z], R, U, s.size, s.roll, a * s.alpha);
      }
      // Verity：官方黃球（唔係原版經驗球）
      if (modOn('verity') && verityVisible() && verityState && verityState.pos) {
        const st = verityState;
        const face = faceFor(st.expr || 'neutral', !!st.talking, st.t || 0);
        const tex = r.etex('verity/' + face);
        if (tex) drawOne(r, env, tex, 0, 1, st.pos, R, U, st.size || 0.42, st.roll || 0, st.alpha == null ? 1 : st.alpha);
      }
    } finally {
      gl.depthMask(true);
      if (!oldBlend) gl.disable(gl.BLEND);
      if (oldCull) gl.enable(gl.CULL_FACE);
    }
  }

  // 拾起後喺第一人稱手上都畫官方黃球（唔好用圖集第 0 格石頭方塊頂替）
  function drawHeld(g, env, expr, t) {
    // 之前缺咗呢兩道檢查：停用模組／關咗顯示之後，手上黃球仍然會一直畫
    if (!modOn('verity') || !verityVisible()) return;
    const r = g.renderer;
    if (!r || !r.gl || !r.models) return;
    const tex = r.etex('verity/' + faceFor(expr || 'neutral', false, t || 0));
    if (!tex) return;
    g.__verityHandDraws = (g.__verityHandDraws || 0) + 1;
    const gl = r.gl;
    const oldCull = gl.isEnabled(gl.CULL_FACE), oldBlend = gl.isEnabled(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    try {
      drawOne(r, env, tex, 0, 1, [0.62, -0.52, -0.9], [1, 0, 0], [0, 1, 0], 0.075, 0.1, 1);
    } finally {
      gl.depthMask(true);
      if (!oldBlend) gl.disable(gl.BLEND);
      if (oldCull) gl.enable(gl.CULL_FACE);
    }
  }

  window.ModVisuals = {
    spawn, tick, draw, drawHeld, setVerity, faceFor, verityBlip, verityVisible, setVerityVisible,
    get count() { return sprites.length; },
    get effects() { return Object.keys(A.fx); },
    get faces() { return Object.keys(V.tex); },
    clear() { sprites.length = 0; verityState = null; },
  };
})();
