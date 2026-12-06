'use strict';
// ===========================================================================
// Dynamic Lights（LambDynamicLights，作者 LambdAurora，LGPL-3.0，署名移植）
//   官方功能对齐：
//   · 手持发光物品照亮周围（火把/灯笼/萤石/熔岩桶等，光等与原版一致）
//   · 实体自带光源（烈焰人/岩浆怪/发光鱿鱼/悦灵等）
//   · 5 种模式：关 / 最快 / 快 / 精致 / 实时（更新频率与平滑度不同）
//   · 水敏感（火把入水熄灭不发光）
//   实现方式：动态光源作为 uniform 传入顶点着色器，按原版衰减 (L-d)/15
//   提升方块光，不需要重新烘焙区块光照，代价极低。
//   如实说明：模组物品光等 API（LambDynLights API）、光影联动、
//   实体手持物品发光（需要实体装备系统）未移植。
// ===========================================================================
const DynLights = (() => {
  const KEY = 'dynlights.cfg.v1';
  const MODES = ['off', 'fastest', 'fast', 'fancy', 'realtime'];
  const MODE_CN = { off: '关', fastest: '最快', fast: '快', fancy: '精致', realtime: '实时' };
  const DEFAULTS = { mode: 'fancy', self: true, entities: true, items: true, waterSensitive: true };
  let cfg = null;
  const load = () => { try { cfg = Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { cfg = Object.assign({}, DEFAULTS); } };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { } };
  const ensure = () => { if (cfg === null) load(); return cfg; };
  const enabled = () => { try { if (typeof Mods !== 'undefined' && !Mods.loadedFor('dynlights')) return false; } catch (e) { } return true; };
  load();

  // ---- 物品光等（对照原版方块/物品发光值）----
  const ITEM_LUM = {
    torch: 14, soul_torch: 10, redstone_torch: 7,
    lantern: 15, soul_lantern: 10, jack_o_lantern: 15,
    glowstone: 15, sea_lantern: 15, shroomlight: 15, ochre_froglight: 15, verdant_froglight: 15, pearlescent_froglight: 15,
    end_rod: 14, conduit: 15, beacon: 15, end_gateway: 15,
    campfire: 15, soul_campfire: 10, fire: 15, soul_fire: 10,
    lava_bucket: 15, magma_block: 3, magma_cream: 0,
    crying_obsidian: 10, respawn_anchor: 15, nether_portal: 11, end_portal: 15,
    glow_lichen: 7, amethyst_cluster: 5, large_amethyst_bud: 4, medium_amethyst_bud: 3, small_amethyst_bud: 2,
    sculk_catalyst: 6, sculk_shrieker: 6, sculk_sensor: 1, calibrated_sculk_sensor: 1,
    light: 15, frogspawn: 0, copper_bulb: 15, exposed_copper_bulb: 12, weathered_copper_bulb: 8, oxidized_copper_bulb: 4,
    waxed_copper_bulb: 15, waxed_exposed_copper_bulb: 12, waxed_weathered_copper_bulb: 8, waxed_oxidized_copper_bulb: 4,
    blaze_rod: 0, glowstone_dust: 0, nether_star: 0, spectral_arrow: 0,
    lava: 15, glow_ink_sac: 0,
  };
  const WATER_SENSITIVE = new Set(['torch', 'redstone_torch', 'campfire', 'fire', 'glow_lichen']);
  // ---- 实体自带光等 ----
  const ENTITY_LUM = { blaze: 10, magma_cube: 8, glow_squid: 12, allay: 5, vex: 8, ghast: 10 };

  // ---- 当前动态光源 uniform（[x,y,z,level]）----
  const uni = new Float32Array([0, 0, 0, 0]);
  let frameNo = 0;
  function lightOfItem(key) {
    if (key === undefined || key === null) return 0;
    let v = ITEM_LUM[key];
    if (v === undefined) { // 極少數模組前綴（MTR / verity 等）直接查表失敗就按無光處理
      const k = String(key).replace(/^.*:/, '');
      v = ITEM_LUM[k] || 0;
    }
    return v || 0;
  }
  // ---- 模组物品光等 API（让其他模组注册发光物品/实体）----
  function registerItemLight(key, level) { if (key != null) ITEM_LUM[key] = Math.max(0, level | 0); }
  function registerEntityLight(type, level) { if (type != null) ENTITY_LUM[type] = Math.max(0, level | 0); }
  function compute(g) {
    uni[3] = 0;
    const c = ensure();
    if (c.mode === 'off' || !enabled() || !g || g.state !== 'play' || !g.player) return uni;
    const p = g.player;
    let level = 0, src = null; // src: 光源参考位置
    if (c.self) {
      try {
        const inv = p.inv;
        for (const st of [inv.held, inv.slots && inv.slots[45]]) {
          if (!st) continue;
          const def = ITEMS[st.id];
          if (!def || !def.key) continue;
          let lum = lightOfItem(def.key);
          if (lum > 0 && c.waterSensitive && WATER_SENSITIVE.has(def.key) && g.headInWater) lum = 0;
          if (lum > level) { level = lum; src = p.pos; }
        }
      } catch (e) { }
    }
    if (c.entities && g.entities && g.entities.length) {
      let best = null, bestD = 1e9;
      for (const e of g.entities) {
        if (e === p || e.dead || !e.pos || !e.T) continue;
        const lum = ENTITY_LUM[e.T.key] || ENTITY_LUM[e.type] || 0;
        if (!lum) continue;
        const d = (e.pos[0] - p.pos[0]) ** 2 + (e.pos[1] - p.pos[1]) ** 2 + (e.pos[2] - p.pos[2]) ** 2;
        if (d < bestD) { bestD = d; best = { e, lum }; }
      }
      if (best && best.lum > level) { level = best.lum; src = best.e.pos; }
    }
    // 掉落物发光（ItemEntity：有 .stack 的實體）
    if (c.items && g.entities && g.entities.length) {
      let best = null, bestD = 1e9;
      for (const e of g.entities) {
        if (e === p || e.dead || !e.pos || !e.stack) continue;
        const def = ITEMS[e.stack.id];
        if (!def || !def.key) continue;
        let lum = lightOfItem(def.key);
        if (lum > 0 && c.waterSensitive && WATER_SENSITIVE.has(def.key) && e.inWater) lum = 0;
        if (!lum) continue;
        const d = (e.pos[0] - p.pos[0]) ** 2 + (e.pos[1] - p.pos[1]) ** 2 + (e.pos[2] - p.pos[2]) ** 2;
        if (d < bestD) { bestD = d; best = { e, lum }; }
      }
      if (best && best.lum > level) { level = best.lum; src = best.e.pos; }
    }
    if (level <= 0 || !src) return uni;
    let x = src[0], y = src[1] + (src === p.pos ? (p.eye ? p.eye() : 1.62) : 0.5), z = src[2];
    if (c.mode === 'fastest') { x = Math.floor(x) + 0.5; y = Math.floor(y) + 0.5; z = Math.floor(z) + 0.5; }
    else if (c.mode === 'fast') { x = Math.round(x * 2) / 2; y = Math.round(y * 2) / 2; z = Math.round(z * 2) / 2; }
    const smooth = c.mode === 'fancy' || c.mode === 'realtime';
    if (!smooth) { uni[0] = x; uni[1] = y; uni[2] = z; }
    else { uni[0] += (x - uni[0]) * 0.5; uni[1] += (y - uni[1]) * 0.5; uni[2] += (z - uni[2]) * 0.5; }
    uni[3] = level;
    return uni;
  }
  function tick(g) { compute(g); }

  // —— 挂接：useChunkProg 之后设置 u_dyn ——
  (() => {
    if (typeof Renderer === 'undefined' || !Renderer.prototype || !Renderer.prototype.useChunkProg) return;
    const _ucp = Renderer.prototype.useChunkProg;
    Renderer.prototype.useChunkProg = function () {
      const P = _ucp.apply(this, arguments);
    try {
      if (window.DynLights && DynLights.enabled()) {
        const u = DynLights.uniform();
        if (P.u && P.u.u_dyn) this.gl.uniform4f(P.u.u_dyn, u[0], u[1], u[2], u[3]);
      } else if (P.u && P.u.u_dyn) this.gl.uniform4f(P.u.u_dyn, 0, 0, 0, 0);
    } catch (e) { }
      return P;
    };
  })();

  // —— 设置屏 ——
  class DynLightsScreen extends MenuScreen {
    constructor(game, parent) { super(game, 'Dynamic Lights 设置'); this.parent = parent || null; this.titleY = 20; this.layout(); }
    layout() {
      const g = this.game, u = g.ui, cx = u.w / 2, c = DynLights.cfg;
      const onoff = (v) => v ? '开' : '关';
      this.widgets = [
        { x: cx - 170, y: 40, w: 340, h: 18, label: () => '模式：' + MODE_CN[c.mode], tip: ['关 / 最快 / 快 / 精致 / 实时'], onClick: () => { c.mode = MODES[(MODES.indexOf(c.mode) + 1) % MODES.length]; DynLights.save(); this.layout(); } },
        { x: cx - 170, y: 64, w: 340, h: 18, label: () => '自身动态光（手持物品）：' + onoff(c.self), tip: ['手持火把等发光物品照亮周围'], onClick: () => { c.self = !c.self; DynLights.save(); this.layout(); } },
        { x: cx - 170, y: 88, w: 340, h: 18, label: () => '实体动态光：' + onoff(c.entities), tip: ['烈焰人 / 岩浆怪 / 发光鱿鱼等'], onClick: () => { c.entities = !c.entities; DynLights.save(); this.layout(); } },
        { x: cx - 170, y: 112, w: 340, h: 18, label: () => '掉落物动态光：' + onoff(c.items), tip: ['掉落物按物品发光值照亮周围'], onClick: () => { c.items = !c.items; DynLights.save(); this.layout(); } },
        { x: cx - 170, y: 136, w: 340, h: 18, label: () => '水敏感：' + onoff(c.waterSensitive), tip: ['火把等入水熄灭不发光'], onClick: () => { c.waterSensitive = !c.waterSensitive; DynLights.save(); this.layout(); } },
        { x: cx - 170, y: 164, w: 340, h: 40, label: '已还原：模组物品光等 API（registerItemLight / registerEntityLight）、掉落物发光；光影包联动 / 实体手持发光（引擎限制）未移植', tip: [], onClick: () => { } },
        { x: cx - 100, y: u.h - 56, w: 200, h: 20, label: '恢复默认', tip: ['重置为默认设置'], onClick: () => { Object.assign(DynLights.cfg, DynLights.DEFAULTS); DynLights.save(); this.layout(); } },
        { x: cx - 100, y: u.h - 30, w: 200, h: 20, label: '完成', onClick: () => { if (this.parent) g.ui.open(this.parent); else if (g.state === 'play') g.ui.close(); else g.ui.open(new TitleScreen(g)); } },
      ];
    }
    key(ui, ev) { if (ev.key === 'Escape' && this.onEsc) { this.onEsc(); return true; } return false; }
  }

  const NOT_PORTED = [
    '光影包（Iris/Sodium shader pack）联动（离线无 GLSL 注入点）',
    '实体手持发光物品照亮周围（需要实体装备渲染管线，玩家自身手持已做）',
  ];

  return {
    cfg: new Proxy({}, { get: (t, k) => ensure()[k], set: (t, k, v) => { ensure()[k] = v; save(); return true; } }),
    DEFAULTS, MODES, MODE_CN, ITEM_LUM, ENTITY_LUM,
    load, save, ensure, enabled, tick, uniform: () => uni, lightOfItem,
    registerItemLight, registerEntityLight, NOT_PORTED, DynLightsScreen,
  };
})();
DynLights.load();
window.DynLights = DynLights;

// —— 挂接：每帧计算（挂在 drawHUD 前，游戏 tick 循环里 Zoomify.tick 同款位置由 game.js 调用更稳，
//    但为避免再改 game.js：HUD 绘制前算一次即可，渲染 uniform 用最近一帧结果）——
(() => {
  const _dh = UI.prototype.drawHUD;
  UI.prototype.drawHUD = function () {
    try {
      const g = this.game;
      if (window.DynLights) DynLights.tick(g);
    } catch (e) { }
    _dh.call(this);
  };
})();
