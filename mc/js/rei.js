'use strict';
// ===========================================================================
// REI（Roughly Enough Items，作者 shedaniel，MIT，署名移植）
//   官方功能对齐：
//   · 物品列表面板：默认左侧（设置可换右边），搜索框在面板底部
//   · 可合成过滤（craftable filter：背包材料足够一个配方即显示）
//   · 配方查看：合成（有序/无序）/烧炼/烟熏/高炉/营火/切石/锻造 + 用途
//   · 作弊模式拿取、收藏夹（favorites）
//   · 配置屏：布局（左/右）、可合成过滤、配方入口、作弊模式
//   如实说明：REI 与 JEI/EMI 互斥（原版如此），两个都开会叠面板；
//   标签搜索、快速crafting、插件 API 未移植（见配置屏）。
// ===========================================================================
const REI = (() => {
  const KEY = 'rei.cfg.v1', FAV = 'rei.favorites.v1';
  const DEFAULTS = { overlay: true, side: 'left', craftable: false, cheatMode: false };
  let cfg = null;
  const load = () => { try { cfg = Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { cfg = Object.assign({}, DEFAULTS); } };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { } };
  const ensure = () => { if (cfg === null) load(); return cfg; };
  const enabled = () => { try { if (typeof Mods !== 'undefined' && !Mods.loadedFor('rei')) return false; } catch (e) { } return true; };
  load();

  // ---- 物品索引 ----
  let index = null;
  function items() {
    if (index) return index;
    index = [];
    try { for (const d of ITEMS) if (d && d.key && !d.noJei) index.push({ id: d.id, key: d.key, cn: d.cn || d.key }); }
    catch (e) { }
    return index;
  }
  const itemDef = (id) => ITEMS[id];

  // ---- 配方查询（独立实现，与 JEI 不共用）----
  function recipesFor(id) {
    const out = [];
    try {
      for (const r of (typeof RECIPES !== 'undefined' ? RECIPES : [])) if (r.result === id) out.push({ kind: r.type === 'shaped' ? '合成' : '合成（无序）', type: r.type, r });
      for (const kind of ['smelting', 'blasting', 'smoking', 'campfire_cooking']) {
        const C = (typeof COOKING !== 'undefined' && COOKING[kind]) || {};
        for (const iid in C) if (C[iid].result === id) out.push({ kind: ({ smelting: '烧炼', blasting: '高炉', smoking: '烟熏', campfire_cooking: '营火' })[kind], type: 'cooking', r: { method: kind, input: +iid, ...C[iid] } });
      }
      const SC = typeof STONECUTTING !== 'undefined' ? STONECUTTING : {};
      for (const iid in SC) for (const s of SC[iid]) if (s.result === id) out.push({ kind: '切石', type: 'stonecutting', r: { input: +iid, ...s } });
      for (const s of (typeof SMITHING !== 'undefined' ? SMITHING : [])) if (s.result === id || (s.trim && s.pattern === id)) out.push({ kind: '锻造', type: 'smithing', r: s });
    } catch (e) { }
    return out;
  }
  function usesOf(id) {
    const out = [];
    try {
      for (const r of (typeof RECIPES !== 'undefined' ? RECIPES : [])) {
        let hit = false;
        if (r.type === 'shaped') { for (const c in r.keys) if (r.keys[c].includes(id)) hit = true; }
        else { for (const ing of r.ing) if (ing.includes(id)) hit = true; }
        if (hit) out.push({ kind: r.type === 'shaped' ? '合成' : '合成（无序）', type: r.type, r });
      }
      for (const kind of ['smelting', 'blasting', 'smoking', 'campfire_cooking']) {
        const C = (typeof COOKING !== 'undefined' && COOKING[kind]) || {};
        if (C[id]) out.push({ kind: ({ smelting: '烧炼', blasting: '高炉', smoking: '烟熏', campfire_cooking: '营火' })[kind], type: 'cooking', r: { method: kind, input: id, ...C[id] } });
      }
      const SC = typeof STONECUTTING !== 'undefined' ? STONECUTTING : {};
      if (SC[id]) for (const s of SC[id]) out.push({ kind: '切石', type: 'stonecutting', r: { input: id, ...s } });
      for (const s of (typeof SMITHING !== 'undefined' ? SMITHING : [])) if (s.base.includes(id) || s.addition.includes(id)) out.push({ kind: '锻造', type: 'smithing', r: s });
    } catch (e) { }
    return out;
  }
  // 可合成过滤：任一配方的全部材料都在玩家背包里
  function canCraft(id, g) {
    try {
      const inv = g.player && g.player.inv;
      if (!inv) return false;
      const have = new Set();
      for (const st of inv.slots || []) if (st && st.count > 0) have.add(st.id);
      for (const r of (typeof RECIPES !== 'undefined' ? RECIPES : [])) {
        if (r.result !== id) continue;
        let need = [];
        if (r.type === 'shaped') { for (const c in r.keys) need = need.concat(r.keys[c]); }
        else { for (const ing of r.ing) need = need.concat(ing); }
        if (need.length && need.every(i => have.has(i))) return true;
      }
      for (const kind of ['smelting', 'blasting', 'smoking', 'campfire_cooking']) {
        const C = (typeof COOKING !== 'undefined' && COOKING[kind]) || {};
        if (C[id] && have.has(+Object.keys(C).find(k => C[k].result === id) || -1)) return true;
      }
    } catch (e) { }
    return false;
  }

  // ---- 收藏夹 ----
  let fav = null;
  const favLoad = () => { try { fav = JSON.parse(localStorage.getItem(FAV) || '[]'); } catch (e) { fav = []; } if (!fav) fav = []; };
  const favSave = () => { try { localStorage.setItem(FAV, JSON.stringify(fav)); } catch (e) { } };
  const favToggle = (id) => { favLoad(); const i = fav.indexOf(id); if (i >= 0) fav.splice(i, 1); else { fav.push(id); if (fav.length > 63) fav.shift(); } favSave(); };
  const favList = () => { favLoad(); return fav; };
  favLoad();

  // ---- 面板（左/右侧）----
  const COLS = 9, CELL = 18;
  const PW = COLS * CELL + 8;
  let st = { q: '', page: 0, editing: false };
  function rect(ui) {
    const H = Math.min(ui.h - 8, 9 * CELL + 90);
    const x = cfg.side === 'left' ? 4 : ui.w - PW - 4;
    return { x, y: 4, w: PW, h: H };
  }
  function filtered(g) {
    const q = (st.q || '').trim().toLowerCase();
    let ls = items();
    if (cfg.craftable && g) ls = ls.filter(it => canCraft(it.id, g));
    if (q) ls = ls.filter(it => it.cn.toLowerCase().includes(q) || it.key.toLowerCase().includes(q));
    return ls;
  }
  function drawPanel(ui) {
    const ctx = ui.ctx, g = ui.game, r = rect(ui);
    ctx.save();
    ctx.fillStyle = 'rgba(22,22,26,0.9)'; ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.strokeStyle = '#40404a'; ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
    // 标题栏 + 过滤标记
    Font.draw(ctx, 'REI' + (cfg.craftable ? ' · 可合成' : ''), r.x + 6, r.y + 6, cfg.craftable ? '#7fe07f' : '#aaaaaa', false);
    // 物品格
    const rows = Math.floor((r.h - 30 - 26 - 20) / CELL);
    const ls = filtered(g);
    const cap = COLS * rows;
    const pages = Math.max(1, Math.ceil(ls.length / cap));
    st.page = Math.min(st.page, pages - 1);
    for (let i = 0; i < cap; i++) {
      const it = ls[st.page * cap + i];
      if (!it) break;
      const cx = r.x + 4 + (i % COLS) * CELL, cy = r.y + 16 + Math.floor(i / COLS) * CELL;
      if (favList().includes(it.id)) { ctx.fillStyle = 'rgba(120,200,255,0.25)'; ctx.fillRect(cx, cy, CELL, CELL); }
      ui.drawItem({ id: it.id, count: 1 }, cx, cy);
    }
    st._rows = rows;
    // 搜索框（底部，REI 风格）
    const sy = r.y + r.h - 22;
    ctx.fillStyle = st.editing ? '#2c2c38' : '#1a1a22';
    ctx.fillRect(r.x + 4, sy, r.w - 8, 16);
    Font.draw(ctx, (st.q || '') + (st.editing && (Math.floor(performance.now() / 400) % 2) ? '|' : ''), r.x + 8, sy + 4, st.q ? '#ffffff' : '#777777', false);
    // 收藏栏（顶部一行，搜索之下）
    const fy = r.y + r.h - 48;
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(r.x + 4, fy, r.w - 8, 22);
    favList().slice(0, COLS).forEach((id, i) => ui.drawItem({ id, count: 1 }, r.x + 4 + i * CELL, fy + 2));
    // 页码
    Font.draw(ctx, `${st.page + 1}/${pages}`, r.x + 4, sy - 14, '#888888', false);
    ctx.restore();
    st._rect = r;
  }
  function panelClick(ui, mx, my, button) {
    const r = st._rect; if (!r) return false;
    if (mx < r.x || mx > r.x + r.w || my < r.y || my > r.y + r.h) { st.editing = false; return false; }
    const rows = st._rows || 6, cap = COLS * rows;
    const gy = my - (r.y + 16);
    // 物品格
    if (gy >= 0 && gy < rows * CELL) {
      const col = Math.floor((mx - r.x - 4) / CELL), row = Math.floor(gy / CELL);
      if (col >= 0 && col < COLS) {
        const it = filtered(ui.game)[st.page * cap + row * COLS + col];
        if (it) {
          if (button === 2) { favToggle(it.id); return true; }
          openRecipe(ui.game, ui.screen, it.id, 'recipes');
          return true;
        }
      }
      return true;
    }
    // 收藏栏
    const fy = r.y + r.h - 48;
    if (my >= fy && my < fy + 24) {
      const id = favList()[Math.floor((mx - r.x - 4) / CELL)];
      if (id !== undefined) {
        if (button === 2) favToggle(id);
        else openRecipe(ui.game, ui.screen, id, 'recipes');
      }
      return true;
    }
    // 搜索框
    const sy = r.y + r.h - 22;
    if (my >= sy - 2) { st.editing = true; return true; }
    // 页码区翻页
    if (my >= sy - 16 && my < sy - 2) {
      const pages = Math.max(1, Math.ceil(filtered(ui.game).length / cap));
      if (mx < r.x + r.w / 2) st.page = Math.max(0, st.page - 1); else st.page = Math.min(pages - 1, st.page + 1);
    }
    return true;
  }
  function panelKey(ui, ev) {
    if (!st.editing) return false;
    if (ev.key === 'Escape') { st.editing = false; return true; }
    if (ev.key === 'Backspace') { st.q = st.q.slice(0, -1); st.page = 0; return true; }
    if (ev.key === 'Enter') { st.editing = false; return true; }
    if (ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey) { st.q += ev.key; st.page = 0; return true; }
    return false;
  }
  function hover(ui, mx, my) {
    const r = st._rect; if (!r) return;
    const rows = st._rows || 6, cap = COLS * rows;
    const gy = my - (r.y + 16);
    let it = null;
    if (gy >= 0 && gy < rows * CELL) {
      const col = Math.floor((mx - r.x - 4) / CELL), row = Math.floor(gy / CELL);
      if (col >= 0 && col < COLS) it = filtered(ui.game)[st.page * cap + row * COLS + col];
    } else if (my >= r.y + r.h - 48 && my < r.y + r.h - 26) {
      const id = favList()[Math.floor((mx - r.x - 4) / CELL)];
      if (id !== undefined) it = { id };
    }
    if (it) {
      const def = itemDef(it.id);
      if (def) ui.tooltip([{ text: def.cn || def.key, color: '#ffffff' }, { text: def.key, color: '#888888' }], mx + 10, my + 10);
    }
  }

  // ---- 配方屏 ----
  class REIRecipeScreen extends MenuScreen {
    constructor(game, item, mode, parent) {
      super(game, mode === 'uses' ? 'REI · 用途' : 'REI · 配方');
      this.item = item; this.mode = mode; this.parent = parent || null;
      this.list = mode === 'uses' ? usesOf(item) : recipesFor(item);
      this.i = 0; this.titleY = 16;
      this.layout();
    }
    layout() {
      const u = this.game.ui, cx = u.w / 2, d = this.def = this.list[this.i] || null;
      const def = itemDef(this.item);
      this.widgets = [];
      this.widgets.push({ x: cx - 170, y: 34, w: 340, h: 18, label: (def ? def.cn : '?') + `  (${this.list.length} 个${this.mode === 'uses' ? '用途' : '配方'}，第 ${this.i + 1} 个)`, tip: [], onClick: () => { } });
      if (this.list.length > 1) {
        this.widgets.push({ x: cx - 200, y: 34, w: 24, h: 18, label: '◀', tip: ['上一个'], onClick: () => { this.i = (this.i + this.list.length - 1) % this.list.length; this.layout(); } });
        this.widgets.push({ x: cx + 176, y: 34, w: 24, h: 18, label: '▶', tip: ['下一个'], onClick: () => { this.i = (this.i + 1) % this.list.length; this.layout(); } });
      }
      this.widgets.push({ x: cx + 210, y: 34, w: 90, h: 18, label: this.mode === 'uses' ? '查配方 R' : '查用途 U', tip: [], onClick: () => { this.mode = this.mode === 'uses' ? 'recipes' : 'uses'; this.list = this.mode === 'uses' ? usesOf(this.item) : recipesFor(this.item); this.i = 0; this.layout(); } });
      if (!d) this.widgets.push({ x: cx - 100, y: 120, w: 200, h: 20, label: '没有找到' + (this.mode === 'uses' ? '用途' : '配方'), tip: [], onClick: () => { } });
      if (d) {
        const gx = cx - 81, gy = 70;
        const drawIng = (id, x, y) => {
          if (id === null || id === undefined) return;
          this.widgets.push({ x, y, w: 18, h: 18, item: id, count: 1, tip: [], onClick: () => this.game.ui.open(new REIRecipeScreen(this.game, id, 'recipes', this)) });
        };
        if (d.type === 'shaped') {
          const { pattern, keys, w, h } = d.r;
          for (let row = 0; row < h; row++) for (let col = 0; col < pattern[row].length; col++) {
            const ch = pattern[row][col];
            if (ch === ' ') continue;
            const ids = keys[ch] || [];
            drawIng(ids[0], gx + col * 18 + (3 - w) * 9, gy + row * 18 + (3 - h) * 9);
          }
        } else if (d.type === 'shapeless') {
          d.r.ing.forEach((ids, i) => drawIng(ids[0], gx + (i % 3) * 18, gy + Math.floor(i / 3) * 18));
        } else if (d.type === 'cooking') {
          drawIng(d.r.input, gx + 18, gy + 18);
        } else if (d.type === 'stonecutting') {
          drawIng(d.r.input, gx + 18, gy + 18);
        } else if (d.type === 'smithing') {
          drawIng(d.r.template[0], gx, gy + 18);
          drawIng(d.r.base[0], gx + 18, gy + 18);
          drawIng(d.r.addition[0], gx + 36, gy + 18);
          if (d.r.result != null) drawIng(d.r.result, gx + 72, gy + 18);
        }
        if (d.type !== 'smithing' || d.r.result != null) {
          this.widgets.push({ x: gx + 88, y: gy + 18, w: 18, h: 18, label: '→', tip: [], onClick: () => { } });
          this.widgets.push({ x: gx + 108, y: gy + 18, w: 18, h: 18, item: this.item, count: d.type === 'shaped' || d.type === 'shapeless' ? d.r.count : (d.r.count || 1), tip: ['点击拿取（作弊模式）'], onClick: () => this.give() });
        }
        this.widgets.push({ x: cx - 170, y: 130, w: 340, h: 16, label: d.kind + (d.type === 'cooking' ? ` · ${d.r.xp} 经验` : ''), tip: [], onClick: () => { } });
        const cs = this.findCraftingScreen();
        if (d.type === 'shaped' || d.type === 'shapeless') {
          if (cs) {
            this.widgets.push({ x: cx - 170, y: 168, w: 160, h: 18, label: '▶ 搬运到工作台', tip: ['把材料自动摆入合成格'], onClick: () => this.transfer(false) });
            this.widgets.push({ x: cx + 10, y: 168, w: 160, h: 18, label: '▶▶ ×64 批量', tip: ['按背包材料上限批量摆放'], onClick: () => this.transfer(true) });
          } else {
            this.widgets.push({ x: cx - 170, y: 168, w: 340, h: 16, label: '（在合成台界面打开才可一键搬运）', tip: [], onClick: () => { } });
          }
        } else if (d.type !== 'shaped' && d.type !== 'shapeless') {
          this.widgets.push({ x: cx - 170, y: 168, w: 340, h: 16, label: '（烧炼/切石/锻造需在对应机器界面搬运）', tip: [], onClick: () => { } });
        }
      }
      this.widgets.push({ x: cx - 100, y: u.h - 46, w: 200, h: 20, label: '返回（Esc）', onClick: () => this.onEsc() });
    }
    give() {
      const g = this.game;
      if (!g.cheats && g.mode !== 'creative') { g.ui.message('[REI] 拿取需要开启作弊或创造模式', '#FF5555'); return; }
      if (!REI.cfg.cheatMode) { g.ui.message('[REI] 先在 REI 配置开启作弊模式', '#FFE08A'); return; }
      const def = itemDef(this.item);
      if (def && g.player) { g.player.give({ id: this.item, count: def.stack || 64 }); g.ui.message('[REI] 已给 ' + (def.cn || def.key), '#55FF55'); }
    }
    findCraftingScreen() {
      let scr = this.parent;
      while (scr) { if (typeof scr.fillRecipe === 'function') return scr; scr = scr.parent; }
      return null;
    }
    transfer(max) {
      if (!this.def) return;
      const cs = this.findCraftingScreen();
      if (!cs) { this.game.ui.message('[REI] 需在合成台界面才能搬运配方', '#FFE08A'); return; }
      if (this.def.type !== 'shaped' && this.def.type !== 'shapeless') { this.game.ui.message('[REI] 该配方需在对应机器界面搬运', '#FFE08A'); return; }
      cs.fillRecipe({ r: this.def.r }, max);
      this.game.ui.message('[REI] 已搬运配方到工作台', '#55FF55');
      this.onEsc();
    }
    key(ui, ev) {
      if (ev.key === 'Escape') { this.onEsc(); return true; }
      if (ev.key === 'r' || ev.key === 'R') { this.mode = 'recipes'; this.list = recipesFor(this.item); this.i = 0; this.layout(); return true; }
      if (ev.key === 'u' || ev.key === 'U') { this.mode = 'uses'; this.list = usesOf(this.item); this.i = 0; this.layout(); return true; }
      return false;
    }
    onEsc() { const g = this.game; if (this.parent) g.ui.open(this.parent); else g.ui.close(); }
  }
  function openRecipe(game, returnScreen, id, mode) { game.ui.open(new REIRecipeScreen(game, id, mode, returnScreen)); }

  // —— 挂接：ContainerScreen ——
  (() => {
    if (typeof ContainerScreen === 'undefined' || window.__reiInstalled) return;
    window.__reiInstalled = true;
    const _draw = ContainerScreen.prototype.draw;
    ContainerScreen.prototype.draw = function (ui) {
      _draw.call(this, ui);
      try { if (window.REI && REI.enabled() && REI.cfg.overlay) drawPanel(ui); } catch (e) { }
    };
    const _md = ContainerScreen.prototype.mouseDown;
    ContainerScreen.prototype.mouseDown = function (ui, mx, my, button, shift) {
      try {
        if (window.REI && REI.enabled() && REI.cfg.overlay) {
          const r = rect(ui);
          if (mx <= r.x + r.w + 4 && REI.panelClick(ui, mx, my, button)) return;
        }
      } catch (e) { }
      return _md.call(this, ui, mx, my, button, shift);
    };
    const _key = ContainerScreen.prototype.key;
    ContainerScreen.prototype.key = function (ui, ev) {
      try { if (window.REI && REI.enabled() && REI.cfg.overlay && REI.panelKey(ui, ev)) return true; } catch (e) { }
      return _key.call(this, ui, ev);
    };
    const _mm = ContainerScreen.prototype.mouseMove;
    ContainerScreen.prototype.mouseMove = function (ui, mx, my) {
      try {
        if (window.REI && REI.enabled() && REI.cfg.overlay) {
          const r = rect(ui);
          if (mx >= r.x && mx <= r.x + r.w && my >= r.y + 16 && my <= r.y + r.h) { REI.hover(ui, mx, my); return; }
        }
      } catch (e) { }
      return _mm.call(this, ui, mx, my);
    };
  })();

  // ---- 配置屏 ----
  class REIScreen extends MenuScreen {
    constructor(game, parent) { super(game, 'REI 配置'); this.parent = parent || null; this.titleY = 20; this.layout(); }
    layout() {
      const g = this.game, u = g.ui, cx = u.w / 2, c = REI.cfg;
      const onoff = (v) => v ? '开' : '关';
      this.widgets = [
        { x: cx - 170, y: 40, w: 340, h: 18, label: () => '物品面板：' + onoff(c.overlay), tip: ['容器界面显示'], onClick: () => { c.overlay = !c.overlay; REI.save(); this.layout(); } },
        { x: cx - 170, y: 64, w: 340, h: 18, label: () => '布局：' + (c.side === 'left' ? '左侧（默认）' : '右侧'), tip: ['REI 默认在左侧'], onClick: () => { c.side = c.side === 'left' ? 'right' : 'left'; REI.save(); this.layout(); } },
        { x: cx - 170, y: 88, w: 340, h: 18, label: () => '可合成过滤：' + onoff(c.craftable), tip: ['只显示背包材料足够做出来的'], onClick: () => { c.craftable = !c.craftable; REI.save(); this.layout(); } },
        { x: cx - 170, y: 112, w: 340, h: 18, label: () => '作弊模式：' + onoff(c.cheatMode), tip: ['点击物品拿一组（需作弊/创造）'], onClick: () => { c.cheatMode = !c.cheatMode; REI.save(); this.layout(); } },
        { x: cx - 170, y: 136, w: 340, h: 18, label: '操作：R 查配方 · U 查用途 · 右击收藏', tip: [], onClick: () => { } },
        { x: cx - 170, y: 160, w: 340, h: 40, label: '注意：REI 与 JEI/EMI 互斥（原版如此），都开会叠面板。未移植：#标签搜索、快速合成、插件 API。', tip: [], onClick: () => { } },
        { x: cx - 100, y: u.h - 56, w: 200, h: 20, label: '恢复默认', tip: ['重置为默认设置'], onClick: () => { Object.assign(REI.cfg, REI.DEFAULTS); REI.save(); this.layout(); } },
        { x: cx - 100, y: u.h - 30, w: 200, h: 20, label: '完成', onClick: () => { if (this.parent) g.ui.open(this.parent); else if (g.state === 'play') g.ui.close(); else g.ui.open(new TitleScreen(g)); } },
      ];
    }
    key(ui, ev) { if (ev.key === 'Escape' && this.onEsc) { this.onEsc(); return true; } return false; }
  }

  const NOT_PORTED = [
    '#标签 搜索',
    '快速合成（Quick Craft 拖一片网格）',
    'REI 插件 API（其他模组注册配方类别）',
  ];

  return { cfg: new Proxy({}, { get: (t, k) => ensure()[k], set: (t, k, v) => { ensure()[k] = v; save(); return true; } }), DEFAULTS, load, save, ensure, enabled, items, recipesFor, usesOf, canCraft, favToggle, favList, openRecipe, panelClick, panelKey, hover, drawPanel, NOT_PORTED, REIScreen, REIRecipeScreen };
})();
window.REI = REI;
REI.load();
