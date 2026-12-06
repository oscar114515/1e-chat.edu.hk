'use strict';
// 唯一名，避免同其他檔案嘅 const clamp 喺同一 scope 撞名
const IH_CLAMP = (v, a, b) => (v < a ? a : v > b ? b : v);
// ===========================================================================
// Inventory HUD+（dmitrylovin）—— 官方 1:1 還原
//   官方來源：Modrinth / CurseForge 上的 inventoryhud.*.jar 設定檔鍵名、
//     Inventory HUD+ Configuration wiki（9minecraft）、Fabric/Forge 版功能說明。
//     作者未開源，故以官方 config 鍵名 + 兩份互相印證嘅功能說明為準。
//   三大 HUD：InventoryHUD（27 格主背包）/ PotionHUD（藥水效果）/ ArmorHUD（裝備＋雙手）
//   官方設定 29 項全部實作，另有 4 項位置；3 項屬聯網版本更新提示，離線單檔無伺服器可查，如實標為未移植。
//   另有官方 5 個按鍵（O 開設定 + 背包／藥水／裝備／全部開關）註冊喺 controls.js。
//   引擎差異（如實）：官方靠 drag & drop 存像素座標，呢度存歸一化座標以免 resize 跑位；
//                     官方裝備槽圖示以引擎內建空格框＋類型字代替；隱藏效果以引擎 e.hidden 對應。
// ===========================================================================
const InvHud = (() => {
  const KEY = 'invhud.cfg.v2';
  const ARM_VIEWS = ['OFF', 'DAMAGE', 'DAMAGE_LEFT', 'PERCENT'];
  const ARM_VIEW_CN = { OFF: '关闭数字', DAMAGE: '已损耗', DAMAGE_LEFT: '剩余耐久', PERCENT: '百分比' };
  const DEFAULTS = {
    // 三個總開關（官方 inventoryhud / potionshud / armorhud）
    inventoryhud: true, potionshud: true, armorhud: true,
    // Inventory HUD
    invalpha: 0.45, invanimated: true, invmini: false, invvert: false, invhidebg: false,
    invBlacklist: [], invWithDebug: false,
    // Potion HUD
    potalpha: 0.45, potmini: false, bardur: 30, pothor: false, potgap: 2,
    potionlevels: true, hiddeneffects: false, potBlacklist: [], potWithDebug: false,
    // Armor HUD
    armscale: 1, armbars: true, armview: 'DAMAGE_LEFT', armhide: 100, armempty: true,
    armtype: true, armcount: true, armmove: true, arrowswithoutweapon: false, armWithDebug: false,
    // 位置（官方拖曳後存座標；本引擎存歸一化座標）
    invPos: null, potPos: null, armPos: null, armPiecePos: null,
  };
  const NOT_PORTED = ['update', 'keepnotify', 'updateclick']; // 聯網版本更新通知
  const clamp = IH_CLAMP;
  let cfg = null;
  const anim = { prev: null, marks: new Map() };

  function sanitize(c) {
    const num = (k, a, b, d) => { const v = +c[k]; c[k] = Number.isFinite(v) ? IH_CLAMP(v, a, b) : d; };
    const bool = (k, d) => { c[k] = typeof c[k] === 'boolean' ? c[k] : d; };
    for (const k of ['inventoryhud', 'potionshud', 'armorhud', 'invanimated', 'invmini', 'invvert',
      'invhidebg', 'invWithDebug', 'potmini', 'pothor', 'potionlevels', 'hiddeneffects',
      'potWithDebug', 'armbars', 'armempty', 'armtype', 'armcount', 'armmove',
      'arrowswithoutweapon', 'armWithDebug']) bool(k, DEFAULTS[k]);
    num('invalpha', 0, 1, 0.45); num('potalpha', 0, 1, 0.45);
    num('bardur', 1, 600, 30); num('potgap', 0, 20, 2);
    num('armscale', 0.5, 2.5, 1); num('armhide', 0, 100, 100);
    if (ARM_VIEWS.indexOf(c.armview) < 0) c.armview = DEFAULTS.armview;
    for (const k of ['invBlacklist', 'potBlacklist']) {
      if (!Array.isArray(c[k])) c[k] = [];
      c[k] = c[k].filter(x => typeof x === 'string').map(x => x.trim().toLowerCase()).filter(Boolean).slice(0, 200);
    }
    const pos = (k) => {
      const p = c[k];
      c[k] = Array.isArray(p) && p.length === 2 && Number.isFinite(+p[0]) && Number.isFinite(+p[1])
        ? [IH_CLAMP(+p[0], 0, 1), IH_CLAMP(+p[1], 0, 1)] : null;
    };
    pos('invPos'); pos('potPos'); pos('armPos');
    c.armPiecePos = Array.isArray(c.armPiecePos) && c.armPiecePos.length === 6
      ? c.armPiecePos.map(p => Array.isArray(p) && p.length === 2 ? [IH_CLAMP(+p[0] || 0, -1, 1), IH_CLAMP(+p[1] || 0, -1, 1)] : null) : null;
    return c;
  }
  function load() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) || localStorage.getItem('invhud.cfg.v1') || 'null'); } catch (e) { }
    const c = Object.assign({}, DEFAULTS, { invBlacklist: [], potBlacklist: [] });
    if (saved && typeof saved === 'object') {
      for (const k of Object.keys(DEFAULTS)) if (saved[k] !== undefined) c[k] = saved[k];
      // 舊版 7 項設定遷移（唔掉用戶揀過嘅值）
      if (saved.inventorySide === 'off') c.inventoryhud = false;
      if (saved.armorSide === 'off') c.armorhud = false;
      if (typeof saved.effectsShow === 'boolean') c.potionshud = saved.effectsShow;
      if (typeof saved.showDurNum === 'boolean') c.armview = saved.showDurNum ? 'DAMAGE_LEFT' : 'OFF';
      if (Number.isFinite(+saved.alpha) && saved.invalpha === undefined) { c.invalpha = +saved.alpha; c.potalpha = +saved.alpha; }
    }
    cfg = sanitize(c);
    return cfg;
  }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { } };
  const ensure = () => cfg || load();
  const reset = () => { cfg = sanitize(JSON.parse(JSON.stringify(DEFAULTS))); save(); return cfg; };
  const enabled = () => { try { if (typeof Mods !== 'undefined' && !Mods.loadedFor('invhud')) return false; } catch (e) { } return true; };
  const isOn = (k) => !!ensure()[k];
  const toggleHud = (k) => { const c = ensure(); c[k] = !c[k]; save(); return c[k]; };
  const toggleAll = () => {
    const c = ensure(), v = !(c.inventoryhud && c.potionshud && c.armorhud);
    c.inventoryhud = c.potionshud = c.armorhud = v; save(); return v;
  };
  load();

  const itemKey = (st) => {
    if (!st) return '';
    const d = typeof ITEMS !== 'undefined' ? ITEMS[st.id] : null;
    return d ? String(d.key || '') : '';
  };
  const fmtTime = (ticks) => {
    if (!ticks || ticks < 0) return '∞';
    const s = Math.ceil(ticks / 20);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  };
  const sideLabel = (v) => v ? '开' : '关';
  const cycle3 = (v) => v === 'left' ? 'right' : v === 'right' ? 'off' : 'left'; // 舊版相容

  // 拾取動畫：記低邊格「新入／變多」嘅時間
  function notePickup(p) {
    if (!p || !p.inv) return;
    const cur = new Array(27);
    for (let i = 0; i < 27; i++) { const s = p.inv.slots[9 + i]; cur[i] = s ? s.id + ':' + (s.count || 1) : ''; }
    if (anim.prev) {
      const now = performance.now();
      for (let i = 0; i < 27; i++) if (cur[i] && cur[i] !== anim.prev[i]) anim.marks.set(i, now);
    }
    anim.prev = cur;
    if (anim.marks.size > 64) for (const [k, t] of anim.marks) if (performance.now() - t > 1200) anim.marks.delete(k);
  }

  // ---- 版面：官方預設位置（背包喺快捷欄上方、藥水右上、裝備左下） ----
  function baseRect(ui, kind) {
    const c = ensure(), W = ui.w, H = ui.h;
    if (kind === 'inv') {
      const pitch = c.invmini ? 12 : 18, cols = c.invvert ? 3 : 9, rows = c.invvert ? 9 : 3;
      const w = cols * pitch + 4, h = rows * pitch + 4;
      return { x: (W - w) / 2, y: H - 34 - h, w, h };
    }
    if (kind === 'pot') {
      const w = c.potmini ? 96 : 130, h = c.potmini ? 22 : 46;
      return { x: W - w - 6, y: 6, w, h };
    }
    const pitch = Math.round(22 * c.armscale), w = Math.round(22 * c.armscale) + 4, h = 6 * pitch + 18;
    return { x: 6, y: H - 34 - h, w: Math.max(w, 40), h };
  }
  function rectOf(ui, kind) {
    const b = baseRect(ui, kind), p = ensure()[kind + 'Pos'];
    if (Array.isArray(p)) { b.x = p[0] * ui.w; b.y = p[1] * ui.h; }
    return b;
  }
  const posOf = (kind, def) => { const p = ensure()[kind + 'Pos']; return Array.isArray(p) ? p : def; };

  function panel(ctx, r, alpha, label) {
    ctx.fillStyle = `rgba(0,0,0,${alpha})`; ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
    if (label) { ctx.font = '8px sans-serif'; ctx.fillStyle = '#9AB0C0'; ctx.textAlign = 'left'; ctx.fillText(label, r.x + 3, r.y + r.h - 3); }
  }
  function drawScaled(ui, st, x, y, size, showCount) {
    const ctx = ui.ctx, s = size / 16;
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    try { ui.drawItem(showCount ? st : { ...st, count: 1 }, 0, 0); } catch (e) { }
    ctx.restore();
    ctx.imageSmoothingEnabled = false;
  }
  function text(ui, s, x, y, color, align) {
    const ctx = ui.ctx;
    ctx.font = '8px monospace'; ctx.textAlign = align || 'left';
    ctx.fillStyle = '#000'; ctx.fillText(s, x + 1, y + 1);
    ctx.fillStyle = color || '#FFFFFF'; ctx.fillText(s, x, y);
    ctx.textAlign = 'left';
  }

  // ---- Inventory HUD ----
  function drawInventory(ui, p) {
    const c = ensure(), ctx = ui.ctx, r = rectOf(ui, 'inv');
    const black = c.invBlacklist;
    const vis = [];
    for (let i = 0; i < 27; i++) {
      const st = p.inv.slots[9 + i];
      vis.push(st && black.indexOf(itemKey(st)) >= 0 ? null : st);
    }
    if (c.invhidebg && !vis.some(Boolean)) return;
    const pitch = c.invmini ? 12 : 18, cols = c.invvert ? 3 : 9, rows = c.invvert ? 9 : 3;
    r.w = cols * pitch + 4; r.h = rows * pitch + 4;
    panel(ctx, r, c.invalpha);
    const now = performance.now(), size = Math.max(8, pitch - 2);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const idx = c.invvert ? i * 9 + j : j * 9 + i;
      const sx = r.x + 2 + i * pitch, sy = r.y + 2 + j * pitch;
      ctx.fillStyle = 'rgba(139,139,139,0.28)'; ctx.fillRect(sx - 1, sy - 1, pitch, pitch);
      const st = vis[idx];
      if (st) drawScaled(ui, st, sx, sy, size, true);
      const t = c.invanimated ? anim.marks.get(idx) : 0;
      if (t && now - t < 700) {
        ctx.strokeStyle = `rgba(255,215,0,${(1 - (now - t) / 700).toFixed(2)})`;
        ctx.strokeRect(sx - 1.5, sy - 1.5, pitch + 1, pitch + 1);
      }
    }
  }

  // ---- Potion HUD ----
  function drawPotions(ui, p) {
    const c = ensure(), ctx = ui.ctx;
    if (!p.effects || !p.effects.size) return;
    const list = [...p.effects.entries()].filter(([k, e]) => {
      if ((c.potBlacklist || []).indexOf(k) >= 0) return false;
      if (!c.hiddeneffects && e && e.hidden) return false;
      return true;
    });
    if (!list.length) return;
    const r = rectOf(ui, 'pot'), gap = c.potgap;
    if (c.potmini) {
      const step = 18 + gap, horiz = c.pothor;
      r.w = horiz ? list.length * step + 4 : 20; r.h = horiz ? 22 : list.length * step + 4;
      panel(ctx, r, c.potalpha);
      list.forEach(([k, e], i) => {
        const def = (typeof EFFECTS !== 'undefined' && EFFECTS[k]) || { cn: k, color: 0x888888 };
        const x = r.x + 2 + (horiz ? i * step : 0), y = r.y + 2 + (horiz ? 0 : i * step);
        ctx.fillStyle = '#' + (def.color >>> 0).toString(16).padStart(6, '0'); ctx.fillRect(x, y, 16, 16);
        const dur = e && e.dur, frac = !dur || dur < 0 ? 1 : IH_CLAMP(dur / Math.max(1, c.bardur * 20), 0, 1);
        ctx.fillStyle = '#000'; ctx.fillRect(x, y + 17, 16, 2);
        ctx.fillStyle = '#55FF55'; ctx.fillRect(x, y + 17, Math.max(0, Math.round(16 * frac)), 2);
      });
    } else {
      const lh = 13 + gap;
      r.w = 130; r.h = list.length * lh + 6;
      if (c.pothor) { r.w = list.length * 70 + 6; r.h = 20; }
      panel(ctx, r, c.potalpha);
      list.forEach(([k, e], i) => {
        const def = (typeof EFFECTS !== 'undefined' && EFFECTS[k]) || { cn: k, color: 0x888888, kind: 0 };
        const x = r.x + 4 + (c.pothor ? i * 70 : 0), y = r.y + 4 + (c.pothor ? 0 : i * lh);
        ctx.fillStyle = '#' + (def.color >>> 0).toString(16).padStart(6, '0'); ctx.fillRect(x, y, 8, 8);
        const lv = (typeof romanLevel === 'function' && (c.potionlevels || (e && e.amp > 0))) ? romanLevel(e.amp || 0) : '';
        const s = def.cn + lv + ' ' + fmtTime(e && e.dur);
        ctx.font = '9px sans-serif'; ctx.textAlign = 'left';
        ctx.fillStyle = '#000'; ctx.fillText(s, x + 12, y + 8.5);
        ctx.fillStyle = def.kind === -1 ? '#FF8888' : '#E8EEF5'; ctx.fillText(s, x + 11, y + 8);
      });
    }
  }

  // ---- Armor HUD ----
  function drawArmor(ui, p) {
    const c = ensure(), ctx = ui.ctx, r = rectOf(ui, 'arm');
    const sel = p.inv.sel | 0;
    const parts = [
      { slot: 36, cn: '头盔' }, { slot: 37, cn: '胸甲' }, { slot: 38, cn: '护腿' },
      { slot: 39, cn: '靴子' }, { slot: sel, cn: '主手' }, { slot: 40, cn: '副手' },
    ].map(o => ({ ...o, st: p.inv.slots[o.slot] }));
    const pitch = Math.round(22 * c.armscale), size = Math.round(16 * c.armscale);
    r.w = pitch + 4; r.h = 6 * pitch + 18;
    panel(ctx, r, 0.45);
    const pp = !c.armmove && Array.isArray(c.armPiecePos) ? c.armPiecePos : null;
    parts.forEach((o, i) => {
      const st = o.st;
      const def = st && typeof ITEMS !== 'undefined' ? ITEMS[st.id] : null;
      const max = def && def.durability, dmg = st && (st.dmg || 0) || 0;
      const frac = max ? IH_CLAMP(1 - dmg / max, 0, 1) : 1;
      if (max && c.armhide < 100 && frac * 100 > c.armhide) return;
      if (!st && !c.armempty) return;
      const off = pp && pp[i] ? pp[i] : null;
      const x = off ? off[0] * ui.w : r.x + 2;
      const y = off ? off[1] * ui.h : r.y + 2 + i * pitch;
      if (st) {
        drawScaled(ui, st, x, y, size, c.armcount);
        if (max && c.armbars && dmg > 0) {
          ctx.fillStyle = '#000'; ctx.fillRect(x, y + size + 1, size, 2);
          ctx.fillStyle = `hsl(${Math.round(frac * 120)},100%,50%)`;
          ctx.fillRect(x, y + size + 1, Math.max(1, Math.round(size * frac)), 2);
        }
        if (max && c.armview !== 'OFF') {
          let s = '';
          if (c.armview === 'DAMAGE') s = String(dmg);
          else if (c.armview === 'DAMAGE_LEFT') s = String(Math.max(0, max - dmg));
          else s = Math.round(frac * 100) + '%';
          text(ui, s, x + size + 1, y + size - 2, '#FFFFFF');
        }
      } else if (c.armtype) {
        ctx.strokeStyle = 'rgba(139,139,139,0.5)'; ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
        ctx.font = '7px sans-serif'; ctx.fillStyle = '#8899A6'; ctx.textAlign = 'center';
        ctx.fillText(o.cn[0], x + size / 2, y + size / 2 + 3); ctx.textAlign = 'left';
      }
    });
    // 官方：空閒格數 + 身上箭數（無弓時由 arrowswithoutweapon 決定）
    let free = 0, arrows = 0, bow = false;
    for (let i = 9; i < 36; i++) {
      const st = p.inv.slots[i]; if (!st) { free++; continue; }
      const k = itemKey(st);
      if (k === 'arrow' || k === 'tipped_arrow' || k === 'spectral_arrow') arrows += st.count || 1;
    }
    for (let i = 0; i < 9; i++) {
      const st = p.inv.slots[i]; if (!st) continue;
      const k = itemKey(st);
      if (k === 'bow' || k === 'crossbow') bow = true;
      if (k === 'arrow' || k === 'tipped_arrow' || k === 'spectral_arrow') arrows += st.count || 1;
    }
    const held = itemKey(p.inv.slots[sel]);
    if (held === 'bow' || held === 'crossbow') bow = true;
    const info = '空 ' + free + (bow || c.arrowswithoutweapon ? '  箭 ' + arrows : '');
    text(ui, info, r.x + 2, r.y + r.h - 4, '#C8D6E2');
  }

  function draw(ui, p) {
    if (!enabled() || !p || !p.inv) return;
    const c = ensure();
    notePickup(p);
    const dbg = !!ui.debug;
    if (c.inventoryhud && (!dbg || c.invWithDebug)) drawInventory(ui, p);
    if (c.potionshud && (!dbg || c.potWithDebug)) drawPotions(ui, p);
    if (c.armorhud && (!dbg || c.armWithDebug)) drawArmor(ui, p);
  }

  return {
    cfg: new Proxy({}, { get: (t, k) => ensure()[k], set: (t, k, v) => { ensure()[k] = v; save(); return true; } }),
    DEFAULTS, ARM_VIEWS, ARM_VIEW_CN, NOT_PORTED, KEY,
    load, save, ensure, reset, enabled, isOn, toggleHud, toggleAll,
    draw, drawInventory, drawPotions, drawArmor, rectOf, baseRect, itemKey, fmtTime,
    sideLabel, cycle3, notePickup,
  };
})();
InvHud.load();
window.InvHud = InvHud;

