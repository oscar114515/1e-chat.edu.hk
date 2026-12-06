'use strict';
// ===========================================================================
// Zoomify (isXander) — 網頁版完整還原（對齊官方 isXander/Zoomify）
// 官方功能一覽：
//  · 縮放鍵（預設 C）按住縮放；獨立二次縮放鍵（預設 F6）
//  · 滾輪縮放（scrollZoom）
//  · 14 種過渡（Instant/Linear/Sine/Quad/Cubic/Exponential 系列），縮放入/出各自獨立選
//  · 過渡時間以「秒」控制（zoomTransitionTime），二次縮放時間更長
//  · Relative Sensitivity：縮放時按倍率降低鼠標靈敏度
//  · Relative View Bobbing：縮放時按比例減少視角搖晃
//  · Cinematic Camera：電影視角（鼠標/鏡頭平滑，似 OptiFine）
//  · Affect Hand FOV：手持物品是否跟隨縮放（官方預設關）
//  · Spyglass（望遠鏡）：none / 需手持 / 覆蓋
//  · Secondary Zoom：獨立縮放，含「隱藏 HUD」選項、更長縮放時間（內容創作者用）
//  · Show Zoom Percentage：HUD 顯示放大倍率
//  · Presets：恢復預設 / OptiFine 風格
//  · 開啟方式：/zoomify 指令 或 選項→Zoomify 設置…
// 設定存 localStorage。作者：isXander（詳情頁會標明）。
// ===========================================================================
const Zoomify = {
  cfg: null,
  held: false,            // 主縮放鍵（C）是否按住
  secHeld: false,         // 二次縮放鍵（F6）是否按住
  zoom: 0,                // 主縮放 0..1 線性進度
  secZoom: 0,             // 二次縮放 0..1 線性進度
  baseFov: 70,
  cinT: 0,                // 電影視角時間累積
  _last: 0,
  _g: null,
  _cinX: 0, _cinY: 0,     // 電影視角鼠標平滑緩衝
  DEFAULTS: {
    zoomKey: 'KeyC',
    secondaryZoomKey: 'KeyF6',
    defaultZoomFov: 28,
    secondaryZoomFov: 28,
    zoomInTransition: 'EASE_IN_CUBIC',
    zoomOutTransition: 'EASE_OUT_EXPONENTIAL',
    zoomTransitionTime: 0.3,
    scrollZoom: true,
    relativeSensitivity: true,
    relativeViewBobbing: true,
    cinematicCamera: false,
    affectHandFov: false,
    spyglass: 'none',
    secondaryHideHud: false,
    showPercentage: true,
  },
  // 官方 14 種過渡（與官方 Cloth Config 列表一致）
  TRANSITIONS: ['INSTANT', 'LINEAR', 'EASE_IN_SINE', 'EASE_OUT_SINE', 'EASE_IN_OUT_SINE',
    'EASE_IN_QUAD', 'EASE_OUT_QUAD', 'EASE_IN_OUT_QUAD',
    'EASE_IN_CUBIC', 'EASE_OUT_CUBIC', 'EASE_IN_OUT_CUBIC',
    'EASE_IN_EXPONENTIAL', 'EASE_OUT_EXPONENTIAL', 'EASE_IN_OUT_EXPONENTIAL'],
  TR_LABEL: {
    INSTANT: '瞬時', LINEAR: '線性', EASE_IN_SINE: '緩入正弦', EASE_OUT_SINE: '緩出正弦',
    EASE_IN_OUT_SINE: '緩入出正弦', EASE_IN_QUAD: '緩入二次', EASE_OUT_QUAD: '緩出二次',
    EASE_IN_OUT_QUAD: '緩入出二次', EASE_IN_CUBIC: '緩入三次', EASE_OUT_CUBIC: '緩出三次',
    EASE_IN_OUT_CUBIC: '緩入出三次', EASE_IN_EXPONENTIAL: '緩入指數', EASE_OUT_EXPONENTIAL: '緩出指數',
    EASE_IN_OUT_EXPONENTIAL: '緩入出指數',
  },
  SPY_LABEL: { none: '無', required: '需手持望遠鏡', override: '覆蓋望遠鏡' },
  PRESETS: {
    default: { defaultZoomFov: 28, secondaryZoomFov: 28, zoomInTransition: 'EASE_IN_CUBIC', zoomOutTransition: 'EASE_OUT_EXPONENTIAL', zoomTransitionTime: 0.3, scrollZoom: true, relativeSensitivity: true, relativeViewBobbing: true, cinematicCamera: false, affectHandFov: false, spyglass: 'none', secondaryHideHud: false, showPercentage: true },
    optifine: { defaultZoomFov: 30, secondaryZoomFov: 30, zoomInTransition: 'EASE_IN_EXPONENTIAL', zoomOutTransition: 'EASE_OUT_EXPONENTIAL', zoomTransitionTime: 0.25, scrollZoom: true, relativeSensitivity: true, relativeViewBobbing: true, cinematicCamera: false, affectHandFov: false, spyglass: 'none', secondaryHideHud: false, showPercentage: true },
  },
  load() {
    try { this.cfg = Object.assign({}, this.DEFAULTS, JSON.parse(localStorage.getItem('opusmc.zoomify') || '{}')); }
    catch (e) { this.cfg = Object.assign({}, this.DEFAULTS); }
  },
  save() { try { localStorage.setItem('opusmc.zoomify', JSON.stringify(this.cfg)); } catch (e) { } },
  ensure() { if (!this.cfg) this.load(); },
  key() { this.ensure(); return this.cfg.zoomKey; },
  secKey() { this.ensure(); return this.cfg.secondaryZoomKey; },
  // —— 狀態 ——
  setHeld(v) { this.ensure(); this.held = !!v; },
  setSecHeld(v) { this.ensure(); this.secHeld = !!v; },
  bindKey(code) { this.ensure(); this.cfg.zoomKey = code; this.save(); },
  bindSecKey(code) { this.ensure(); this.cfg.secondaryZoomKey = code; this.save(); },
  holdingSpyglass(g) {
    const gg = g || this._g;
    if (!gg || !gg.player || !gg.player.inv || !gg.player.inv.held) return false;
    const k = (typeof ITEMS !== 'undefined' && ITEMS[gg.player.inv.held.id]) ? ITEMS[gg.player.inv.held.id].key : null;
    return k === 'spyglass';
  },
  // 主縮放是否生效（已考慮望遠鏡模式）
  primaryHeld() {
    this.ensure();
    if (this.cfg.spyglass === 'required' && !this.holdingSpyglass()) return false;
    if (this.cfg.spyglass === 'override' && this.holdingSpyglass()) return true;
    return this.held;
  },
  secActive() { return this.secZoom > 0.0005; },
  // 模組開關（資源中心「加載」）：關閉時縮放、滾輪、HUD 全部停用
  enabled() { try { if (typeof Mods !== 'undefined' && !Mods.loadedFor('zoomify')) return false; } catch (e) { } return true; },
  active() { return this.enabled() && (this.primaryHeld() || this.secActive()); },
  cinematic() { this.ensure(); return this.cfg.cinematicCamera; },
  // 滾輪調倍率：dir -1 放大（fov 更小）/ +1 縮小；isSec 決定改邊個 fov
  adjustZoom(dir, isSec) {
    this.ensure();
    const cur = isSec ? this.cfg.secondaryZoomFov : this.cfg.defaultZoomFov;
    let v = Math.round(cur + dir * 2);
    v = Math.max(5, Math.min(70, v));
    if (isSec) this.cfg.secondaryZoomFov = v; else this.cfg.defaultZoomFov = v;
    this.save();
  },
  scrollInfo() {
    this.ensure();
    const isSec = this.secHeld;
    const active = this.enabled() && this.cfg.scrollZoom && (this.secHeld || this.primaryHeld());
    return { active, isSec };
  },
  // —— 每幀 tick ——
  tick(g) {
    this.ensure();
    this._g = g || this._g;
    if (g) this.baseFov = g.settings.fov;
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    let dt = this._last ? (now - this._last) / 1000 : 1 / 60;
    this._last = now;
    if (dt > 0.1) dt = 0.1;
    const approach = (cur, target, step) => cur < target ? Math.min(target, cur + step) : cur > target ? Math.max(target, cur - step) : cur;
    // 主縮放（過渡時間 zoomTransitionTime）
    const pTarget = this.primaryHeld() ? 1 : 0;
    this.zoom = approach(this.zoom, pTarget, dt / Math.max(0.02, this.cfg.zoomTransitionTime));
    // 二次縮放（時間更長，內容創作者用）
    const secTime = Math.max(0.02, this.cfg.zoomTransitionTime) * 2.5;
    const sTarget = this.secHeld ? 1 : 0;
    this.secZoom = approach(this.secZoom, sTarget, dt / secTime);
    if (this.active() && this.cfg.cinematicCamera) this.cinT += dt;
    // 電影視角：平滑鼠標緩衝
    this.applyCin(g);
  },
  pushCin(dx, dy) { this._cinX += dx; this._cinY += dy; },
  applyCin(g) {
    if (!this._cinX && !this._cinY) return;
    const k = 0.2;
    if (g && g.player) {
      g.player.yaw -= this._cinX * k;
      g.player.pitch = Math.max(-Math.PI / 2 + 0.001, Math.min(Math.PI / 2 - 0.001, g.player.pitch - this._cinY * k));
    }
    this._cinX *= (1 - k); this._cinY *= (1 - k);
    if (Math.abs(this._cinX) < 1e-5) this._cinX = 0;
    if (Math.abs(this._cinY) < 1e-5) this._cinY = 0;
  },
  // —— 過渡曲線 ——
  ease(name, t) {
    t = Math.max(0, Math.min(1, t));
    switch (name) {
      case 'INSTANT': return t >= 0.5 ? 1 : 0;
      case 'LINEAR': return t;
      case 'EASE_IN_SINE': return 1 - Math.cos((t * Math.PI) / 2);
      case 'EASE_OUT_SINE': return Math.sin((t * Math.PI) / 2);
      case 'EASE_IN_OUT_SINE': return -(Math.cos(Math.PI * t) - 1) / 2;
      case 'EASE_IN_QUAD': return t * t;
      case 'EASE_OUT_QUAD': return t * (2 - t);
      case 'EASE_IN_OUT_QUAD': return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      case 'EASE_IN_CUBIC': return t * t * t;
      case 'EASE_OUT_CUBIC': return 1 - Math.pow(-t + 1, 3);
      case 'EASE_IN_OUT_CUBIC': return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      case 'EASE_IN_EXPONENTIAL': return t === 0 ? 0 : Math.pow(2, 10 * t - 10);
      case 'EASE_OUT_EXPONENTIAL': return t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
      case 'EASE_IN_OUT_EXPONENTIAL':
        if (t === 0) return 0; if (t === 1) return 1;
        return t < 0.5 ? Math.pow(2, 20 * t - 10) / 2 : (2 - Math.pow(2, -20 * t + 10)) / 2;
      default: return t;
    }
  },
  // 回傳 fov 乘數（base → target 插值）
  factor() {
    this.ensure();
    const base = this.baseFov || 70;
    let z, target, inT, outT, heldNow;
    if (this.secActive()) {
      z = this.secZoom; target = this.cfg.secondaryZoomFov;
      inT = this.cfg.zoomInTransition; outT = this.cfg.zoomOutTransition; heldNow = this.secHeld;
    } else {
      z = this.zoom; target = this.cfg.defaultZoomFov;
      inT = this.cfg.zoomInTransition; outT = this.cfg.zoomOutTransition; heldNow = this.primaryHeld();
    }
    const trans = (z < (heldNow ? 1 : 0)) ? inT : outT;
    const eased = this.ease(trans, z);
    return (base * (1 - eased) + target * eased) / base;
  },
  // 鼠標靈敏度乘數（相對靈敏度開啟時 = 當前 fov / 基礎 fov，<1 即降低）
  sensitivityMult() { this.ensure(); return this.cfg.relativeSensitivity ? this.factor() : 1; },
  // 視角搖晃乘數
  bobMult() { this.ensure(); return this.cfg.relativeViewBobbing ? this.factor() : 1; },
  // 手持 FOV（影響手持 FOV 開啟且正在縮放時跟隨）
  handFov(fallback) { this.ensure(); return (this.cfg.affectHandFov && this.active()) ? fallback * this.factor() : fallback; },
  // 電影視角：縮放時鏡頭緩慢擺動
  cinOffset() {
    this.ensure();
    if (!this.cfg.cinematicCamera || !this.active()) return [0, 0];
    return [Math.sin(this.cinT * 0.35) * 0.025, Math.sin(this.cinT * 0.27 + 1.3) * 0.012];
  },
  shouldHideHud() {
    this.ensure();
    return this.secActive() && this.cfg.secondaryHideHud && this.secZoom > 0.5;
  },
  // HUD 百分比（放大倍率）
  drawHud(ui) {
    this.ensure();
    if (!this.enabled()) return;
    if (!this.cfg.showPercentage || (this.zoom < 0.01 && this.secZoom < 0.01)) return;
    const base = this.baseFov || 70;
    const mult = 1 / Math.max(0.01, this.factor());
    const c = ui.ctx;
    c.save();
    c.font = '13px "Minecraftia", monospace';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const txt = 'x' + mult.toFixed(1);
    const w = c.measureText(txt).width + 12;
    c.fillStyle = 'rgba(0,0,0,0.55)';
    c.fillRect(ui.w / 2 - w / 2, 6, w, 16);
    c.fillStyle = '#ffffff';
    c.fillText(txt, ui.w / 2, 15);
    c.restore();
  },
};
Zoomify.load();

