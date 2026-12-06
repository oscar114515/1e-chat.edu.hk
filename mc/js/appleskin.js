'use strict';
// ===========================================================================
// AppleSkin (squeek502) — 網頁版完整還原（對齊官方 squeek502/AppleSkin）
// 官方功能一覽：
//  · 飽食度疊加（Saturation Overlay）：食物條上方半透明黃色圖標，右起填充 saturation/2 個食物單位
//  · 消耗值暗色底層（Exhaustion Underlay）：食物條最右一格隨 exhaustion/4 漸暗，表示即將消耗一格
//  · 食物數值提示（Food Values）：tooltip 顯示 飢餓值 +X / 飽和度 +Y；Shift（高級提示框）顯示有效品質
//  · 手持食物預覽（Hunger Preview / Eating Animation）：手持食物時預覽進食後的食物條與飽食度
//  · 生命恢復預覽（Health Regen Preview）：飢餓值 ≥ 18 且生命未滿時，食物條右側顯示幽靈愛心
//  · 原版抖動（Vanilla Animation）：飽和度歸零時，疊加層跟隨原版食物條輕微抖動
//  · F3 調試屏：追加 食物等級 / 飽和度 / 消耗值 即時數值
//  · 設定：8 個開關 + 疊加層透明度（flashAlpha）
//  開啟方式：/appleskin 指令、選項 → AppleSkin 設置…、資源中心詳情頁「AppleSkin 設置…」
//  設定存 localStorage。作者：squeek502（詳情頁會標明）。
// ===========================================================================
const AppleSkin = {
  cfg: null,
  DEFAULTS: {
    showFoodValues: true,
    showSaturationOverlay: true,
    showExhaustion: true,
    showFoodEatingAnim: true,
    showHealthRegen: true,
    showVanillaAnim: true,
    showInF3: true,
    flashAlpha: 1.0,
  },
  load() {
    try { this.cfg = Object.assign({}, this.DEFAULTS, JSON.parse(localStorage.getItem('opusmc.appleskin') || '{}')); }
    catch (e) { this.cfg = Object.assign({}, this.DEFAULTS); }
    // 防呆：flashAlpha 合法範圍
    if (typeof this.cfg.flashAlpha !== 'number' || this.cfg.flashAlpha < 0.05 || this.cfg.flashAlpha > 1) this.cfg.flashAlpha = 1.0;
  },
  save() { try { localStorage.setItem('opusmc.appleskin', JSON.stringify(this.cfg)); } catch (e) { } },
  ensure() { if (!this.cfg) this.load(); },
  // 模組是否生效（跟隨資源中心 loaded 狀態；預設開）
  active() {
    this.ensure();
    try { if (typeof Mods !== 'undefined' && !Mods.loadedFor('appleskin')) return false; } catch (e) { }
    return true;
  },
  // —— 食物條 HUD 繪製（飽食度疊加 / 消耗值底層 / 手持預覽 / 回血預覽 / 原版抖動）——
  drawFoodBar(ui, p, g, hx, hy2, mount) {
    this.ensure();
    if (!this.active() || !this.cfg) return;
    const c = ui.ctx, cfg = this.cfg;
    if (mount) return; // 騎乘生物用愛心條，不畫食物疊加
    const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
    // 原版食物條抖動（飽和度歸零時）
    const foodY = (i) => {
      let y = hy2;
      if (cfg.showVanillaAnim && p.saturation <= 0 && g.tickCount % (p.food * 3 + 1) === 0) y += Math.round(Math.random() * 2 - 1);
      return y;
    };
    const fx = (i) => hx + 182 - 9 - i * 8; // i=0 為最右格
    // 1) 飽食度疊加（半透明 food 圖標，右起填充 saturation/2 食物單位）
    if (cfg.showSaturationOverlay) {
      const sat = clamp(p.saturation / 2, 0, 10); // 食物單位
      c.save();
      c.globalAlpha = 0.5 * cfg.flashAlpha;
      for (let i = 0; i < 10; i++) {
        const fill = clamp(sat - i, 0, 1);
        if (fill <= 0) continue;
        const x = fx(i), y = foodY(i);
        if (fill >= 1) ui.sprite('food_full', x, y);
        else ui.sprite('food_half', x, y);
      }
      c.restore();
    }
    // 2) 消耗值暗色底層（最右一格隨 exhaustion/4 漸暗）
    if (cfg.showExhaustion && p.food > 0) {
      const prog = clamp(p.exhaustion / 4, 0, 1);
      if (prog > 0.001) {
        const x = fx(0), y = foodY(0);
        c.save();
        c.globalAlpha = prog * 0.55 * cfg.flashAlpha;
        c.fillStyle = '#000000';
        c.fillRect(x, y, 9, 9);
        c.restore();
      }
    }
    // 3) 手持食物預覽（進食後預測狀態：半透明幽靈 food + 飽食度疊加）
    if (cfg.showFoodEatingAnim) {
      const held = (p.inv && p.inv.held) || (p.inv && p.inv.slots && p.inv.slots[40]);
      const d = held && ITEMS[held.id];
      if (d && d.food) {
        const newFood = Math.min(20, p.food + d.food[0]);
        const newSat = Math.min(newFood, p.saturation + d.food[1]);
        c.save();
        // 預測食物條（白色幽靈）
        c.globalAlpha = 0.28;
        for (let i = 0; i < 10; i++) {
          const fv = newFood - i * 2, x = fx(i), y = foodY(i);
          if (fv >= 2) ui.sprite('food_full', x, y);
          else if (fv >= 1) ui.sprite('food_half', x, y);
        }
        // 預測飽食度疊加
        const sat = clamp(newSat / 2, 0, 10);
        c.globalAlpha = 0.30 * cfg.flashAlpha;
        for (let i = 0; i < 10; i++) {
          const fill = clamp(sat - i, 0, 1);
          if (fill <= 0) continue;
          const x = fx(i), y = foodY(i);
          if (fill >= 1) ui.sprite('food_full', x, y);
          else ui.sprite('food_half', x, y);
        }
        c.restore();
      }
    }
    // 4) 生命恢復預覽（飢餓值 ≥ 18 且生命未滿：食物條右側幽靈愛心）
    if (cfg.showHealthRegen && p.food >= 18 && p.health < p.maxHealth) {
      const x = hx + 182 + 3, y = hy2;
      c.save();
      c.globalAlpha = 0.5;
      ui.sprite('heart_container', x, y);
      c.restore();
    }
  },
  // —— tooltip 食物數值（showFoodValues）——
  foodTooltipLines(st) {
    this.ensure();
    if (!this.cfg || !this.cfg.showFoodValues) return null;
    if (!st || !ITEMS[st.id] || !ITEMS[st.id].food) return null;
    const f = ITEMS[st.id].food; // [hunger, saturation]
    const adv = (typeof game !== 'undefined' && game && game.settings && game.settings.advTooltips);
    const out = [{ text: `食物: 饥饿值 +${f[0]}  饱和度 +${f[1]}`, color: '#AAAAAA' }];
    if (adv) out.push({ text: `有效品质: +${(f[0] * 2 + f[1]).toFixed(1)} 饱和度等值`, color: '#777777' });
    return out;
  },
  // —— F3 調試屏資訊（showInF3）——
  debugLines(p) {
    this.ensure();
    if (!this.cfg || !this.cfg.showInF3) return null;
    return [
      `AppleSkin: 食物 ${p.food}  饱和度 ${typeof p.saturation === 'number' ? p.saturation.toFixed(2) : p.saturation}  消耗 ${typeof p.exhaustion === 'number' ? p.exhaustion.toFixed(2) : p.exhaustion}`,
    ];
  },
};
AppleSkin.load();

