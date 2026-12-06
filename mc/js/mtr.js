'use strict';
// ===========================================================================
// MTR for Web — Minecraft Transit Railway 的网页移植（4.x 风格的路网 + 编组列车）
// ---------------------------------------------------------------------------
// 这一版实现 4.x 的完整运营闭环：
//   · 轨道：控制点 -> Catmull-Rom 样条 -> 采样折线，支持任意弯曲/上下坡
//   · 列车：三款官方车（A/C/S-Stock）自由选，1~8 节自由编组，各自转向/过弯/跟随坡道
//   · 车站：自动减速、停车、开门、关门、起步；官方 PSD 站台门与车门联动
//   · 折返、闭塞信号、时刻表自动发车、班次号、报站广播
//   · 官方贴图的 PIDS、站名牌、路线图、时钟、闸机、售票机、扶梯、电梯、感应器
//   · 上车：右键列车坐进去；潜行键下车
// ---------------------------------------------------------------------------
const MTR = (() => {
  // ---- 官方扩充包（tools/mtr_pack_extras.py）：SP1900 全车款、官方分栏、官方物品图标 ----
  const EXTRA = window.MTR_EXTRA || { veh: {}, tex: {}, icons: {}, names: {}, tabs: [] };
  if (window.MTR_DATA) {
    Object.assign(MTR_DATA.veh, EXTRA.veh || {});
    Object.assign(MTR_DATA.tex, EXTRA.tex || {});
  }
  const SP1900 = ['sp1900', 'sp1900_mini', 'sp1900_small', 'kcr_christmas', 'kcr_christmas_mini', 'kcr_christmas_small'];
  const SP_NAMES = {
    sp1900: 'SP1900 标准编组', sp1900_mini: 'SP1900 迷你编组', sp1900_small: 'SP1900 短编组',
    kcr_christmas: 'KCR 圣诞 SP1900', kcr_christmas_mini: 'KCR 圣诞·迷你', kcr_christmas_small: 'KCR 圣诞·短编组',
  };
  const VEH_NAMES = Object.assign({}, SP_NAMES, { a_train: 'A-Stock', c_train: 'C-Stock', s_train: 'S-Stock' });
  const VEH_KEYS = [...SP1900, 'a_train', 'c_train', 's_train'].filter((k) => window.MTR_DATA && MTR_DATA.veh[k]);
  // 模组停用只影响「渲染 / 互动」，绝不删存档、绝不取消物品注册 -> 不会出现紫白格缺图
  const mtrActive = () => (typeof Mods !== 'undefined' ? Mods.mtrOn() : true);
  const ICON_IMG = {}, ICON_CV = {}, ICON_PH = {};
  function placeholder(S) {
    if (ICON_PH[S]) return ICON_PH[S];
    const cv = document.createElement('canvas'); cv.width = cv.height = S;
    const x = cv.getContext('2d');
    x.fillStyle = '#1d2a38'; x.fillRect(0, 0, S, S);
    x.fillStyle = '#3c648c'; x.fillRect(1, 1, S - 2, S - 2);
    x.fillStyle = '#cfe6ff'; x.fillRect(S * 0.16, S * 0.26, S * 0.68, S * 0.11);
    x.fillRect(S * 0.16, S * 0.48, S * 0.52, S * 0.11);
    x.fillRect(S * 0.16, S * 0.70, S * 0.36, S * 0.11);
    ICON_PH[S] = cv; return cv;
  }
  function toolIcon(key, S, r, tex) {
    const ck = 'tool:' + key + '@' + S;
    if (ICON_CV[ck]) return ICON_CV[ck];
    const cv = document.createElement('canvas'); cv.width = cv.height = S;
    const x = cv.getContext('2d'); x.imageSmoothingEnabled = false;
    x.fillStyle = '#1d2a38'; x.fillRect(0, 0, S, S);
    try { const ti = r.tileIcon(tex); if (ti) x.drawImage(ti, 0, 0, 16, 16, 2, 2, S - 4, S - 4); } catch (e) { }
    x.fillStyle = 'rgba(60,100,140,0.85)'; x.fillRect(0, S * 0.80, S, S * 0.20);
    ICON_CV[ck] = cv; return cv;
  }
  // 官方 signal_connector / signal_remover 的 16 种染料变体共用一张灰图，按官方染料色上色
  const DYE = {
    white: '#F0F0F0', orange: '#F9801D', magenta: '#C74EBD', light_blue: '#3AB3DA',
    yellow: '#FED83D', lime: '#80C71F', pink: '#F38BAA', gray: '#474F52',
    light_gray: '#9D9D97', cyan: '#169C9C', purple: '#8932B8', blue: '#3C44AA',
    brown: '#835432', green: '#5E7C16', red: '#B02E26', black: '#1D1D21',
  };
  function tintedIcon(key, S) {
    const m = /^mtr_(signal_connector|signal_remover)_([a-z_]+)$/.exec(key);
    if (!m || !DYE[m[2]]) return null;
    const ck = 'tint:' + key + '@' + S;
    if (ICON_CV[ck]) return ICON_CV[ck];
    const base = iconCanvas(key, S);
    if (!base) return null;
    const cv = document.createElement('canvas'); cv.width = cv.height = S;
    const x = cv.getContext('2d');
    x.drawImage(base, 0, 0);
    x.globalCompositeOperation = 'source-atop'; x.globalAlpha = 0.62;
    x.fillStyle = DYE[m[2]]; x.fillRect(0, 0, S, S);
    x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1;
    ICON_CV[ck] = cv; return cv;
  }
  function iconCanvas(key, S) {
    const ck = key + '@' + S;
    if (ICON_CV[ck]) return ICON_CV[ck];
    const im = ICON_IMG[key];
    if (!im || !im.complete || !im.naturalWidth) return null;
    const cv = document.createElement('canvas'); cv.width = cv.height = S;
    const cx = cv.getContext('2d'); cx.imageSmoothingEnabled = false;
    cx.drawImage(im, 0, 0, S, S);
    ICON_CV[ck] = cv;
    return cv;
  }
  // ---------------------------------------------------------------- 状态 ----
  const D = { lines: [], trains: [], depots: [], nextId: 1, nextDepotId: 1 };
  const CFG = {
    detail: 2,          // 0 低 / 1 中 / 2 高：影响轨道细分与可视距离
    showTrack: true,
    showPlat: true,     // 显示站台与站台门
    speed: 16,          // 最高速度（格/秒）
    vehicle: 'sp1900', // 默认 SP1900；VEH_KEYS 里可选全部官方车款
    cars: 3,            // 编组节数 1~8
    headway: 90,        // 时刻表发车间隔（秒）
    autoDispatch: true, // 按时刻表自动发车
    dwell: 20,          // 停站时间（tick）
    signals: true,      // 闭塞信号（前车距离保护）
    showFac: true,      // 车站设施（站牌/闸机/电梯/时钟/感应器）
    showPids: true,     // PIDS 与路线图
    announce: true,     // 报站广播
    clock: true,        // 车站时钟
  };
  // 以下尺寸全部来自官方模型（a_train.bbmodel 装配后的包围盒），不是估的
  const CAR_LEN = 23.26;  // 车厢长（格，含车头鼻子）
  const CAR_GAP = 0.4;    // 车厢间距
  const CAR_W = 2.68, CAR_H = 3.16;
  const RAIL_W = 2.23;    // 官方 rail.obj 的宽度

  const key = () => 'mtr:' + ((window.game && game.worldMeta && game.worldMeta.id) || 'noworld');
  const clamp01 = (v) => v < 0 ? 0 : v > 1 ? 1 : v;
  // 官方限速轨道：20/40/60/80/100/120/140/160/200/300 km/h -> 格/秒；旧线路沿用设定里的速度
  function lineSpeed(L) { return L && L.speed ? Math.max(1.2, Math.min(28, L.speed / 12)) : CFG.speed; }

  // ------------------------------------------------- 官方资源（MTR / MIT）----
  // 车厢几何来自 a_train.bbmodel（按 properties/vehicle 的部件表 + definition 的位置表装配），
  // 轨道几何来自 rail.obj，贴图是官方 png。全部由 mtr_model.js 装配，没有任何手搓的盒子。
  const texOf = (r, n) => MTRModel.tex(r, n);
  // 车厢模型名（head / mid / end 三种），第一次用到时装配并上传
  function carModel(r, role, vehKey) { return MTRModel.carModel(r, vehKey || CFG.vehicle, role); }
  const vehOf = (k) => (window.MTR_DATA && MTR_DATA.veh[k]) ? k : (VEH_KEYS[0] || 'a_train');
  // 编组布局按车款分别算，各车款的车长不一样（官方 bbmodel 包围盒）
  function rolesOf(cars) {
    const a = [];
    for (let i = 0; i < cars; i++) a.push(cars === 1 ? 'head' : i === 0 ? 'head' : i === cars - 1 ? 'end' : 'mid');
    return a;
  }
  function consistOf(cars, vehKey, doorOffset) {
    let off = 0; const arr = [], doors = [];
    for (const role of rolesOf(cars)) {
      const bb = MTRModel.bbox(vehKey, role);
      arr.push({ role, off: off - bb[2], len: bb[5] - bb[2] });
      off += (bb[5] - bb[2]) + CAR_GAP;
    }
    for (const it of arr) {
      const d = it.off - off / 2;
      it.d = d;
      if (doorOffset) doors.push(-d - doorOffset, -d + doorOffset);
    }
    doors.sort((a, b) => a - b);
    return { layout: arr, len: off, doors };
  }

  // 由切线构造车厢矩阵（模型：+y 上，-z 车头，+x 右侧）
  const _m = M4.create();
  function basisMat(m, x, y, z, fx, fy, fz) {
    // f = 前进方向（= 模型 -z），右 = y轴 × (-f)，上 = (-f) × 右
    let ax = -fx, ay = -fy, az = -fz;
    let L = Math.hypot(ax, ay, az) || 1; ax /= L; ay /= L; az /= L;      // 模型 +z
    let rx = az, ry = 0, rz = -ax;                                       // 右 = up × (+z)
    L = Math.hypot(rx, rz) || 1; rx /= L; rz /= L;
    const ux = ay * rz - az * ry, uy = az * rx - ax * rz, uz = ax * ry - ay * rx;
    m[0] = rx; m[1] = ry; m[2] = rz; m[3] = 0;
    m[4] = ux; m[5] = uy; m[6] = uz; m[7] = 0;
    m[8] = ax; m[9] = ay; m[10] = az; m[11] = 0;
    m[12] = x; m[13] = y; m[14] = z; m[15] = 1;
    return m;
  }

  // ---------------------------------------------------------- 线路与采样 ----
  function crPoint(p0, p1, p2, p3, t) {
    const t2 = t * t, t3 = t2 * t;
    const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
    return [f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1]), f(p0[2], p1[2], p2[2], p3[2])];
  }
  function resample(line) {
    const N = line.nodes;
    line.samples = []; line.stations = []; line.len = 0;
    if (!N || N.length < 2) return;
    const pts = [];
    for (let i = 0; i < N.length - 1; i++) {
      const p0 = N[Math.max(0, i - 1)], p1 = N[i], p2 = N[i + 1], p3 = N[Math.min(N.length - 1, i + 2)];
      const d = Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]);
      const steps = Math.max(3, Math.round(d * (CFG.detail >= 2 ? 3 : CFG.detail === 1 ? 2 : 1)));
      for (let k = 0; k < steps; k++) pts.push(crPoint(p0, p1, p2, p3, k / steps));
    }
    pts.push([N[N.length - 1][0], N[N.length - 1][1], N[N.length - 1][2]]);
    let s = 0;
    line.samples.push({ p: pts[0], s: 0 });
    for (let i = 1; i < pts.length; i++) {
      s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
      line.samples.push({ p: pts[i], s });
    }
    line.len = s;
    // 车站：控制点带 station 标记的，算出它在折线上的投影距离
    N.forEach((n) => {
      if (!n.station) return;
      let best = 0, bd = 1e9;
      for (const sm of line.samples) {
        const d = (sm.p[0] - n[0]) ** 2 + (sm.p[2] - n[2]) ** 2;
        if (d < bd) { bd = d; best = sm.s; }
      }
      line.stations.push({ s: best, name: n.name || '车站' });
    });
    line.stations.sort((a, b) => a.s - b.s);
  }
  const _pa = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  function posAt(line, s) {
    const S = line.samples;
    if (!S.length) return null;
    s = Math.max(0, Math.min(line.len, s));
    let lo = 0, hi = S.length - 1;
    while (lo < hi - 1) { const m = (lo + hi) >> 1; if (S[m].s <= s) lo = m; else hi = m; }
    const a = S[lo], b = S[Math.min(S.length - 1, lo + 1)];
    const d = b.s - a.s || 1, k = (s - a.s) / d;
    _pa.x = a.p[0] + (b.p[0] - a.p[0]) * k;
    _pa.y = a.p[1] + (b.p[1] - a.p[1]) * k;
    _pa.z = a.p[2] + (b.p[2] - a.p[2]) * k;
    const dx = b.p[0] - a.p[0], dy = b.p[1] - a.p[1], dz = b.p[2] - a.p[2];
    _pa.yaw = Math.atan2(-dz, dx);
    _pa.pitch = Math.atan2(dy, Math.hypot(dx, dz) || 1);
    return _pa;
  }

  // posAt 返回的是同一个复用对象，连续取多点会互相覆盖 —— 取值时先复制
  function pAt(line, s) { const q = posAt(line, s); return { x: q.x, y: q.y, z: q.z }; }

  // ---------------------------------------------------------- 轨道几何 ----
  // 官方 rail.obj：两根钢轨 + 枕木（0.6 格一节，正好是真实枕木间距）。
  // 整条线一次烤进一个 VAO，画的时候一次 draw call。
  function buildRail(r, line) {
    dropRail(r, line);
    const S = line.samples;
    if (!S.length || line.len < 0.3) return;
    const o = line.nodes[0];
    line.origin = [o[0], o[1], o[2]];
    const base = MTRModel.railQuads(), pu = MTRModel.RAIL_UNIT;
    const unit = pu * (CFG.detail >= 2 ? 1 : CFG.detail === 1 ? 1.7 : 2.6);
    const zs = unit / pu;
    const ox = line.origin[0], oy = line.origin[1], oz = line.origin[2];
    const data = [];
    for (let s = 0; s < line.len; s += unit) {
      const sc = Math.min(line.len, s + unit / 2);
      const q = pAt(line, sc), qa = pAt(line, Math.max(0, sc - 0.3)), qb = pAt(line, Math.min(line.len, sc + 0.3));
      let fx = qb.x - qa.x, fy = qb.y - qa.y, fz = qb.z - qa.z;
      const L = Math.hypot(fx, fy, fz) || 1; fx /= L; fy /= L; fz /= L;
      // 模型 +z 是长度方向：Z=f，X=up×Z，Y=Z×X
      const ax = fx, ay = fy, az = fz;
      let bx = az, bz = -ax; const bl = Math.hypot(bx, bz) || 1; bx /= bl; bz /= bl;
      const cx = ay * bz - az * 0, cy = az * bx - ax * bz, cz = ax * 0 - ay * bx;
      const px = q.x - ox, py = q.y - oy, pz = q.z - oz;
      for (const f of base) {
        for (let k = 0; k < 4; k++) {
          const v = f.p[k], vz = v[2] * zs;
          data.push(
            px + bx * v[0] + cx * v[1] + ax * vz,
            py + 0 * v[0] + cy * v[1] + ay * vz,
            pz + bz * v[0] + cz * v[1] + az * vz,
            f.uv[k][0], f.uv[k][1],
            bx * f.n[0] + cx * f.n[1] + ax * f.n[2],
            cy * f.n[1] + ay * f.n[2],
            bz * f.n[0] + cz * f.n[1] + az * f.n[2]);
        }
      }
    }
    const gl = r.gl, vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 32, 20);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, r.quadIdx);
    gl.bindVertexArray(null);
    line.rail = { vao, n: data.length / 8 };
    r.models['mtr_rail_' + line.id] = { parts: [{ name: 'rail', pivot: [0, 0, 0], mesh: line.rail }] };
  }
  function dropRail(r, line) {
    if (line.rail) { try { r.gl.deleteVertexArray(line.rail.vao); } catch (e) { } delete r.models['mtr_rail_' + line.id]; line.rail = null; }
  }
  function drawRails(g, env, a) {
    if (!mtrActive() || !CFG.showTrack) return;
    const r = g.renderer;
    const tid = texOf(r, 'rail');
    if (!tid) return;
    const cam = r.camPos, maxD = (CFG.detail >= 2 ? 220 : CFG.detail === 1 ? 150 : 100);
    for (const line of D.lines) {
      if (!line.samples || line.samples.length < 2) continue;
      const mid = line.samples[line.samples.length >> 1].p;
      if (Math.hypot(mid[0] - cam[0], mid[2] - cam[2]) > maxD + line.len / 2) continue;
      if (!line.rail) buildRail(r, line);
      const m = M4.create();
      M4.translate(m, line.origin[0], line.origin[1], line.origin[2]);
      const lid = g.world.getLight(Math.floor(mid[0]), Math.floor(mid[1]) + 1, Math.floor(mid[2]));
      const l = [(lid >> 4) / 15, (lid & 15) / 15];
      r.drawModel('mtr_rail_' + line.id, tid, m, null, l, env);
    }
  }


  // ------------------------------------------------------------- 列车实体 ----
  class Train extends Vehicle {
    constructor(g, line, s, dir) {
      const p = posAt(line, s) || { x: 0, y: 64, z: 0 };
      super(g, p.x, p.y, p.z, CAR_W, 3);
      this.type = 'mtr_train';
      this.line = line; this.s = s || 0; this.dir = dir || 1;
      this._layout = null; this._len = 0; this._veh = ''; this._cars = 0;
      this.vehKey = vehOf(CFG.vehicle);
      this.v = 0; this.cars = CFG.cars; this.doorOpen = 0; this.doorTarget = 0;
      this.dwell = 0; this.nextStation = -1; this.state = 'run';
      this.runNo = 0; this.dest = destOf(line, this.dir);
      this.annKey = ''; this.signalHold = false;
      this.name = 'MTR 列车';
      this.canRide = true;
      this.yaw = p.yaw;
      this.persistent = true;
      this.tickN = 0;
    }
    // 编组布局：按官方每种车（head/mid/end）模型的真实长度排，s 是整个编组的中心
    layout() {
      if (this._layout && this._veh === this.vehKey && this._cars === this.cars) return this._layout;
      const c = consistOf(this.cars, this.vehKey, 0);
      this._len = c.len; this._layout = c.layout;
      this._veh = this.vehKey; this._cars = this.cars;
      return this._layout;
    }
    get consistLen() { this.layout(); return this._len; }
    seat() {
      const q = this.carPos(0, 0);
      return [q[0], q[1] + 1.4, q[2]];
    }
    // 第 i 节车厢原点在线上的位置（车厢原点 = 车体中心，模型自带前后鼻子）
    carPos(i) {
      const L = this.layout(), it = L[Math.min(i, L.length - 1)];
      return pAt(this.line, Math.max(0, Math.min(this.line.len, this.s - it.d)));
    }
    box() {
      const q = this.carPos(0), hw = CAR_W / 2 + 0.3;
      return [q.x - CAR_LEN / 2, q.y - 0.2, q.z - hw, q.x + CAR_LEN / 2, q.y + CAR_H + 0.2, q.z + hw];
    }
    interact(p) {
      if (p.sneaking) return false;
      p.mount(this);
      return true;
    }
    dropSelf() { }
    hurt() { return false; }
    tick() {
      const g = this.game, L = this.line;
      this.savePrev();
      this.age++;
      if (!L || !L.samples || L.samples.length < 2) return;
      const dt = 1 / 20;
      const half = this.consistLen / 2;
      // ---- 到站停靠 ----
      if (this.state === 'stop') {
        this.v = 0;
        this.doorTarget = 1;
        if (--this.dwell <= 0) {
          this.state = 'run'; this.doorTarget = 0; this.nextStation = -1;
          this.dest = destOf(L, this.dir);
        }
      } else {
        this.doorTarget = 0;
        let target = -1, td = 1e9, tname = '';
        for (const st of L.stations) {
          const dd = this.dir > 0 ? st.s - this.s : this.s - st.s;
          if (dd > -1.5 && dd < td) { td = dd; target = st.s; tname = st.name; }
        }
        let want = lineSpeed(L);
        if (target >= 0 && td > 0) want = Math.min(want, Math.max(1.2, Math.sqrt(2 * 6 * td)));
        // ---- 闭塞信号：前方有车就减速、太近就停车 ----
        const gap = frontGap(L, this.s + this.dir * half, this.dir, this);
        this.signalHold = CFG.signals && gap < 30;
        if (CFG.signals && gap < 48) want = Math.min(want, Math.max(0, (gap - 28) * 0.5));
        // ---- 进站广播（每站每方向只播一次）----
        if (target >= 0 && td > 2 && td < 34 && this.annKey !== 'n' + target + this.dir) {
          this.annKey = 'n' + target + this.dir;
          announceNext(tname, this.dest);
        }
        if (this.v < want) this.v = Math.min(want, this.v + 3.5 * dt);
        else this.v = Math.max(want, this.v - 8 * dt);
        this.s += this.dir * this.v * dt;
        if (target >= 0 && td <= 0.55 && this.v <= 2.6) {
          this.s = target; this.state = 'stop'; this.dwell = CFG.dwell; this.v = 0;
          announceArrive(tname);
        }
        if (this.s >= L.len - half) { this.s = L.len - half; this.dir = -1; this.v = 0; this.state = 'stop'; this.dwell = 60; announceTurn(this); }
        if (this.s <= half) { this.s = half; this.dir = 1; this.v = 0; this.state = 'stop'; this.dwell = 60; announceTurn(this); }
      }
      this.doorOpen += Math.sign(this.doorTarget - this.doorOpen) * Math.min(0.08, Math.abs(this.doorTarget - this.doorOpen));
      const q = posAt(L, this.s);
      this.pos[0] = q.x; this.pos[1] = q.y; this.pos[2] = q.z; this.yaw = q.yaw;
      if (this.rider) this.rider.followVehicle(this);
      this.tickN++;
    }
    drawSelf(g, ip, a, env, l) {
      const r = g.renderer;
      const vk = this.vehKey;
      const tid = MTRModel.tex(r, vk);
      if (!tid) return;
      const btid = MTRModel.tex(r, 'bogie_1');
      const bname = btid ? MTRModel.carModel(r, 'bogie_1', 'common') : null;
      const L = this.layout();
      const mk = (sc) => {
        const q = pAt(this.line, Math.max(0, Math.min(this.line.len, sc)));
        const qa = pAt(this.line, Math.max(0, sc - 0.5));
        const qb = pAt(this.line, Math.min(this.line.len, sc + 0.5));
        return basisMat(M4.create(), q.x, q.y, q.z, qb.x - qa.x, qb.y - qa.y, qb.z - qa.z);
      };
      for (const it of L) {
        const name = MTRModel.carModel(r, vk, it.role);
        if (!name) continue;
        const sc = this.s - it.d;
        // 模型 +z 是车尾方向，对应线上的弧长减小
        const m = mk(sc);
        r.drawModel(name, tid, m, null, l, env);
        // 车窗玻璃：半透明，走混合、不写深度
        const gname = MTRModel.carModel(r, vk, it.role, true);
        if (gname) {
          const gl = r.gl;
          gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
          r.drawModel(gname, tid, m, null, l, env);
          gl.depthMask(true); gl.disable(gl.BLEND);
        }
        // 转向架：官方 bogie_1 模型，摆在车体前后两端
        if (bname) {
          const bb = MTRModel.bbox(vk, it.role);
          for (const bz of [bb[2] + 3.4, bb[5] - 3.4]) r.drawModel(bname, btid, mk(sc - bz), null, l, env);
        }
      }
      // 車廂之間嘅官方風擋／貫通道：用 common.json 參數 + 官方 gangway 貼圖生成，
      // 唔係 bbmodel 骨，所以唔可以靠 carModel 載入（舊版完全漏咗呢一步）。
      const gang = MTRModel.gangway(r, vk);
      if (gang.length && L.length > 1) {
        // 風擋跟車：前半貼前車切線、後半貼後車切線，共用兩車中點；
        // 過彎時兩半各自轉向形成柔性摺角，唔再係一舊「死模型」。
        const tangentAt = (sc) => {
          const qa = pAt(this.line, Math.max(0, sc - 0.5));
          const qb = pAt(this.line, Math.min(this.line.len, sc + 0.5));
          return [qb.x - qa.x, qb.y - qa.y, qb.z - qa.z];
        };
        const basisAt = (x, y, z, dir, scale) => {
          const m = basisMat(M4.create(), x, y, z, dir[0], dir[1], dir[2]);
          m[8] *= scale; m[9] *= scale; m[10] *= scale;
          return m;
        };
        for (let i = 0; i < L.length - 1; i++) {
          const scA = this.s - L[i].d, scB = this.s - L[i + 1].d;
          const qa = pAt(this.line, Math.max(0, Math.min(this.line.len, scA)));
          const qb = pAt(this.line, Math.max(0, Math.min(this.line.len, scB)));
          const cx = (qa.x + qb.x) / 2, cy = (qa.y + qb.y) / 2, cz = (qa.z + qb.z) / 2;
          const dirA = tangentAt(scA), dirB = tangentAt(scB);
          const nominal = Math.abs(L[i].d - L[i + 1].d) || 1;
          const dist = Math.hypot(qb.x - qa.x, qb.y - qa.y, qb.z - qa.z);
          const scale = Math.max(0.7, Math.min(1.35, dist / nominal));
          for (const q of gang) {
            const gt = MTRModel.tex(r, q.tex);
            if (!gt) continue;
            const gm = basisAt(cx, cy, cz, q.half === 'f' ? dirA : dirB, scale);
            r.drawModel(q.name, gt, gm, null, l, env);
          }
        }
      }
    }
  }


  // ------------------------------------------------- 站台与站台门（PSD）----
  // 贴图全部是 MTR 官方 png；尺寸照官方模型：站台 4 格宽、PSD 玻璃 2 格 + 0.45 格顶带。
  // 站台门按官方车辆定义（a_train 每节车厢两扇门，门心在车厢中心 ±5 格）对齐。
  const PL = { edge: 1.32, w: 4.0, h: 1.0, psdH: 2.0, bandH: 0.45, doorW: 2.0, carDoor: 5.0 };

  // REPEAT 版贴图：站台地面要按格平铺，CLAMP 会把边缘拉花
  function texR(r, name) {
    const k = '@mtrr/' + name;
    if (r.entityTex[k]) return k;
    if (!r._mtrrWait) r._mtrrWait = new Set();
    if (r._mtrrWait.has(k)) return null;
    const src = window.MTR_DATA && MTR_DATA.tex[name];
    if (!src) return null;
    r._mtrrWait.add(k);
    const im = new Image();
    im.onload = () => { r.images[k] = im; r.entityTex[k] = r.tex2D(im, true); };
    im.src = src;
    return null;
  }

  // 轨道在弧长 s 处的局部坐标架：F 前进方向，R 右方向（水平）
  function frameAt(line, s) {
    const a = pAt(line, Math.max(0, s - 0.4)), b = pAt(line, Math.min(line.len, s + 0.4));
    let fx = b.x - a.x, fy = b.y - a.y, fz = b.z - a.z;
    const L = Math.hypot(fx, fy, fz) || 1; fx /= L; fy /= L; fz /= L;
    const q = pAt(line, s);
    return { x: q.x, y: q.y, z: q.z, fx, fy, fz, rx: fz, rz: -fx };
  }
  // 坐标架里的一点：横向 off、高度 h
  const at = (f, off, h) => [f.x + f.rx * off, f.y + h, f.z + f.rz * off];

  // 加四边形，按期望法线自动纠正绕序（引擎开着背面剔除）
  function addQ(out, P, U, want) {
    const ax = P[1][0] - P[0][0], ay = P[1][1] - P[0][1], az = P[1][2] - P[0][2];
    const bx = P[2][0] - P[0][0], by = P[2][1] - P[0][1], bz = P[2][2] - P[0][2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    if (nx * want[0] + ny * want[1] + nz * want[2] < 0) { P = [P[0], P[3], P[2], P[1]]; U = [U[0], U[3], U[2], U[1]]; }
    out.push({ p: P, uv: U, n: want });
  }
  function reg(r, name, quads) {
    if (!quads.length) return null;
    const mesh = MTRModel.upload(r, quads, 0);
    r.models[name] = { parts: [{ name: 'q', pivot: [0, 0, 0], mesh }] };
    return name;
  }

  // 3 节编组的门位置（相对编组中心），与 Train.layout 同一套排法
  function consistDoors(cars, vehKey) {
    const c = consistOf(cars, vehOf(vehKey || CFG.vehicle), PL.carDoor);
    return { doors: c.doors, len: c.len };
  }

  function buildPlatform(r, line) {
    const P = line.plat;
    if (!P) return;
    dropPlatform(r, line);
    const side = P.side;
    const a0 = side * PL.edge, a1 = side * (PL.edge + PL.w);
    const yb = -0.7, yt = PL.h;
    const topQ = [], ovQ = [], lineQ = [], sideQ = [], bandQ = [], glassB = [], glassT = [];
    // —— 月台按 1×1 方塊逐格鋪，每格貼一張完整 block 貼圖（重複），格與格之間有真．方塊界線，
    //    唔再係一整條拉通貼圖（之前被併成一長條、冇還原度）。MTR 嘅月台方塊係一個個獨立嘅。
    const segs = [];
    {
      let cur = P.s0;
      const sb = Math.ceil(P.s0 - 1e-9), eb = Math.floor(P.s1 + 1e-9);
      for (let k = sb; k <= eb; k++) {
        if (k > cur + 1e-9) { segs.push([cur, Math.min(k, P.s1)]); cur = Math.min(k, P.s1); }
      }
      if (cur < P.s1 - 1e-9) segs.push([cur, P.s1]);
    }
    for (const sgmt of segs) {
      const A = { s: sgmt[0], f: frameAt(line, sgmt[0]) };
      const B = { s: sgmt[1], f: frameAt(line, sgmt[1]) };
      const lu = sgmt[1] - sgmt[0];                 // 呢一格嘅長度（≈1）
      const rn = [A.f.rx * side, 0, A.f.rz * side];
      // 頂：每格 × 每闊格 一張完整瓷磚（UV 每格 0..1，重複 → 出方塊界線）
      for (let j = 0; j < PL.w; j++) {
        const o0 = a0 + side * j, o1 = a0 + side * (j + 1);
        addQ(topQ, [at(A.f, o0, yt), at(B.f, o0, yt), at(B.f, o1, yt), at(A.f, o1, yt)],
          [[0, j], [lu, j], [lu, j + 1], [0, j + 1]], [0, 1, 0]);
      }
      // 面：磚縫／黃線薄層，長度隨每格重複
      for (let j = 0; j < PL.w; j++) {
        const o0 = a0 + side * j, o1 = a0 + side * (j + 1);
        const v0 = j === 0 ? 1.0 : 0.875, v1 = j === 0 ? 0.875 : 0.0;
        addQ(ovQ, [at(A.f, o0, yt + 0.004), at(B.f, o0, yt + 0.004), at(B.f, o1, yt + 0.004), at(A.f, o1, yt + 0.004)],
          [[0, v0], [lu, v0], [lu, v1], [0, v1]], [0, 1, 0]);
      }
      // 立面：軌道側 + 背面，每格一段
      addQ(sideQ, [at(A.f, a0, yb), at(B.f, a0, yb), at(B.f, a0, yt), at(A.f, a0, yt)],
        [[0, 0], [lu, 0], [lu, yt - yb], [0, yt - yb]], [-rn[0], 0, -rn[2]]);
      addQ(sideQ, [at(A.f, a1, yb), at(B.f, a1, yb), at(B.f, a1, yt), at(A.f, a1, yt)],
        [[0, 0], [lu, 0], [lu, yt - yb], [0, yt - yb]], rn);
    }
    // 两端封口
    for (const [s, sg] of [[P.s0, -1], [P.s1, 1]]) {
      const f = frameAt(line, s);
      addQ(sideQ, [at(f, a0, yb), at(f, a1, yb), at(f, a1, yt), at(f, a0, yt)],
        [[0, 0], [PL.w, 0], [PL.w, yt - yb], [0, yt - yb]], [f.fx * sg, 0, f.fz * sg]);
    }

    const doors = P.doors || [];
    const inDoor = (s) => doors.some((d) => Math.abs(s - d) < PL.doorW / 2 - 1e-6);
    const o = side * (PL.edge + 0.10);
    for (let s = Math.ceil(P.s0); s + 1 <= P.s1 + 1e-6; s += 1) {
      if (inDoor(s + 0.5)) continue;
      const f0 = frameAt(line, s), f1 = frameAt(line, s + 1);
      const nOut = [side * f0.rx, 0, side * f0.rz];
      for (const nrm of [nOut, [-nOut[0], 0, -nOut[2]]]) {
        addQ(glassB, [at(f0, o, yt), at(f1, o, yt), at(f1, o, yt + 1), at(f0, o, yt + 1)],
          [[0, 1], [1, 1], [1, 0], [0, 0]], nrm);
        addQ(glassT, [at(f0, o, yt + 1), at(f1, o, yt + 1), at(f1, o, yt + 2), at(f0, o, yt + 2)],
          [[0, 1], [1, 1], [1, 0], [0, 0]], nrm);
      }
      // 顶带：在轨道侧往外探出一段，遮住玻璃上沿
      const bo = side * (PL.edge + 0.02), bi = side * (PL.edge + 0.44);
      const y1 = yt + PL.psdH, y2 = yt + PL.psdH + PL.bandH;
      addQ(bandQ, [at(f0, bo, y1), at(f1, bo, y1), at(f1, bo, y2), at(f0, bo, y2)],
        [[0, 1], [1, 1], [1, 0], [0, 0]], nOut);
      addQ(bandQ, [at(f0, bi, y1), at(f1, bi, y1), at(f1, bi, y2), at(f0, bi, y2)],
        [[0, 1], [1, 1], [1, 0], [0, 0]], [-nOut[0], 0, -nOut[2]]);
      addQ(bandQ, [at(f0, bo, y2), at(f1, bo, y2), at(f1, bi, y2), at(f0, bi, y2)],
        [[0, 0], [1, 0], [1, 1], [0, 1]], [0, 1, 0]);
      addQ(bandQ, [at(f0, bo, y1), at(f1, bo, y1), at(f1, bi, y1), at(f0, bi, y1)],
        [[0, 0], [1, 0], [1, 1], [0, 1]], [0, -1, 0]);
    }

    const id = line.id;
    P.m = {
      top: reg(r, 'mtr_plat_' + id + '_top', topQ),
      ov: reg(r, 'mtr_plat_' + id + '_ov', ovQ),
      side: reg(r, 'mtr_plat_' + id + '_side', sideQ),
      band: reg(r, 'mtr_plat_' + id + '_band', bandQ),
      gB: reg(r, 'mtr_plat_' + id + '_gb', glassB),
      gT: reg(r, 'mtr_plat_' + id + '_gt', glassT),
    };
    P.built = true;
    buildDoors(r, line);
  }

  // 站台门：左右各一扇，开门时沿轨道向两侧滑开（像真的一样）
  function buildDoors(r, line) {
    const P = line.plat;
    if (!P) return;
    if (!P.dm) P.dm = {};
    for (const k of ['dlb', 'dlt', 'drb', 'drt']) {
      const nm = P.dm[k];
      if (nm && r.models[nm]) { try { r.gl.deleteVertexArray(r.models[nm].parts[0].mesh.vao); } catch (e) { } delete r.models[nm]; }
      P.dm[k] = null;
    }
    const o = P.side * (PL.edge + 0.10), yt = PL.h;
    const open = P.open || 0;
    const L = [[], [], [], []];
    for (const d of P.doors || []) {
      const segs = [[d - 1 - open, d - open, 0], [d + open, d + 1 + open, 2]];
      for (const [sa, sb, li] of segs) {
        const f0 = frameAt(line, Math.max(0, sa)), f1 = frameAt(line, Math.min(line.len, sb));
        const nOut = [P.side * f0.rx, 0, P.side * f0.rz];
        for (const nrm of [nOut, [-nOut[0], 0, -nOut[2]]]) {
          addQ(L[li], [at(f0, o, yt), at(f1, o, yt), at(f1, o, yt + 1), at(f0, o, yt + 1)],
            [[0, 1], [1, 1], [1, 0], [0, 0]], nrm);
          addQ(L[li + 1], [at(f0, o, yt + 1), at(f1, o, yt + 1), at(f1, o, yt + 2), at(f0, o, yt + 2)],
            [[0, 1], [1, 1], [1, 0], [0, 0]], nrm);
        }
      }
    }
    const id = line.id;
    P.dm.dlb = reg(r, 'mtr_door_' + id + '_dlb', L[0]);
    P.dm.dlt = reg(r, 'mtr_door_' + id + '_dlt', L[1]);
    P.dm.drb = reg(r, 'mtr_door_' + id + '_drb', L[2]);
    P.dm.drt = reg(r, 'mtr_door_' + id + '_drt', L[3]);
  }

  function dropPlatform(r, line) {
    const P = line.plat;
    if (!P) return;
    if (P.m) for (const k in P.m) {
      const nm = P.m[k];
      if (nm && r.models[nm]) { try { r.gl.deleteVertexArray(r.models[nm].parts[0].mesh.vao); } catch (e) { } delete r.models[nm]; }
    }
    if (P.dm) for (const k in P.dm) {
      const nm = P.dm[k];
      if (nm && r.models[nm]) { try { r.gl.deleteVertexArray(r.models[nm].parts[0].mesh.vao); } catch (e) { } delete r.models[nm]; }
    }
    P.m = null; P.dm = null; P.built = false;
  }

  // 在轨道旁建站台：side = +1 右侧 / -1 左侧
  function buildStation(g, pos, side) {
    const pr = project(pos);
    if (!pr) return '附近没有轨道，先铺一条';
    const L = pr.line;
    const cd = consistDoors(CFG.cars, CFG.vehicle);
    const half = cd.len / 2 + 3;
    if (pr.s - half < 0 || pr.s + half > L.len)
      return '这里太靠线头了，往中间挪一点（站台要 ' + (half * 2).toFixed(0) + ' 格长）';
    L.plat = {
      s0: pr.s - half, s1: pr.s + half, side, name: stationName(L),
      doors: cd.doors.map((d) => pr.s + d), open: 0, built: false, m: null, dm: null,
    };
    dropFacilities(g.renderer, L);
    buildPlatform(g.renderer, L);
    save(g);
    return '站台已建成：' + (half * 2).toFixed(0) + ' 格长 · ' + cd.doors.length + ' 组站台门';
  }

  function drawPlatforms(g, env) {
    if (!mtrActive() || CFG.showPlat === false) return;
    const r = g.renderer, cam = r.camPos;
    const I = M4.create();
    for (const line of D.lines) {
      const P = line.plat;
      if (!P) continue;
      const mid = pAt(line, (P.s0 + P.s1) / 2);
      if (Math.hypot(mid.x - cam[0], mid.z - cam[2]) > 200) continue;
      if (!P.built) { buildPlatform(r, line); if (!P.built) continue; }
      let want = 0;
      for (const t of D.trains) {
        if (t.line !== line || t.state !== 'stop') continue;
        if (t.s > P.s0 - 2 && t.s < P.s1 + 2) { want = 1; break; }
      }
      if (Math.abs((P.open || 0) - want) > 0.004) {
        P.open = (P.open || 0) + (want - (P.open || 0)) * 0.2;
        if (Math.abs(P.open - want) < 0.02) P.open = want;
        buildDoors(r, line);
      }
      const lid = g.world.getLight(Math.floor(mid.x), Math.floor(mid.y) + 2, Math.floor(mid.z));
      const li = [(lid >> 4) / 15, (lid & 15) / 15];
      const tPlat = texR(r, 'plat'), tBase = texR(r, 'plat_base'), tSide = texR(r, 'plat_side'), tBand = texR(r, 'psd_top');
      const tGB = texR(r, 'psd_glass_b'), tGT = texR(r, 'psd_glass_t');
      const tLB = texR(r, 'psd_dl_b'), tLT = texR(r, 'psd_dl_t');
      const tRB = texR(r, 'psd_dr_b'), tRT = texR(r, 'psd_dr_t');
      const gl = r.gl;
      if (P.m.side && tSide) r.drawModel(P.m.side, tSide, I, null, li, env);
      if (P.m.top && tBase) r.drawModel(P.m.top, tBase, I, null, li, env);
      const anyGlass = P.m.gB && tGB || P.m.gT && tGT || P.dm.dlb && tLB || P.dm.drt && tRT;
      // 砖缝 + 黄线 / 玻璃 / 门：都要透明混合
      if (anyGlass || (P.m.ov && tPlat)) {
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
        if (P.m.ov && tPlat) r.drawModel(P.m.ov, tPlat, I, null, li, env);
        if (P.m.gB && tGB) r.drawModel(P.m.gB, tGB, I, null, li, env);
        if (P.m.gT && tGT) r.drawModel(P.m.gT, tGT, I, null, li, env);
        if (P.dm.dlb && tLB) r.drawModel(P.dm.dlb, tLB, I, null, li, env);
        if (P.dm.dlt && tLT) r.drawModel(P.dm.dlt, tLT, I, null, li, env);
        if (P.dm.drb && tRB) r.drawModel(P.dm.drb, tRB, I, null, li, env);
        if (P.dm.drt && tRT) r.drawModel(P.dm.drt, tRT, I, null, li, env);
        gl.depthMask(true); gl.disable(gl.BLEND);
      }
      if (P.m.band && tBand) r.drawModel(P.m.band, tBand, I, null, li, env);
    }
  }

  // =========================================================================
  // 运营系统：时刻表 / 闭塞 / 报站 / PIDS / 官方车站设施
  // 所有方块贴图都是 MTR 官方 textures/block/*.png；文字层用 canvas 动态绘制，
  // 与模组本身的 DynamicTexture 一样（官方也是把站名画到贴图上）。
  // =========================================================================
  const SCHED = { t: 0, last: {}, nextRun: 1 };
  const ANN = { ctx: null };

  function destOf(L, dir) {
    if (!L || !L.stations || !L.stations.length) return '终点站';
    return dir > 0 ? L.stations[L.stations.length - 1].name : L.stations[0].name;
  }
  // 前方最近列车的净空距离（减去对方车长一半）
  function frontGap(L, s, dir, self) {
    let best = 1e9;
    for (const t of D.trains) {
      if (t === self || t.line !== L) continue;
      const d = (t.s - s) * dir;
      if (d > 0) best = Math.min(best, d - t.consistLen / 2);
    }
    return best;
  }
  function signalRed(L, s) {
    if (!CFG.signals) return false;
    for (const t of D.trains) if (t.line === L && Math.abs(t.s - s) < 26) return true;
    return false;
  }
  // ---- 报站：合成「叮咚」+ 浏览器内建语音，不加载任何音频档 ----
  function chime(a, b) {
    if (!CFG.announce) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ANN.ctx = ANN.ctx || new AC();
      const c = ANN.ctx;
      if (c.state === 'suspended') c.resume();
      [[a, 0], [b, 0.22]].forEach(([f, off]) => {
        const o = c.createOscillator(), gn = c.createGain();
        o.type = 'sine'; o.frequency.value = f;
        const t0 = c.currentTime + off;
        gn.gain.setValueAtTime(0.0001, t0);
        gn.gain.exponentialRampToValueAtTime(0.075, t0 + 0.02);
        gn.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.42);
        o.connect(gn); gn.connect(c.destination); o.start(t0); o.stop(t0 + 0.45);
      });
    } catch (e) { }
  }
  function say(text) {
    if (!CFG.announce || !window.speechSynthesis || !text) return;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-HK'; u.rate = 0.98; u.volume = 0.6;
      window.speechSynthesis.speak(u);
    } catch (e) { }
  }
  function announceNext(name, dest) { chime(784, 1046); say('下一站 ' + (name || '車站') + '，列車開往 ' + (dest || '終點站')); }
  function announceArrive(name) { chime(1046, 784); say((name || '車站') + ' 到了，請小心車門'); }
  function announceTurn(t) { t.dest = destOf(t.line, t.dir); }

  // ---- 車廠 Depot（官方 DashboardScreen 嘅 DEPOTS 分頁 + EditDepotScreen 資料層）----
  function depotLine(d) { return D.lines.find((L) => L.id === d.line) || null; }
  function addDepot(g, o) {
    const L = D.lines.find((x) => x.id === (o && o.line)) || D.lines[0];
    if (!L) return null;
    const d = {
      id: D.nextDepotId++, name: String((o && o.name) || ('車廠 ' + (D.depots.length + 1))).slice(0, 24),
      line: L.id, s: Math.max(0, Math.min(L.len || 0, Number((o && o.s) || 36) || 36)),
    };
    D.depots.push(d); save(g);
    return d;
  }
  function updateDepot(g, id, o) {
    const d = D.depots.find((x) => x.id === id);
    if (!d) return null;
    if (o && o.name !== undefined) d.name = String(o.name).slice(0, 24) || d.name;
    if (o && o.line !== undefined && D.lines.some((L) => L.id === o.line)) d.line = o.line;
    if (o && o.s !== undefined) { const L = depotLine(d); d.s = Math.max(0, Math.min(L ? L.len : 300, Number(o.s) || 0)); }
    save(g);
    return d;
  }
  function removeDepot(g, id) {
    const i = D.depots.findIndex((x) => x.id === id);
    if (i < 0) return false;
    D.depots.splice(i, 1); save(g);
    return true;
  }

  // ---- 时刻表：官方係由車廠 Depot 按班次派車，唔係喺固定位置憑空生車 ----
  function tickDispatch(g) {
    if (!mtrActive()) return;
    SCHED.t += 1 / 20;
    if (!CFG.autoDispatch || !g || !g.entities) return;
    for (const L of D.lines) {
      if (L.len < 60) continue;
      const depots = D.depots.filter((d) => d.line === L.id);
      if (!depots.length) continue;                 // 冇車廠就唔派車（官方行為）
      const last = SCHED.last[L.id] == null ? -CFG.headway : SCHED.last[L.id];
      if (SCHED.t - last < CFG.headway) continue;
      const onLine = D.trains.filter((t) => t.line === L);
      const cap = Math.max(1, Math.min(6, Math.floor(L.len / 110)));
      if (onLine.length >= cap) continue;
      const dep = depots[0];
      const s0 = Math.max(0, Math.min(L.len, dep.s));
      if (onLine.some((t) => t.s < s0 + 24 && t.dir > 0)) continue;
      try {
        const t = new Train(g, L, s0, 1);
        t.runNo = SCHED.nextRun++;
        g.entities.push(t); D.trains.push(t);
        SCHED.last[L.id] = SCHED.t;
        save(g);
        g.ui.message('MTR：' + dep.name + ' 派出 ' + L.name + ' 第 ' + t.runNo + ' 班（' + VEH_NAMES[t.vehKey] + ' · ' + t.cars + ' 節）', '#7CD4FF');
      } catch (e) { }
    }
  }

  // ---- 动态 canvas 贴图（官方也是运行时把站名画上贴图）----
  function dynTex(r, key, w, h, paint) {
    if (!r._mtrDyn) r._mtrDyn = {};
    let e = r._mtrDyn[key];
    const gl = r.gl;
    if (!e) {
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      e = { cv, x: cv.getContext('2d'), t: gl.createTexture() };
      gl.bindTexture(gl.TEXTURE_2D, e.t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      r.entityTex[key] = e.t;
      r._mtrDyn[key] = e;
    }
    e.x.save();
    e.x.clearRect(0, 0, w, h);
    paint(e.x, w, h);
    e.x.restore();
    gl.bindTexture(gl.TEXTURE_2D, e.t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, e.cv);
    return key;
  }
  const dynKey = (L, k) => '@mtrdyn/' + L.id + '/' + k;

  // ---- 车站资料 ----
  function stationName(L) {
    const P = L.plat; if (!P) return L.stationName || '';
    if (P.name) return P.name;
    if (L.stationName) return L.stationName;
    const mid = (P.s0 + P.s1) / 2;
    let best = null, bd = 1e9;
    for (const st of L.stations) { const d = Math.abs(st.s - mid); if (d < bd) { bd = d; best = st; } }
    return (best && bd < 60) ? best.name : (L.name + ' 站');
  }
  function interchangeOf(L) {
    const P = L.plat; if (!P) return [];
    const c = pAt(L, (P.s0 + P.s1) / 2), out = [];
    for (const O of D.lines) {
      if (O === L || !O.plat) continue;
      const q = pAt(O, (O.plat.s0 + O.plat.s1) / 2);
      if (Math.hypot(q.x - c.x, q.z - c.z) < 48) out.push(O.name);
    }
    return out;
  }
  function nextArrival(L) {
    const P = L.plat; if (!P) return null;
    const mid = (P.s0 + P.s1) / 2;
    let best = null;
    for (const t of D.trains) {
      if (t.line !== L) continue;
      const d = Math.abs(t.s - mid);
      const eta = d / Math.max(2, CFG.speed) + (t.state === 'stop' ? 0 : 2);
      if (!best || eta < best.eta) best = { t, eta, d };
    }
    return best;
  }
  function clockText(g) {
    const wt = (g && g.worldTime) || 0;
    const ticks = (((wt + 6000) % 24000) + 24000) % 24000;   // 0 tick = 06:00
    const h = Math.floor(ticks / 1000), m = Math.floor((ticks % 1000) / 1000 * 60);
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  }

  // ------------------------------------------------ 車站設施（官方貼圖）----
  const FAC = {};
  const FAC_TEX = {
    pole: 'station_pole', sign: 'station_name_tall', pids: 'pids_1',
    clock: 'clock_face', ticket: 'ticket_machine', ticket2: 'ticket_processor',
    apgB: 'apg_glass_bottom', apgT: 'apg_glass_top', apgOn: 'apg_door_light_on', apgOff: 'apg_door_light_off',
    esc: 'escalator', liftL: 'lift_door_bottom_left_1', liftR: 'lift_door_bottom_right_1',
    liftBtn: 'lift_button', sensor: 'train_schedule_sensor_on', arrow: 'platform_arrow',
    mapBg: 'dark_blue', circle: 'station_circle',
    dynSign: null, dynPids: null, dynMap: null, dynClock: null,
  };

  function dropFacilities(r, L) {
    const f = FAC[L.id];
    if (!f) return;
    for (const k in f.m) {
      const nm = f.m[k];
      if (nm && r.models[nm]) {
        try { r.gl.deleteVertexArray(r.models[nm].parts[0].mesh.vao); } catch (e) { }
        delete r.models[nm];
      }
    }
    delete FAC[L.id];
  }
  function wallQ(out, f0, f1, off, h0, h1, n, uv) {
    addQ(out, [at(f0, off, h0), at(f1, off, h0), at(f1, off, h1), at(f0, off, h1)],
      uv || [[0, 1], [1, 1], [1, 0], [0, 0]], n);
  }
  function bothQ(out, f0, f1, off, h0, h1, n) {
    wallQ(out, f0, f1, off, h0, h1, n);
    wallQ(out, f0, f1, off, h0, h1, [-n[0], -n[1], -n[2]]);
  }
  function flatQ(out, f0, f1, o0, o1, h, n, uv) {
    addQ(out, [at(f0, o0, h), at(f1, o0, h), at(f1, o1, h), at(f0, o1, h)],
      uv || [[0, 0], [1, 0], [1, 1], [0, 1]], n);
  }

  function buildFacilities(r, L) {
    const P = L.plat; if (!P) return;
    dropFacilities(r, L);
    const Q = {}; const q = (k) => Q[k] || (Q[k] = []);
    const side = P.side, yt = PL.h, mid = (P.s0 + P.s1) / 2;
    const fm = (s) => frameAt(L, Math.max(0, Math.min(L.len, s)));
    const nOut = (f) => [side * f.rx, 0, side * f.rz];
    const offS = side * (PL.edge + 2.9), offP = side * (PL.edge + 1.55);
    const offG = side * (PL.edge + 2.0), offE = side * (PL.edge + 3.6);
    const eps = side * 0.014;

    // 站名牌 + 立柱（官方 station_name_tall / station_pole）
    const sa = fm(mid - 5), sb = fm(mid + 5);
    bothQ(q('sign'), sa, sb, offS, yt + 2.65, yt + 3.35, nOut(sa));
    bothQ(q('dynSign'), sa, sb, offS + eps, yt + 2.68, yt + 3.32, nOut(sa));
    for (const s of [mid - 5.1, mid + 4.9]) {
      const a = fm(s), b = fm(s + 0.22);
      wallQ(q('pole'), a, b, offS - 0.1, yt, yt + 3.4, nOut(a));
      wallQ(q('pole'), a, b, offS + 0.1, yt, yt + 3.4, nOut(a));
    }
    // PIDS 显示屏 + 吊杆（官方 pids_1）
    const pa = fm(mid - 3), pb = fm(mid + 3);
    bothQ(q('pids'), pa, pb, offP, yt + 2.45, yt + 3.45, nOut(pa));
    bothQ(q('dynPids'), pa, pb, offP + eps, yt + 2.5, yt + 3.4, nOut(pa));
    for (const s of [mid - 2.8, mid + 2.8]) {
      const a = fm(s), b = fm(s + 0.12);
      wallQ(q('pole'), a, b, offP, yt + 3.45, yt + 4.0, nOut(a));
    }
    // 路线图（官方 dark_blue 底 + 动态线路）
    const ma = fm(mid - 3), mb = fm(mid + 3);
    bothQ(q('mapBg'), ma, mb, offP, yt + 1.30, yt + 2.25, nOut(ma));
    bothQ(q('dynMap'), ma, mb, offP + eps, yt + 1.33, yt + 2.22, nOut(ma));
    // 时钟（官方 clock_face + 指针）
    const ca = fm(P.s0 + 1.2), cb = fm(P.s0 + 2.2), oc = side * (PL.edge + 3.3);
    bothQ(q('clock'), ca, cb, oc, yt + 3.0, yt + 4.0, nOut(ca));
    bothQ(q('dynClock'), ca, cb, oc + eps, yt + 3.02, yt + 3.98, nOut(ca));
    // 售票机 / 查询机（官方 ticket_machine / ticket_processor）
    const ta = fm(P.s0 + 3), tb = fm(P.s0 + 4), ot = side * (PL.edge + 3.5);
    bothQ(q('ticket'), ta, tb, ot, yt, yt + 1.8, nOut(ta));
    bothQ(q('ticket2'), fm(P.s0 + 4.3), fm(P.s0 + 5.1), ot, yt, yt + 1.5, nOut(ta));
    // 闸机（官方 APG 玻璃 + 指示灯）
    const gateS = P.s0 + 7;
    for (let i = 0; i < 4; i++) {
      const s = gateS + i * 1.5, a = fm(s), b = fm(s + 0.12);
      bothQ(q('apgB'), a, b, offG, yt, yt + 1.0, nOut(a));
      bothQ(q('apgT'), a, b, offG, yt + 1.0, yt + 1.9, nOut(a));
      bothQ(q('apgOn'), a, b, offG, yt + 1.9, yt + 2.05, nOut(a));
      bothQ(q('apgOff'), a, b, offG, yt + 1.9, yt + 2.05, nOut(a));
    }
    // 电梯（官方 lift 门 + 按钮）
    const la = fm(P.s1 - 3.5), lc = fm(P.s1 - 2.6), ld = fm(P.s1 - 2.4), lb = fm(P.s1 - 1.5);
    bothQ(q('liftL'), la, lc, offE, yt, yt + 2.2, nOut(la));
    bothQ(q('liftR'), ld, lb, offE, yt, yt + 2.2, nOut(la));
    bothQ(q('liftBtn'), fm(P.s1 - 4.2), fm(P.s1 - 3.8), offE, yt + 1.0, yt + 1.4, nOut(la));
    // 扶梯（官方 escalator 贴图，斜面上台阶）
    const eFrom = P.s1 - 13, eTo = P.s1 - 6, oe = side * (PL.edge + 2.2);
    const eN = 7;
    for (let i = 0; i < eN; i++) {
      const s0 = eFrom + (eTo - eFrom) * i / eN, s1 = eFrom + (eTo - eFrom) * (i + 1) / eN;
      const h0 = 0.05 + 2.8 * i / eN, h1 = 0.05 + 2.8 * (i + 1) / eN;
      const a = fm(s0), b = fm(s1);
      addQ(q('esc'), [at(a, oe, yt + h0), at(b, oe, yt + h0), at(b, oe, yt + h1), at(a, oe, yt + h1)],
        [[0, 1], [1, 1], [1, 0], [0, 0]], nOut(a));
    }
    // 站台箭头 + 时刻表感应器（官方贴图）
    const aa = fm(P.s0 + 1), ab = fm(P.s0 + 2);
    flatQ(q('arrow'), aa, ab, side * (PL.edge + 0.2), side * (PL.edge + 1.2), yt + 0.01, [0, 1, 0]);
    for (const st of L.stations) {
      const a = fm(st.s), b = fm(st.s + 0.4), os = -side * (PL.edge + 0.55);
      bothQ(q('sensor'), a, b, os, yt - 0.5, yt + 0.2, nOut(a));
    }
    // 信号机：每个独立成组，才能逐盏切红绿（官方 semaphore / light_on / light_off）
    const f = { m: {}, t: {}, signals: [], last: 0, doorT: 0, gateOn: false, liftCd: 0 };
    const os = -side * (PL.edge + 0.78);
    let si = 0;
    for (let s = 18; s < L.len - 8; s += 36) {
      const a = fm(s), b = fm(s + 0.32), n = nOut(a);
      const ks = 'sem' + si, kon = 'on' + si, koff = 'off' + si;
      bothQ(q(ks), a, b, os, yt - 0.4, yt + 1.4, n);
      bothQ(q(kon), a, b, os, yt + 1.4, yt + 1.72, n);
      bothQ(q(koff), a, b, os, yt + 1.4, yt + 1.72, n);
      f.t[ks] = 'semaphore'; f.t[kon] = 'light_on'; f.t[koff] = 'light_off';
      f.signals.push({ s, sem: ks, on: kon, off: koff });
      si++;
    }
    for (const k in Q) {
      if (!Q[k].length) continue;
      f.m[k] = reg(r, 'mtr_f_' + L.id + '_' + k, Q[k]);
      if (f.t[k] == null) f.t[k] = FAC_TEX[k] || 'white';
    }
    const gm = fm(gateS + 2), em = fm(eFrom + 1), lm = fm(P.s1 - 2.5);
    f.gate = at(gm, offG, yt);
    f.lift = at(lm, offE, yt);
    f.escFrom = at(em, oe, yt + 0.2);
    f.escDir = [(f.escFrom[0] - at(fm(eFrom), oe, yt)[0]), 0, (f.escFrom[2] - at(fm(eFrom), oe, yt)[2])];
    f.fwd = [gm.fx, 0, gm.fz];
    FAC[L.id] = f;
  }

  // ---- 动态画面：站名牌 / PIDS / 路线图 / 时钟指针 ----
  function paintSign(r, L) {
    dynTex(r, dynKey(L, 'dynSign'), 512, 64, (x, w, h) => {
      x.fillStyle = 'rgba(10,20,34,0.90)'; x.fillRect(0, 0, w, h);
      x.fillStyle = L.color || '#2f6fb5'; x.fillRect(0, 0, 14, h);
      x.fillStyle = '#ffffff'; x.font = 'bold 34px "Microsoft YaHei",sans-serif'; x.textBaseline = 'middle';
      x.fillText(stationName(L), 28, h / 2);
      const ic = interchangeOf(L);
      x.font = '20px "Microsoft YaHei",sans-serif'; x.fillStyle = '#ffd34a'; x.textAlign = 'right';
      x.fillText(L.name + (ic.length ? '  ·  轉乘' : ''), w - 14, h / 2);
    });
  }
  function paintPids(r, L, g) {
    dynTex(r, dynKey(L, 'dynPids'), 512, 128, (x, w, h) => {
      x.fillStyle = '#06111e'; x.fillRect(0, 0, w, h);
      x.fillStyle = L.color || '#2f6fb5'; x.fillRect(0, 0, 12, h);
      x.fillStyle = '#ffcc33'; x.font = 'bold 30px "Microsoft YaHei",sans-serif'; x.textBaseline = 'middle';
      x.fillText('往  ' + destOf(L, 1), 28, 32);
      const na = nextArrival(L);
      let eta = '暫無班次';
      if (na) {
        const sec = Math.max(0, Math.round(na.eta));
        eta = sec <= 4 ? '即將到站' : sec < 60 ? sec + ' 秒' : Math.floor(sec / 60) + ' 分 ' + (sec % 60) + ' 秒';
      }
      x.fillStyle = '#ffffff'; x.font = 'bold 27px "Microsoft YaHei",sans-serif';
      x.fillText(na ? ('第 ' + na.t.runNo + ' 班   ' + eta) : eta, 28, 76);
      x.fillStyle = '#7CD4FF'; x.font = '19px sans-serif'; x.textAlign = 'right';
      x.fillText(clockText(g), w - 16, 76);
      const ic = interchangeOf(L);
      x.fillStyle = '#9fe6ff'; x.font = '17px "Microsoft YaHei",sans-serif'; x.textAlign = 'left';
      x.fillText(ic.length ? ('轉乘：' + ic.join(' / ')) : ('本站：' + stationName(L)), 28, 110);
    });
  }
  function paintMap(r, L) {
    dynTex(r, dynKey(L, 'dynMap'), 512, 128, (x, w, h) => {
      x.fillStyle = 'rgba(8,20,40,0.88)'; x.fillRect(0, 0, w, h);
      const sts = L.stations, n = sts.length;
      const mid = (L.plat.s0 + L.plat.s1) / 2;
      const px = (i) => 40 + (w - 80) * (n <= 1 ? 0.5 : i / (n - 1));
      x.strokeStyle = L.color || '#2f6fb5'; x.lineWidth = 9; x.lineCap = 'round';
      x.beginPath(); x.moveTo(px(0), h / 2 + 14); x.lineTo(px(Math.max(0, n - 1)), h / 2 + 14); x.stroke();
      x.textAlign = 'center'; x.font = '17px "Microsoft YaHei",sans-serif';
      for (let i = 0; i < n; i++) {
        const st = sts[i], X = px(i);
        x.fillStyle = st.s <= mid ? '#ffffff' : '#ffd24a';
        x.beginPath(); x.arc(X, h / 2 + 14, 9, 0, Math.PI * 2); x.fill();
        x.fillStyle = '#dff2ff'; x.fillText(st.name, X, h / 2 - 16);
      }
      if (!n) { x.fillStyle = '#fff'; x.textAlign = 'left'; x.fillText('尚未設定車站 — 用軌道鋪設器潛行標記', 30, h / 2); }
      x.fillStyle = '#ffd24a'; x.textAlign = 'right'; x.font = 'bold 18px "Microsoft YaHei",sans-serif';
      x.fillText(stationName(L), w - 18, h - 12);
    });
  }
  function paintClock(r, L, g) {
    dynTex(r, dynKey(L, 'dynClock'), 128, 128, (x, w, h) => {
      const wt = (g && g.worldTime) || 0;
      const ticks = (((wt + 6000) % 24000) + 24000) % 24000;
      const hh = (ticks / 1000) % 24, mm = (ticks % 1000) / 1000 * 60;
      x.translate(w / 2, h / 2);
      const line = (ang, len, col, lw) => {
        x.save(); x.rotate(ang); x.strokeStyle = col; x.lineWidth = lw; x.lineCap = 'round';
        x.beginPath(); x.moveTo(0, 7); x.lineTo(0, -len); x.stroke(); x.restore();
      };
      line((hh / 12) * Math.PI * 2, h * 0.25, '#ffffff', 7);
      line((mm / 60) * Math.PI * 2, h * 0.36, '#ffcf44', 4);
      x.fillStyle = '#ff5544'; x.beginPath(); x.arc(0, 0, 6, 0, Math.PI * 2); x.fill();
    });
  }

  // 画车站设施：静态贴官方图、动态层走混合自发光
  function drawFacilities(g, env) {
    if (!mtrActive() || (!CFG.showFac && !CFG.showPids)) return;
    const r = g.renderer, cam = r.camPos, I = M4.create(), gl = r.gl;
    for (const L of D.lines) {
      const P = L.plat; if (!P) continue;
      const mid = pAt(L, (P.s0 + P.s1) / 2);
      if (Math.hypot(mid.x - cam[0], mid.z - cam[2]) > 190) continue;
      if (!FAC[L.id]) buildFacilities(r, L);
      const f = FAC[L.id]; if (!f) continue;
      const lid = g.world.getLight(Math.floor(mid.x), Math.floor(mid.y) + 3, Math.floor(mid.z));
      const li = [(lid >> 4) / 15, (lid & 15) / 15];
      const now = performance.now();
      if (!f.last || now - f.last > 600) {
        f.last = now;
        try {
          paintSign(r, L); paintPids(r, L, g); paintMap(r, L);
          if (CFG.clock) paintClock(r, L, g);
        } catch (e) { }
      }
      if (CFG.showFac) {
        for (const k in f.m) {
          if (FAC_TEX[k] === null || k === 'apgOn' || k === 'apgOff' || /^(on|off|sem)\d/.test(k)) continue;
          const t = texR(r, f.t[k]);
          if (!f.m[k] || !t) continue;
          let m = I;
          if (k === 'apgB' || k === 'apgT') {
            m = M4.create();
            M4.translate(m, f.fwd[0] * 0.35 * f.doorT, 0, f.fwd[2] * 0.35 * f.doorT);
          }
          r.drawModel(f.m[k], t, m, null, li, env);
        }
        const lamp = f.gateOn ? 'apgOn' : 'apgOff', lt = texR(r, f.t[lamp]);
        if (f.m[lamp] && lt) r.drawModel(f.m[lamp], lt, I, null, li, env, { bright: true });
        if (CFG.signals) for (const sg of f.signals) {
          const st = texR(r, f.t[sg.sem]);
          if (f.m[sg.sem] && st) r.drawModel(f.m[sg.sem], st, I, null, li, env);
          const red = signalRed(L, sg.s), k = red ? sg.off : sg.on, lt2 = texR(r, f.t[k]);
          if (f.m[k] && lt2) r.drawModel(f.m[k], lt2, I, null, li, env,
            { bright: true, tint: red ? [1, 0.28, 0.28] : [0.35, 1, 0.5] });
        }
      }
      if (CFG.showPids) {
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
        for (const k of ['dynSign', 'dynPids', 'dynMap', 'dynClock']) {
          if (k === 'dynClock' && !CFG.clock) continue;
          if (!CFG.showFac && k !== 'dynPids') continue;
          const key = dynKey(L, k);
          if (f.m[k] && r.entityTex[key]) r.drawModel(f.m[k], key, I, null, li, env, { bright: true });
        }
        gl.depthMask(true); gl.disable(gl.BLEND);
      }
    }
  }

  // 设施互动：闸机验票、电梯上下、扶梯推送
  function tickFacilities(g) {
    const p = g.player; if (!p || !p.pos) return;
    const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[2] - b[2]) ** 2;
    for (const L of D.lines) {
      const P = L.plat; if (!P) continue;
      const f = FAC[L.id]; if (!f) continue;
      if (f.gate) {
        const near = d2(p.pos, f.gate) < 7;
        if (near && !f.gateOn) {
          f.gateOn = true; chime(660, 880);
          g.ui.message('MTR：已驗票 · 歡迎乘車（' + stationName(L) + '）', '#7CD4FF');
        } else if (!near) f.gateOn = false;
        f.doorT = Math.max(0, Math.min(1, f.doorT + (near ? 0.16 : -0.16)));
      }
      if (f.liftCd > 0) f.liftCd--;
      if (f.lift && p.sneaking && !f.liftCd && d2(p.pos, f.lift) < 2.6) {
        const fx = Math.floor(f.lift[0]), fz = Math.floor(f.lift[2]), y0 = Math.floor(p.pos[1]);
        const dy = p.pos[1] < f.lift[1] + 1 ? 5 : -5;
        try {
          if (g.world.getBlock(fx, y0 + dy, fz) === 0 && g.world.getBlock(fx, y0 + dy + 1, fz) === 0) {
            p.pos[1] += dy; p.prev[1] = p.pos[1];
            if (p.vel) p.vel[1] = 0;
            g.ui.message('MTR：電梯 → ' + (dy > 0 ? '上層' : '下層'), '#7CD4FF');
            f.liftCd = 40;
          }
        } catch (e) { }
      }
      if (f.escFrom && !p.vehicle && d2(p.pos, f.escFrom) < 30 && Math.abs(p.pos[1] - f.escFrom[1]) < 3.2) {
        const fx = frameAt(L, Math.max(0, P.s1 - 11));
        p.pos[0] += fx.fx * 0.09; p.pos[2] += fx.fz * 0.09; p.pos[1] += 0.035;
        p.prev[0] = p.pos[0]; p.prev[2] = p.pos[2];
      }
    }
  }

  // ------------------------------------------- 官方分栏 1:1 / 官方图标 ----
  // 【修正】原版 blocks.js 嘅 defItem() 用 `ITEM_ID_OF[key] ?? nextItem++`，
  // 而 nextItem 由 256 起跳；但原版 itemdata.js 嘅固定 ID 係 256~3510。
  // 舊版直接 defItem(mtr_xxx) 會由 256 開始「覆寫」原版物品：
  // ITEMS[256]=木棍、257=煤炭、258=木炭…全部變成 MTR 方塊，
  // 名稱同貼圖都跟住變 —— 就係第一頁有物品欄被入侵嘅原因。
  // 而家先為每件 MTR 物品保留一個「原版最大 ID 之後」嘅安全 ID。
  let mtrNextId = null;
  function safeMtrId() {
    if (mtrNextId === null) {
      let max = 0;
      for (let i = 0; i < ITEMS.length; i++) if (ITEMS[i]) max = Math.max(max, i);
      mtrNextId = Math.max(max, 4000) + 1;
    }
    return mtrNextId++;
  }
  function defMtrItem(key, cn, o) {
    if (ITEM_KEY[key] === undefined && ITEM_ID_OF[key] === undefined) ITEM_ID_OF[key] = safeMtrId();
    return defItem(key, cn, o);
  }
  let officialDone = false;
  function tileOf(n) { return ASSETS.tiles[n] !== undefined ? ASSETS.tiles[n] : (ASSETS.tiles.white || 0); }
  function actionOf(id) {
    let m;
    if ((m = /^rail_connector_(\d+)(_one_way)?$/.exec(id))) return 'rail:' + m[1] + (m[2] ? ':oneway' : '');
    if ((m = /^rail_connector_(platform|siding|turn_back)$/.exec(id))) return 'railkind:' + m[1];
    if (id === 'rail_remover') return 'railremove';
    if ((m = /^bridge_creator_(\d+)$/.exec(id))) return 'bridge:' + m[1];
    if ((m = /^tunnel_wall_creator_(\d+)_(\d+)$/.exec(id))) return 'tunnel:' + m[1] + ':' + m[2] + ':wall';
    if ((m = /^tunnel_creator_(\d+)_(\d+)$/.exec(id))) return 'tunnel:' + m[1] + ':' + m[2];
    if (id.indexOf('platform') === 0) return 'platformblock';
    if (/^(psd|apg)_/.test(id)) return 'psd';
    if (/pids|arrival|route_sign|railway_sign/.test(id)) return 'pids';
    if (/station_name/.test(id)) return 'sign';
    if (/clock/.test(id)) return 'clock';
    if (/ticket|processor/.test(id)) return 'ticket';
    if (/escalator/.test(id)) return 'escalator';
    if (/lift/.test(id)) return 'lift';
    if (/^signal_/.test(id)) return 'signal';
    // 官方 MTR 有四个不同的 Dashboard 方块（铁路 / 船 / 缆车 / 飞机），
    // 旧版把四个 + brush + driver_key + node 全部塞进同一个 'dashboard'，
    // 所以四个控制台一模一样。现在按 TransportMode 分开，其余物品不再伪装成仪表板。
    if ((m = /^dashboard(_2|_3|_4)?$/.exec(id))) {
      return 'dashboard:' + ({ _2: 'boat', _3: 'cable', _4: 'flight' }[m[1]] || 'rail');
    }
    if (/brush|driver_key|node$/.test(id)) return 'place';
    return 'place';
  }
  function cnOf(id) {
    let m;
    if ((m = /^rail_connector_(\d+)(_one_way)?$/.exec(id))) return (m[2] ? '单向轨道连接器 ' : '轨道连接器 ') + m[1] + ' km/h';
    if ((m = /^rail_connector_(platform|siding|turn_back)$/.exec(id))) return ({ platform: '月台轨道', siding: '侧线轨道', turn_back: '折返线轨道' })[m[1]];
    if (id === 'rail_remover') return '轨道移除器';
    if ((m = /^bridge_creator_(\d+)$/.exec(id))) return '桥梁建造器 ' + m[1] + ' 格宽';
    if ((m = /^tunnel_wall_creator_(\d+)_(\d+)$/.exec(id))) return '隧道墙建造器 ' + m[1] + '×' + m[2];
    if ((m = /^tunnel_creator_(\d+)_(\d+)$/.exec(id))) return '隧道建造器 ' + m[1] + '×' + m[2];
    if ((m = /^signal_connector_(\w+)$/.exec(id))) return '信号连接器 · ' + m[1];
    if ((m = /^signal_remover_(\w+)$/.exec(id))) return '信号移除器 · ' + m[1];
    if (id === 'brush') return '笔刷';
    if ((m = /^dashboard(_2|_3|_4)?$/.exec(id))) {
      return ({ _2: '船隻仪表板', _3: '缆车仪表板', _4: '飞机仪表板' })[m[1]] || '铁路仪表板';
    }
    if (id === 'platform') return '月台方块';
    return (EXTRA.names && EXTRA.names['mtr_' + id]) || id.replace(/_/g, ' ');
  }
  function installOfficial() {
    if (officialDone || !EXTRA.tabs || !EXTRA.tabs.length) return;
    officialDone = true;
    // 先把 286 张官方 png 全部交给浏览器解码，避免第一帧画成原版图集里的错图标
    for (const k of Object.keys(EXTRA.icons || {})) {
      const im = new Image(); im.src = EXTRA.icons[k]; ICON_IMG[k] = im;
    }
    for (const t of EXTRA.tabs) {
      for (const k of t.items) {
        if (ITEM_KEY[k] === undefined) {
          const id = k.slice(4);
          const tex = /rail/.test(id) ? tileOf('rail') : /platform|stone|brick|glass/.test(id) ? tileOf('smooth_stone') : tileOf('iron_block');
          defMtrItem(k, cnOf(id), { tex, stack: 64, mtr: actionOf(id), mtrId: id });
        }
        // 即使同一件物品在官方两个分栏里都出现，格位也要 1:1 保留
        if (self.ITEM_DATA) self.ITEM_DATA.push({ key: k, stack: 64, tab: t.id, id: ITEM_KEY[k] });
      }
    }
    // 创造模式第二页：分栏数量、物品与格位顺序全部照 Items.java / Blocks.java
    window.MTR_TABS = EXTRA.tabs.map((t) => ({
      id: t.id, name: t.name,
      icon: ITEM_KEY[t.icon] !== undefined ? t.icon : (t.items.find((k) => ITEM_KEY[k] !== undefined) || t.items[0]),
      get items() { return creativeTabItems(t.id); },
    }));
    if (typeof creativeTabItems === 'function') creativeTabItems.cache = null;
    // 官方图标注入：物品栏 / 快捷栏 / 箱子 / 手上都画官方 png（模组停用也不会变紫白格）
    if (typeof UI !== 'undefined' && !UI.prototype.__mtrIcons) {
      UI.prototype.__mtrIcons = true;
      const _icon = UI.prototype.itemIcon;
      UI.prototype.itemIcon = function (id) {
        const k = ITEMS[id] && ITEMS[id].key;
        if (String(k || '').indexOf('mtr_') === 0) {
          const S = this.game.renderer.iconSize;
          if (SHORTCUT[k]) return toolIcon(k, S, this.game.renderer, ITEMS[id].tex);
          if (k.indexOf('mtr_station_color_') === 0) {
            const vk = k.slice('mtr_station_color_'.length).replace(/_slab$/, '');
            const vid = ITEM_KEY[STATION_ALIAS[vk] || vk];
            if (vid !== undefined) return _icon.call(this, vid);
          }
          return tintedIcon(k, S) || iconCanvas(k, S) || placeholder(S);
        }
        return _icon.call(this, id);
      };
    }
  }

  // -------------------------------------------------------------- 物品 ----
  const ITEM = { track: 'mtr_tool_track', train: 'mtr_tool_train', plat: 'mtr_tool_platform', sign: 'mtr_tool_sign' };
  const SHORTCUT = { mtr_tool_track: 1, mtr_tool_train: 1, mtr_tool_platform: 1, mtr_tool_sign: 1 };
  // 官方 station_color_* 方块本来就用原版方块贴图，少数名字对不上原版 item key
  const STATION_ALIAS = {
    birch_wood: 'birch_planks', concrete: 'white_concrete', concrete_powder: 'white_concrete_powder',
    stained_glass: 'glass', metal: 'iron_block', smooth_quartz: 'quartz_block', quartz_bricks: 'quartz_block',
    chiseled_stone_bricks: 'chiseled_stone_bricks', cracked_stone_bricks: 'cracked_stone_bricks',
    purpur_pillar: 'purpur_pillar', smooth_stone: 'smooth_stone', dark_prismarine: 'dark_prismarine',
  };
  function installItems() {
    installOfficial();
    if (ITEM_KEY[ITEM.track] !== undefined) return;
    const tile = (n, f) => (ASSETS.tiles[n] !== undefined ? ASSETS.tiles[n] : T(f));
    defMtrItem(ITEM.track, '轨道铺设器', { tex: tile('rail', 'rail'), stack: 1, mtr: 'track' });
    defMtrItem(ITEM.train, '列车生成器', { tex: tile('i_minecart', 'rail'), stack: 1, mtr: 'train' });
    defMtrItem(ITEM.plat, '站台建造器', { tex: tile('smooth_stone', 'stone'), stack: 1, mtr: 'platform' });
    defMtrItem(ITEM.sign, '车站命名器', { tex: tile('sign', 'oak_sign'), stack: 1, mtr: 'sign' });
    if (self.ITEM_DATA) {
      self.ITEM_DATA.push({ key: ITEM.track, stack: 1, tab: 'mtr_core', id: ITEM_KEY[ITEM.track] });
      // 官方 MTR 冇「手持列車生成器」：列車一律由車廠 Depot 派車。
      // 物品定義保留（舊存檔相容），但唔再放進創造欄、唔再俾生存合成。
      self.ITEM_DATA.push({ key: ITEM.sign, stack: 1, tab: 'mtr_core', id: ITEM_KEY[ITEM.sign] });
      if (typeof creativeTabItems === 'function') creativeTabItems.cache = null;
    }
    // 合成：铁轨 x8 + 铁锭 = 轨道铺设器（生存也能做）
    try {
      if (typeof shaped === 'function' && BID.rail !== undefined) {
        shaped(ITEM.track, 1, ['III', 'IRI', 'III'], { I: 'iron_ingot', R: 'rail' });
      }
    } catch (e) { }
  }

  // ------------------------------------------------------------ 放置逻辑 ----
  let lastLine = null;   // 正在铺的那条
  let pendingRail = { speed: 0, kind: 'normal', oneWay: false };   // 当前手上的官方轨道物品
  function topOf(g, hit) {
    const [x, y, z] = hit;
    return [x + 0.5, y + 1, z + 0.5];
  }
  function placeNode(g, pos) {
    if (!lastLine) {
      lastLine = newLine();
    }
    const L = lastLine;
    // 太近就不加（防止原地连点）
    const last = L.nodes[L.nodes.length - 1];
    if (last && Math.hypot(pos[0] - last[0], pos[1] - last[1], pos[2] - last[2]) < 1.5) return '太近了';
    L.nodes.push(pos);
    resample(L);
    if (L.rail) dropRail(g.renderer, L);
    save(g);
    return L.nodes.length + ' 个控制点 · ' + L.len.toFixed(1) + ' 格';
  }
  function newLine() {
    const L = { id: D.nextId++, name: '线路 ' + D.lines.length, color: '#2f6fb5', nodes: [], samples: [], len: 0, stations: [],
      speed: pendingRail.speed || 0, kind: pendingRail.kind || 'normal', oneWay: !!pendingRail.oneWay };
    D.lines.push(L);
    return L;
  }
  // 把点投影到最近的一条线上，返回 {line, s}
  function project(pos) {
    let best = null, bd = 1e9;
    for (const L of D.lines) {
      if (!L.samples.length) continue;
      for (const sm of L.samples) {
        const d = (sm.p[0] - pos[0]) ** 2 + (sm.p[1] - pos[1]) ** 2 + (sm.p[2] - pos[2]) ** 2;
        if (d < bd) { bd = d; best = { line: L, s: sm.s }; }
      }
    }
    return best && bd < 36 ? best : null;
  }
  function spawnTrain(g, pos) {
    const pr = project(pos);
    if (!pr) return '附近没有轨道，先铺一条';
    const t = new Train(g, pr.line, pr.s, 1);
    const half = t.consistLen / 2;
    t.s = Math.max(half, Math.min(pr.line.len - half, pr.s));
    g.entities.push(t);
    D.trains.push(t);
    t.runNo = SCHED.nextRun++;
    save(g);
    return '列车已就位（' + t.cars + ' 節 ' + (VEH_NAMES[t.vehKey] || '') + '）';
  }
  function markStation(g, pos) {
    const pr = project(pos);
    if (!pr) return '附近没有轨道';
    const L = pr.line;
    let bi = 0, bd = 1e9;
    L.nodes.forEach((n, i) => { const d = (n[0] - pos[0]) ** 2 + (n[2] - pos[2]) ** 2; if (d < bd) { bd = d; bi = i; } });
    const n = L.nodes[bi];
    n.station = !n.station;
    if (n.station) n.name = n.name || ('车站 ' + (L.stations.length + 1));
    resample(L);
    save(g);
    return n.station ? ('已设为车站：' + n.name) : '已取消车站';
  }

  // ------------------------------------------- 官方物品的实际用途 ----
  function buildStructure(g, kind, w, h, pr, wall) {
    if (!pr) return '附近没有轨道，先铺一条线';
    const L = pr.line, wd = g.world;
    if (!wd || !wd.setBlock) return '世界尚未就绪';
    const solid = BID.stone_bricks || BID.smooth_stone || BID.stone || 1;
    const half = Math.max(1, Math.ceil(w / 2)), s0 = Math.max(0, pr.s - 16), s1 = Math.min(L.len, pr.s + 16);
    let n = 0;
    for (let s = s0; s <= s1; s += 1) {
      const q = posAt(L, s), f = frameAt(L, s), cy = Math.floor(q.y);
      for (let d = -half; d <= half; d++) {
        const x = Math.floor(q.x + f.rx * d), z = Math.floor(q.z + f.rz * d);
        if (kind === 'bridge') { wd.setBlock(x, cy - 1, z, solid, 0); n++; }
        else {
          for (let yy = 0; yy <= h; yy++) {
            const edge = Math.abs(d) >= half || yy >= h - 1;
            wd.setBlock(x, cy + yy, z, edge ? solid : 0, 0); n++;
          }
        }
      }
    }
    if (g.flushMesh) g.flushMesh();
    return (kind === 'bridge' ? '桥梁' : (wall ? '隧道墙' : '隧道')) + '已建造（宽 ' + w + ' 高 ' + h + '，共 ' + n + ' 格）';
  }
  function useOfficial(g, def, t) {
    const p = g.player, a = String(def.mtr).split(':');
    const pos = [t.pos[0], t.pos[1], t.pos[2]];
    const at = t.point || [pos[0] + 0.5, pos[1] + 1, pos[2] + 0.5];
    const pr = project(at);
    switch (a[0]) {
      case 'rail': {
        const sp = +a[1];
        if (p.sneaking) { lastLine = null; pendingRail = { speed: 0, kind: 'normal', oneWay: false }; return '开始新的一条线路'; }
        pendingRail = { speed: sp, kind: 'normal', oneWay: a[2] === 'oneway' };
        if (lastLine) { lastLine.speed = sp; lastLine.oneWay = pendingRail.oneWay; }
        return placeNode(g, topOf(g, pos)) + ' · 限速 ' + sp + ' km/h' + (a[2] ? '（单向）' : '');
      }
      case 'railkind': {
        const k = a[1];
        pendingRail = { speed: 120, kind: k, oneWay: false };
        if (lastLine) { lastLine.kind = k; lastLine.speed = 120; }
        else { const L = newLine(); lastLine = L; L.kind = k; }
        return placeNode(g, topOf(g, pos)) + ' · ' + (k === 'siding' ? '侧线（可停车 / 折返）' : k === 'turn_back' ? '折返线（自动掉头）' : '月台轨道');
      }
      case 'railremove': {
        if (!D.lines.length) return '没有轨道可拆';
        const L = pr ? pr.line : D.lines[D.lines.length - 1];
        try { dropRail(g.renderer, L); dropPlatform(g.renderer, L); dropFacilities(g.renderer, L); } catch (e) { }
        const i = D.lines.indexOf(L); if (i >= 0) D.lines.splice(i, 1);
        if (lastLine === L) lastLine = null;
        for (let j = D.trains.length - 1; j >= 0; j--) if (D.trains[j].line === L) {
          const q = g.entities.indexOf(D.trains[j]); if (q >= 0) g.entities.splice(q, 1);
          D.trains.splice(j, 1);
        }
        save(g); return '轨道已移除';
      }
      case 'bridge': return buildStructure(g, 'bridge', +a[1] || 3, 1, pr, false);
      case 'tunnel': return buildStructure(g, 'tunnel', +a[1] || 5, +a[2] || 5, pr, a[3] === 'wall');
      case 'platformblock': case 'psd': case 'pids': case 'sign': case 'clock': case 'ticket':
      case 'escalator': case 'lift': case 'signal': case 'place': {
        if (!pr) return '附近没有轨道，先铺一条线';
        const f = frameAt(pr.line, pr.s);
        const sd = ((p.pos[0] - f.x) * f.rx + (p.pos[2] - f.z) * f.rz) >= 0 ? 1 : -1;
        if (p.sneaking && pr.line.plat) { dropPlatform(g.renderer, pr.line); pr.line.plat = null; save(g); return '站台已拆除'; }
        const msg = buildStation(g, at, sd);
        if (a[0] === 'sign') return '车站设施已建立 · 可用车站命名器改站名';
        if (a[0] === 'psd') return '屏蔽门 / 站台门已随月台对齐车门';
        return msg + ' · 已放置 ' + (def.cn || def.mtrId);
      }
      case 'dashboard': {
        // 官方 ItemDashboard 按 TransportMode 打开同一个 DashboardScreen，但资料集不同
        if (typeof MTRDashboardScreen !== 'undefined') { g.ui.open(new MTRDashboardScreen(g, a[1] || 'rail')); return ''; }
        g.ui.message('MTR 仪表板尚未载入', '#FF8888');
        return '';
      }
    }
    return '已使用 ' + (def.cn || def.mtrId);
  }

  // -------------------------------------------------------------- 存档 ----
  let saveT = 0;
  // 控制点存成「数组 + 第 4/5 位是车站标记与站名」，普通 JSON.stringify 会把挂在数组上的属性丢掉
  const packNodes = (L) => L.nodes.map((n) => [n[0], n[1], n[2], n.station ? 1 : 0, n.name || '']);
  const unpackNodes = (arr) => arr.map((n) => {
    const a = [n[0], n[1], n[2]];
    if (n[3]) { a.station = true; a.name = n[4] || ''; }
    return a;
  });
  function save(g) {
    g = g || window.game;
    if (!g || !g.worldMeta) return;
    clearTimeout(saveT);
    saveT = setTimeout(() => {
      try {
        const data = {
          lines: D.lines.map((L) => ({
            id: L.id, name: L.name, color: L.color, stationName: L.stationName || '',
            speed: L.speed || 0, kind: L.kind || 'normal', oneWay: !!L.oneWay,
            nodes: packNodes(L),
            plat: L.plat ? { s0: L.plat.s0, s1: L.plat.s1, side: L.plat.side, doors: L.plat.doors, name: L.plat.name || '' } : null,
          })),
          cfg: {
            speed: CFG.speed, detail: CFG.detail, showTrack: CFG.showTrack, showPlat: CFG.showPlat,
            vehicle: CFG.vehicle, cars: CFG.cars, headway: CFG.headway, autoDispatch: CFG.autoDispatch,
            dwell: CFG.dwell, signals: CFG.signals, showFac: CFG.showFac, showPids: CFG.showPids,
            announce: CFG.announce, clock: CFG.clock,
          },
          trains: D.trains.map((t) => ({ line: t.line.id, s: t.s, dir: t.dir, cars: t.cars, vehKey: t.vehKey, runNo: t.runNo })),
          depots: D.depots.map((d) => ({ id: d.id, name: d.name, line: d.line, s: d.s })),
        };
        localStorage.setItem(key(), JSON.stringify(data));
      } catch (e) { }
    }, 300);
  }
  function restore(g) {
    if (g && g.renderer) for (const L of D.lines) {
      try { dropRail(g.renderer, L); dropPlatform(g.renderer, L); dropFacilities(g.renderer, L); } catch (e) { }
    }
    D.lines.length = 0; D.trains.length = 0; D.depots.length = 0; D.nextDepotId = 1; lastLine = null;
    if (g && g.entities) { g.entities = g.entities.filter((e) => e.type !== 'mtr_train'); if (g.player && g.player.vehicle && g.player.vehicle.type === 'mtr_train') { g.player.vehicle = null; } }
    let data = null;
    try { data = JSON.parse(localStorage.getItem(key()) || 'null'); } catch (e) { }
    if (!data) return;
    // depots 要喺 D.lines 重建之前讀入（還原順序：先 depots，後 lines）
    for (const d of data.depots || []) {
      if (!d) continue;
      D.depots.push({ id: d.id || D.nextDepotId, name: d.name || '車廠', line: d.line, s: Math.max(0, Number(d.s) || 36) });
      D.nextDepotId = Math.max(D.nextDepotId, (d.id || 0) + 1);
    }
    const c = data.cfg || data;      // 兼容旧存档
    for (const k of ['speed', 'detail', 'showTrack', 'showPlat', 'vehicle', 'cars', 'headway', 'autoDispatch', 'dwell', 'signals', 'showFac', 'showPids', 'announce', 'clock']) {
      if (c[k] !== undefined && c[k] !== null) CFG[k] = c[k];
    }
    CFG.vehicle = vehOf(CFG.vehicle);
    CFG.cars = Math.max(1, Math.min(8, CFG.cars | 0));
    for (const L of data.lines || []) {
      const line = { id: L.id, name: L.name, color: L.color, stationName: L.stationName || '', nodes: unpackNodes(L.nodes || []), samples: [], len: 0, stations: [],
        speed: L.speed || 0, kind: L.kind || 'normal', oneWay: !!L.oneWay };
      resample(line);
      if (L.plat) line.plat = { s0: L.plat.s0, s1: L.plat.s1, side: L.plat.side, doors: L.plat.doors || [], name: L.plat.name || '', open: 0, built: false, m: null, dm: null };
      D.lines.push(line);
    }
    D.nextId = D.lines.reduce((m, L) => Math.max(m, L.id), 0) + 1;
    // 列车不写进世界存档（那个格式不认识 mtr_train），从 localStorage 里按线路重放
    for (const tr of data.trains || []) {
      const L = D.lines.find((l) => l.id === tr.line);
      if (!L || !L.samples.length) continue;
      try {
        const t = new Train(g, L, tr.s || 0, tr.dir || 1);
        if (tr.cars) t.cars = Math.max(1, Math.min(8, tr.cars | 0));
        if (tr.vehKey) t.vehKey = vehOf(tr.vehKey);
        t.runNo = tr.runNo || 0; t.dest = destOf(L, t.dir);
        SCHED.nextRun = Math.max(SCHED.nextRun, t.runNo + 1);
        if (mtrActive()) g.entities.push(t); D.trains.push(t);
      } catch (e) { }
    }
  }

  // 模组开关即时生效：只把列车实体挂上 / 摘下，线路、站台、方块、localStorage 一概不动
  function applyModState(g) {
    g = g || window.game;
    if (!g || !g.entities) return;
    const on = mtrActive();
    for (const t of D.trains) {
      const i = g.entities.indexOf(t);
      if (on && i < 0) g.entities.push(t);
      else if (!on && i >= 0) g.entities.splice(i, 1);
    }
    if (!on && g.player && g.player.vehicle && g.player.vehicle.type === 'mtr_train') g.player.vehicle = null;
  }

  // -------------------------------------------------------------- 补丁 ----
  // 换车款 / 改编组长度后，站台门位置、列车布局都要跟着重算（MTR 4.0 自由编组）
  function applyConsist(g) {
    for (const L of D.lines) {
      const P = L.plat;
      if (!P) continue;
      const cd = consistDoors(CFG.cars, CFG.vehicle), mid = (P.s0 + P.s1) / 2;
      const half = cd.len / 2 + 3;
      P.s0 = Math.max(0, mid - half); P.s1 = Math.min(L.len, mid + half);
      P.doors = cd.doors.map((d) => mid + d).filter((s) => s > P.s0 && s < P.s1);
      try { dropPlatform(g.renderer, L); dropFacilities(g.renderer, L); buildPlatform(g.renderer, L); } catch (e) { }
    }
    for (const t of D.trains) { t.vehKey = vehOf(CFG.vehicle); t.cars = CFG.cars; }
    save(g);
  }
  function patch(g) {
    installItems();
    restore(g);
  }
  const _useEquip = Game.prototype.useEquipment;
  Game.prototype.useEquipment = function (held, def) {
    const g = this, p = g.player;
    if (def && def.mtr) {
      const eye = [p.pos[0], p.pos[1] + p.eye(), p.pos[2]];
      // 优先用准星指着的方块（游戏每帧算好的 target），没有才自己打一条射线
      const t = g.target || g.raycast(eye, g.lookDir(), g.reach(), true);
      if (!t) return true;
      if (def.mtrId) {
        const m2 = mtrActive() ? useOfficial(g, def, t)
          : '模组未加载：到主菜单「模组中心」按绿色「加载」即可还原（存档没有删除）';
        if (m2) g.ui.message(m2, '#7CD4FF');
        p.swing();
        return true;
      }
      let msg;
      if (def.mtr === 'track') {
        if (p.sneaking) { lastLine = null; msg = '开始新的一条线'; }
        else msg = placeNode(g, topOf(g, [t.pos[0], t.pos[1], t.pos[2]]));
      } else if (def.mtr === 'train') {
        // 官方冇呢個動作：列車由車廠 Depot 按時刻表派出，唔係手持生成器右鍵生車
        msg = '官方 MTR 由車廠 Depot 按時刻表派車：請開鐵路儀表板 →「新增車廠」';
      } else if (def.mtr === 'platform') {
        const pt = t.point || [t.pos[0] + 0.5, t.pos[1] + 1, t.pos[2] + 0.5];
        const pr = project([pt[0], pt[1], pt[2]]);
        if (!pr) msg = '附近没有轨道';
        else if (p.sneaking) {
          const L = pr.line;
          if (L.plat) { dropPlatform(g.renderer, L); L.plat = null; save(g); msg = '站台已拆除'; }
          else msg = '这里本来就没有站台';
        } else {
          // 站台建在玩家站的这一侧
          const f = frameAt(pr.line, pr.s);
          const dx = p.pos[0] - f.x, dz = p.pos[2] - f.z;
          const sd = (dx * f.rx + dz * f.rz) >= 0 ? 1 : -1;
          msg = buildStation(g, [pt[0], pt[1], pt[2]], sd);
        }
      } else if (def.mtr === 'sign') {
        const pt = t.point || [t.pos[0] + 0.5, t.pos[1] + 1, t.pos[2] + 0.5];
        const pr = project([pt[0], pt[1], pt[2]]);
        if (!pr) msg = '附近沒有軌道';
        else if (p.sneaking) msg = markStation(g, [pt[0], pt[1], pt[2]]);   // 潛行：標記 / 取消車站
        else {
          const L = pr.line;
          // 官方 DashboardScreen 用 textFieldName 改名；唔再用浏览器 window.prompt
          if (typeof MTRNameScreen !== 'undefined') { g.ui.open(new MTRNameScreen(g, null, L)); msg = ''; }
          else msg = '车站命名介面未载入';
        }
      }
      if (msg) g.ui.message(msg, '#7CD4FF');
      p.swing();
      return true;
    }
    return _useEquip.call(this, held, def);
  };
  // 世界存档别把列车写进去（它的实体格式不认识 mtr_train）
  const _isSaved = Game.prototype.isSavedEntity;
  Game.prototype.isSavedEntity = function (e) {
    if (e && e.type === 'mtr_train') return false;
    return _isSaved.call(this, e);
  };
  // 每帧画完实体后画轨道
  const _drawEnt = Game.prototype.drawEntities;
  Game.prototype.drawEntities = function (a, env) {
    _drawEnt.call(this, a, env);
    try { drawRails(this, env, a); } catch (e) { this.reportError('mtr rails', e, true); }
    try { drawPlatforms(this, env); } catch (e) { this.reportError('mtr platform', e, true); }
    try { drawFacilities(this, env); } catch (e) { this.reportError('mtr facilities', e, true); }
  };
  // 每 tick 跑时刻表与设施互动
  const _tick = Game.prototype.tick;
  Game.prototype.tick = function () {
    _tick.call(this);
    if (this.state !== 'play' || !mtrActive()) return;
    try { tickDispatch(this); tickFacilities(this); } catch (e) { this.reportError('mtr tick', e, true); }
  };
  // 世界加载完把线路接回来
  const _loadWorld = Game.prototype.loadWorld;
  Game.prototype.loadWorld = async function (id) {
    const r = await _loadWorld.call(this, id);
    try { this.mtrReady = true; patch(this); this.ui.message('MTR：线路已载入（' + D.lines.length + ' 条）', '#7CD4FF'); } catch (e) { }
    return r;
  };
  // 官方 MTR 无「影片设定页里加一堆 MTR 开关」呢回事：
  // 旧版喺原版 OptionsListScreen 塞咗 17 个自创掣（车款／编组／时刻表／闭塞／
  // PIDS／报站／清空…），用户明确指出呢啲原版同官方 MTR 都冇，已全部移除。
  // 所有设定统一由官方 DashboardScreen（左三分页 + 地图）处理。

  // -------------------------------------------------------------- 对外 ----
  // 物品在脚本加载时就注册好，这样一进游戏创造栏里就有（不用等世界载入）
  try { installItems(); } catch (e) { console.warn('MTR 物品注册失败', e); }

  return {
    D, CFG, Train, patch,
    get lines() { return D.lines; },
    get trains() { return D.trains; },
    get depots() { return D.depots; },
    addDepot, updateDepot, removeDepot,
    newLine, placeNode, spawnTrain, markStation, project, resample, posAt, buildStation, frameAt,
    stationName, applyConsist, tickDispatch, drawFacilities, buildFacilities, dropFacilities, dropRail, dropPlatform,
    destOf, nextArrival, signalRed, VEH_NAMES, VEH_KEYS, SP1900, applyModState, installOfficial,
    addTrain(g) {
      if (!mtrActive()) return '模组未加载';
      const L = D.lines.find((x) => x.len > 60);
      if (!L) return '要先铺一条 60 格以上的线';
      const t = new Train(g, L, 36, 1); t.runNo = SCHED.nextRun++;
      g.entities.push(t); D.trains.push(t); SCHED.last[L.id] = SCHED.t; save(g);
      return '第 ' + t.runNo + ' 班已发车';
    },
    save: () => save(game), restore,
    load(g) { patch(g); },
  };
})();