// ===========================================================================
// 官方設定屏：三個分頁 + 按鍵分頁，右側可拖曳嘅 HUD 位置預覽
//   （官方由主選單 Mods → Config 或遊戲中 O 鍵進入；拖曳即時改位置）
// ===========================================================================
class InvHudScreen extends MenuScreen {
  constructor(game, parent) {
    super(game, 'Inventory HUD+ 设置');
    this.parent = parent || null;
    this.titleY = 12;
    this.tab = 0; this.scroll = 0; this.target = 0; this.maxScroll = 0;
    this.drag = null; this.hot = []; this.t0 = 0;
    this.layout();
  }
  tabs() { return ['背包', '药水', '装备', '按键']; }
  rows() {
    const c = InvHud.ensure();
    const B = (k, cn, tip) => ({ kind: 'bool', key: k, cn, tip, get: () => c[k], act: () => { c[k] = !c[k]; InvHud.save(); } });
    const S = (k, cn, min, max, tip, fmt) => ({ kind: 'slider', key: k, cn, tip, min, max, fmt,
      get: () => c[k], act: (v) => { c[k] = v; InvHud.save(); } });
    const C = (k, cn, arr, label, tip) => ({ kind: 'choice', key: k, cn, tip, arr, label,
      get: () => c[k], act: () => { c[k] = arr[(arr.indexOf(c[k]) + 1) % arr.length]; InvHud.save(); } });
    const T = (k, cn, tip, title) => ({ kind: 'text', key: k, cn, tip, title,
      get: () => (c[k] || []).join(', '), act: () => this.game.ui.open(new InvHudListScreen(this.game, this, k, title)) });
    if (this.tab === 0) return [
      B('inventoryhud', '背包 HUD', '官方 inventoryhud'),
      S('invalpha', '背景透明度', 0, 1, '官方 invalpha（0~100）', v => Math.round(v * 100) + '%'),
      B('invmini', '迷你模式', '官方 invmini：紧凑图标'),
      B('invvert', '垂直模式', '官方 invvert：3 列 × 9 行'),
      B('invanimated', '拾取动画', '官方 invanimated：新入物品高亮'),
      B('invhidebg', '隐藏背景', '官方 invhidebg：背包全空时不显示面板'),
      B('invWithDebug', '调试屏时显示', '官方 withdebug：F3 打开时保留此 HUD'),
      T('invBlacklist', '物品黑名单', '官方 blacklist：不显示的物品 key，逗号分隔', '背包 HUD 物品黑名单'),
    ];
    if (this.tab === 1) return [
      B('potionshud', '药水 HUD', '官方 potionshud'),
      S('potalpha', '背景透明度', 0, 1, '官方 potalpha', v => Math.round(v * 100) + '%'),
      B('potmini', '迷你模式', '官方 potmini：时间改为收缩条'),
      S('bardur', '满条秒数', 1, 600, '官方 bardur：迷你模式一条代表几多秒', v => v + ' 秒'),
      B('pothor', '横向排列', '官方 pothor'),
      S('potgap', '效果间距', 0, 20, '官方 potgap', v => v + ' px'),
      B('potionlevels', '显示所有等级', '官方 potionlevels'),
      B('hiddeneffects', '显示隐藏效果', '官方 hiddeneffects'),
      B('potWithDebug', '调试屏时显示', '官方 withdebug'),
      T('potBlacklist', '效果黑名单', '官方 add / delete：不显示的效果 ID', '药水 HUD 效果黑名单'),
    ];
    if (this.tab === 2) return [
      B('armorhud', '装备 HUD', '官方 armorhud'),
      S('armscale', '缩放', 0.5, 2.5, '官方 armscale', v => v.toFixed(2) + '×'),
      B('armbars', '耐久条', '官方 armbars'),
      C('armview', '耐久数字', InvHud.ARM_VIEWS, v => InvHud.ARM_VIEW_CN[v], '官方 armview：OFF / DAMAGE / DAMAGE_LEFT / PERCENT'),
      S('armhide', '高于此耐久时隐藏', 0, 100, '官方 armhide', v => v + '%'),
      B('armempty', '显示空槽', '官方 armempty'),
      B('armtype', '装备类型图标', '官方 armtype'),
      B('armcount', '物品数量', '官方 armcount'),
      B('armmove', '整块移动', '官方 armmove：关闭后可逐件拖动'),
      B('arrowswithoutweapon', '无弓也显示箭数', '官方 arrowswithoutweapon'),
      B('armWithDebug', '调试屏时显示', '官方 withdebug'),
    ];
    return [
      { kind: 'label', cn: '默认 O：打开 Inventory HUD+ 设置', tip: '官方游戏内配置热键' },
      { kind: 'action', cn: '按键绑定…', tip: '四个官方开关：背包 / 药水 / 装备 / 全部', act: () => this.game.ui.open(new KeyBindsScreen(this.game, this)) },
      { kind: 'label', cn: '未移植：' + InvHud.NOT_PORTED.join(' / '), tip: '官方联网版本更新提示，离线单档无版本服务器可查' },
      { kind: 'action', cn: '恢复默认', tip: '重置全部官方设定', act: () => { InvHud.reset(); this.layout(); } },
    ];
  }
  preview() {
    const u = this.game.ui, W = u.w, H = u.h;
    const pw = Math.min(220, Math.max(120, W * 0.32)), ph = pw * H / W;
    return { x: W - pw - 8, y: 34, w: pw, h: ph, sx: pw / W, sy: ph / H };
  }
  previewRects() {
    const u = this.game.ui, pv = this.preview(), c = InvHud.ensure();
    return ['inv', 'pot', 'arm'].map((k) => {
      const b = InvHud.baseRect(u, k), p = c[k + 'Pos'];
      if (Array.isArray(p)) { b.x = p[0] * u.w; b.y = p[1] * u.h; }
      return { k, x: pv.x + b.x * pv.sx, y: pv.y + b.y * pv.sy,
        w: Math.max(12, b.w * pv.sx), h: Math.max(8, b.h * pv.sy) };
    });
  }
  layout() {
    const u = this.game.ui, W = u.w, H = u.h;
    const listW = Math.max(180, W * 0.56), x = 8, y0 = 42, rh = 20;
    this.rowsHot = []; this.widgets = [];
    const tabs = this.tabs();
    tabs.forEach((t, i) => {
      const w = { x: x + i * 52, y: 20, w: 50, h: 16, label: t, act: () => { this.tab = i; this.scroll = this.target = 0; this.layout(); } };
      this.rowsHot.push(w);
    });
    const rows = this.rows(), vis = Math.max(4, Math.floor((H - y0 - 30) / rh));
    this.maxScroll = Math.max(0, rows.length - vis);
    rows.forEach((r, i) => {
      const ry = y0 + i * rh - this.scroll;
      if (ry + rh < y0 - 2 || ry > H - 26) return;
      const w = { x, y: ry, w: listW, h: rh - 2, row: r, act: () => this.actRow(r, null) };
      this.rowsHot.push(w);
      if (r.kind === 'slider') this.widgets.push({ x: x + listW - 108, y: ry + 4, w: 100, h: rh - 10, slider: true, row: r });
    });
    // 觸屏：預覽框註冊成 slider 令 TouchControls 把手勢交畀 mouseDown/mouseMove 拖曳
    for (const pr of this.previewRects()) this.widgets.push({ x: pr.x, y: pr.y, w: pr.w, h: pr.h, slider: true, preview: pr.k });
    this.rowsHot.push({ x: 8, y: H - 24, w: 96, h: 18, label: '完成', act: () => this.back() });
  }
  actRow(r, v) {
    if (r.kind === 'slider') { if (v !== null && v !== undefined) r.act(r.min + (r.max - r.min) * v); return; }
    r.act();
    this.layout();
  }
  frame() {
    const f = 1 - Math.pow(0.72, 1);
    this.target = IH_CLAMP(this.target || 0, 0, this.maxScroll || 0);
    this.scroll += (this.target - this.scroll) * f;
    if (Math.abs(this.target - this.scroll) < 0.12) this.scroll = this.target;
    else this.layout();
  }
  wheel(ui, dy) { this.target = IH_CLAMP((this.target || 0) + (dy > 0 ? 1 : -1), 0, this.maxScroll || 0); }
  modScrollDelta(dGui) { this.target = IH_CLAMP((this.target || 0) - dGui / 20, 0, this.maxScroll || 0); this.scroll = this.target; this.layout(); }
  modScrollEnd() { }
  mouseDown(ui, mx, my, button) {
    if (button !== 0) return;
    const pv = this.preview();
    if (mx >= pv.x && mx <= pv.x + pv.w && my >= pv.y && my <= pv.y + pv.h) {
      for (const pr of this.previewRects()) {
        if (mx >= pr.x && mx <= pr.x + pr.w && my >= pr.y && my <= pr.y + pr.h) {
          let piece = -1;
          if (pr.k === 'arm' && !InvHud.ensure().armmove) piece = Math.min(5, Math.max(0, Math.floor((my - pr.y) / Math.max(1, pr.h / 6))));
          this.drag = { k: pr.k, piece, ox: mx - pr.x, oy: my - pr.y };
          return;
        }
      }
    }
    for (const w of this.widgets) {
      if (w.slider && !w.preview && w.row && ui.hit(w, mx, my)) {
        const v = IH_CLAMP((mx - w.x - 4) / Math.max(1, w.w - 8), 0, 1);
        this.actRow(w.row, v); this.drag = { slider: w }; return;
      }
    }
    for (const h of this.rowsHot) if (h.act && ui.hit(h, mx, my)) { try { Sound.init(); Sound.click(); } catch (e) { } h.act(); return; }
  }
  mouseMove(ui, mx) {
    if (!this.drag) return;
    const my = ui.mouse.y;
    if (this.drag.slider) {
      const w = this.drag.slider.row ? this.drag.slider : null;
      const v = IH_CLAMP((mx - this.drag.slider.x - 4) / Math.max(1, this.drag.slider.w - 8), 0, 1);
      if (w) this.actRow(w.row, v);
      return;
    }
    const pv = this.preview(), c = InvHud.ensure();
    const fx = IH_CLAMP((mx - this.drag.ox - pv.x) / pv.w, 0, 1), fy = IH_CLAMP((my - this.drag.oy - pv.y) / pv.h, 0, 1);
    if (this.drag.piece >= 0) {
      if (!Array.isArray(c.armPiecePos)) c.armPiecePos = new Array(6).fill(null);
      c.armPiecePos[this.drag.piece] = [fx, fy];
    } else c[this.drag.k + 'Pos'] = [fx, fy];
    InvHud.save(); this.layout();
  }
  mouseUp() { this.drag = null; }
  back() { if (this.parent) this.game.ui.open(this.parent); else if (this.game.state === 'play') this.game.ui.close(); else this.game.ui.open(new TitleScreen(this.game)); }
  key(ui, ev) { if (ev.key === 'Escape') { this.back(); return true; } return false; }
  onEsc() { this.back(); return true; }
  draw(ui) {
    const W = ui.w, H = ui.h, ctx = ui.ctx, c = InvHud.cfg;
    ui.menuBackground();
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 0, W, H);
    Font.center(ctx, 'Inventory HUD+ 设置', W / 2, 14, '#FFFFFF');
    this.frame();
    // 分頁
    this.tabs().forEach((t, i) => {
      const x = 8 + i * 52, on = this.tab === i;
      ctx.fillStyle = on ? '#2f7d32' : '#333a42'; ctx.fillRect(x, 20, 50, 16);
      ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.strokeRect(x + 0.5, 20.5, 49, 15);
      Font.center(ctx, t, x + 25, 31, on ? '#FFFFFF' : '#C8D0D8');
    });
    // 設定列
    const rows = this.rows(), y0 = 42, rh = 20, listW = Math.max(180, W * 0.56);
    ctx.save(); ctx.beginPath(); ctx.rect(0, y0, listW + 10, H - y0 - 26); ctx.clip();
    rows.forEach((r, i) => {
      const y = y0 + i * rh - this.scroll;
      if (y + rh < y0 || y > H - 26) return;
      ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.035)' : 'rgba(255,255,255,0.06)';
      ctx.fillRect(8, y, listW, rh - 2);
      const v = r.get ? r.get() : '';
      let vs = '';
      if (r.kind === 'bool') vs = v ? '开' : '关';
      else if (r.kind === 'slider') vs = r.fmt ? r.fmt(v) : String(v);
      else if (r.kind === 'choice') vs = r.label ? r.label(v) : String(v);
      else if (r.kind === 'text') vs = v ? String(v).slice(0, 18) + (String(v).length > 18 ? '…' : '') : '编辑…';
      else if (r.kind === 'action') vs = '›';
      ctx.font = '9px sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = '#E8EEF5';
      ctx.fillText(r.cn, 13, y + 13);
      ctx.fillStyle = r.kind === 'bool' ? (v ? '#66DD66' : '#DD6666') : '#9FD0FF';
      ctx.textAlign = 'right'; ctx.fillText(vs, 8 + listW - (r.kind === 'slider' ? 114 : 6), y + 13);
      ctx.textAlign = 'left';
      if (r.kind === 'slider') {
        const f = (v - r.min) / Math.max(0.0001, r.max - r.min);
        ctx.fillStyle = '#222'; ctx.fillRect(8 + listW - 108, y + 8, 100, 4);
        ctx.fillStyle = '#4CAF50'; ctx.fillRect(8 + listW - 108, y + 8, 100 * f, 4);
      }
    });
    ctx.restore();
    // 右側：可拖曳位置預覽
    const pv = this.preview();
    ctx.fillStyle = 'rgba(10,20,30,0.75)'; ctx.fillRect(pv.x - 4, pv.y - 4, pv.w + 8, pv.h + 8);
    ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.strokeRect(pv.x - 3.5, pv.y - 3.5, pv.w + 7, pv.h + 7);
    ctx.font = '8px sans-serif'; ctx.fillStyle = '#9AB0C0'; ctx.textAlign = 'left';
    ctx.fillText('拖曳方块调整位置（与官方 drag & drop 一致）', pv.x - 4, pv.y - 8);
    const cols = ['#55AAFF', '#FFAA55', '#AA66FF'];
    this.previewRects().forEach((pr, i) => {
      ctx.fillStyle = cols[i] + '44'; ctx.fillRect(pr.x, pr.y, pr.w, pr.h);
      ctx.strokeStyle = cols[i]; ctx.strokeRect(pr.x + 0.5, pr.y + 0.5, pr.w - 1, pr.h - 1);
      ctx.fillStyle = cols[i]; ctx.font = '7px sans-serif';
      ctx.fillText(['背包', '药水', '装备'][i], pr.x + 2, pr.y + 7);
    });
    // 底部
    ctx.fillStyle = '#2f6d33'; ctx.fillRect(8, H - 24, 96, 18);
    Font.center(ctx, '完成', 56, H - 12, '#FFFFFF');
    ctx.font = '8px sans-serif'; ctx.fillStyle = '#8899A6'; ctx.textAlign = 'left';
    ctx.fillText('29 项官方设定 + 4 项位置 · 未移植：' + InvHud.NOT_PORTED.join('/'), 112, H - 12);
    for (const h of this.rowsHot) if (h.row && h.row.tip && ui.hit(h, ui.mouse.x, ui.mouse.y)) {
      const s = h.row.tip, tw = Math.min(260, s.length * 8 + 12);
      ctx.fillStyle = 'rgba(0,0,0,0.9)'; ctx.fillRect(ui.mouse.x + 8, ui.mouse.y + 8, tw, 18);
      ctx.fillStyle = '#FFE8A0'; ctx.font = '8px sans-serif'; ctx.fillText(s, ui.mouse.x + 13, ui.mouse.y + 20);
    }
  }
}