// ---- 資源中心 / 選項開啟的設定屏（對齊官方 AppleSkin 設定項，原版風格） ----
class AppleSkinScreen extends MenuScreen {
  constructor(game, parent) {
    super(game, 'AppleSkin 设置');
    this.parent = parent || null;
    this.titleY = 20;
    this.layout();
  }
  layout() {
    const g = this.game, u = g.ui, cx = u.w / 2;
    const c = AppleSkin.cfg;
    const onoff = (v) => v ? '开' : '关';
    const left = cx - 170, right = cx + 10, w = 160, h = 18, gap = 24;
    const at = (i) => ({ x: (i % 2 ? right : left), y: 40 + Math.floor(i / 2) * gap, w, h });
    this.widgets = [
      { ...at(0), label: () => '食物数值提示：' + onoff(c.showFoodValues), tip: ['悬停食物显示饥饿值 / 饱和度'], onClick: () => { c.showFoodValues = !c.showFoodValues; AppleSkin.save(); this.layout(); } },
      { ...at(1), label: () => '饱食度叠加：' + onoff(c.showSaturationOverlay), tip: ['食物条上方半透明黄色叠加'], onClick: () => { c.showSaturationOverlay = !c.showSaturationOverlay; AppleSkin.save(); this.layout(); } },
      { ...at(2), label: () => '消耗值暗色底层：' + onoff(c.showExhaustion), tip: ['食物条最右一格随消耗值渐暗'], onClick: () => { c.showExhaustion = !c.showExhaustion; AppleSkin.save(); this.layout(); } },
      { ...at(3), label: () => '手持食物预览：' + onoff(c.showFoodEatingAnim), tip: ['手持食物预览进食后状态'], onClick: () => { c.showFoodEatingAnim = !c.showFoodEatingAnim; AppleSkin.save(); this.layout(); } },
      { ...at(4), label: () => '生命恢复预览：' + onoff(c.showHealthRegen), tip: ['饥饿值充足时显示回血提示'], onClick: () => { c.showHealthRegen = !c.showHealthRegen; AppleSkin.save(); this.layout(); } },
      { ...at(5), label: () => '原版抖動动画：' + onoff(c.showVanillaAnim), tip: ['跟随原版食物条轻微抖动'], onClick: () => { c.showVanillaAnim = !c.showVanillaAnim; AppleSkin.save(); this.layout(); } },
      { ...at(6), label: () => 'F3 显示：' + onoff(c.showInF3), tip: ['F3 屏追加食物 / 饱和度 / 消耗值'], onClick: () => { c.showInF3 = !c.showInF3; AppleSkin.save(); this.layout(); } },
      { ...at(7), label: () => '恢复默认', tip: ['重置为 AppleSkin 默认设置'], onClick: () => { Object.assign(AppleSkin.cfg, AppleSkin.DEFAULTS); AppleSkin.save(); this.layout(); } },
      { slider: true, x: left, y: 40 + 4 * gap, w: right + w - left, h, value: (c.flashAlpha - 0.05) / 0.95,
        label: () => '叠加透明度：' + Math.round(c.flashAlpha * 100) + '%',
        tip: ['饱食度叠加 / 消耗值底层的透明度'], onChange: (v) => { c.flashAlpha = +(0.05 + v * 0.95).toFixed(2); AppleSkin.save(); } },
      { x: cx - 100, y: 40 + 5 * gap + 4, w: 200, h: 20, label: '完成', onClick: () => {
        if (this.parent) g.ui.open(this.parent);
        else if (g.state === 'play') g.ui.close();
        else g.ui.open(new TitleScreen(g));
      } },
    ];
  }
  key(ui, ev) { if (ev.key === 'Escape' && this.onEsc) { this.onEsc(); return true; } return false; }
}

