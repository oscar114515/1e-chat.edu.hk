'use strict';
// ===========================================================================
// JEI（Just Enough Items，作者 mezz，MIT，署名移植）
//   官方功能对齐：
//   · 物品栏/容器界面右侧物品面板：全部物品、搜索（中文名/key）、翻页
//   · 点物品 → 配方查看：合成（有序/无序）/烧炼/烟熏/高炉/营火/切石/锻造
//   · 用途查询（全部以它为材料的配方）
//   · 作弊模式：开启后点击物品直接拿一组（需要作弊/创造）
//   · 书签：右击物品收藏，面板底部书签栏
//   如实说明：配方一键搬运（recipe transfer 到工作台格子）、标签搜索(#tag)、
//   模组过滤(@mod)、隐藏物品管理未移植（见设置屏）。
// ===========================================================================
const JEI = (() => {
  const KEY = 'jei.cfg.v1', BMK = 'jei.bookmarks.v1';
  const DEFAULTS = { overlay: true, cheatMode: false, showBookmarks: true };
  let cfg = null;
  const load = () => { try { cfg = Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { cfg = Object.assign({}, DEFAULTS); } };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { } };
  const ensure = () => { if (cfg === null) load(); return cfg; };
  const enabled = () => { try { if (typeof Mods !== 'undefined' && !Mods.loadedFor('jei')) return false; } catch (e) { } return true; };
  load();

  // ---- 物品索引 ----
  let index = null;
  function items() {
    if (index) return index;
    index = [];
    try {
      for (const d of ITEMS) {
        if (!d || !d.key || d.noJei) continue;
        index.push({ id: d.id, key: d.key, cn: d.cn || d.key });
      }
      index.sort((a, b) => (a.cn + a.key).localeCompare(b.cn + b.key, 'zh'));
    } catch (e) { }
    return index;
  }
  const itemDef = (id) => ITEMS[id];

  // ---- 配方查询 ----
  function idOfKey(k) { const id = typeof ITEM_KEY !== 'undefined' ? ITEM_KEY[k] : undefined; return id === undefined ? null : id; }
  function recipesFor(id) {
    const out = [];
    try {
      for (const r of (typeof RECIPES !== 'undefined' ? RECIPES : [])) {
        if (r.result !== id) continue;
        out.push({ kind: r.type === 'shaped' ? '合成' : '合成（无序）', type: r.type, r });
      }
      for (const kind of ['smelting', 'blasting', 'smoking', 'campfire_cooking']) {
        const C = (typeof COOKING !== 'undefined' && COOKING[kind]) || {};
        for (const iid in C) if (C[iid].result === id) out.push({ kind: ({ smelting: '烧炼', blasting: '高炉', smoking: '烟熏', campfire_cooking: '营火' })[kind], type: 'cooking', r: { method: kind, input: +iid, ...C[iid] } });
      }
      const SC = typeof STONECUTTING !== 'undefined' ? STONECUTTING : {};
      for (const iid in SC) for (const s of SC[iid]) if (s.result === id) out.push({ kind: '切石', type: 'stonecutting', r: { input: +iid, ...s } });
      for (const s of (typeof SMITHING !== 'undefined' ? SMITHING : [])) {
        if (s.result === id || (s.trim && s.pattern === id)) out.push({ kind: '锻造', type: 'smithing', r: s });
      }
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

  // ---- 书签 ----
  let bmk = null;
  const bmLoad = () => { try { bmk = JSON.parse(localStorage.getItem(BMK) || '[]'); } catch (e) { bmk = []; } if (!bmk) bmk = []; };
  const bmSave = () => { try { localStorage.setItem(BMK, JSON.stringify(bmk)); } catch (e) { } };
  const bmToggle = (id) => { bmLoad(); const i = bmk.indexOf(id); if (i >= 0) bmk.splice(i, 1); else { bmk.push(id); if (bmk.length > 63) bmk.shift(); } bmSave(); };
  const bmList = () => { bmLoad(); return bmk; };
  bmLoad();

  // ---- 面板几何 ----
  const COLS = 9, CELL = 18;
  const PW = COLS * CELL + 8;
  function rect(ui) { const H = Math.min(ui.h - 8, 9 * CELL + 76); return { x: ui.w - PW - 4, y: 4, w: PW, h: H }; }
  let state = { q: '', page: 0, focus: false };
  function filtered() {
    const q = (state.q || '').trim().toLowerCase();
    let ls = items();
    if (q) ls = ls.filter(it => it.cn.toLowerCase().includes(q) || it.key.toLowerCase().includes(q));
    return ls;
  }
  function drawPanel(ui) {
    const c = cfg, ctx = ui.ctx, g = ui.game;
    const r = rect(ui);
    ctx.save();
    ctx.fillStyle = 'rgba(20,20,24,0.88)'; ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.strokeStyle = '#3a3a42'; ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
    // 搜索框
    ctx.fillStyle = state.focus ? '#2c2c38' : '#1a1a22';
    ctx.fillRect(r.x + 4, r.y + 4, r.w - 8, 16);
    Font.draw(ctx, (state.q || '') + (state.focus && (Math.floor(performance.now() / 400) % 2) ? '|' : ''), r.x + 8, r.y + 8, state.q ? '#ffffff' : '#888888', false);
    // 物品格
    const rows = Math.floor((r.h - 30 - (c.showBookmarks ? 24 : 0) - 18) / CELL);
    const ls = filtered();
    const pages = Math.max(1, Math.ceil(ls.length / (COLS * rows)));
    state.page = Math.min(state.page, pages - 1);
    const cap = COLS * rows;
    for (let i = 0; i < cap; i++) {
      const it = ls[state.page * cap + i];
      if (!it) break;
      const cx = r.x + 4 + (i % COLS) * CELL, cy = r.y + 24 + Math.floor(i / COLS) * CELL;
      if (bmList().includes(it.id)) { ctx.fillStyle = 'rgba(255,210,80,0.25)'; ctx.fillRect(cx, cy, CELL, CELL); }
      ui.drawItem({ id: it.id, count: 1 }, cx, cy);
    }
    state._rows = rows;
    // 翻页
    Font.draw(ctx, `${state.page + 1}/${pages}`, r.x + 4, r.y + r.h - (c.showBookmarks ? 30 : 18), '#aaaaaa', false);
    // 书签栏
    if (c.showBookmarks) {
      const by = r.y + r.h - 26;
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(r.x + 4, by, r.w - 8, 22);
      bmList().slice(0, COLS).forEach((id, i) => ui.drawItem({ id, count: 1 }, r.x + 4 + i * CELL, by + 2));
    }
    ctx.restore();
    state._rect = r;
  }
  function panelClick(ui, mx, my, button) {
    const r = state._rect; if (!r) return false;
    if (mx < r.x || mx > r.x + r.w || my < r.y || my > r.y + r.h) { state.focus = false; return false; }
    const c = cfg;
    // 搜索框
    if (my < r.y + 22) { state.focus = true; return true; }
    state.focus = false;
    // 物品格
    const rows = state._rows || 6, cap = COLS * rows;
    const gy = my - (r.y + 24);
    if (gy >= 0 && gy < rows * CELL) {
      const col = Math.floor((mx - r.x - 4) / CELL), row = Math.floor(gy / CELL);
      if (col >= 0 && col < COLS) {
        const it = filtered()[state.page * cap + row * COLS + col];
        if (it) {
          if (button === 2) { bmToggle(it.id); return true; }
          openRecipe(ui.game, ui.screen, it.id, 'recipes');
          return true;
        }
      }
    }
    // 书签栏
    if (c.showBookmarks) {
      const by = r.y + r.h - 26;
      if (my >= by && my < by + 24) {
        const i = Math.floor((mx - r.x - 4) / CELL);
        const id = bmList()[i];
        if (id !== undefined) { if (button === 2) bmToggle(id); else openRecipe(ui.game, ui.screen, id, 'recipes'); return true; }
      }
    }
    // 翻页区
    const py = r.y + r.h - (c.showBookmarks ? 30 : 18);
    if (my >= py - 4 && my < py + 12) {
      const pages = Math.max(1, Math.ceil(filtered().length / cap));
      if (mx < r.x + r.w / 2) state.page = Math.max(0, state.page - 1); else state.page = Math.min(pages - 1, state.page + 1);
      return true;
    }
    return true; // 点面板其他区域：吃掉点击，不落进容器
  }
  function panelKey(ui, ev) {
    if (!state.focus) return false;
    if (ev.key === 'Escape') { state.focus = false; state.q = ''; return true; }
    if (ev.key === 'Backspace') { state.q = state.q.slice(0, -1); state.page = 0; return true; }
    if (ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey) { state.q += ev.key; state.page = 0; return true; }
    return false;
  }

  // ---- 配方屏 ----
  class JEIRecipeScreen extends MenuScreen {
    constructor(game, item, mode, parent) {
      super(game, mode === 'uses' ? '用途' : '配方');
      this.item = item; this.mode = mode; this.parent = parent || null;
      this.list = mode === 'uses' ? usesOf(item) : recipesFor(item);
      this.i = 0; this.titleY = 16;
      this.layout();
    }
    layout() {
      const u = this.game.ui, cx = u.w / 2, d = this.def = this.list[this.i] || null;
      const def = itemDef(this.item);
      this.widgets = [];
      // 顶部物品名
      this.widgets.push({ x: cx - 170, y: 34, w: 340, h: 18, label: (def ? def.cn : '?') + `  (${this.list.length} 个${this.mode === 'uses' ? '用途' : '配方'}，第 ${this.i + 1} 个)`, tip: [], onClick: () => { } });
      if (!d) this.widgets.push({ x: cx - 100, y: 120, w: 200, h: 20, label: '没有找到' + (this.mode === 'uses' ? '用途' : '配方'), tip: [], onClick: () => { } });
      // 前后翻
      if (this.list.length > 1) {
        this.widgets.push({ x: cx - 200, y: 34, w: 24, h: 18, label: '◀', tip: ['上一个'], onClick: () => { this.i = (this.i + this.list.length - 1) % this.list.length; this.layout(); } });
        this.widgets.push({ x: cx + 176, y: 34, w: 24, h: 18, label: '▶', tip: ['下一个'], onClick: () => { this.i = (this.i + 1) % this.list.length; this.layout(); } });
      }
      // 切换 配方/用途
      this.widgets.push({ x: cx + 210, y: 34, w: 90, h: 18, label: this.mode === 'uses' ? '查配方 R' : '查用途 U', tip: [], onClick: () => { this.mode = this.mode === 'uses' ? 'recipes' : 'uses'; this.list = this.mode === 'uses' ? usesOf(this.item) : recipesFor(this.item); this.i = 0; this.layout(); } });
      if (d) {
        // 配方展示网格（居中）
        const gx = cx - 81, gy = 70;
        const drawIng = (id, x, y, cnt) => {
          this.widgets.push({ x, y, w: 18, h: 18, item: id, count: cnt || 1, tip: [], onClick: () => { if (id !== null && id !== undefined) this.game.ui.open(new JEIRecipeScreen(this.game, id, 'recipes', this)); } });
        };
        if (d.type === 'shaped') {
          const { pattern, keys, w, h } = d.r;
          for (let row = 0; row < h; row++) for (let col = 0; col < pattern[row].length; col++) {
            const ch = pattern[row][col];
            if (ch === ' ') continue;
            const ids = keys[ch] || [];
            drawIng(ids[0], gx + col * 18 + (3 - w) * 9, gy + row * 18 + (3 - h) * 9, 1);
          }
        } else if (d.type === 'shapeless') {
          d.r.ing.forEach((ids, i) => drawIng(ids[0], gx + (i % 3) * 18, gy + Math.floor(i / 3) * 18, 1));
        } else if (d.type === 'cooking') {
          drawIng(d.r.input, gx + 18, gy + 18, 1);
        } else if (d.type === 'stonecutting') {
          drawIng(d.r.input, gx + 18, gy + 18, 1);
        } else if (d.type === 'smithing') {
          drawIng(d.r.template[0], gx, gy + 18, 1);
          drawIng(d.r.base[0], gx + 18, gy + 18, 1);
          drawIng(d.r.addition[0], gx + 36, gy + 18, 1);
          if (d.r.result != null) drawIng(d.r.result, gx + 72, gy + 18, 1);
        }
        // → 结果
        const rx = gx + 108, ry = gy + 18;
        if (d.type !== 'smithing' || d.r.result != null) {
          this.widgets.push({ x: rx - 20, y: ry, w: 18, h: 18, label: '→', tip: [], onClick: () => { } });
          this.widgets.push({ x: rx, y: ry, w: 18, h: 18, item: this.item, count: d.type === 'shaped' || d.type === 'shapeless' ? d.r.count : (d.r.count || 1), tip: ['点击拿一组（作弊模式）'], onClick: () => this.give() });
        }
        // 类别 + 燃料/时间信息
        const info = d.kind + (d.type === 'cooking' ? ` · ${d.r.xp} 经验` : '');
        this.widgets.push({ x: cx - 170, y: 130, w: 340, h: 16, label: info, tip: [], onClick: () => { } });
        // 作弊模式拿材料
        if (JEI.cfg.cheatMode && d.type === 'shaped' || JEI.cfg.cheatMode && d.type === 'shapeless') {
          const ings = new Set();
          if (d.type === 'shaped') for (const ch in d.r.keys) d.r.keys[ch].forEach(i2 => ings.add(i2));
          else d.r.ing.forEach(a => a.forEach(i2 => ings.add(i2)));
          [...ings].forEach((id, i) => this.widgets.push({ x: cx - 170 + i * 20, y: 150, w: 18, h: 18, item: id, count: 1, tip: ['点击拿材料'], onClick: () => this.give(id) }));
        }
      }
      // 配方一键搬运（仅合成台界面 + 有序/无序配方）
      const cs = this.findCraftingScreen();
      if (cs && (d.type === 'shaped' || d.type === 'shapeless')) {
        this.widgets.push({ x: cx - 170, y: 168, w: 160, h: 18, label: '▶ 搬运到工作台', tip: ['把材料自动摆入合成格'], onClick: () => this.transfer(false) });
        this.widgets.push({ x: cx + 10, y: 168, w: 160, h: 18, label: '▶▶ ×64 批量', tip: ['按背包材料上限批量摆放'], onClick: () => this.transfer(true) });
      } else if (d.type !== 'shaped' && d.type !== 'shapeless') {
        this.widgets.push({ x: cx - 170, y: 168, w: 340, h: 16, label: '（烧炼/切石/锻造需在对应机器界面搬运）', tip: [], onClick: () => { } });
      }
      this.widgets.push({ x: cx - 100, y: u.h - 46, w: 200, h: 20, label: '返回（Esc）', onClick: () => this.onEsc() });
    }
    give(id) {
      const g = this.game;
      const giveId = id !== undefined ? id : this.item;
      if (!g.cheats && g.mode !== 'creative') { g.ui.message('[JEI] 作弊模式需要开启作弊或创造模式', '#FF5555'); return; }
      if (!JEI.cfg.cheatMode) { g.ui.message('[JEI] 先在 JEI 设置开启作弊模式', '#FFE08A'); return; }
      const def = itemDef(giveId);
      if (def && g.player) { g.player.give({ id: giveId, count: def.stack || 64 }); g.ui.message('[JEI] 已给 ' + (def.cn || def.key), '#55FF55'); }
    }
    findCraftingScreen() {
      let scr = this.parent;
      while (scr) { if (typeof scr.fillRecipe === 'function') return scr; scr = scr.parent; }
      return null;
    }
    transfer(max) {
      if (!this.def) return;
      const cs = this.findCraftingScreen();
      if (!cs) { this.game.ui.message('[JEI] 需在合成台界面才能搬运配方', '#FFE08A'); return; }
      if (this.def.type !== 'shaped' && this.def.type !== 'shapeless') { this.game.ui.message('[JEI] 该配方需在对应机器界面搬运', '#FFE08A'); return; }
      cs.fillRecipe({ r: this.def.r }, max);
      this.game.ui.message('[JEI] 已搬运配方到工作台', '#55FF55');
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
  function openRecipe(game, returnScreen, id, mode) { game.ui.open(new JEIRecipeScreen(game, id, mode, returnScreen)); }

  // —— 挂接：ContainerScreen 绘制/输入 ——
  function install() {
    if (typeof ContainerScreen === 'undefined' || window.__jeiInstalled) return;
    window.__jeiInstalled = true;
    const _draw = ContainerScreen.prototype.draw;
    ContainerScreen.prototype.draw = function (ui) {
      _draw.call(this, ui);
      try {
        if (window.JEI && JEI.enabled() && JEI.cfg.overlay) drawPanel(ui);
      } catch (e) { }
    };
    const _md = ContainerScreen.prototype.mouseDown;
    ContainerScreen.prototype.mouseDown = function (ui, mx, my, button, shift) {
      try {
        if (window.JEI && JEI.enabled() && JEI.cfg.overlay) {
          const r = rect(ui);
          if (mx >= r.x - 4 && JEI.panelClick(ui, mx, my, button)) return;
        }
      } catch (e) { }
      return _md.call(this, ui, mx, my, button, shift);
    };
    const _key = ContainerScreen.prototype.key;
    ContainerScreen.prototype.key = function (ui, ev) {
      try {
        if (window.JEI && JEI.enabled() && JEI.cfg.overlay && JEI.panelKey(ui, ev)) return true;
      } catch (e) { }
      return _key.call(this, ui, ev);
    };
    const _mu = ContainerScreen.prototype.mouseUp;
    ContainerScreen.prototype.mouseUp = function (ui, mx, my, button) {
      try {
        if (window.JEI && JEI.enabled() && JEI.cfg.overlay) {
          const r = rect(ui);
          if (mx >= r.x - 4 && my >= r.y && my <= r.y + r.h) return; // 面板内松开：不触发容器逻辑
        }
      } catch (e) { }
      return _mu.call(this, ui, mx, my, button);
    };
    // tooltip：面板内悬停显示物品名
    const _mm = ContainerScreen.prototype.mouseMove;
    ContainerScreen.prototype.mouseMove = function (ui, mx, my) {
      try {
        if (window.JEI && JEI.enabled() && JEI.cfg.overlay) {
          const r = rect(ui);
          if (mx >= r.x && mx <= r.x + r.w && my >= r.y + 24 && my <= r.y + r.h) { JEI.hover(ui, mx, my); return; }
        }
      } catch (e) { }
      return _mm.call(this, ui, mx, my);
    };
  }

  function hover(ui, mx, my) {
    const r = state._rect; if (!r) return;
    const rows = state._rows || 6, cap = COLS * rows;
    const gy = my - (r.y + 24);
    let it = null;
    if (gy >= 0 && gy < rows * CELL) {
      const col = Math.floor((mx - r.x - 4) / CELL), row = Math.floor(gy / CELL);
      if (col >= 0 && col < COLS) it = filtered()[state.page * cap + row * COLS + col];
    } else if (cfg.showBookmarks && my >= r.y + r.h - 26 && my < r.y + r.h - 2) {
      const id = bmList()[Math.floor((mx - r.x - 4) / CELL)];
      if (id !== undefined) it = { id };
    }
    if (it) {
      const def = itemDef(it.id);
      if (def) ui.tooltip([{ text: def.cn || def.key, color: '#ffffff' }, { text: def.key, color: '#888888' }], mx + 10, my + 10);
    }
  }

  // ---- 设置屏 ----
  class JEIScreen extends MenuScreen {
    constructor(game, parent) { super(game, 'JEI 设置'); this.parent = parent || null; this.titleY = 20; this.layout(); }
    layout() {
      const g = this.game, u = g.ui, cx = u.w / 2, c = JEI.cfg;
      const onoff = (v) => v ? '开' : '关';
      this.widgets = [
        { x: cx - 170, y: 40, w: 340, h: 18, label: () => '物品面板（容器界面右侧）：' + onoff(c.overlay), tip: [], onClick: () => { c.overlay = !c.overlay; JEI.save(); this.layout(); } },
        { x: cx - 170, y: 64, w: 340, h: 18, label: () => '作弊模式：' + onoff(c.cheatMode), tip: ['点击物品直接拿一组（需开启作弊/创造）'], onClick: () => { c.cheatMode = !c.cheatMode; JEI.save(); this.layout(); } },
        { x: cx - 170, y: 88, w: 340, h: 18, label: () => '书签栏：' + onoff(c.showBookmarks), tip: ['右击物品收藏'], onClick: () => { c.showBookmarks = !c.showBookmarks; JEI.save(); this.layout(); } },
        { x: cx - 170, y: 112, w: 340, h: 18, label: '操作：搜索=点搜索框打字 · R 查配方 · U 查用途 · 右击书签', tip: [], onClick: () => { } },
        { x: cx - 170, y: 136, w: 340, h: 40, label: '未移植：配方一键搬运（Transfer）、#标签搜索、@模组过滤、隐藏物品管理', tip: [], onClick: () => { } },
        { x: cx - 100, y: u.h - 56, w: 200, h: 20, label: '恢复默认', tip: ['重置为默认设置'], onClick: () => { Object.assign(JEI.cfg, JEI.DEFAULTS); JEI.save(); this.layout(); } },
        { x: cx - 100, y: u.h - 30, w: 200, h: 20, label: '完成', onClick: () => { if (this.parent) g.ui.open(this.parent); else if (g.state === 'play') g.ui.close(); else g.ui.open(new TitleScreen(g)); } },
      ];
    }
    key(ui, ev) { if (ev.key === 'Escape' && this.onEsc) { this.onEsc(); return true; } return false; }
  }

  const NOT_PORTED = [
    '烧炼 / 切石 / 锻造 配方在对应机器界面的自动搬运（合成台配方已支持一键搬运）',
    '#标签 搜索与 @模组名 过滤',
    '隐藏/屏蔽物品管理（config 黑名单）',
    '物品循环滚动与高级搜索语法（记忆/历史）',
  ];

  return { cfg: new Proxy({}, { get: (t, k) => ensure()[k], set: (t, k, v) => { ensure()[k] = v; save(); return true; } }), DEFAULTS, load, save, ensure, enabled, items, recipesFor, usesOf, bmToggle, bmList, openRecipe, drawPanel, panelClick, panelKey, hover, install, NOT_PORTED, JEIScreen, JEIRecipeScreen };
})();
JEI.load();
JEI.install();
window.JEI = JEI;
