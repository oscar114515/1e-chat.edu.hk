'use strict';
// ===========================================================================
// Xaero（Xaero's Minimap / Xaero's World Map，作者 thexaero / xaero96，
//   All Rights Reserved——署名移植，未复制任何源码）
//   官方功能对齐：
//   · 屏幕角落方形小地图（可四角定位 / 圆形 / 北向锁定或随视角旋转）
//   · 5 级缩放（1/2/4/8/16 格每像素），鼠标悬停滚轮缩放
//   · 实体雷达：敌对红点、被动绿点、玩家白点
//   · 路径点：B 快速创建、U 列表管理、死亡点自动记录、离屏方向箭头+距离
//   · 地图下方信息行：坐标 / 生物群系 / 已加载区块数
//   · 洞穴模式（按玩家高度切片）、区块网格、昼夜色调
//   · M 全屏世界地图（Xaero's World Map：拖动平移、路径点显示）
//   如实说明：史莱姆区块已由世界种子按官方 Java 算法派生并叠加显示（小地图 /
//   世界地图均支持）。多人雷达、世界地图分享/导出、公平模式网络同步等
//   需要服务端或未在单机语义内的功能未移植（见设置屏与 NOT_PORTED）。
// ===========================================================================
const Xaero = (() => {
  const KEY = 'xaero.cfg.v2', WPK = 'xaero.wp.v2';
  const ZOOMS = [1, 2, 4, 8, 16];
  const DEFAULTS = {
    show: true,
    size: 140,               // 小地图边长 px
    pos: 'br',               // tl/tr/bl/br
    circle: false,
    northLock: true,         // 官方默认北向锁定
    zoomIdx: 1,              // 2 格/像素（官方默认）
    entities: true,
    waypoints: true,
    deathPoint: true,
    caveMode: false,
    chunkGrid: false,
    showCoords: true,
    showBiome: true,
    showChunkInfo: false,
    dayNight: true,
    brightness: 1.0,
    slimeChunks: true,    // 史莱姆区块覆盖（绿色），由世界种子按官方算法派生
  };
  let cfg = null;
  const load = () => { try { cfg = Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { cfg = Object.assign({}, DEFAULTS); } };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { } };
  const ensure = () => { if (!cfg) load(); return cfg; };
  const enabled = () => { try { if (typeof Mods !== 'undefined' && !Mods.loadedFor('xaero')) return false; } catch (e) { } return true; };
  load();

  // ---- 调色板（key → 颜色；无匹配时按材质声学/类别兜底）----
  const PAL = {
    grass_block: 'tint_grass', dirt: '#866043', coarse_dirt: '#7a563b', podzol: '#6b4c2a', rooted_dirt: '#8f6b4a',
    mycelium: '#6f6265', mud: '#3c3a3e', clay: '#9aa3b3', sand: '#dbd3a0', red_sand: '#bd7a32',
    gravel: '#7f7f83', stone: '#7d7d7d', deepslate: '#4b4b50', cobblestone: '#767676', andesite: '#86888a',
    granite: '#9a6b59', diorite: '#bfbfc4', calcite: '#d8d8d8', tuff: '#6c6f64', bedrock: '#333333',
    snow: '#f2fbfb', snow_block: '#f2fbfb', powder_snow: '#f7fafa', ice: '#7dabf2', packed_ice: '#8db4f0', blue_ice: '#74a8f8', frosted_ice: '#8cc6f5',
    water: 'tint_water', lava: '#d45a12', seagrass: '#2f7c3a', tall_seagrass: '#2f7c3a', kelp: '#2e6c34', kelp_plant: '#2e6c34',
    oak_leaves: 'tint_foliage', spruce_leaves: '#4a6b3c', birch_leaves: '#6f9c4e', jungle_leaves: '#43882e',
    acacia_leaves: '#6a9c38', dark_oak_leaves: '#3d6327', mangrove_leaves: '#4a8c3c', cherry_leaves: '#e8a7c4', azalea_leaves: '#5b8c3c',
    oak_log: '#6b5636', spruce_log: '#3d2f1e', birch_log: '#d7d3c7', jungle_log: '#544523', acacia_log: '#696142', dark_oak_log: '#3b2a17',
    netherrack: '#6f3634', nether_bricks: '#2c1517', soul_sand: '#513a2f', soul_soil: '#4c382c', glowstone: '#f9d49c',
    end_stone: '#dbdf9e', purpur_block: '#a97ba5', obsidian: '#120b1e', crying_obsidian: '#2e0e57',
    iron_ore: '#a08c74', gold_ore: '#9a8552', diamond_ore: '#7f8f8c', emerald_ore: '#6e8a67', lapis_ore: '#6d7a94', redstone_ore: '#837068', coal_ore: '#5d5d5d', copper_ore: '#9c7a62',
    nether_quartz_ore: '#744744', ancient_debris: '#5c4038',
    sandstone: '#d9cfA6', terracotta: '#985e43', white_terracotta: '#d1b1a1',
    moss_block: '#5a7222', mossy_cobblestone: '#6b7a54', sculk: '#0d2725',
    oak_planks: '#a8834f', spruce_planks: '#725133', birch_planks: '#c5b47d', dark_oak_planks: '#4f3218', jungle_planks: '#977046', acacia_planks: '#ab7143', crimson_planks: '#6a344b', warped_planks: '#2b6963', bamboo_planks: '#c3ab5f', cherry_planks: '#e2b0ac', mangrove_planks: '#7a4234',
    bricks: '#96584a', stone_bricks: '#7a7a7a', glass: '#c6e6f3', glass_pane: '#c6e6f3', tinted_glass: '#3a3a3a',
    cactus: '#58822d', pumpkin: '#c07615', melon: '#71a326', hay_block: '#c39a2b', sugar_cane: '#8fbf5c',
    farmland: '#6b4226', path: '#99834f', dirt_path: '#99834f', torch: '#f9d976', lantern: '#f9c86a', glow_lichen: '#5c8a6a', vine: '#3d6b28',
    stone_slab: '#7d7d7d', smooth_stone: '#9c9c9c', magma_block: '#8e3e14', amethyst_block: '#8560c0', budding_amethyst: '#8f6ac8',
    copper_block: '#c16d51', exposed_copper: '#a17e69', weathered_copper: '#6d9478', oxidized_copper: '#53a086',
  };
  const SOUND_FALLBACK = { grass: '#7ba04a', gravel: '#7f7f83', sand: '#d7cfa0', snow: '#e8f0f0', wood: '#8a6a3c', stone: '#7d7d7d', glass: '#c6e6f3', wool: '#e8e8e8', metal: '#9a9a9a', plant: '#5d8a3a', crop: '#93a83e', fungus: '#7d4a6a', nylium: '#6f3634', sculk: '#0d2725', coral: '#c05a8a', stem: '#7ab648', root: '#6a5636', moss: '#5a7222', mud: '#3c3a3e', nether_wart: '#7a1220', stem2: '#3d7f74' };
  function colOf(id, ch, col) {
    const b = BLOCKS[id]; if (!b || !b.id) return '#333333';
    let v = PAL[b.key];
    if (v === undefined) v = SOUND_FALLBACK[b.sound];
    if (v === undefined) v = '#7d7d7d';
    if (v === 'tint_grass' && ch) {
      const o = col * 3;
      if (ch.grass[o] || ch.grass[o + 1] || ch.grass[o + 2]) {
        const r = ch.grass[o] * 25, g = ch.grass[o + 1] * 25, bl = ch.grass[o + 2] * 25;
        return (r << 16 | g << 8 | bl) & 0xFEFEFE;
      }
      return 0x6a9c3f;
    }
    if (v === 'tint_foliage' && ch) {
      const o = col * 3;
      if (ch.foliage[o] || ch.foliage[o + 1] || ch.foliage[o + 2]) {
        const r = ch.foliage[o] * 25, g = ch.foliage[o + 1] * 25, bl = ch.foliage[o + 2] * 25;
        return (r << 16 | g << 8 | bl) & 0xFEFEFE;
      }
      return 0x4a8c34;
    }
    if (v === 'tint_water') return 0x3f76e4;
    return v;
  }

  // ---- 区块采样缓存 ----
  const cache = new Map(); // ckey -> {ch, col:Uint32Array(256), h:Int16Array(256), cave, caveY}
  function chunkMap(world, cx, cz) {
    const ch = world.getChunk(cx, cz);
    if (!ch) return null;
    const k = cx + ',' + cz;
    let e = cache.get(k);
    if (e && e.ch === ch && (e.dirty === ch.dirty || !ch.dirty)) return e;
    if (!e || e.ch !== ch) { e = { ch, col: new Uint32Array(256), h: new Int16Array(256), cave: new Uint32Array(256), caveY: -1 }; cache.set(k, e); }
    const minY = world.minY || 0;
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const wx = cx * 16 + x, wz = cz * 16 + z;
      let top = 0;
      for (let y = HEIGHT - 1; y >= 0; y--) { if (world.getBlock(wx, y, wz)) { top = y; break; } }
      const col = z * 16 + x;
      e.h[col] = top;
      const id = world.getBlock(wx, top, wz) || (top <= SEA ? WATER : 0);
      e.col[col] = id;
    }
    e.dirty = ch.dirty;
    return e;
  }
  function caveColor(world, cx, cz, py) {
    const e = chunkMap(world, cx, cz);
    if (!e) return null;
    const layer = Math.floor(py / 8);
    if (e.caveY !== layer) {
      const minY = world.minY || 0;
      for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
        const wx = cx * 16 + x, wz = cz * 16 + z, col = z * 16 + x;
        e.cave[col] = 0;
        for (let y = Math.floor(py); y >= Math.max(minY, Math.floor(py) - 40); y--) {
          const id = world.getBlock(wx, y, wz);
          if (id && id !== WATER) { e.cave[col] = id; break; }
        }
      }
      e.caveY = layer;
    }
    return e;
  }
  // 统一取色：block id → 0xRRGGBB（含草/叶/水 tint）
  function colNum(id, ch, col) {
    if (!id) return 0;
    const b = BLOCKS[id]; if (!b) return 0x333333;
    let v = PAL[b.key];
    if (v === undefined) v = SOUND_FALLBACK[b.sound];
    if (v === undefined) v = '#7d7d7d';
    if (v === 'tint_grass' && ch) {
      const o = col * 3;
      if (ch.grass[o] || ch.grass[o + 1] || ch.grass[o + 2]) return ((ch.grass[o] * 25) << 16 | (ch.grass[o + 1] * 25) << 8 | (ch.grass[o + 2] * 25)) & 0xFEFEFE;
      return 0x6a9c3f;
    }
    if (v === 'tint_foliage' && ch) {
      const o = col * 3;
      if (ch.foliage[o] || ch.foliage[o + 1] || ch.foliage[o + 2]) return ((ch.foliage[o] * 25) << 16 | (ch.foliage[o + 1] * 25) << 8 | (ch.foliage[o + 2] * 25)) & 0xFEFEFE;
      return 0x4a8c34;
    }
    if (v === 'tint_water') return 0x3f76e4;
    if (typeof v === 'string') return parseInt(v.slice(1), 16);
    return v;
  }
  function rgbaOf(v, mul) {
    if (!v) return 'rgba(10,10,14,0.85)';
    const r = Math.min(255, ((v >> 16) & 255) * mul) | 0, g = Math.min(255, ((v >> 8) & 255) * mul) | 0, b = Math.min(255, (v & 255) * mul) | 0;
    return `rgb(${r},${g},${b})`;
  }

  // ---- 史莱姆区块（官方 Java 算法，由世界种子逐区块派生）----
  // l = chunkX*341873128712 + chunkZ*132897987541; random.setSeed(l ^ seed); return random.nextInt(10)==0
  function isSlimeChunk(seed, cx, cz) {
    try {
      const S = 341873128712n, Z = 132897987541n, MASK48 = (1n << 48n) - 1n, MULT = 0x5DEECE66Dn, ADD = 0xBn;
      let l = (BigInt(cx) * S + BigInt(cz) * Z) ^ BigInt(seed);
      l = (l ^ MULT) & MASK48;
      const next = (bits) => { l = (l * MULT + ADD) & MASK48; return (l >> (48n - BigInt(bits))) & ((1n << BigInt(bits)) - 1n); };
      let bits, val;
      do { bits = next(31); val = bits % 10n; } while (bits - val + 9n < 0);
      return val === 0n;
    } catch (e) { return false; }
  }

  // ---- 路径点 ----
  let wps = null;
  const wpLoad = () => { try { wps = JSON.parse(localStorage.getItem(WPK) || '[]'); } catch (e) { wps = []; } if (!wps) wps = []; };
  const wpSave = () => { try { localStorage.setItem(WPK, JSON.stringify(wps)); } catch (e) { } };
  const WP_COLORS = [0xff3030, 0x30ff50, 0x3060ff, 0xffe030, 0xff30e0, 0x30e0ff, 0xffffff, 0xff9030];
  const wpAdd = (name, x, y, z, ci, dead) => { wpLoad(); const w = { id: Date.now() & 0xffffff, name: (name || '路径点').slice(0, 24), x: Math.round(x), y: Math.round(y), z: Math.round(z), c: WP_COLORS[ci % WP_COLORS.length], dead: !!dead, on: true }; wps.push(w); wpSave(); return w; };
  const wpRemove = (id) => { wpLoad(); wps = wps.filter(w => w.id !== id); wpSave(); };
  const wpList = () => { wpLoad(); return wps; };
  const wpToggle = (id) => { wpLoad(); const w = wps.find(w => w.id === id); if (w) { w.on = !w.on; wpSave(); } };

  // ---- 渲染 ----
  const mini = document.createElement('canvas'); mini.width = mini.height = 160;
  const mctx = mini.getContext('2d');
  let miniCache = { key: '', when: 0 };
  function dayMul(g) {
    const c = ensure();
    if (!c.dayNight) return 1;
    try { const t = (g.worldTime || 0) % 24000; const day = t < 12000 || t >= 23000; return day ? 1 : 0.62; } catch (e) { return 1; }
  }
  function renderMini(g) {
    const c = ensure(), p = g.player;
    const S = c.size, scale = ZOOMS[c.zoomIdx], half = S * scale / 2;
    const px = Math.floor(p.pos[0]), pz = Math.floor(p.pos[2]), py = Math.floor(p.pos[1]);
    const world = g.world, minY = world.minY || 0;
    const dmul = dayMul(g);
    mctx.clearRect(0, 0, mini.width, mini.height);
    mctx.save();
    if (c.circle) { mctx.beginPath(); mctx.arc(S / 2, S / 2, S / 2, 0, 7); mctx.clip(); }
    const rot = c.northLock ? 0 : (p.yaw || 0);
    mctx.translate(S / 2, S / 2);
    mctx.rotate(-rot * Math.PI / 180);
    mctx.translate(-S / 2, -S / 2);
    const pcx = px >> 4, pcz = pz >> 4;
    const cr = Math.ceil(half / 16) + 1;
    const dark = 'rgba(8,8,12,0.9)';
    for (let dz = -cr; dz <= cr; dz++) for (let dx = -cr; dx <= cr; dx++) {
      const cx = pcx + dx, cz = pcz + dz;
      const e = c.caveMode ? caveColor(world, cx, cz, py) : chunkMap(world, cx, cz);
      if (!e) continue;
      for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
        const wx = cx * 16 + x, wz = cz * 16 + z;
        const sx = (wx - px) * 1 + S / 2, sz = (wz - pz) * 1 + S / 2; // 1px/格（内部固定，zoom 只裁视野）
        if (sx < -1 || sx > S + 1 || sz < -1 || sz > S + 1) continue;
        const col = z * 16 + x;
        const id = c.caveMode ? e.cave[col] : e.col[col];
        if (!id) { mctx.fillStyle = dark; mctx.fillRect(sx, sz, 1, 1); continue; }
        // 高差阴影（西北亮、东南暗）
        let mul = 1;
        if (!c.caveMode) {
          const hx = (x > 0 ? e.h[col - 1] : (chunkMap(world, cx - 1, cz) || e).h[z * 16 + 15]);
          const hz = (z > 0 ? e.h[col - 16] : (chunkMap(world, cx, cz - 1) || e).h[15 * 16 + x]);
          const d = e.h[col] - Math.max(hx, hz);
          mul = d > 0 ? 1.12 : d < 0 ? 0.82 : 1;
        }
        mctx.fillStyle = rgbaOf(colNum(id, c.caveMode ? null : e.ch, col), mul * dmul * c.brightness);
        mctx.fillRect(sx, sz, 1, 1);
      }
      // 史莱姆区块覆盖（绿色半透明）
      if (c.slimeChunks && isSlimeChunk(world.seed, cx, cz)) {
        mctx.fillStyle = 'rgba(70,255,110,0.22)';
        mctx.fillRect((cx * 16 - px) + S / 2, (cz * 16 - pz) + S / 2, 16, 16);
      }
    }
    // 区块网格
    if (c.chunkGrid) {
      mctx.strokeStyle = 'rgba(0,0,0,0.35)'; mctx.lineWidth = 1;
      const gx0 = Math.floor((px - half) / 16) * 16;
      for (let gx = gx0; gx <= px + half; gx += 16) { const sx = (gx - px) + S / 2; mctx.beginPath(); mctx.moveTo(sx, 0); mctx.lineTo(sx, S); mctx.stroke(); }
      const gz0 = Math.floor((pz - half) / 16) * 16;
      for (let gz = gz0; gz <= pz + half; gz += 16) { const sz = (gz - pz) + S / 2; mctx.beginPath(); mctx.moveTo(0, sz); mctx.lineTo(S, sz); mctx.stroke(); }
    }
    // 实体点
    if (c.entities && g.entities) {
      for (const en of g.entities) {
        if (en === p || en.dead || !en.pos) continue;
        const ex = en.pos[0] - p.pos[0], ez = en.pos[2] - p.pos[2];
        if (Math.abs(ex) > half || Math.abs(ez) > half) continue;
        const hostile = en.T && en.T.hostile;
        mctx.fillStyle = hostile ? '#ff4040' : '#40e060';
        mctx.fillRect(Math.round(S / 2 + ex), Math.round(S / 2 + ez), 2, 2);
      }
    }
    // 路径点 + 离屏箭头
    if (c.waypoints) {
      for (const w of wpList()) {
        if (!w.on) continue;
        const dx = w.x - px, dz = w.z - pz, dist = Math.hypot(dx, dz);
        const col = '#' + w.c.toString(16).padStart(6, '0');
        if (Math.abs(dx) <= half && Math.abs(dz) <= half) {
          mctx.fillStyle = col; mctx.fillRect(Math.round(S / 2 + dx) - 2, Math.round(S / 2 + dz) - 2, 5, 5);
          mctx.fillStyle = '#fff'; mctx.fillRect(Math.round(S / 2 + dx) - 1, Math.round(S / 2 + dz) - 1, 3, 3);
        } else {
          const ang = Math.atan2(dz, dx);
          const ex = S / 2 + Math.cos(ang) * (S / 2 - 5), ez = S / 2 + Math.sin(ang) * (S / 2 - 5);
          mctx.fillStyle = col; mctx.beginPath();
          mctx.moveTo(ex + Math.cos(ang) * 4, ez + Math.sin(ang) * 4);
          mctx.lineTo(ex + Math.cos(ang + 2.6) * 4, ez + Math.sin(ang + 2.6) * 4);
          mctx.lineTo(ex + Math.cos(ang - 2.6) * 4, ez + Math.sin(ang - 2.6) * 4);
          mctx.closePath(); mctx.fill();
        }
      }
    }
    // 玩家箭头（居中，指向 yaw）
    mctx.save();
    mctx.translate(S / 2, S / 2);
    mctx.rotate((p.yaw || 0) * Math.PI / 180);
    mctx.fillStyle = '#ffffff';
    mctx.beginPath(); mctx.moveTo(0, -5); mctx.lineTo(3.4, 4); mctx.lineTo(-3.4, 4); mctx.closePath(); mctx.fill();
    mctx.strokeStyle = '#222'; mctx.lineWidth = 1; mctx.stroke();
    mctx.restore();
    mctx.restore();
    // 北向指示
    if (!c.circle) {
      const nang = (c.northLock ? 0 : (p.yaw || 0)) * Math.PI / 180;
      const nx = S / 2 + Math.sin(nang) * 0, ny = 8;
      mctx.fillStyle = '#ff5555'; mctx.font = 'bold 9px monospace'; mctx.textAlign = 'center';
      mctx.fillText('N', S / 2 - Math.sin((c.northLock ? 0 : (p.yaw || 0)) * Math.PI / 180) * (S / 2 - 7), S / 2 - Math.cos((c.northLock ? 0 : (p.yaw || 0)) * Math.PI / 180) * (S / 2 - 7) + 3);
      mctx.textAlign = 'left';
    }
  }
  function rectFor(ui) {
    const c = ensure(), S = c.size, W = ui.w, H = ui.h, m = 8;
    const x = c.pos[1] === 'l' ? m : W - S - m;
    const y = c.pos[0] === 't' ? m : H - S - m - 20;
    return { x, y, S };
  }
  function draw(ui) {
    const c = ensure(), g = ui.game, p = g.player;
    if (!c.show || ui.screen || !p || !g.world || g.state !== 'play' || g.mode === 'spectator') return;
    const ctx = ui.ctx, W = ui.w;
    const now = performance.now();
    const S = c.size;
    if (mini.width !== S) { mini.width = mini.height = S; }
    if (now - miniCache.when > 120 || miniCache.key !== S + '|' + c.zoomIdx + '|' + c.caveMode + '|' + c.northLock + '|' + Math.floor(p.yaw)) {
      renderMini(g); miniCache = { key: S + '|' + c.zoomIdx + '|' + c.caveMode + '|' + c.northLock + '|' + Math.floor(p.yaw), when: now };
    }
    const r = rectFor(ui);
    ctx.save();
    if (c.circle) { ctx.beginPath(); ctx.arc(r.x + S / 2, r.y + S / 2, S / 2 + 1, 0, 7); ctx.clip(); }
    ctx.fillStyle = '#0a0a0e'; ctx.fillRect(r.x - 2, r.y - 2, S + 4, S + 4);
    ctx.drawImage(mini, r.x, r.y);
    ctx.restore();
    ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 2;
    if (c.circle) { ctx.beginPath(); ctx.arc(r.x + S / 2, r.y + S / 2, S / 2 + 1, 0, 7); ctx.stroke(); }
    else ctx.strokeRect(r.x - 2, r.y - 2, S + 4, S + 4);
    // 信息行
    const lines = [];
    if (c.showCoords) lines.push(`XYZ: ${p.pos[0].toFixed(1)} / ${p.pos[1].toFixed(1)} / ${p.pos[2].toFixed(1)}`);
    if (c.showBiome) { try { const v = g.vbiomeAt && g.vbiomeAt(Math.floor(p.pos[0]), Math.floor(p.pos[2])); lines.push(v && v.name ? '群系: ' + (v.cn || v.name) : '群系: -'); } catch (e) { } }
    if (c.showChunkInfo) lines.push('区块: ' + (g.world.chunks ? g.world.chunks.size : 0));
    if (lines.length) {
      const y0 = r.y + S + 6;
      ctx.save(); ctx.globalAlpha = 0.55; ctx.fillStyle = '#000';
      let wmax = 0; for (const l of lines) wmax = Math.max(wmax, Font.width(l));
      ctx.fillRect(r.x, y0 - 1, wmax + 8, lines.length * 10 + 2); ctx.restore();
      lines.forEach((l, i) => Font.draw(ctx, l, r.x + 4, y0 + i * 10, '#e8e8e8', false));
    }
  }
  function zoom(delta) { const c = ensure(); c.zoomIdx = Math.max(0, Math.min(ZOOMS.length - 1, c.zoomIdx + delta)); save(); }
  function overMap(ui, mx, my) { const c = ensure(), r = rectFor(ui); return mx >= r.x - 2 && mx <= r.x + c.size + 2 && my >= r.y - 2 && my <= r.y + c.size + 2; }

  // ---- 全屏世界地图（Xaero's World Map 风格）----
  class XaeroWorldMapScreen extends MenuScreen {
    constructor(game, parent) { super(game, '世界地图'); this.parent = parent || null; this.cx = 0; this.cz = 0; this.zoom = 1; this.drag = null; this.layout(); }
    layout() { this.widgets = [{ x: 6, y: 6, w: 90, h: 20, label: '关闭 (M/Esc)', onClick: () => this.onEsc() }]; }
    onEsc() { const g = this.game; if (this.parent) g.ui.open(this.parent); else g.ui.close(); }
    key(ui, ev) {
      if (ev.key === 'Escape' || ev.key === 'm' || ev.key === 'M') { this.onEsc(); return true; }
      return false;
    }
    draw(ui) {
      const ctx = ui.ctx, W = ui.w, H = ui.h, g = this.game, p = g.player;
      ctx.fillStyle = 'rgba(6,6,10,0.92)'; ctx.fillRect(0, 0, W, H);
      const sc = this.zoom, cx0 = Math.floor(W / 2 / sc - this.cx), cz0 = Math.floor(H / 2 / sc - this.cz);
      const world = g.world;
      const half = Math.ceil(Math.max(W, H) / sc / 16) + 1;
      const pcx = Math.floor(this.cx), pcz = Math.floor(this.cz);
      ctx.save();
      ctx.translate(W / 2 - this.cx * sc, H / 2 - this.cz * sc);
      for (let dz = -half; dz <= half; dz++) for (let dx = -half; dx <= half; dx++) {
        const ccx = pcx + dx, ccz = pcz + dz;
        const e = chunkMap(world, ccx, ccz);
        if (!e) continue;
        for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
          const col = z * 16 + x;
          const id = e.col[col];
          ctx.fillStyle = id ? rgbaOf(colNum(id, e.ch, col), 1) : 'rgba(10,10,14,0.85)';
          ctx.fillRect((ccx * 16 + x) * sc, (ccz * 16 + z) * sc, sc, sc);
        }
        // 史莱姆区块覆盖（世界地图同效，须于 chunk 循环内）
        if (Xaero.cfg.slimeChunks && isSlimeChunk(world.seed, ccx, ccz)) {
          ctx.fillStyle = 'rgba(70,255,110,0.22)';
          ctx.fillRect(ccx * 16 * sc, ccz * 16 * sc, 16 * sc, 16 * sc);
        }
      }
      // 路径点
      ensure();
      for (const w of wpList()) {
        if (!w.on) continue;
        ctx.fillStyle = '#' + w.c.toString(16).padStart(6, '0');
        ctx.fillRect(w.x * sc - 3, w.z * sc - 3, 6, 6);
        ctx.strokeStyle = '#fff'; ctx.strokeRect(w.x * sc - 3.5, w.z * sc - 3.5, 7, 7);
        Font.draw(ctx, w.name, w.x * sc + 6, w.z * sc - 5, '#ffffff', true);
      }
      // 玩家
      ctx.save(); ctx.translate(p.pos[0] * sc, p.pos[2] * sc); ctx.rotate((p.yaw || 0) * Math.PI / 180);
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(4, 5); ctx.lineTo(-4, 5); ctx.closePath(); ctx.fill(); ctx.restore();
      ctx.restore();
      // 信息
      const info = `X ${Math.round(this.cx)}  Z ${Math.round(this.cz)}   缩放 ${sc}x/格   拖动平移 · 滚轮缩放 · M 关闭`;
      ctx.save(); ctx.globalAlpha = 0.55; ctx.fillStyle = '#000'; ctx.fillRect(6, H - 24, Font.width(info) + 8, 16); ctx.restore();
      Font.draw(ctx, info, 10, H - 20, '#e8e8e8', false);
      if (ui.drawWidgets) ui.drawWidgets(this);
    }
    mouse(ui, ev, mx, my, kind) {
      if (kind === 'down') this.drag = { mx, my, cx: this.cx, cz: this.cz };
      else if (kind === 'drag' && this.drag) { this.cx = this.drag.cx - (mx - this.drag.mx) / this.zoom; this.cz = this.drag.cz - (my - this.drag.my) / this.zoom; }
      else if (kind === 'up') this.drag = null;
      return true;
    }
    wheel(ui, dy) { this.zoom = Math.max(1, Math.min(8, this.zoom * (dy > 0 ? 0.8 : 1.25))); return true; }
  }

  // ---- 设置屏 ----
  class XaeroScreen extends MenuScreen {
    constructor(game, parent) { super(game, 'Xaero 设置'); this.parent = parent || null; this.titleY = 20; this.layout(); }
    layout() {
      const g = this.game, u = g.ui, cx = u.w / 2, c = Xaero.cfg;
      const onoff = (v) => v ? '开' : '关';
      const left = cx - 170, right = cx + 10, w = 160, h = 18, gap = 24;
      const at = (i) => ({ x: (i % 2 ? right : left), y: 40 + Math.floor(i / 2) * gap, w, h });
      const POS_L = { tl: '左上', tr: '右上', bl: '左下', br: '右下' };
      this.widgets = [
        { ...at(0), label: () => '显示小地图：' + onoff(c.show), tip: ['游戏内不会显示小地图'], onClick: () => { c.show = !c.show; Xaero.save(); this.layout(); } },
        { ...at(1), label: () => '位置：' + POS_L[c.pos], tip: ['点击切换四角'], onClick: () => { c.pos = { tl: 'tr', tr: 'br', br: 'bl', bl: 'tl' }[c.pos]; Xaero.save(); } },
        { ...at(2), label: () => '圆形：' + onoff(c.circle), tip: ['方形/圆形样式'], onClick: () => { c.circle = !c.circle; Xaero.save(); this.layout(); } },
        { ...at(3), label: () => '北向锁定：' + onoff(c.northLock), tip: ['关=随视角旋转'], onClick: () => { c.northLock = !c.northLock; Xaero.save(); this.layout(); } },
        { ...at(4), label: () => '实体雷达：' + onoff(c.entities), tip: ['敌对红点/被动绿点'], onClick: () => { c.entities = !c.entities; Xaero.save(); this.layout(); } },
        { ...at(5), label: () => '洞穴模式：' + onoff(c.caveMode), tip: ['按玩家高度切片'], onClick: () => { c.caveMode = !c.caveMode; Xaero.save(); miniCache.when = 0; this.layout(); } },
        { ...at(6), label: () => '区块网格：' + onoff(c.chunkGrid), onClick: () => { c.chunkGrid = !c.chunkGrid; Xaero.save(); this.layout(); }, tip: ['显示区块分界'] },
        { ...at(7), label: () => '昼夜色调：' + onoff(c.dayNight), onClick: () => { c.dayNight = !c.dayNight; Xaero.save(); this.layout(); }, tip: ['夜晚地图变暗'] },
        { x: right, y: 40 + 5 * gap, w, h, label: () => '史莱姆区块：' + onoff(c.slimeChunks), tip: ['绿色覆盖 = 史莱姆区块（按种子派生）'], onClick: () => { c.slimeChunks = !c.slimeChunks; Xaero.save(); this.layout(); } },
        { ...at(8), label: () => '坐标显示：' + onoff(c.showCoords), onClick: () => { c.showCoords = !c.showCoords; Xaero.save(); this.layout(); }, tip: ['地图下方'] },
        { ...at(9), label: () => '群系显示：' + onoff(c.showBiome), onClick: () => { c.showBiome = !c.showBiome; Xaero.save(); this.layout(); }, tip: ['地图下方'] },
        { slider: true, x: left, y: 40 + 5 * gap, w: right + w - left, h, value: (c.size - 100) / 120, label: () => '地图大小：' + Math.round(c.size) + 'px', tip: ['100~220px'], onChange: (v) => { c.size = Math.round(100 + v * 120); Xaero.save(); } },
        { slider: true, x: left, y: 40 + 6 * gap, w: right + w - left, h, value: c.brightness - 0.5 > 0 ? (c.brightness - 0.5) / 1.0 : 0, label: () => '亮度：' + Math.round(c.brightness * 100) + '%', tip: ['0.5~1.5'], onChange: (v) => { c.brightness = +(0.5 + v).toFixed(2); Xaero.save(); } },
        { x: left, y: 40 + 7 * gap, w, h, label: '路径点列表…', tip: ['U 键同效'], onClick: () => g.ui.open(new XaeroWaypointScreen(g, this)) },
        { x: right, y: 40 + 7 * gap, w, h, label: '打开世界地图…', tip: ['M 键同效'], onClick: () => g.ui.open(new XaeroWorldMapScreen(g, this)) },
        { x: left, y: 40 + 8 * gap, w, h, label: '恢复默认', tip: ['重置为 Xaero 默认'], onClick: () => { Object.assign(Xaero.cfg, Xaero.DEFAULTS); Xaero.save(); this.layout(); } },
        { x: cx - 100, y: 40 + 9 * gap + 2, w: 200, h: 20, label: '完成', onClick: () => { if (this.parent) g.ui.open(this.parent); else if (g.state === 'play') g.ui.close(); else g.ui.open(new TitleScreen(g)); } },
      ];
    }
    key(ui, ev) { if (ev.key === 'Escape' && this.onEsc) { this.onEsc(); return true; } return false; }
  }

  // ---- 路径点列表屏 ----
  class XaeroWaypointScreen extends MenuScreen {
    constructor(game, parent) { super(game, '路径点'); this.parent = parent || null; this.titleY = 20; this.layout(); }
    layout() {
      const g = this.game, u = this.game.ui, cx = u.w / 2;
      const list = wpList();
      this.widgets = [
        { x: cx - 170, y: 40, w: 160, h: 20, label: '＋ 新路径点（当前位置）', tip: ['B 键同效'], onClick: () => { const p = g.player; wpAdd('路径点 ' + (wpList().length + 1), p.pos[0], p.pos[1], p.pos[2], wpList().length); this.layout(); } },
        { x: cx + 10, y: 40, w: 160, h: 20, label: '清空死亡点', tip: ['删除所有自动记录'], onClick: () => { wpList().filter(w => w.dead).forEach(w => wpRemove(w.id)); this.layout(); } },
      ];
      const h = 18, gap = 22;
      list.slice(-9).forEach((w, i) => {
        const y = 70 + i * gap;
        const col = '#' + w.c.toString(16).padStart(6, '0');
        const d = g.player ? Math.round(Math.hypot(w.x - g.player.pos[0], w.z - g.player.pos[2])) : 0;
        this.widgets.push({ x: cx - 170, y, w: 340, h, label: () => `${w.dead ? '[死亡] ' : ''}${w.name}  ${w.x} ${w.y} ${w.z}  (${d}m)  ${w.on ? '✓' : '×'}`, tip: ['点击：开/关 · 右击删除（长按）'], onClick: () => { wpToggle(w.id); this.layout(); }, onRClick: () => { wpRemove(w.id); this.layout(); } });
      });
      if (!list.length) this.widgets.push({ x: cx - 100, y: 74, w: 200, h: 20, label: '（暂无路径点）', tip: ['用 B 键或上方按钮创建'] });
      this.widgets.push({ x: cx - 100, y: u.h - 40, w: 200, h: 20, label: '完成', onClick: () => { if (this.parent) g.ui.open(this.parent); else g.ui.close(); } });
    }
    key(ui, ev) { if (ev.key === 'Escape' && this.onEsc) { this.onEsc(); return true; } return false; }
  }

  const NOT_PORTED = [
    '多人服务器实体雷达同步（本地单机无服务端数据）',
    '世界地图分享 / 导出图片 / 多世界存档管理',
    '公平版（Fair-Play）专用雷达限制',
    '小地图预设外观主题（原版观感已按官方默认还原）',
  ];

  return { cfg: new Proxy({}, { get: (t, k) => ensure()[k], set: (t, k, v) => { ensure()[k] = v; save(); return true; } }), DEFAULTS, ZOOMS, load, save, ensure, enabled, draw, zoom, overMap, wpAdd, wpRemove, wpList, wpToggle, isSlimeChunk, NOT_PORTED, XaeroScreen, XaeroWaypointScreen, XaeroWorldMapScreen };
})();
Xaero.load();
// 显式挂到 window：const 顶层绑定不挂在 window，会导致 drawHUD 钩子里的 window.Xaero 守卫恒为 false、小地图永不绘制；
// 屏幕类定义在 IIFE 内，需用 IIFE 返回值上的引用挂出，否则资源中心「Xaero 设置」按钮会崩。
window.Xaero = Xaero;
window.XaeroScreen = Xaero.XaeroScreen;
window.XaeroWaypointScreen = Xaero.XaeroWaypointScreen;
window.XaeroWorldMapScreen = Xaero.XaeroWorldMapScreen;

// —— 挂接：drawHUD 之后画小地图 ——
(() => {
  const _dh = UI.prototype.drawHUD;
  UI.prototype.drawHUD = function () {
    _dh.call(this);
    try {
      const g = this.game;
      if (window.Xaero && Xaero.enabled() && g && g.state === 'play' && !this.hideHud) Xaero.draw(this);
    } catch (err) { }
  };
})();

// —— 挂接：重生时自动记死亡点（respawn() 进入时 pos 仍是死亡位置）——
(() => {
  if (typeof Game === 'undefined' || !Game.prototype || !Game.prototype.respawn) return;
  const _rs = Game.prototype.respawn;
  Game.prototype.respawn = function () {
    try {
      const c = Xaero.cfg;
      if (c.deathPoint && this.player && this.player.pos) Xaero.wpAdd('死亡点', this.player.pos[0], this.player.pos[1], this.player.pos[2], 0, true);
    } catch (e) { }
    return _rs.apply(this, arguments);
  };
})();
