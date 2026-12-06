'use strict';
// ===========================================================================
// MTR 模型装配器 —— 直接把 Minecraft Transit Railway（MIT）官方的 Blockbench 模型
// 按它的车辆属性（properties/vehicle/*.json）与位置定义（properties/definition/*.json）
// 装配成车厢网格。几何、贴图、UV 全部来自官方资源，没有任何手工拼的盒子。
//   · 单位：Blockbench 16 单位 = 1 格
//   · 坐标：x 向右，y 向上，z 向车头（车头在 -z 端）
//   · 左右两侧：官方用 positions（右）与 positionsFlipped（左，x 取反 + 镜像）
// ===========================================================================
const MTRModel = (() => {
  // 与 mesher.js 同一套：面角点（外看 左下→右下→右上→左上）与法线
  const FACES = [
    { n: [-1, 0, 0], c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
    { n: [1, 0, 0], c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
    { n: [0, -1, 0], c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
    { n: [0, 1, 0], c: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]] },
    { n: [0, 0, -1], c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
    { n: [0, 0, 1], c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  ];
  const FACE_KEY = ['west', 'east', 'down', 'up', 'north', 'south'];
  const DIR = { west: 0, east: 1, down: 2, up: 3, north: 4, south: 5 };

  const deg = Math.PI / 180;
  // Blockbench / Minecraft 的元素旋转：绕 origin 依次转 x、y、z
  function rotElement(p, r, o) {
    if (!r[0] && !r[1] && !r[2]) return p;
    let x = p[0] - o[0], y = p[1] - o[1], z = p[2] - o[2];
    if (r[0]) { const a = r[0] * deg, c = Math.cos(a), s = Math.sin(a); const y2 = y * c - z * s, z2 = y * s + z * c; y = y2; z = z2; }
    if (r[1]) { const a = r[1] * deg, c = Math.cos(a), s = Math.sin(a); const x2 = x * c + z * s, z2 = -x * s + z * c; x = x2; z = z2; }
    if (r[2]) { const a = r[2] * deg, c = Math.cos(a), s = Math.sin(a); const x2 = x * c - y * s, y2 = x * s + y * c; x = x2; y = y2; }
    return [x + o[0], y + o[1], z + o[2]];
  }

  const span = (a, lo, hi) => (hi - lo > 1e-6 ? (a - lo) / (hi - lo) : 0);

  // 一个 Blockbench 盒子 -> 四边面（含官方逐面 UV）
  function emitBox(el, res, out) {
    const f = [el.f[0] / 16, el.f[1] / 16, el.f[2] / 16];
    const t = [el.t[0] / 16, el.t[1] / 16, el.t[2] / 16];
    const org = [el.o[0] / 16, el.o[1] / 16, el.o[2] / 16];
    for (const key in el.fc) {
      const fi = DIR[key];
      if (fi === undefined) continue;
      const F = FACES[fi], uv = el.fc[key];
      const pts = F.c.map((c) => [c[0] ? t[0] : f[0], c[1] ? t[1] : f[1], c[2] ? t[2] : f[2]]);
      const uvs = pts.map((p) => {
        let tu, tv;
        switch (fi) {
          case 0: tu = span(p[2], f[2], t[2]); tv = span(t[1] - p[1] + f[1], f[1], t[1]); break;
          case 1: tu = span(t[2] - p[2] + f[2], f[2], t[2]); tv = span(t[1] - p[1] + f[1], f[1], t[1]); break;
          case 2: tu = span(p[0], f[0], t[0]); tv = span(t[2] - p[2] + f[2], f[2], t[2]); break;
          case 3: tu = span(p[0], f[0], t[0]); tv = span(p[2], f[2], t[2]); break;
          case 4: tu = span(t[0] - p[0] + f[0], f[0], t[0]); tv = span(t[1] - p[1] + f[1], f[1], t[1]); break;
          default: tu = span(p[0], f[0], t[0]); tv = span(t[1] - p[1] + f[1], f[1], t[1]); break;
        }
        return [(uv[0] + (uv[2] - uv[0]) * tu) / res, (uv[1] + (uv[3] - uv[1]) * tv) / res];
      });
      let P = pts;
      if (el.r[0] || el.r[1] || el.r[2]) P = pts.map((p) => rotElement(p, el.r, org));
      out.push({ p: P, uv: uvs, n: F.n });
    }
  }

  // 官方零件表入面有好多「位置定义」用咗別名（例如 SP1900 嘅 sidePanelSp1900、
  // C-Stock 嘅 windowEnd1Flipped）。之前直接 defs[pdName] 搵唔到就成個 part 跳走，
  // 令車頭側牆缺席。呢度做官方同名／去 Flipped 後備解析。
  const DEF_ALIAS = {
    sidePanel: 'sidePanelSp1900', sidePanelFlipped: 'sidePanelSp1900',
    doorLight2: 'doorLight', doorEnd1: 'door', doorEnd1Flipped: 'doorFlipped',
    doorEnd2: 'door', doorEnd2Flipped: 'doorFlipped',
    windowFlipped: 'window', windowEnd1Flipped: 'windowEnd1', windowEnd2Flipped: 'windowEnd2',
    end1Flipped: 'end1', end2Flipped: 'end2',
    roofEnd1: 'roofHead1', roofEnd2: 'roofHead2',
  };
  function defOf(defs, name) {
    if (defs[name]) return defs[name];
    if (DEF_ALIAS[name] && defs[DEF_ALIAS[name]]) return defs[DEF_ALIAS[name]];
    if (/Flipped$/.test(name)) {
      const base = name.slice(0, -7);
      if (defs[base]) return defs[base];
    }
    return null;
  }

  const cache = {};
  // 装配一节车厢：role = 'head' | 'mid' | 'end'
  // vkey 必须参与缓存键 —— A/C/S 三款车的模型不同，共用缓存会拿错几何
  function assemble(veh, role, vkey) {
    const key = (vkey || '?') + ':' + role;
    if (cache[key]) return cache[key];
    const M = veh.model, res = M.res, defs = veh.def;
    if (!M.els.byId) { const byId = {}; for (const e of M.els) byId[e.i] = e; M.els.byId = byId; }
    const propList = [veh.props.common];
    if (role === 'head') propList.push(veh.props.head);
    if (role === 'end') propList.push(veh.props.end);
    const quads = [], transQuads = [];
    for (const props of propList) {
      for (const part of props.parts) {
        // 修正：官方 FLOOR / DOORWAY / DISPLAY 全部都係「可見幾何」——
        // 地板、門框側牆、顯示屏底板。舊版一律 `type !== NORMAL` 跳走，
        // SP1900 因此少咗 5 組地板 + 1 組門框 + 2 組顯示底板，
        // 正正就係「風擋到第一道門之間嘅車廂牆面載唔到」嘅原因。
        const ids = part.names.map((n) => M.bones[n]).filter(Boolean).flat();
        if (!ids.length) continue;
        // 半透明部件（玻璃）单独标出来，绘制时走混合
        const trans = part.names.some((n) => /_translucent$/.test(n));
        const lists = part.pos.length ? part.pos : [''];
        for (const pdName of lists) {
          const d = defOf(defs, pdName) || (pdName === '' ? [[[0, 0, 0]], []] : null);
          if (!d) continue;
          for (let side = 0; side < 2; side++) {
            const arr = side ? d[1] : d[0];
            if (!arr || !arr.length) continue;
            for (const pos of arr) {
              const ox = (pos[0] / 16) * (side ? -1 : 1), oy = pos[1] / 16, oz = pos[2] / 16;
              for (const id of ids) {
                const el = M.els.byId[id];
                if (!el) continue;
                const tmp = [];
                emitBox(el, res, tmp);
                for (const q of tmp) {
                  // 镜像：x 取反，并反转绕序（否则会背面朝外）
                  let P = q.p.map((p) => [side ? -(p[0]) + ox : p[0] + ox, p[1] + oy, p[2] + oz]);
                  let U = q.uv, N = q.n;
                  if (side) { P = [P[1], P[0], P[3], P[2]]; U = [U[1], U[0], U[3], U[2]]; N = [-N[0], N[1], N[2]]; }
                  (trans ? transQuads : quads).push({ p: P, uv: U, n: N });
                }
              }
            }
          }
        }
      }
    }
    cache[key] = { quads, transQuads };
    return cache[key];
  }

  // 四边面 -> 顶点缓冲（32 字节：pos3 uv2 normal3）
  function toArray(quads, yOff) {
    const data = new Float32Array(quads.length * 32);
    let o = 0;
    for (const q of quads) {
      for (let k = 0; k < 4; k++) {
        data[o++] = q.p[k][0]; data[o++] = q.p[k][1] + (yOff || 0); data[o++] = q.p[k][2];
        data[o++] = q.uv[k][0]; data[o++] = q.uv[k][1];
        data[o++] = q.n[0]; data[o++] = q.n[1]; data[o++] = q.n[2];
      }
    }
    return data;
  }

  function upload(r, quads, yOff) {
    const gl = r.gl, data = toArray(quads, yOff);
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 32, 20);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, r.quadIdx);
    gl.bindVertexArray(null);
    return { vao, n: quads.length * 4 };
  }

  // 贴图：官方 png 以 dataURL 放进 ETEX，走引擎既有的实体贴图通道
  function tex(r, name) {
    const k = 'mtr/' + name;
    if (!window.ETEX) return null;
    if (!window.ETEX[k]) {
      const d = window.MTR_DATA && MTR_DATA.tex[name];
      if (!d) return null;
      window.ETEX[k] = d;
    }
    return r.etex(k);
  }

  // 把装配好的车厢挂进 renderer.models，返回模型名
  function carModel(r, vehKey, role, glass) {
    const want = 'mtr_car_' + vehKey + '_' + role + (glass ? '__glass' : '');
    if (r.models[want]) return want;
    const veh = window.MTR_DATA.veh[vehKey];
    if (!veh) return null;
    const a = assemble(veh, role, vehKey);
    const list = glass ? a.transQuads : a.quads;
    if (!list.length) return null;
    const mesh = upload(r, list, veh.props.common.yOff || 1);
    r.models[want] = { parts: [{ name: glass ? 'glass' : 'car', pivot: [0, 0, 0], mesh }] };
    return want;
  }

  // 轨道：官方 rail.obj（两根钢轨 + 枕木），按 0.6 格一节沿曲线铺
  const RAIL_UNIT = 0.6;
  function railQuads() {
    if (cache.__rail) return cache.__rail;
    const v = window.MTR_DATA.rail.v, out = [];
    for (let i = 0; i < v.length; i += 32) {
      const p = [], uv = [];
      for (let k = 0; k < 4; k++) p.push([v[i + k * 8], v[i + k * 8 + 1], v[i + k * 8 + 2]]);
      for (let k = 0; k < 4; k++) uv.push([v[i + k * 8 + 3], v[i + k * 8 + 4]]);
      out.push({ p, uv, n: [v[i + 5], v[i + 6], v[i + 7]] });
    }
    cache.__rail = out;
    return out;
  }

  // ------------------------------------------------------------ 車廂間風擋
  // MTR 嘅 gangway 唔係 bbmodel 入面嘅骨，而係官方 runtime 用 common.json 嘅
  // gangwayWidth / Height / YOffset / ZOffset + 4 張專用貼圖程序生成嘅貫通道。
  // 舊版完全冇做呢一步，兩節車之間永遠係空心 —— 就係「風擋載唔到」嘅根因。
  function boxSideFaces(lo, hi, flip) {
    const out = [];
    for (let fi = 0; fi < 4; fi++) {         // west / east / down / up；前後兩端保持貫通
      const F = FACES[fi];
      const P = F.c.map((c) => [
        c[0] ? hi[0] : lo[0], c[1] ? hi[1] : lo[1], c[2] ? hi[2] : lo[2]]);
      let p = P, uv = [[0, 1], [1, 1], [1, 0], [0, 0]], n = F.n;
      if (flip) {
        p = [P[1], P[0], P[3], P[2]];
        uv = [uv[1], uv[0], uv[3], uv[2]];
        n = [-n[0], -n[1], -n[2]];
      }
      out.push({ p, uv, n, fi });
    }
    return out;
  }
  function gangway(r, vkey) {
    const veh = window.MTR_DATA && MTR_DATA.veh[vkey];
    const g = veh && veh.props && veh.props.common && veh.props.common.gangway;
    if (!g) return [];
    const W = +g.gangwayWidth || 1.5, H = +g.gangwayHeight || 2.25;
    const y0 = +g.gangwayYOffset || 1, zOff = +g.gangwayZOffset || 0.5;
    const L = 0.4 + zOff * 2;                // 0.4 = mtr.js CAR_GAP
    const hw = W / 2, z0 = -L / 2, z1 = L / 2, t = 0.02;
    const res = (k) => {
      const m = /gangway\/([A-Za-z0-9_]+\.png)/.exec(g[k] || '');
      return m ? 'gangway/' + m[1] : null;
    };
    const list = [];
    // 官方風擋係柔性貫通道：過彎時前後兩節車各自轉向，唔係一舊剛體。
    // 沿中線切成前半（z<0）／後半（z>0）兩組模型，mtr.js 各自用對應車廂嘅切線矩陣畫。
    // 舊版 outer + inner 各有下底面，兩層地板共面 -> 用戶見到嘅穿圖；
    // outer 只留側面 + 頂面，底板交返畀 inner（官方 gangwayInnerBottomResource）。
    for (const [hs, za, zb] of [['f', z0, 0], ['b', 0, z1]]) {
      const outer = boxSideFaces([-hw, y0, za], [hw, y0 + H, zb], false).filter((q) => q.fi !== 2);
      const inner = boxSideFaces([-hw + t, y0 + t, za], [hw - t, y0 + H - t, zb], true);
      const groups = [
        ['outer', outer, res('gangwayOuterSideResource')],
        ['side', inner.filter((q) => q.fi < 2), res('gangwayInnerSideResource')],
        ['roof', inner.filter((q) => q.fi === 3), res('gangwayInnerTopResource')],
        ['floor', inner.filter((q) => q.fi === 2), res('gangwayInnerBottomResource')],
      ];
      for (const [suffix, quads, texKey] of groups) {
        if (!quads.length || !texKey) continue;
        const name = 'mtr_gang_' + vkey + '_' + suffix + '_' + hs;
        if (!r.models[name]) r.models[name] = { parts: [{ name: 'g', pivot: [0, 0, 0], mesh: upload(r, quads, 0) }] };
        list.push({ name, tex: texKey, half: hs });
      }
    }
    return list;
  }

  // 车厢实际包围盒（格）：[xmin,ymin,zmin,xmax,ymax,zmax]，编组按它排
  const bbCache = {};
  function bbox(vehKey, role) {
    const k = vehKey + ':' + role;
    if (bbCache[k]) return bbCache[k];
    const veh = window.MTR_DATA.veh[vehKey];
    if (!veh.model.els.byId) {
      const byId = {};
      for (const e of veh.model.els) byId[e.i] = e;
      veh.model.els.byId = byId;
    }
    const a = assemble(veh, role, vehKey), yOff = veh.props.common.yOff || 1;
    const q = a.quads.concat(a.transQuads);
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const f of q) for (const p of f.p) for (let i = 0; i < 3; i++) {
      lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]);
    }
    lo[1] += yOff; hi[1] += yOff;
    return (bbCache[k] = [lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]]);
  }

  return { assemble, upload, toArray, tex, carModel, gangway, railQuads, bbox, RAIL_UNIT, FACES, FACE_KEY };
})();