// 黑名單 / 效果名單編輯：一律用原版 FormScreen，唔用 window.prompt
class InvHudListScreen extends FormScreen {
  constructor(game, parent, key, title) {
    super(game, title, parent);
    this.key = key;
    this.value = (InvHud.ensure()[key] || []).join(', ');
    this.layout();
  }
  layout() {
    const cx = this.game.ui.w / 2, y = 72;
    this.fields = {};
    this.addField('value', cx - 130, y, 260, '用逗号分隔（例：' + (this.key === 'potBlacklist' ? 'night_vision, poison' : 'cobblestone, dirt') + '）', 600);
    this.widgets = [
      { x: cx - 130, y: y + 44, w: 90, h: 20, label: '完成', onClick: () => this.submit() },
      { x: cx - 34, y: y + 44, w: 90, h: 20, label: '清空', onClick: () => { this.value = ''; this.game.ui.hideInput(); this.focus('value'); } },
      { x: cx + 62, y: y + 44, w: 68, h: 20, label: '返回', onClick: () => this.back() },
    ];
    this.focus('value');
  }
  submit() {
    const arr = String(this.value || '').split(/[,\n]/).map(s => s.trim().toLowerCase()).filter(Boolean);
    if (arr.some(s => !/^[a-z0-9_.:-]+$/.test(s))) { this.say('只可用小写字母、数字、_ . : -', true); return; }
    InvHud.ensure()[this.key] = arr.slice(0, 200); InvHud.save();
    this.game.ui.hideInput(); this.game.ui.open(this.parent || new InvHudScreen(this.game));
    this.game.ui.message('Inventory HUD+：名单 ' + arr.length + ' 项', '#55FF55');
  }
  drawExtra(ui) { this.drawFields(ui); }
  back() { this.game.ui.hideInput(); this.game.ui.open(this.parent || new InvHudScreen(this.game)); }
  onEsc() { this.back(); return true; }
}

// ---- 掛接：drawHUD 之後畫三塊面板（F1 / 旁觀模式 / 模組停用時唔畫） ----
(() => {
  const _dh = UI.prototype.drawHUD;
  UI.prototype.drawHUD = function () {
    _dh.call(this);
    try {
      const g = this.game;
      if (window.InvHud && InvHud.enabled() && g && g.player && g.state === 'play' && !this.hideHud && g.mode !== 'spectator') InvHud.draw(this, g.player);
    } catch (err) { }
  };
})();

window.InvHudScreen = InvHudScreen;
window.InvHudListScreen = InvHudListScreen;
