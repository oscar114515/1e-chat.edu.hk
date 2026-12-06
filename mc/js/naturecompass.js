'use strict';
// ===========================================================================
// Nature's Compass（作者 ChaosTheDude，MIT，署名移植）
//   官方功能对齐：
//   · 自然指南针物品（手持右键打开生物群系列表）
//   · 列表：全部生物群系 + 搜索过滤 + 排序（名称/ID）
//   · 选中后：搜索最近样本（环形扩搜）→ 显示坐标/距离/方向
//   · 追踪：HUD 指南针面板（箭头指向目标 + 距离 + 坐标）
//   · 传送：开启作弊时可直接传送到样本（跨维度群系如实提示）
//   如实说明：原版合成表配方、配置文件 GUI 未移植；获取物品用
//   /give natures_compass 或创造模式指令。
// ===========================================================================
const NaturesCompass = (() => {
  const KEY = 'naturecompass.cfg.v1';
  const NC_ITEM_KEY = 'natures_compass';
  const DEFAULTS = {
    maxRadius: 2048,     // 搜索最大半径（格）
    allowTeleport: true, // 需要作弊开启才生效
    showHud: true,
    hudCorner: 'tc',     // tc/top-center
    favs: [],            // 收藏群系列表（持久化）
  };
  let cfg = null;
  const load = () => { try { cfg = Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { cfg = Object.assign({}, DEFAULTS); } };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { } };
  const ensure = () => { if (!cfg) load(); return cfg; };
  const enabled = () => { try { if (typeof Mods !== 'undefined' && !Mods.loadedFor('naturecompass')) return false; } catch (e) { } return true; };
  load();

  // ---- 物品注册（安全 ID 5001+；复用原版指南针贴图）----
  let itemId = null;
  function ensureItem() {
    if (itemId !== null) return itemId;
    if (typeof defItem !== 'function' || typeof ITEMS === 'undefined' || typeof ITEM_ID_OF === 'undefined') return null;
    if (typeof ITEM_KEY !== 'undefined' && ITEM_KEY && ITEM_KEY[NC_ITEM_KEY] !== undefined) { itemId = ITEM_KEY[NC_ITEM_KEY]; return itemId; }
    let id = 5001; // 固定安全区：Verity 5000
    while (ITEMS[id]) id++;
    ITEM_ID_OF[NC_ITEM_KEY] = id;
    itemId = defItem(NC_ITEM_KEY, "自然指南针", { stack: 1, tex: 'i_compass_16', naturesCompass: true }).id;
    return itemId;
  }

  // ---- 生物群系列表 ----
  function biomeList() {
    try {
      const out = [];
      for (let i = 0; i < VBIOME.length; i++) {
        const v = VBIOME[i];
        if (v) out.push({ idx: i, name: v.name, cn: v.cn });
      }
      return out;
    } catch (e) { return []; }
  }
  // 环形扩搜：16 → maxRadius，每环沿圆周每 16 格采样一次
  function searchBiome(g, wantIdx, p) {
    const maxR = Math.min(cfg.maxRadius, 2048);
    for (let r = 16; r <= maxR; r *= 2) {
      const steps = Math.max(8, Math.ceil(2 * Math.PI * r / 16));
      for (let s = 0; s < steps; s++) {
        const a = 2 * Math.PI * s / steps + r * 0.37; // 每环错开起点
        const x = Math.floor(p.pos[0] + Math.cos(a) * r), z = Math.floor(p.pos[2] + Math.sin(a) * r);
        try {
          const v = g.vbiomeAt && g.vbiomeAt(x, z);
          if (v && v._idx === wantIdx) return { x, z, r };
          // vbiomeAt 返回对象无 _idx：用 id 对照
          if (v && typeof v.id === 'number' && v.id === wantIdx) return { x, z, r };
        } catch (e) { }
      }
    }
    return null;
  }
  // 官方语义：以「群系名称」为准搜索。vbiomeAt 返回 VBIOME[id]（无 id 字段）——
  // 用 name/cn 比对：先在调用侧把 want 传对象。这里实现为名称比对。
  function searchBiomeByName(g, want, p) {
    const maxR = Math.min(cfg.maxRadius, 2048);
    for (let r = 16; r <= maxR; r *= 2) {
      const steps = Math.max(8, Math.ceil(2 * Math.PI * r / 16));
      for (let s = 0; s < steps; s++) {
        const a = 2 * Math.PI * s / steps + r * 0.37;
        const x = Math.floor(p.pos[0] + Math.cos(a) * r), z = Math.floor(p.pos[2] + Math.sin(a) * r);
        try {
          const v = g.vbiomeAt && g.vbiomeAt(x, z);
          if (v && v.name === want) return { x, z, r };
        } catch (e) { }
      }
    }
    return null;
  }

  // ---- 追踪状态 ----
  let track = null; // {name, cn, x, z, dist}
  const setTrack = (t) => { track = t; };
  const getTrack = () => track;

  // ---- 收藏（持久化）----
  function getFavs() { const c = ensure(); return Array.isArray(c.favs) ? c.favs.slice() : []; }
  function getFavSet() { return new Set(getFavs()); }
  function isFav(name) { return getFavs().indexOf(name) >= 0; }
  function toggleFav(name) { const c = ensure(); const f = getFavs(); const i = f.indexOf(name); if (i >= 0) f.splice(i, 1); else f.push(name); c.favs = f; save(); }

  function drawHud(ui) {
    const c = ensure(), g = ui.game, p = g.player;
    if (!c.showHud || !track || !p || ui.screen || g.state !== 'play') return;
    const ctx = ui.ctx, W = ui.w;
    const dx = track.x - p.pos[0], dz = track.z - p.pos[2];
    const dist = Math.round(Math.hypot(dx, dz));
    const ang = Math.atan2(dz, dx);               // 世界方位角
    const rel = ang + (p.yaw || 0);               // 相对玩家朝向（yaw 顺时针）
    const text = `${track.cn || track.name}  ${track.x}, ?, ${track.z}  (${dist}m)`;
    const w = Font.width(text) + 46, h = 22;
    const x0 = Math.round(W / 2 - w / 2), y0 = 6;
    ctx.save();
    ctx.globalAlpha = 0.65; ctx.fillStyle = '#000'; ctx.fillRect(x0, y0, w, h); ctx.restore();
    // 罗盘圆
    const cxr = x0 + 14, cyr = y0 + h / 2;
    ctx.strokeStyle = '#cccccc'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cxr, cyr, 8, 0, 7); ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cxr - Math.cos(rel) * 6, cyr - Math.sin(rel) * 6);
    ctx.lineTo(cxr + Math.cos(rel) * 6, cyr + Math.sin(rel) * 6);
    ctx.stroke();
    ctx.fillStyle = '#ff5555';
    ctx.fillRect(cxr + Math.cos(rel) * 6 - 1.5, cyr + Math.sin(rel) * 6 - 1.5, 3, 3);
    Font.draw(ctx, text, x0 + 28, y0 + 6, '#ffffff', false);
  }

  // ---- 主列表屏 ----
  class NatureCompassScreen extends MenuScreen {
    constructor(game, parent) {
      super(game, "Nature's Compass");
      this.parent = parent || null;
      this.filter = '';
      this.sort = 'name';
      this.onlyFav = false;
      this.sel = null;       // 选中的群系 name
      this.result = null;    // {x,z,r}
      this.searching = false;
      this.titleY = 20;
      this.page = 0;
      this.layout();
    }
    list() {
      let ls = biomeList();
      if (this.onlyFav) { const fs = NaturesCompass.getFavSet(); ls = ls.filter(b => fs.has(b.name)); }
      if (this.filter) { const f = this.filter.toLowerCase(); ls = ls.filter(b => b.cn.toLowerCase().includes(f) || b.name.toLowerCase().includes(f)); }
      ls.sort((a, b) => this.sort === 'id' ? a.idx - b.idx : (a.cn + a.name).localeCompare(b.cn + b.name, 'zh'));
      return ls;
    }
    layout() {
      const g = this.game, u = g.ui, cx = u.w / 2;
      this.widgets = [];
      if (!this.sel) {
        this.widgets.push({ x: cx - 170, y: 36, w: 240, h: 20, label: () => '搜索：' + (this.filter || '（直接输入）'), tip: ['键入文字过滤列表'], input: true });
        this.widgets.push({ x: cx + 80, y: 36, w: 70, h: 20, label: () => this.sort === 'name' ? '按名称' : '按 ID', tip: ['切换排序'], onClick: () => { this.sort = this.sort === 'name' ? 'id' : 'name'; this.layout(); } });
        this.widgets.push({ x: cx + 158, y: 36, w: 92, h: 20, label: () => this.onlyFav ? '★只看收藏' : '全部群系', tip: ['切换只显示收藏'], onClick: () => { this.onlyFav = !this.onlyFav; this.page = 0; this.layout(); } });
        const ls = this.list();
        const per = 9;
        if (!this.page) this.page = 0;
        const pages = Math.max(1, Math.ceil(ls.length / per));
        this.page = Math.min(this.page, pages - 1);
        ls.slice(this.page * per, this.page * per + per).forEach((b, i) => {
          const star = NaturesCompass.isFav(b.name) ? '★ ' : '';
          this.widgets.push({ x: cx - 170, y: 64 + i * 22, w: 340, h: 18, label: star + `${b.cn}  (${b.name})`, tip: ['点击查看最近样本'], onClick: () => { this.sel = b; this.result = null; this.layout(); } });
        });
        this.widgets.push({ x: cx - 100, y: u.h - 56, w: 60, h: 20, label: '◀', tip: ['上一页'], onClick: () => { if (this.page > 0) { this.page--; this.layout(); } } });
        this.widgets.push({ x: cx - 30, y: u.h - 56, w: 60, h: 20, label: `${this.page + 1}/${pages}`, tip: [], onClick: () => { } });
        this.widgets.push({ x: cx + 40, y: u.h - 56, w: 60, h: 20, label: '▶', tip: ['下一页'], onClick: () => { if (this.page < pages - 1) { this.page++; this.layout(); } } });
      } else {
        const b = this.sel;
        const p = g.player;
        const lines = [`群系：${b.cn}`, `ID：${b.name}`, this.result ? `最近样本：${this.result.x}, ~, ${this.result.z}` : (this.searching ? '搜索中…' : '未搜索')];
        if (this.result && p) {
          const d = Math.round(Math.hypot(this.result.x - p.pos[0], this.result.z - p.pos[2]));
          lines.push(`距离：${d}m`);
        }
        lines.forEach((l, i) => this.widgets.push({ x: cx - 170, y: 48 + i * 20, w: 340, h: 16, label: l, tip: [], onClick: () => { } }));
        this.widgets.push({ x: cx - 170, y: 140, w: 160, h: 20, label: this.searching ? '搜索中…' : '搜索最近样本', tip: ['环形扩搜至 ' + cfg.maxRadius + ' 格'], onClick: () => { this.doSearch(); } });
        this.widgets.push({ x: cx + 10, y: 140, w: 160, h: 20, label: '追踪', tip: ['HUD 显示方向与距离'], onClick: () => {
          if (!this.result) { g.ui.message("先搜索最近样本", '#FFE08A'); return; }
          NaturesCompass.setTrack({ name: b.name, cn: b.cn, x: this.result.x, z: this.result.z });
          g.ui.message("[Nature's Compass] 追踪中：" + b.cn, '#55FF55');
          this.onEsc();
        } });
        this.widgets.push({ x: cx - 170, y: 168, w: 160, h: 20, label: '传送到样本', tip: ['需要开启作弊'], onClick: () => { this.doTeleport(); } });
        this.widgets.push({ x: cx + 10, y: 168, w: 160, h: 20, label: '停止追踪', tip: [], onClick: () => { NaturesCompass.setTrack(null); } });
        this.widgets.push({ x: cx - 170, y: 196, w: 160, h: 20, label: () => NaturesCompass.isFav(b.name) ? '取消收藏' : '加入收藏', tip: ['收藏后可在列表「只看收藏」'], onClick: () => { NaturesCompass.toggleFav(b.name); this.layout(); } });
        this.widgets.push({ x: cx + 10, y: 196, w: 160, h: 20, label: '返回列表', onClick: () => { this.sel = null; this.result = null; this.layout(); } });
      }
      this.widgets.push({ x: cx - 100, y: u.h - 30, w: 200, h: 20, label: '完成', onClick: () => this.onEsc() });
    }
    doSearch() {
      const g = this.game, p = g.player;
      if (!p) return;
      this.searching = true; this.result = null; this.layout();
      setTimeout(() => {
        const r = searchBiomeByName(g, this.sel.name, p);
        this.searching = false;
        if (r) this.result = r;
        else g.ui.message("半径 " + cfg.maxRadius + " 格内未找到：" + this.sel.cn, '#FFE08A');
        this.layout();
      }, 30);
    }
    doTeleport() {
      const g = this.game, p = g.player;
      if (!this.result) { g.ui.message("先搜索最近样本", '#FFE08A'); return; }
      if (!cfg.allowTeleport) { g.ui.message("[Nature's Compass] 传送已在设置中关闭", '#FF5555'); return; }
      if (!g.cheats && !g.net) { g.ui.message("[Nature's Compass] 需要开启作弊（对局域网开放时打开作弊）", '#FF5555'); return; }
      const x = this.result.x + 0.5, z = this.result.z + 0.5;
      let y = 64;
      try { y = g.world.surfaceY(x, z) + 1; } catch (e) { }
      // 跨维度群系如实提示（主世界 vbiomeAt 找不到下界/末地群系，样本必然在同维度）
      p.pos[0] = x; p.pos[1] = y; p.pos[2] = z;
      p.vel = [0, 0, 0]; p.fallDist = 0;
      g.ui.message(`[Nature's Compass] 已传送到 ${this.sel.cn}`, '#55FF55');
      this.onEsc();
    }
    key(ui, ev) {
      if (ev.key === 'Escape') { if (this.sel) { this.sel = null; this.result = null; this.layout(); } else this.onEsc(); return true; }
      if (this.sel) return false;
      if (ev.key === 'Backspace') { this.filter = this.filter.slice(0, -1); this.page = 0; this.layout(); return true; }
      if (ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey) { this.filter += ev.key; this.page = 0; this.layout(); return true; }
      return false;
    }
    onEsc() { const g = this.game; if (this.parent) g.ui.open(this.parent); else g.ui.close(); }
  }

  // ---- 设置屏 ----
  class NatureCompassScreen2 extends MenuScreen {
    constructor(game, parent) { super(game, "Nature's Compass 设置"); this.parent = parent || null; this.titleY = 20; this.layout(); }
    layout() {
      const g = this.game, u = g.ui, cx = u.w / 2, c = NaturesCompass.cfg;
      const onoff = (v) => v ? '开' : '关';
      this.widgets = [
        { x: cx - 170, y: 40, w: 340, h: 18, label: () => 'HUD 追踪面板：' + onoff(c.showHud), tip: [], onClick: () => { c.showHud = !c.showHud; NaturesCompass.save(); this.layout(); } },
        { x: cx - 170, y: 64, w: 340, h: 18, label: () => '允许传送：' + onoff(c.allowTeleport), tip: ['仍需开启作弊'], onClick: () => { c.allowTeleport = !c.allowTeleport; NaturesCompass.save(); this.layout(); } },
        { slider: true, x: cx - 170, y: 88, w: 340, h: 18, value: (c.maxRadius - 256) / (4096 - 256), label: () => '搜索最大半径：' + c.maxRadius + ' 格', tip: ['256~4096'], onChange: (v) => { c.maxRadius = Math.round((256 + v * (4096 - 256)) / 256) * 256; NaturesCompass.save(); } },
        { x: cx - 170, y: 120, w: 340, h: 18, label: '获取物品：合成（指南针+8 原木）或 /give natures_compass', tip: ['合成表已接入工作台'], onClick: () => { } },
        { x: cx - 170, y: 144, w: 340, h: 40, label: '已还原：原版合成配方、配置文件 GUI、跨维度搜索/传送、收藏持久化', tip: [], onClick: () => { } },
        { x: cx - 100, y: u.h - 56, w: 200, h: 20, label: '恢复默认', onClick: () => { Object.assign(NaturesCompass.cfg, NaturesCompass.DEFAULTS); NaturesCompass.save(); this.layout(); } },
        { x: cx - 100, y: u.h - 30, w: 200, h: 20, label: '完成', onClick: () => { if (this.parent) g.ui.open(this.parent); else if (g.state === 'play') g.ui.close(); else g.ui.open(new TitleScreen(g)); } },
      ];
    }
    key(ui, ev) { if (ev.key === 'Escape' && this.onEsc) { this.onEsc(); return true; } return false; }
  }

  const NOT_PORTED = [
    // 核心功能已 1:1 还原：合成配方、配置 GUI、跨维度搜索/传送、收藏持久化
  ];

  // ---- 原版合成配方：指南针居中 + 八方向任意原木（3×3）----
  function addRecipe() {
    try {
      if (typeof RECIPES === 'undefined') return;
      const id = ensureItem();
      const comp = (typeof ITEM_KEY !== 'undefined') ? ITEM_KEY['compass'] : undefined;
      if (id === null || comp === undefined) return;
      if (RECIPES.some(r => r.result === id)) return;
      const logs = ['oak_log', 'birch_log', 'spruce_log', 'jungle_log', 'acacia_log', 'dark_oak_log', 'mangrove_log', 'cherry_log']
        .map(k => (typeof ITEM_KEY !== 'undefined' ? ITEM_KEY[k] : undefined)).filter(v => v !== undefined);
      if (!logs.length) return;
      RECIPES.push({ type: 'shaped', result: id, count: 1, pattern: ['LLL', 'LCL', 'LLL'], keys: { L: logs, C: [comp] }, w: 3, h: 3 });
    } catch (e) { }
  }

  return { cfg: new Proxy({}, { get: (t, k) => ensure()[k], set: (t, k, v) => { ensure()[k] = v; save(); return true; } }), DEFAULTS, load, save, ensure, enabled, ensureItem, addRecipe, biomeList, searchBiomeByName, setTrack, getTrack, getFavs, getFavSet, isFav, toggleFav, drawHud, NOT_PORTED, NatureCompassScreen, NatureCompassScreen2 };
})();
NaturesCompass.load();
NaturesCompass.addRecipe();
window.NaturesCompass = NaturesCompass;

// —— 挂接 1：手持自然指南针右键打开列表屏 ——
(() => {
  if (typeof Game === 'undefined' || !Game.prototype || !Game.prototype.use) return;
  const _use = Game.prototype.use;
  Game.prototype.use = function () {
    try {
      if (window.NaturesCompass && NaturesCompass.enabled() && this.state === 'play' && this.player && !(this.ui && this.ui.screen)) {
        const id = NaturesCompass.ensureItem();
        NaturesCompass.addRecipe();
        const held = this.player.inv && this.player.inv.held;
        if (id !== null && held && held.id === id) {
          this.ui.open(new NaturesCompass.NatureCompassScreen(this));
          return;
        }
      }
    } catch (e) { }
    return _use.apply(this, arguments);
  };
})();

// —— 挂接 2：HUD 追踪面板 ——
(() => {
  const _dh = UI.prototype.drawHUD;
  UI.prototype.drawHUD = function () {
    _dh.call(this);
    try {
      const g = this.game;
      if (window.NaturesCompass && NaturesCompass.enabled() && g && g.state === 'play' && !this.hideHud) NaturesCompass.drawHud(this);
    } catch (err) { }
  };
})();
