'use strict';
// ===========================================================================
// Neat（Vazkii / VazkiiMods，CC-BY-NC-SA）—— 官方 1:1 還原
//   官方來源：github.com/VazkiiMods/Neat @ master
//     Xplat/src/main/java/vazkii/neat/NeatConfig.java          （ConfigAccess 32 項）
//     Xplat/src/main/java/vazkii/neat/HealthBarRenderer.java   （血條繪製／過濾邏輯）
//     Fabric/.../NeatFabricConfig.java                        （官方預設值）
//     NeoForge/.../NeatNeoForgeConfig.java                    （官方欄位名／註解）
//     Xplat/.../ToggleKeybind.java                           （顯示開關鍵，預設未綁定）
//   本檔包含：全部 32 項設定 + 官方單條血條 + 屬性／護甲圖示 + 顯示條件過濾
//             + 名牌行為 + F3 除錯 ID + 顯示開關鍵 + 原版 FormScreen 文字編輯。
//   引擎差異（如實）：隊伍名牌可見性／隱形實體判定、原版 entity tag 註冊表以內建類型表對應；
//                     沒有其他玩家時 showOnPlayers 無物件可作用。
// ===========================================================================
const Neat = (() => {
  const KEY = 'neat.cfg.v2';
  const DEFAULTS = {
    maxDistance: 24,
    maxDistanceWithoutLineOfSight: 8,
    renderInF1: false,
    heightAbove: 0.4,
    drawBackground: true,
    backgroundPadding: 2,
    backgroundHeight: 6,
    barHeight: 4,
    plateSize: 25,
    plateSizeBoss: 50,
    showAttributes: true,
    showArmor: true,
    groupArmor: true,
    colorByType: false,
    textColor: 'FFFFFF',
    hpTextHeight: 14,
    showMaxHP: true,
    showCurrentHP: true,
    showPercentage: true,
    showOnPassive: true,
    showOnHostile: true,
    showOnPlayers: true,
    showOnBosses: true,
    showOnlyFocused: false,
    showFullHealth: true,
    enableDebugInfo: true,
    showEntityName: true,
    nameTagRenderBehavior: 'WHEN_NO_HEALTHBAR',
    iconOffsetX: 0,
    iconOffsetY: 0,
    decimalFormat: '#.##',
    blacklist: ['minecraft:shulker', 'minecraft:armor_stand', 'minecraft:cod', 'minecraft:salmon',
      'minecraft:pufferfish', 'minecraft:tropical_fish', 'minecraft:tadpole'],
  };
  const NAME_TAG_MODES = ['ALWAYS', 'NEVER', 'WHEN_NO_HEALTHBAR'];
  const BOSS = ['ender_dragon', 'wither', 'warden'];
  const ARTHROPOD = ['spider', 'cave_spider', 'silverfish', 'endermite', 'bee'];
  const UNDEAD = ['zombie', 'husk', 'drowned', 'zombie_villager', 'skeleton', 'stray', 'wither_skeleton',
    'zombified_piglin', 'zoglin', 'phantom', 'skeleton_horse', 'zombie_horse', 'wither'];
  const ILLAGER = ['pillager', 'vindicator', 'evoker', 'illusioner', 'ravager', 'vex'];
  const ICON = {
    boss: 'nether_star', arthropod: 'spider_eye', undead: 'rotten_flesh', illager: 'iron_axe',
    iron: 'iron_chestplate', diamond: 'diamond_chestplate',
  };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  let cfg = null, drawOn = true, rev = 0;
  const cache = new Map();

  function sanitize(c) {
    const num = (k, a, b, d) => { const v = +c[k]; c[k] = Number.isFinite(v) ? clamp(v, a, b) : d; };
    num('maxDistance', 1, 128, 24);
    num('maxDistanceWithoutLineOfSight', 1, 128, 8);
    num('heightAbove', -2, 4, 0.4);
    num('backgroundPadding', 0, 16, 2);
    num('backgroundHeight', 0, 32, 6);
    num('barHeight', 1, 16, 4);
    num('plateSize', 8, 120, 25);
    num('plateSizeBoss', 8, 200, 50);
    num('hpTextHeight', -16, 48, 14);
    num('iconOffsetX', -64, 64, 0);
    num('iconOffsetY', -64, 64, 0);
    for (const k of ['renderInF1', 'drawBackground', 'showAttributes', 'showArmor', 'groupArmor', 'colorByType',
      'showMaxHP', 'showCurrentHP', 'showPercentage', 'showOnPassive', 'showOnHostile', 'showOnPlayers',
      'showOnBosses', 'showOnlyFocused', 'showFullHealth', 'enableDebugInfo', 'showEntityName']) c[k] = !!c[k];
    if (!/^[0-9a-fA-F]{6}$/.test(c.textColor || '')) c.textColor = 'FFFFFF';
    if (NAME_TAG_MODES.indexOf(c.nameTagRenderBehavior) < 0) c.nameTagRenderBehavior = 'WHEN_NO_HEALTHBAR';
    if (typeof c.decimalFormat !== 'string' || !c.decimalFormat) c.decimalFormat = '#.##';
    if (!Array.isArray(c.blacklist)) c.blacklist = DEFAULTS.blacklist.slice();
    c.blacklist = c.blacklist.filter(x => typeof x === 'string').map(x => x.trim()).filter(Boolean);
    return c;
  }
  function load() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) || localStorage.getItem('neat.cfg.v1') || 'null'); } catch (e) { }
    const c = Object.assign({}, DEFAULTS, { blacklist: DEFAULTS.blacklist.slice() });
    if (saved && typeof saved === 'object') {
      for (const k of Object.keys(DEFAULTS)) {
        if (saved[k] === undefined) continue;
        if (Array.isArray(DEFAULTS[k]) ? Array.isArray(saved[k]) : true) c[k] = saved[k];
      }
      // 舊版 8 項設定遷移（唔掉用戶原本揀過嘅值）
      const OLD = { showHpText: 'showCurrentHP', showMaxHp: 'showMaxHP', showName: 'showEntityName', heightOffset: 'heightAbove' };
      for (const o in OLD) if (saved[o] !== undefined && saved[OLD[o]] === undefined) c[OLD[o]] = saved[o];
      if (saved.onlyHostile) { c.showOnPassive = false; c.showOnHostile = true; }
    }
    cfg = sanitize(c);
    return cfg;
  }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { } rev++; cache.clear(); };
  const ensure = () => cfg || load();
  const reset = () => { cfg = sanitize(JSON.parse(JSON.stringify(DEFAULTS))); save(); };
  const enabled = () => { try { if (typeof Mods !== 'undefined' && !Mods.loadedFor('neat')) return false; } catch (e) { } return true; };
  const isDraw = () => drawOn;
  const toggleDraw = () => { drawOn = !drawOn; cache.clear(); return drawOn; };
  load();

  // —— 官方 HSV 上色：hue = max(0, (hp/maxHp)/3 - 0.07) ——
  function hsv2rgb(h, s, v) {
    const i = Math.floor(h * 6), f = h * 6 - i;
    const p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
    return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6].map(n => Math.round(n * 255));
  }
  function barColor(hp, max, boss, hostile, byType) {
    if (byType) return boss ? [128, 0, 128] : hostile ? [255, 0, 0] : [0, 255, 0];
    const frac = clamp(hp / Math.max(1, max), 0, 1);
    return hsv2rgb(Math.max(0, frac / 3 - 0.07), 1, 1);
  }
  // —— 官方 DecimalFormat 常用格式（#.## / 0 / 0.0 / #,##0.0 …）——
  function fmtHP(v, pattern) {
    const p = String(pattern || '#.##'), dot = p.indexOf('.');
    const tail = dot < 0 ? '' : p.slice(dot + 1);
    const dec = (tail.match(/[#0]/g) || []).length, fixed = /0/.test(tail);
    let s;
    if (dec > 0) { s = v.toFixed(dec); if (!fixed) s = s.replace(/\.?0+$/, ''); if (s === '' || s === '-') s = '0'; }
    else s = String(Math.round(v));
    if (p.indexOf(',') >= 0) {
      const n = +s;
      if (Number.isFinite(n)) s = n.toLocaleString('en-US', { minimumFractionDigits: fixed ? dec : 0, maximumFractionDigits: dec });
    }
    return s;
  }
  const rgbOf = (hex) => { const n = parseInt(hex, 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const kindOf = (e) => {
    const t = String(e.type || '');
    if (BOSS.indexOf(t) >= 0 || (e.T && e.T.boss)) return 'boss';
    if (ARTHROPOD.indexOf(t) >= 0) return 'arthropod';
    if (UNDEAD.indexOf(t) >= 0) return 'undead';
    if (ILLAGER.indexOf(t) >= 0) return 'illager';
    return '';
  };
  function armorOf(e) {
    if (e.T && typeof e.T.armor === 'number') return e.T.armor;
    if (e.inv && typeof e.inv.armorPoints === 'function') return e.inv.armorPoints();
    return typeof e.armorPoints === 'number' ? e.armorPoints : 0;
  }
  const isBoss = (e) => kindOf(e) === 'boss';
  const isFriendly = (e) => !!(e.T && (e.T.passive || T_friendly(e)));
  function T_friendly(e) { return !!(e.T && !e.T.hostile && !isBoss(e)); }
  const isPlayer = (e) => e && (e.type === 'player' || (typeof Player !== 'undefined' && e instanceof Player));

  // —— 官方 shouldShowPlate：全部顯示條件 ——
  function hasLineOfSight(g, e) {
    try {
      const p = g.player;
      const eye = [p.pos[0], p.pos[1] + p.eye(), p.pos[2]];
      const target = [e.pos[0], e.pos[1] + (e.h || 1.8) * 0.6, e.pos[2]];
      const d = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
      const len = Math.hypot(d[0], d[1], d[2]) || 1;
      const hit = g.raycast(eye, [d[0] / len, d[1] / len, d[2] / len], len, false);
      return !hit || hit.t >= len - 0.5;
    } catch (err) { return true; }
  }
  function shouldShowPlate(g, e) {
    const c = ensure();
    if (!drawOn || !enabled()) return false;
    if (!e || e.dead || !e.T || !g.player || e === g.player) return false;
    if (!c.renderInF1 && g.ui.hideHud) return false;
    const id = 'minecraft:' + String(e.type || '');
    if (c.blacklist.indexOf(id) >= 0) return false;
    const d = e.distTo(g.player);
    if (d > c.maxDistance) return false;
    if (d > c.maxDistanceWithoutLineOfSight && !hasLineOfSight(g, e)) return false;
    const boss = isBoss(e), friendly = isFriendly(e);
    if (!c.showOnBosses && boss) return false;
    if (!c.showOnPlayers && isPlayer(e)) return false;
    const hp = Math.max(0, e.health || 0), max = Math.max(1, e.maxHealth || (e.T && e.T.hp) || 20);
    if (!c.showFullHealth && hp >= max) return false;
    if (c.showOnlyFocused && g.targetEntity !== e) return false;
    if (!c.showOnPassive && friendly && !boss) return false;
    if (!c.showOnHostile && !friendly && !boss && !isPlayer(e)) return false;
    if (g.player.vehicle === e) return false;
    return true;
  }

  // —— 官方單條血條貼圖（2x 超採樣，只畫一次快取） ——
  function barTex(r, ui, e) {
    const c = ensure(), T = e.T || {};
    const hp = Math.max(0, e.health || 0), maxHp = Math.max(1, e.maxHealth || T.hp || 20);
    const boss = isBoss(e), hostile = !isFriendly(e);
    const armor = c.showArmor ? Math.max(0, armorOf(e)) : 0;
    const name = String(e.customName || T.cn || e.type || '');
    const debug = c.enableDebugInfo && ui.debug;
    const key = [e.type, Math.ceil(hp * 100), maxHp, armor, name, boss ? 1 : 0, debug ? 1 : 0, rev, drawOn ? 1 : 0].join('|');
    let nt = cache.get(key);
    if (nt) return nt;

    const pad = Math.round(c.backgroundPadding);
    const nameLen = (typeof Font !== 'undefined' ? Font.width(name) : name.length * 6) * 0.5;
    const halfSize = Math.max(boss ? c.plateSizeBoss : c.plateSize, nameLen / 2 + 10);
    const barH = Math.max(1, Math.round(c.barHeight));
    const bgH = Math.max(0, Math.round(c.backgroundHeight));
    const nameH = c.showEntityName ? 9 : 0;
    const hpRow = (c.showCurrentHP || c.showMaxHP || c.showPercentage) ? 9 : 0;
    const dbgRow = debug ? 9 : 0;
    const hpY = Math.round(clamp(c.hpTextHeight * 0.35, 0, 14));
    const icons = [];
    if (c.showAttributes) { const k = kindOf(e); if (k) icons.push(ICON[k] || ICON.boss); }
    if (armor > 0) {
      let iron = armor % 5, dia = Math.floor(armor / 5);
      if (!c.groupArmor) { iron = armor; dia = 0; }
      for (let i = 0; i < Math.min(20, iron); i++) icons.push(ICON.iron);
      for (let i = 0; i < Math.min(8, dia); i++) icons.push(ICON.diamond);
    }
    const iconW = icons.length ? icons.length * 8 + 2 : 0;
    const W1 = Math.ceil(2 * halfSize + 2 * pad + iconW + 2);
    const H1 = Math.ceil(nameH + bgH + barH + pad + hpRow + dbgRow + hpY + 4);
    const cv = document.createElement('canvas'); cv.width = Math.max(4, W1 * 2); cv.height = Math.max(4, H1 * 2);
    const x = cv.getContext('2d'); x.scale(2, 2);
    const tc = rgbOf(c.textColor), txt = `rgb(${tc.join(',')})`;
    const barX = pad, barW = Math.max(4, 2 * halfSize);
    const bgTop = nameH;
    const barTop = nameH + bgH;
    // 底板
    if (c.drawBackground) { x.fillStyle = 'rgba(0,0,0,0.235)'; x.fillRect(0, bgTop, W1 - iconW, bgH + barH + pad); }
    // 名稱（官方 -halfSize / -4.5 位置，縮放 0.5）
    if (c.showEntityName && name) {
      x.font = '8px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'alphabetic';
      x.fillStyle = '#000'; x.fillText(name, W1 / 2 - iconW / 2 + 1, 7);
      x.fillStyle = txt; x.fillText(name, W1 / 2 - iconW / 2, 6);
    }
    // 血條：填色部分 + 黑色空段
    const col = barColor(hp, maxHp, boss, hostile, c.colorByType);
    const frac = clamp(hp / Math.max(hp, maxHp), 0, 1);
    x.fillStyle = 'rgba(0,0,0,0.5)'; x.fillRect(barX, barTop, barW, barH);
    x.fillStyle = `rgba(${col.join(',')},0.85)`; x.fillRect(barX, barTop, Math.max(0, Math.round(barW * frac)), barH);
    // HP 文字：左 當前值 / 右 最大值（粗體）/ 中 百分比
    const ty = barTop + barH + hpY + 8;
    x.font = '8px monospace'; x.textBaseline = 'alphabetic';
    const put = (s, px, align, bold) => {
      x.textAlign = align; x.font = (bold ? 'bold ' : '') + '8px monospace';
      x.fillStyle = '#000'; x.fillText(s, px + 1, ty + 1);
      x.fillStyle = txt; x.fillText(s, px, ty);
    };
    if (c.showCurrentHP) put(fmtHP(hp, c.decimalFormat), barX + 2, 'left', false);
    if (c.showMaxHP) put(fmtHP(maxHp, c.decimalFormat), barX + barW - 2, 'right', true);
    if (c.showPercentage) put(Math.floor(100 * hp / maxHp) + '%', barX + barW / 2, 'center', false);
    // F3 除錯 ID
    if (debug) {
      x.font = '7px monospace'; x.textAlign = 'left';
      x.fillStyle = '#FFE08A'; x.fillText('ID: "minecraft:' + String(e.type || '') + '"', barX + 2, ty + 9);
    }
    // 屬性／護甲圖示（官方 renderIcon，右側逐個排）
    if (icons.length && typeof ITEM_KEY !== 'undefined' && ui && typeof ui.itemIcon === 'function') {
      let ix = barX + barW + 2 + Math.round(c.iconOffsetX), iy = barTop - 2 + Math.round(c.iconOffsetY);
      for (const k of icons) {
        const id = ITEM_KEY[k];
        if (id === undefined) { ix += 8; continue; }
        try { const ic = ui.itemIcon(id); x.drawImage(ic, 0, 0, ic.width, ic.height, ix, iy, 8, 8); } catch (err) { }
        ix += 8;
      }
    }
    nt = { tex: r.tex2D(cv, false), w: W1, h: H1 };
    cache.set(key, nt);
    if (cache.size > 240) { const k0 = cache.keys().next().value, old = cache.get(k0); try { r.gl.deleteTexture(old.tex); } catch (e) { } cache.delete(k0); }
    return nt;
  }

  function draw(g, e, ip) {
    if (!shouldShowPlate(g, e)) return;
    const r = g.renderer, gl = r.gl, ui = g.ui;
    if (!r.progTex || !r.quadVao) return;
    const nt = barTex(r, ui, e);
    const c = ensure();
    const y = ip[1] + (e.h || 1.8) + c.heightAbove;
    const cam = r.camPos;
    const dx = cam[0] - ip[0], dz = cam[2] - ip[2], yaw = Math.atan2(dx, dz), dy = cam[1] - y;
    const pitch = Math.atan2(dy, Math.hypot(dx, dz));
    const s = 0.0267, m = M4.create(); // 官方 globalScale = 0.0267F
    M4.translate(m, ip[0], y, ip[2]); M4.rotY(m, yaw); M4.rotX(m, -pitch); M4.rotX(m, Math.PI / 2);
    M4.scale(m, nt.w * s / 2, 1, nt.h * s / 2);
    gl.useProgram(r.progTex.p);
    gl.uniformMatrix4fv(r.progTex.u.u_vp, false, r.vp); gl.uniformMatrix4fv(r.progTex.u.u_model, false, m);
    gl.uniform4f(r.progTex.u.u_color, 1, 1, 1, 1);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.disable(gl.CULL_FACE);
    gl.activeTexture(gl.TEXTURE0); gl.bindVertexArray(r.quadVao); gl.bindTexture(gl.TEXTURE_2D, nt.tex);
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_INT, 0);
    gl.depthMask(true); gl.disable(gl.BLEND); gl.enable(gl.CULL_FACE);
  }
  return {
    cfg: new Proxy({}, { get: (t, k) => ensure()[k], set: (t, k, v) => { ensure()[k] = v; save(); return true; } }),
    DEFAULTS, NAME_TAG_MODES, load, save, ensure, reset, enabled, isDraw, toggleDraw,
    shouldShowPlate, draw, barColor, fmtHP, kindOf, armorOf,
  };
})();
Neat.load();

// ---------------------------------------------------------------------------
// 設定屏：官方 general 分類 32 項（Cloth Config / NeoForge 配置屏風格的可捲動清單）
// ---------------------------------------------------------------------------
class NeatScreen extends MenuScreen {
  constructor(game, parent) {
    super(game, 'Neat 设置');
    this.parent = parent || null;
    this.titleY = 12;
    this.hot = []; this.scroll = 0; this.maxScroll = 0;
    this.layout();
  }
  layout() {
    const u = this.game.ui;
    this.listX = 6; this.listW = Math.min(340, u.w - 16);
    this.top = 30; this.bottom = u.h - 32; this.viewH = this.bottom - this.top;
  }
  rows() {
    const c = Neat.ensure(), g = this.game;
    const on = v => v ? '开' : '关';
    const R = [];
    const tip = (cn, key) => [cn, '官方字段：' + key];
    const toggle = (label, k, cn) => R.push({ type: 'btn', label: () => label + '：' + on(c[k]), tip: tip(cn, k), act: () => { c[k] = !c[k]; Neat.save(); } });
    const num = (label, k, min, max, step, fmt, cn) => R.push({
      type: 'slider', label: () => label + '：' + fmt(c[k]), tip: tip(cn, k),
      value: () => (c[k] - min) / (max - min),
      set: (v) => { let n = min + v * (max - min); n = step >= 1 ? Math.round(n / step) * step : Math.round(n / step) * step; c[k] = +clampN2(n, min, max).toFixed(3); Neat.save(); },
    });
    const choice = (label, k, arr, fmt, cn) => R.push({ type: 'btn', label: () => label + '：' + fmt(c[k]), tip: tip(cn, k),
      act: () => { c[k] = arr[(arr.indexOf(c[k]) + 1) % arr.length]; Neat.save(); } });
    const text = (label, k, title, field, validate, cn) => R.push({ type: 'btn', label: () => label + '：' + String(c[k]), tip: tip(cn, k),
      act: () => g.ui.open(new NeatTextScreen(g, this, k, title, field, validate)) });
    const list = (label, k, cn) => R.push({ type: 'btn', label: () => label + '：' + c[k].length + ' 项 [=]', tip: tip(cn, k),
      act: () => g.ui.open(new NeatBlacklistScreen(g, this)) });

    num('最大显示距离', 'maxDistance', 1, 64, 1, v => Math.round(v) + ' 格', '血条最远显示距离');
    num('无视线最大距离', 'maxDistanceWithoutLineOfSight', 1, 64, 1, v => Math.round(v) + ' 格', '超过此距离且被方块挡住就不显示');
    toggle('F1 时仍显示', 'renderInF1', '隐藏 HUD 后是否继续显示血条');
    num('头顶高度偏移', 'heightAbove', -1, 2, 0.05, v => (+v).toFixed(2), '血条相对生物头顶的高度');
    toggle('灰色底板', 'drawBackground', '是否绘制半透明背景板');
    num('底板留白', 'backgroundPadding', 0, 12, 1, v => Math.round(v), '背景板四周额外留白');
    num('底板高度', 'backgroundHeight', 0, 24, 1, v => Math.round(v), '背景板高度');
    num('血条高度', 'barHeight', 1, 12, 1, v => Math.round(v), '血条本身高度');
    num('血条半宽', 'plateSize', 8, 90, 1, v => Math.round(v), '血条宽度；名字较长时自动加宽');
    num('Boss 血条半宽', 'plateSizeBoss', 8, 140, 1, v => Math.round(v), 'Boss 专用宽度');
    toggle('显示生物属性图标', 'showAttributes', '节肢 / 不死 / 灾厄村民 / Boss 图示');
    toggle('显示护甲值', 'showArmor', '以铁 / 钻石胸甲图示显示护甲点');
    toggle('护甲图标分组', 'groupArmor', '每 5 点铁图示合成 1 个钻石图示');
    toggle('按类型上色', 'colorByType', 'Boss 紫 / 敌对红 / 友善绿；关闭则按血量 HSV 渐变');
    text('文字颜色', 'textColor', '文字颜色', '6 位十六进制（例：FFFF55）',
      v => /^[0-9a-fA-F]{6}$/.test(v) ? '' : '要 6 位十六进制，例如 FFFF55', 'HP / 名称文字颜色');
    num('HP 文字高度', 'hpTextHeight', -16, 48, 1, v => Math.round(v), 'HP 数字相对血条的垂直位置');
    toggle('显示最大血量', 'showMaxHP', '右侧粗体最大血量');
    toggle('显示当前血量', 'showCurrentHP', '左侧当前血量');
    toggle('显示血量百分比', 'showPercentage', '中间百分比');
    toggle('显示友善生物', 'showOnPassive', '被动生物血条');
    toggle('显示敌对生物', 'showOnHostile', '敌对生物血条（不含 Boss）');
    toggle('显示玩家', 'showOnPlayers', '其他玩家血条');
    toggle('显示 Boss', 'showOnBosses', 'Boss 血条');
    toggle('只显示准星目标', 'showOnlyFocused', '只对准星指向的生物显示');
    toggle('满血也显示', 'showFullHealth', '满血生物是否仍显示');
    toggle('F3 显示实体 ID', 'enableDebugInfo', 'F3 开启时血条上追加实体 ID');
    toggle('显示实体名称', 'showEntityName', '血条上方显示名称');
    choice('原版名牌行为', 'nameTagRenderBehavior', Neat.NAME_TAG_MODES,
      v => ({ ALWAYS: '总是显示', NEVER: '永不显示', WHEN_NO_HEALTHBAR: '有血条时隐藏' }[v] || v), '原版名牌何时显示');
    num('图标 X 偏移', 'iconOffsetX', -32, 32, 1, v => Math.round(v), '属性 / 护甲图示水平偏移');
    num('图标 Y 偏移', 'iconOffsetY', -32, 32, 1, v => Math.round(v), '属性 / 护甲图示垂直偏移');
    text('HP 数字格式', 'decimalFormat', 'HP 数字格式', 'DecimalFormat（例：#.## / 0.0）',
      v => /^[#0,\.]+$/.test(v) ? '' : '只可用 # 0 , . 组成', 'HP 数值的小数格式');
    list('实体黑名单', 'blacklist', '官方预设 7 种实体；用逗号分隔实体 ID');
    R.push({ type: 'btn', label: () => '显示开关按键：' + (typeof keyLabel === 'function' ? keyLabel(keyOf(g, 'neat.toggle')) : '未指定'),
      tip: ['官方 neat.keybind.toggle，默认未绑定', '点击打开原版按键绑定屏'],
      act: () => g.ui.open(new KeyBindsScreen(g, this)) });
    return R;
  }
  draw(ui) {
    const c = ui.ctx;
    ui.menuBackground();
    Font.draw(c, 'Neat 设置', this.listX + 2, 10, '#FFFFFF', true);
    ui.listBackground(this.top, this.bottom);
    this.hot = [];
    const R = this.rows();
    this.maxScroll = Math.max(0, R.length * 22 + 10 - this.viewH);
    this.scroll = clampN2(this.scroll, 0, this.maxScroll);
    c.save();
    c.beginPath(); c.rect(this.listX, this.top, this.listW, this.viewH); c.clip();
    let y = this.top + 4 - this.scroll;
    for (const r of R) {
      if (y + 20 > this.top - 2 && y < this.bottom + 2) {
        const w = this.listW - 10;
        if (r.type === 'slider') {
          ui.slider({ x: this.listX + 5, y, w, h: 20, value: r.value(), label: r.label, onChange: v => r.set(v) });
          this.hot.push({ x: this.listX + 5, y, w, h: 20, tip: r.tip });
        } else {
          const b = { x: this.listX + 5, y, w, h: 20, label: r.label() };
          ui.button(b);
          this.hot.push({ ...b, act: r.act, tip: r.tip });
        }
      }
      y += 22;
    }
    c.restore();
    if (this.maxScroll > 0) {
      const h = this.viewH, th = Math.max(20, h * h / (h + this.maxScroll));
      c.fillStyle = 'rgba(255,255,255,0.18)';
      c.fillRect(this.listX + this.listW - 3, this.top + (h - th) * (this.scroll / this.maxScroll), 3, th);
    }
    const by = ui.h - 26, cx = ui.w / 2;
    const btns = [
      { x: 6, y: by, w: 88, h: 20, label: '按键绑定', act: () => ui.open(new KeyBindsScreen(this.game, this)) },
      { x: cx - 50, y: by, w: 100, h: 20, label: '完成', act: () => this.back() },
      { x: ui.w - 94, y: by, w: 88, h: 20, label: '恢复默认', act: () => { Neat.reset(); ui.message('Neat：已恢复官方默认设置', '#55FF55'); } },
    ];
    for (const b of btns) { ui.button(b); this.hot.push({ x: b.x, y: b.y, w: b.w, h: b.h, act: b.act, tip: [] }); }
    for (const h of this.hot) if (h.tip && h.tip.length && ui.hit(h)) ui.tooltip(h.tip.map(t => ({ text: t })), ui.mouse.x, ui.mouse.y);
  }
  wheel(ui, dy) { this.scroll = clampN2(this.scroll + dy * (ui.dpr || 1) / Math.max(1, ui.scale), 0, this.maxScroll || 0); }
  modScrollDelta(dGui) { this.scroll = clampN2(this.scroll - dGui, 0, this.maxScroll || 0); }
  modScrollEnd() { }
  mouseDown(ui, mx, my, button) {
    if (button !== 0) return;
    for (let i = this.hot.length - 1; i >= 0; i--) {
      const h = this.hot[i];
      if (h.act && ui.hit(h, mx, my)) { try { Sound.init(); Sound.click(); } catch (e) { } h.act(); return; }
    }
  }
  back() { if (this.parent) this.game.ui.open(this.parent); else if (this.game.state === 'play') this.game.ui.close(); else this.game.ui.open(new TitleScreen(this.game)); }
  key(ui, ev) { if (ev.key === 'Escape') { this.back(); return true; } return false; }
}
const clampN2 = (v, a, b) => (v < a ? a : v > b ? b : v);

// ---------------------------------------------------------------------------
// 文字 / 黑名單編輯：一律用原版 FormScreen，唔用 window.prompt
// ---------------------------------------------------------------------------
class NeatTextScreen extends FormScreen {
  constructor(game, parent, key, title, label, validate) {
    super(game, title, parent);
    this.key = key; this.labelText = label; this.validate = validate;
    this.value = String(Neat.ensure()[key] || '');
    this.layout();
  }
  layout() {
    const cx = this.game.ui.w / 2, y = 72;
    this.fields = {};
    this.addField('value', cx - 120, y, 240, this.labelText, 120);
    this.widgets = [
      { x: cx - 120, y: y + 44, w: 116, h: 20, label: '完成', onClick: () => this.submit() },
      { x: cx + 4, y: y + 44, w: 116, h: 20, label: '返回', onClick: () => this.back() },
    ];
    this.focus('value');
  }
  submit() {
    const v = String(this.value || ''), err = this.validate ? this.validate(v) : '';
    if (err) { this.say(err, true); return; }
    const c = Neat.ensure(); c[this.key] = v; Neat.save();
    this.game.ui.hideInput(); this.game.ui.open(this.parent || new NeatScreen(this.game));
    this.game.ui.message('Neat：已更新 ' + this.key, '#55FF55');
  }
  drawExtra(ui) { this.drawFields(ui); }
  back() { this.game.ui.hideInput(); this.game.ui.open(this.parent || new NeatScreen(this.game)); }
  onEsc() { this.back(); return true; }
}
class NeatBlacklistScreen extends FormScreen {
  constructor(game, parent) {
    super(game, '实体黑名单', parent);
    this.value = Neat.ensure().blacklist.join(', ');
    this.layout();
  }
  layout() {
    const cx = this.game.ui.w / 2, y = 72;
    this.fields = {};
    this.addField('value', cx - 150, y, 300, '实体 ID，用逗号分隔（例：minecraft:cod, minecraft:shulker）', 600);
    this.widgets = [
      { x: cx - 150, y: y + 44, w: 96, h: 20, label: '完成', onClick: () => this.submit() },
      { x: cx - 50, y: y + 44, w: 96, h: 20, label: '官方预设', onClick: () => { this.value = Neat.DEFAULTS.blacklist.join(', '); this.game.ui.hideInput(); this.focus('value'); } },
      { x: cx + 50, y: y + 44, w: 100, h: 20, label: '返回', onClick: () => this.back() },
    ];
    this.focus('value');
  }
  submit() {
    const arr = String(this.value || '').split(/[,\n]/).map(s => s.trim()).filter(Boolean);
    if (arr.some(s => !/^[a-z0-9_.:-]+$/.test(s))) { this.say('实体 ID 只可用小写字母、数字、_ . : -', true); return; }
    const c = Neat.ensure(); c.blacklist = arr; Neat.save();
    this.game.ui.hideInput(); this.game.ui.open(this.parent || new NeatScreen(this.game));
    this.game.ui.message('Neat：黑名单 ' + arr.length + ' 项', '#55FF55');
  }
  drawExtra(ui) { this.drawFields(ui); }
  back() { this.game.ui.hideInput(); this.game.ui.open(this.parent || new NeatScreen(this.game)); }
  onEsc() { this.back(); return true; }
}

// ---------------------------------------------------------------------------
// 掛接
// ---------------------------------------------------------------------------
(() => {
  const _dm = Game.prototype.drawMob;
  Game.prototype.drawMob = function (e, ip, a, env, l) {
    const r = _dm.call(this, e, ip, a, env, l);
    if (window.Neat && Neat.enabled()) { try { Neat.draw(this, e, ip); } catch (err) { } }
    return r;
  };
})();
// 官方 name_tag_render_behavior：WHEN_NO_HEALTHBAR 時，有 Neat 血條就收起原版名牌
(() => {
  if (typeof Game.prototype.drawNameTag !== 'function') return;
  const _nt = Game.prototype.drawNameTag;
  Game.prototype.drawNameTag = function (e, ip, name, o) {
    const c = window.Neat && Neat.enabled() ? Neat.ensure() : null;
    if (c) {
      if (c.nameTagRenderBehavior === 'NEVER') return;
      if (c.nameTagRenderBehavior === 'WHEN_NO_HEALTHBAR' && Neat.shouldShowPlate(this, e)) return;
    }
    return _nt.call(this, e, ip, name, o);
  };
})();

window.Neat = Neat;
window.NeatScreen = NeatScreen;
window.NeatTextScreen = NeatTextScreen;
window.NeatBlacklistScreen = NeatBlacklistScreen;
