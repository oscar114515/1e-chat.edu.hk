'use strict';
// ===========================================================================
// BetterF3 [更好的F3]（TreyRuffy / cominixo，MIT）—— 模块化调试屏 · 全中文界面
//   汉化范围：设置屏标题 / 分页 / 全部模块名 / 开关 / 颜色 / 栏位 / 恢复默认 / 完成，
//   以及 F3 调试行文字（版本、帧率、坐标、群系、光照、时间、种子、目标方块、性能、内存）。
//   保留原版技术标识不译：fps、XYZ、minecraft: 命名空间、MB / ms / Hz 等单位（与原版 F3 1:1）。
//   官方功能：调试 HUD 按模块拆分（版本 / FPS / 坐标 / 朝向 / 群系 / 光照 /
//   时间 / 种子 / 目标方块 / 世界统计 / 性能 / 帧图），每个模块可独立
//   开关、着色、分配左右栏、上下排序（官方 ModulesScreen 的 ▲/▼）。
//   另实现官方 debugScale（调试屏缩放）。设置屏分页管理全部模块。
// ===========================================================================
const BetterF3 = (() => {
  const KEY = 'betterf3.cfg.v1';
  const COLORS = ['#E0E0E0', '#FFFF55', '#55FF55', '#55FFFF', '#FF55FF', '#FFAA00'];
  const CN = ['白', '黄', '绿', '青', '紫', '橙'];
  const SCALES = [0.5, 0.75, 1, 1.25, 1.5, 2];   // 官方 debugScale 档位
  const SC_CN = ['50%', '75%', '100%', '125%', '150%', '200%'];
  // 模块定义：mk(g, p) 生成该行文本（内容与原版调试屏逐字一致）
  const MODULES = [
    { id: 'ver', name: '游戏版本', on: true, side: 'left', color: 0, mk(g, p) { return 'Minecraft JS 复刻版 (26.2 官方材质)'; } },
    { id: 'fps', name: '帧率 / 渲染', on: true, side: 'left', color: 0, mk(g, p) {
      return `${g.fps} fps  区段: ${g.renderer.stats ? g.renderer.stats.sections : 0}  三角形: ${g.renderer.stats ? g.renderer.stats.tris : 0}` + (typeof DynRes !== 'undefined' && g.settings.dynRes ? `  渲染比例: ${Math.round(DynRes.scale * 100)}%` : ''); } },
    { id: 'world', name: '世界统计', on: true, side: 'left', color: 0, mk(g, p) { return `区块: 已加载 ${g.world.chunks.size}  待生成 ${g.genQueueLen || 0}  实体: ${g.entities.length}  粒子: ${g.particles.list.length}`; } },
    { id: 'coords', name: '坐标', on: true, side: 'left', color: 0, mk(g, p) { return `XYZ: ${p.pos[0].toFixed(3)} / ${(p.pos[1] + (g.world.minY || 0)).toFixed(3)} / ${p.pos[2].toFixed(3)}`; } },
    { id: 'block', name: '方块 / 区块', on: true, side: 'left', color: 0, mk(g, p) {
      const x = Math.floor(p.pos[0]), y = Math.floor(p.pos[1]), z = Math.floor(p.pos[2]);
      return `方块: ${x} ${y + (g.world.minY || 0)} ${z}   区块: ${x >> 4} ${z >> 4}`; } },
    { id: 'facing', name: '朝向', on: true, side: 'left', color: 0, mk(g, p) {
      const dirs = ['南 (+Z)', '西 (-X)', '北 (-Z)', '东 (+X)'];
      const yaw = ((-p.yaw * 180 / Math.PI) % 360 + 540) % 360 - 180;
      return `朝向: ${dirs[Math.round(((yaw + 180) % 360) / 90) % 4]} (${yaw.toFixed(1)} / ${(p.pitch * 180 / Math.PI).toFixed(1)})`; } },
    { id: 'biome', name: '生物群系', on: true, side: 'left', color: 0, mk(g, p) {
      const x = Math.floor(p.pos[0]), y = Math.floor(p.pos[1]), z = Math.floor(p.pos[2]);
      const ch = g.world.getChunk(x >> 4, z >> 4);
      return `生物群系: ${ch ? BIOMES[ch.biome[((z & 15) << 4) | (x & 15)]] : '?'}`; } },
    { id: 'light', name: '光照', on: true, side: 'left', color: 0, mk(g, p) {
      const x = Math.floor(p.pos[0]), y = Math.floor(p.pos[1]), z = Math.floor(p.pos[2]);
      const l = g.world.getLight(x, y, z);
      return `光照: 天空 ${l >> 4}  方块 ${l & 15}`; } },
    { id: 'time', name: '时间', on: true, side: 'left', color: 0, mk(g, p) {
      const t = g.dayTime();
      return `时间: 第 ${Math.floor(g.worldTime / 24000) + 1} 天  ${String(Math.floor((t / 1000 + 6) % 24)).padStart(2, '0')}:${String(Math.floor((t % 1000) * 0.06)).padStart(2, '0')}`; } },
    { id: 'seed', name: '种子 / 维度', on: true, side: 'left', color: 0, mk(g, p) { return `种子: ${g.world.seed}   维度: ${DIM_CN[g.dim] || g.dim}`; } },
    { id: 'target', name: '目标方块', on: true, side: 'left', color: 0, mk(g, p) {
      if (!g.target) return null;
      const b = BLOCKS[g.world.getBlock(...g.target.pos)];
      return `目标方块: minecraft:${b ? b.key : '?'} (${g.target.pos[0]}, ${g.target.pos[1] + (g.world.minY || 0)}, ${g.target.pos[2]})`; } },
    { id: 'perf', name: '性能 / 内存', on: true, side: 'right', color: 0, mk: null }, // 右栏 PerfMon
    { id: 'graph', name: '帧率图', on: true, side: 'right', color: 0, mk: null },
  ];
  let cfg = null;
  const mkDef = () => ({ mods: MODULES.map((m) => ({ id: m.id, on: m.on, side: m.side, color: m.color })), scale: 1 });
  const load = () => {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { }
    cfg = mkDef();
    if (saved && Array.isArray(saved.mods)) {
      // 官方行為：保存嘅模組順序即渲染順序；缺新模組插末尾、多餘丟棄
      const byId = {};
      saved.mods.forEach((x) => { if (x && x.id) byId[x.id] = x; });
      const ordered = [];
      saved.mods.forEach((x) => { if (x && MODULES.some((m) => m.id === x.id)) ordered.push(x.id); });
      MODULES.forEach((m) => { if (ordered.indexOf(m.id) < 0) ordered.push(m.id); });
      cfg.mods = ordered.map((id) => {
        const m = MODULES.find((x) => x.id === id), s = byId[id] || {};
        return { id, on: s.on != null ? !!s.on : m.on, side: s.side === 'right' ? 'right' : 'left', color: Math.max(0, Math.min(COLORS.length - 1, (s.color | 0) || 0)) };
      });
      const si = SCALES.indexOf(saved.scale);
      if (si >= 0) cfg.scale = SCALES[si];
    }
  };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { } };
  const reset = () => { try { localStorage.removeItem(KEY); } catch (e) { } load(); };
  const ensure = () => { if (!cfg) load(); return cfg; };
  const enabled = () => { try { if (typeof Mods !== 'undefined' && !Mods.loadedFor('betterf3')) return false; } catch (e) { } return true; };
  load();
  const st = (id) => ensure().mods.find((m) => m.id === id);
  const def = (id) => MODULES.find((m) => m.id === id);
  // 官方模組排序：在 cfg.mods（渲染順序數組）內上下交換
  const move = (id, dir) => {
    const mods = ensure().mods, i = mods.findIndex((m) => m.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= mods.length) return false;
    const t = mods[i]; mods[i] = mods[j]; mods[j] = t;
    save(); return true;
  };

  // 渲染（接管原 drawDebug 的绘制；BetterF3 关闭时走原版）
  function draw(ui) {
    const g = ui.game, p = g.player, c = ui.ctx;
    const k = ensure().scale || 1;             // 官方 debugScale
    c.save(); c.scale(k, k);
    const W = ui.w / k, H = ui.h / k;
    const put = (s, col, side, yy) => {
      const w = Font.width(s), x0 = side === 'right' ? W - w - 2 : 2;
      c.fillStyle = 'rgba(80,80,80,0.55)'; c.fillRect(x0 - 1, yy - 1, w + 2, 10);
      Font.draw(c, s, x0, yy, col, false);
    };
    // 左栏：按官方模組排序（cfg.mods 順序）
    let yy = 2;
    for (const sm of ensure().mods) {
      const m = def(sm.id);
      if (!m || !m.mk || !sm.on || sm.side !== 'left') continue;
      const line = m.mk(g, p);
      if (line) put(line, COLORS[sm.color], 'left', yy);
      yy += 10;
    }
    // AppleSkin 的 F3 行（BetterF3 接管后仍保留）
    try {
      if (window.AppleSkin && AppleSkin.cfg && AppleSkin.cfg.showInF3 && p) {
        const dl = AppleSkin.debugLines(p);
        if (dl) for (const s of dl) { put(s, '#E0E0E0', 'left', yy); yy += 10; }
      }
    } catch (e) { }
    // 右栏：按官方模組排序逐個渲染（perf = PerfMon 行、graph = 帧图）
    let y2 = W < 560 ? yy + 6 : 2;
    for (const sm of ensure().mods) {
      if (!sm.on || sm.side !== 'right') continue;
      if (sm.id === 'perf') {
        PerfMon.gpuOn = true;
        for (const l of PerfMon.lines(g)) {
          const s = typeof l === 'string' ? l : l.text;
          if (s) put(s, COLORS[sm.color], 'right', y2);
          y2 += 10;
        }
      } else if (sm.id === 'graph') {
        PerfMon.drawGraph(c, 2, H - 2, Math.min(240, Math.floor(W / 2) - 4), 60, g);
      }
    }
    c.restore();
  }
  return { cfg, MODULES, COLORS, CN, SCALES, SC_CN, load, save, reset, ensure, enabled, draw, st, def, move };
})();
BetterF3.load();