// ---- 設定屏（對齊官方 Zoomify 設定項，原版風格）----
class ZoomifyScreen extends MenuScreen {
  constructor(game, parent) {
    super(game, 'Zoomify 设置');
    this.parent = parent || null;
    this.titleY = 20;
    this.binding = 0; // 0 無 / 1 主鍵 / 2 二次鍵
    this.layout();
  }
  layout() {
    const g = this.game, u = g.ui, cx = u.w / 2;
    const c = Zoomify.cfg;
    const onoff = (v) => v ? '开' : '关';
    const kl = (code) => (typeof keyLabel === 'function' ? keyLabel(code) : code);
    const left = cx - 160, right = cx + 10, w = 150, h = 18, gap = 22;
    const at = (i) => ({ x: (i % 2 ? right : left), y: 40 + Math.floor(i / 2) * gap, w, h });
    const trName = (k) => Zoomify.TR_LABEL[k] || k;
    const cycle = (arr, cur) => { const i = arr.indexOf(cur); return arr[(i + 1) % arr.length]; };
    this.widgets = [
      { ...at(0), label: () => this.binding === 1 ? '按下要绑定的按键…' : '缩放键：' + kl(c.zoomKey),
        tip: ['按住此键进行缩放'], onClick: () => { this.binding = this.binding === 1 ? 0 : 1; this.layout(); } },
      { ...at(1), label: () => this.binding === 2 ? '按下要绑定的按键…' : '二次缩放键：' + kl(c.secondaryZoomKey),
        tip: ['独立二次缩放（内容创作者用）'], onClick: () => { this.binding = this.binding === 2 ? 0 : 2; this.layout(); } },
      { slider: true, ...at(2), value: (c.defaultZoomFov - 5) / 40, label: () => '缩放视场角：' + Math.round(c.defaultZoomFov) + '°',
        onChange: (v) => { c.defaultZoomFov = Math.round(5 + v * 40); Zoomify.save(); } },
      { slider: true, ...at(3), value: (c.secondaryZoomFov - 5) / 40, label: () => '二次缩放视场角：' + Math.round(c.secondaryZoomFov) + '°',
        onChange: (v) => { c.secondaryZoomFov = Math.round(5 + v * 40); Zoomify.save(); } },
      { ...at(4), label: () => '缩小过渡：' + trName(c.zoomOutTransition),
        tip: ['14 种过场动画'], onClick: () => { c.zoomOutTransition = cycle(Zoomify.TRANSITIONS, c.zoomOutTransition); Zoomify.save(); this.layout(); } },
      { ...at(5), label: () => '放大过渡：' + trName(c.zoomInTransition),
        tip: ['14 种过场动画'], onClick: () => { c.zoomInTransition = cycle(Zoomify.TRANSITIONS, c.zoomInTransition); Zoomify.save(); this.layout(); } },
      { slider: true, ...at(6), value: (c.zoomTransitionTime - 0.05) / 1.95, label: () => '过渡时间：' + c.zoomTransitionTime.toFixed(2) + 's',
        tip: ['以秒控制缩放速度（入/出共用）'], onChange: (v) => { c.zoomTransitionTime = +(0.05 + v * 1.95).toFixed(2); Zoomify.save(); } },
      { ...at(7), label: () => '滚轮缩放：' + onoff(c.scrollZoom), onClick: () => { c.scrollZoom = !c.scrollZoom; Zoomify.save(); this.layout(); } },
      { ...at(8), label: () => '相对灵敏度：' + onoff(c.relativeSensitivity), tip: ['缩放时降低鼠标灵敏度'], onClick: () => { c.relativeSensitivity = !c.relativeSensitivity; Zoomify.save(); this.layout(); } },
      { ...at(9), label: () => '相对视角摇晃：' + onoff(c.relativeViewBobbing), tip: ['缩放时减少视角摇晃'], onClick: () => { c.relativeViewBobbing = !c.relativeViewBobbing; Zoomify.save(); this.layout(); } },
      { ...at(10), label: () => '电影视角：' + onoff(c.cinematicCamera), tip: ['镜头/鼠标平滑，似 OptiFine'], onClick: () => { c.cinematicCamera = !c.cinematicCamera; Zoomify.save(); this.layout(); } },
      { ...at(11), label: () => '影响手持FOV：' + onoff(c.affectHandFov), tip: ['关闭时手部不随缩放放大'], onClick: () => { c.affectHandFov = !c.affectHandFov; Zoomify.save(); this.layout(); } },
      { ...at(12), label: () => '望远镜：' + (Zoomify.SPY_LABEL[c.spyglass] || c.spyglass),
        tip: ['无 / 需手持 / 覆盖'], onClick: () => { c.spyglass = cycle(['none', 'required', 'override'], c.spyglass); Zoomify.save(); this.layout(); } },
      { ...at(13), label: () => '二次缩放隐藏HUD：' + onoff(c.secondaryHideHud), onClick: () => { c.secondaryHideHud = !c.secondaryHideHud; Zoomify.save(); this.layout(); } },
      { ...at(14), label: () => '显示缩放百分比：' + onoff(c.showPercentage), onClick: () => { c.showPercentage = !c.showPercentage; Zoomify.save(); this.layout(); } },
      { ...at(15), label: '预设 ▸', tip: ['恢复默认 / OptiFine 风格'], onClick: () => g.ui.open(new ZoomifyPresetScreen(g, this)) },
      { x: cx - 100, y: 40 + 9 * gap, w: 200, h: 20, label: '完成', onClick: () => {
        if (this.parent) g.ui.open(this.parent);
        else if (g.state === 'play') g.ui.close();
        else g.ui.open(new TitleScreen(g));
      } },
    ];
  }
  key(ui, ev) {
    if (this.binding) {
      ev.preventDefault();
      if (ev.code) {
        if (this.binding === 1) Zoomify.bindKey(ev.code);
        else if (this.binding === 2) Zoomify.bindSecKey(ev.code);
        this.binding = 0; this.layout();
      }
      return true;
    }
    if (ev.key === 'Escape' && this.onEsc) { this.onEsc(); return true; }
    return false;
  }
}

// ---- 預設選擇屏 ----
class ZoomifyPresetScreen extends MenuScreen {
  constructor(game, parent) {
    super(game, 'Zoomify 预设');
    this.parent = parent;
    this.titleY = 20;
    this.layout();
  }
  layout() {
    const g = this.game, u = g.ui, cx = u.w / 2;
    this.widgets = [
      { x: cx - 100, y: 60, w: 200, h: 20, label: '恢复默认', tip: ['重置为 Zoomify 默认设置'], onClick: () => { Object.assign(Zoomify.cfg, Zoomify.PRESETS.default); Zoomify.save(); g.ui.open(this.parent); } },
      { x: cx - 100, y: 88, w: 200, h: 20, label: 'OptiFine 风格', tip: ['模仿 OptiFine 缩放手感'], onClick: () => { Object.assign(Zoomify.cfg, Zoomify.PRESETS.optifine); Zoomify.save(); g.ui.open(this.parent); } },
      { x: cx - 100, y: 124, w: 200, h: 20, label: '返回', onClick: () => g.ui.open(this.parent) },
    ];
  }
}