// ---- 掛接 tooltip 食物數值（不修改 ui.js 本體，包裝 itemLines） ----
(() => {
  const _il = UI.prototype.itemLines;
  UI.prototype.itemLines = function (st) {
    const lines = _il.call(this, st);
    if (window.AppleSkin && AppleSkin.cfg && AppleSkin.cfg.showFoodValues && st && ITEMS[st.id] && ITEMS[st.id].food) {
      const al = AppleSkin.foodTooltipLines(st);
      if (al) {
        const idx = lines.findIndex((l) => l && /食物:/.test(l.text));
        const adv = (window.game && game.settings && game.settings.advTooltips);
        if (idx >= 0) { lines[idx] = al[0]; if (al[1] && adv) lines.splice(idx + 1, 0, al[1]); }
        else { lines.push(al[0]); if (al[1] && adv) lines.push(al[1]); }
      }
    }
    return lines;
  };
})();

// ---- 掛接 F3 調試屏（包裝 drawDebug） ----
(() => {
  const _dd = UI.prototype.drawDebug;
  UI.prototype.drawDebug = function () {
    _dd.call(this);
    if (window.AppleSkin && AppleSkin.cfg && AppleSkin.cfg.showInF3 && this.game && this.game.player) {
      const p = this.game.player, c = this.ctx;
      const dl = AppleSkin.debugLines(p);
      if (dl && dl.length) {
        let yy = this.h - 64;
        for (const s of dl) {
          const w = Font.width(s);
          c.fillStyle = 'rgba(80,80,80,0.55)'; c.fillRect(2, yy - 1, w + 2, 10);
          Font.draw(c, s, 3, yy, '#E0E0E0', false);
          yy += 10;
        }
      }
    }
  };
})();