// —— 设置屏（分页：每页 6 模块 × 5 控件：开关 / 颜色 / 栏位 / ▲上移 / ▼下移） ——
class BetterF3Screen extends MenuScreen {
  constructor(game, parent) {
    super(game, 'BetterF3 [更好的F3] 设置');
    this.parent = parent || null;
    this.titleY = 20;
    this.page = 0;
    this.layout();
  }
  layout() {
    const g = this.game, u = g.ui, cx = u.w / 2;
    const per = 6, pages = Math.max(1, Math.ceil(BetterF3.MODULES.length / per));
    this.page = Math.max(0, Math.min(this.page, pages - 1));
    this.widgets = [];
    const mods = BetterF3.ensure().mods;   // 官方排序數組（跨頁全局索引）
    mods.slice(this.page * per, this.page * per + per).forEach((sm, i) => {
      const m = BetterF3.def(sm.id);
      const gi = this.page * per + i;      // 全局位置，供 ▲▼ 判斷邊界
      const y = 38 + i * 24;
      this.widgets.push({ x: cx - 190, y, w: 112, h: 18, label: () => (sm.on ? '开' : '关') + ' · ' + m.name, tip: [m.name + ' 调试行'], onClick: () => { sm.on = !sm.on; BetterF3.save(); this.layout(); } });
      this.widgets.push({ x: cx - 74, y, w: 70, h: 18, label: () => '色:' + BetterF3.CN[sm.color], tip: ['调试行颜色'], onClick: () => { sm.color = (sm.color + 1) % BetterF3.COLORS.length; BetterF3.save(); this.layout(); } });
      this.widgets.push({ x: cx + 0, y, w: 56, h: 18, label: () => sm.side === 'left' ? '左栏' : '右栏', tip: ['分配到左栏 / 右栏'], onClick: () => { sm.side = sm.side === 'left' ? 'right' : 'left'; BetterF3.save(); this.layout(); } });
      // 官方模組排序：▲ 上移 / ▼ 下移（即時改 F3 順序，可跨頁移動）
      this.widgets.push({ x: cx + 60, y, w: 22, h: 18, label: '▲', enabled: gi > 0, tip: ['上移（官方模組排序）'], onClick: () => { BetterF3.move(sm.id, -1); this.layout(); } });
      this.widgets.push({ x: cx + 86, y, w: 22, h: 18, label: '▼', enabled: gi < mods.length - 1, tip: ['下移（官方模組排序）'], onClick: () => { BetterF3.move(sm.id, +1); this.layout(); } });
    });
    this.widgets.push(
      { x: cx - 190, y: 38 + per * 24, w: 44, h: 18, label: '◀', enabled: this.page > 0, tip: ['上一页'], onClick: () => { this.page--; this.layout(); } },
      { x: cx - 142, y: 38 + per * 24, w: 88, h: 18, label: () => (this.page + 1) + ' / ' + pages, onClick: () => { } },
      { x: cx - 50, y: 38 + per * 24, w: 44, h: 18, label: '▶', enabled: this.page < pages - 1, tip: ['下一页'], onClick: () => { this.page++; this.layout(); } },
      // 官方 debugScale：調試屏縮放檔位循環
      { x: cx + 14, y: 38 + per * 24, w: 96, h: 18, label: () => '缩放:' + BetterF3.SC_CN[BetterF3.SCALES.indexOf(BetterF3.ensure().scale)], tip: ['官方调试屏缩放 Debug Scale'], onClick: () => {
        const c2 = BetterF3.ensure(), i = BetterF3.SCALES.indexOf(c2.scale);
        c2.scale = BetterF3.SCALES[(i + 1) % BetterF3.SCALES.length]; BetterF3.save(); this.layout(); } },
      { x: cx - 190, y: 38 + per * 24 + 24, w: 92, h: 18, label: '恢复默认', tip: ['重置为 BetterF3 默认（含顺序与缩放）'], onClick: () => { localStorage.removeItem('betterf3.cfg.v1'); BetterF3.load(); this.layout(); } },
      { x: cx - 92, y: 38 + per * 24 + 24, w: 100, h: 18, label: '還原全部介面', tip: ['清除所有 HUD 元件位置設定，修復元件飛出畫面／縮到左上角（快捷鍵 F9）'], onClick: () => {
        const m = window.OpusUIReset ? window.OpusUIReset(g, ['reset']) : '介面重置未載入';
        g.ui.message(m, '#7CD4FF'); this.layout();
      } },
      { x: cx + 14, y: 38 + per * 24 + 24, w: 92, h: 18, label: '完成', onClick: () => {
        if (this.parent) g.ui.open(this.parent);
        else if (g.state === 'play') g.ui.close();
        else g.ui.open(new TitleScreen(g));
      } },
    );
  }
  key(ui, ev) { if (ev.key === 'Escape' && this.onEsc) { this.onEsc(); return true; } return false; }
}

// —— 挂接：BetterF3 开启时接管调试屏渲染 ——
(() => {
  const _dd = UI.prototype.drawDebug;
  UI.prototype.drawDebug = function () {
    if (window.BetterF3 && BetterF3.enabled() && BetterF3.cfg) { try { BetterF3.draw(this); return; } catch (err) { } }
    _dd.call(this);
  };
})();

// 显式挂到 window：const/class 顶层绑定不挂在 window 上，会导致上面 hook 的 window.BetterF3 守卫恒为 false。
window.BetterF3 = BetterF3;
window.BetterF3Screen = BetterF3Screen;

// —— 介面元件位置保險 ——
// 問題：拖曳過嘅 HUD 元件座標會寫入 localStorage，視窗尺寸一變就飛出畫面（頂部／左上角），
//       之後連設定屏都搵唔到掣還原。呢度提供：載入自動夾返入 0..1、/ui reset、F9、設定屏掣。
(() => {
  const UI_CFG_KEYS = [
    'betterf3.cfg.v1', 'invhud.cfg.v2', 'invhud.cfg.v1', 'jade.cfg.v3', 'neat.cfg.v2',
    'xaero.cfg.v2', 'tweakeroo.cfg.v3', 'dynlights.cfg.v1', 'jei.cfg.v1', 'rei.cfg.v1',
    'naturecompass.cfg.v1', 'opusmc.appleskin', 'appleskin.cfg.v1', 'zoomify.cfg.v1',
  ];
  function clampPos(obj) {
    let n = 0;
    const walk = (o) => {
      if (!o || typeof o !== 'object') return;
      for (const k of Object.keys(o)) {
        const v = o[k];
        if (/pos$/i.test(k) && Array.isArray(v) && v.length === 2 && Number.isFinite(+v[0]) && Number.isFinite(+v[1])) {
          const a = Math.max(0, Math.min(1, +v[0])), b = Math.max(0, Math.min(1, +v[1]));
          if (a !== +v[0] || b !== +v[1]) { o[k] = [a, b]; n++; }
        } else if (v && typeof v === 'object') walk(v);
      }
    };
    walk(obj);
    return n;
  }
  function clampAll() {
    let fixed = 0;
    for (const k of UI_CFG_KEYS) {
      try {
        const raw = localStorage.getItem(k); if (!raw) continue;
        const o = JSON.parse(raw); if (!o || typeof o !== 'object') continue;
        const before = JSON.stringify(o);
        clampPos(o);
        if (JSON.stringify(o) !== before) { localStorage.setItem(k, JSON.stringify(o)); fixed++; }
      } catch (e) { }
    }
    return fixed;
  }
  function resetUI(g, args) {
    const hard = !(args && String(args[0] || '').toLowerCase() === 'clamp');
    let removed = 0;
    if (hard) {
      for (const k of UI_CFG_KEYS) {
        try { if (localStorage.getItem(k) !== null) { localStorage.removeItem(k); removed++; } } catch (e) { }
      }
    }
    const fixed = clampAll();
    for (const name of ['BetterF3', 'InvHud', 'Jade', 'Neat', 'Xaero', 'DynLights', 'JEI', 'REI', 'NaturesCompass', 'Tweakeroo']) {
      try {
        const m = window[name];
        if (m && typeof m.reset === 'function') m.reset();
        else if (m && typeof m.load === 'function') m.load();
      } catch (e) { }
    }
    return hard
      ? '已還原全部介面元件位置（清除 ' + removed + ' 組設定；原廠版面即刻生效）'
      : '已修正 ' + fixed + ' 組越界座標';
  }
  window.OpusUIReset = resetUI;
  window.OpusUIClamp = clampPos;
  try { clampAll(); } catch (e) { }
  // 設定屏完全揀唔到時嘅最後一道還原：F9
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'F9') return;
    const g = window.game;
    try {
      const msg = resetUI(g || null, ['reset']);
      if (g && g.ui && g.ui.message) g.ui.message(msg, '#7CD4FF');
    } catch (err) { }
  });
})();
