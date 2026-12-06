'use strict';
// ===========================================================================
// MTR DashboardScreen —— 照官方 fabric/.../screen/DashboardScreen.java 还原
//
// 用户回报的两个问题（都系我之前做错）：
//  1) 「列车控制台上面没有列车、列车／缆车循环／飞机三个控制台一模一样」
//     根因：官方 MTR 有 4 个 Dashboard 方块（Railway / Boat / Cable Car / Flight），
//     旧版 actionOf() 把四个 + brush + driver_key + node 全部塞进同一个
//     'dashboard'，四个图标亦系同一张 32×32 图；而且我自创咗 9 格开关
//     （车款轮换／编组／自动发车／闭塞／显示轨道／站台／PIDS／清空），
//     呢啲官方 MTR  Dashboard 根本冇。
//  2) 「加了很多原版没有 MTR 没有的东西」
//     根因：上一版用原版发射器 3×3 物品格去装自创功能，而官方 MTR 嘅
//     DashboardScreen 系「左侧 Stations / Routes / Depots 三分页 + 搜寻列表
//     + 右侧 WidgetMap（地图上有车）+ 底部官方按钮」。
//
// 依家：
//  · 四个 TransportMode 各有官方图标／标题／资料集，唔再一模一样。
//  · 左面板三分页 + 官方搜寻框（原版 FormScreen 文字框）。
//  · 右侧 WidgetMap 画真实线路、车站、以及**真实列车**（MTR.trains + posAt）。
//  · 底部按钮名同位照抄官方 DashboardScreen.java 第 71-94 行。
//  · 未移植嘅官方功能如实提示，唔扮完成；无自创开关、无 window.prompt。
// ===========================================================================

const MTR_DASH_MODES = {
  rail:   { cn: '铁路仪表板', en: 'Railway Dashboard',    icon: 'mtr_dashboard' },
  boat:   { cn: '船隻仪表板', en: 'Boat Dashboard',       icon: 'mtr_dashboard_2' },
  cable:  { cn: '缆车仪表板', en: 'Cable Car Dashboard',  icon: 'mtr_dashboard_3' },
  flight: { cn: '飞机仪表板', en: 'Flight Dashboard',     icon: 'mtr_dashboard_4' },
};

function mtrDashIcon(key) {
  try {
    const E = window.MTR_EXTRA;
    if (E && E.icons && E.icons[key]) return E.icons[key];
  } catch (e) { }
  return null;
}

// 官方 DashboardScreen 嘅 textFieldName：改名用原版 FormScreen 文字框
class MTRNameScreen extends FormScreen {
  constructor(game, parent, line) {
    super(game, '车站命名', parent);
    this.L = line || ((typeof MTR !== 'undefined' && MTR.lines[0]) || null);
    const L = this.L;
    this.station = L ? MTR.stationName(L) : '';
    this.line = L ? (L.name || '') : '';
    this.color = L ? (L.color || '#3A6EA5') : '#3A6EA5';
  }
  layout() {
    const cx = this.game.ui.w / 2, y = 62;
    this.fields = {};
    this.addField('station', cx - 110, y, 220, '车站名称', 24, (v) => v.slice(0, 24));
    this.addField('line', cx - 110, y + 44, 220, '线路名称', 24, (v) => v.slice(0, 24));
    this.addField('color', cx - 110, y + 88, 220, '线路颜色 #rrggbb', 7, (v) => v.slice(0, 7));
    this.widgets = [
      { x: cx - 110, y: y + 128, w: 108, h: 20, label: '完成', onClick: () => this.submit() },
      { x: cx + 2, y: y + 128, w: 108, h: 20, label: '返回', onClick: () => this.back() },
    ];
    this.focus('station');
  }
  submit() {
    const L = this.L || ((typeof MTR !== 'undefined' && MTR.lines[0]) || null);
    if (!L) { this.say('仲未铺轨道，冇得改站名', true); return; }
    const g = this.game;
    if (this.station) { L.stationName = this.station; if (L.plat) L.plat.name = this.station; }
    if (this.line) L.name = this.line;
    if (/^#[0-9a-fA-F]{6}$/.test(this.color || '')) L.color = this.color;
    else if (this.color) { this.say('颜色要 #rrggbb 格式（例如 #3A6EA5）', true); return; }
    try { MTR.dropFacilities(g.renderer, L); } catch (e) { }
    MTR.save();
    g.ui.hideInput();
    g.ui.open(this.parent || new MTRDashboardScreen(g));
    g.ui.message('MTR：已更新 ' + MTR.stationName(L), '#7CD4FF');
  }
  drawExtra(ui) { this.drawFields(ui); }
  back() { this.game.ui.hideInput(); this.game.ui.open(this.parent || new MTRDashboardScreen(this.game)); }
  onEsc() { this.back(); return true; }
}

// 官方 EditDepotScreen：改名／綁線路／發車位置，一律用原版 FormScreen 文字框，唔用 window.prompt
class MTRDepotScreen extends FormScreen {
  constructor(game, parent, depot) {
    super(game, depot ? '編輯車廠' : '新增車廠', parent || null);
    this.depot = depot || null;
    const M = (typeof MTR !== 'undefined') ? MTR : null;
    const lines = (M && M.lines) || [];
    this.name = depot ? depot.name : ('車廠 ' + ((M && M.depots.length || 0) + 1));
    this.lineId = depot ? String(depot.line) : (lines[0] ? String(lines[0].id) : '1');
    this.s = depot ? String(depot.s) : '36';
  }
  layout() {
    const cx = this.game.ui.w / 2, y = 62;
    this.fields = {};
    this.addField('name', cx - 110, y, 220, '車廠名稱', 24, (v) => v.slice(0, 24));
    this.addField('line', cx - 110, y + 44, 220, '所屬線路 ID', 8, (v) => v.slice(0, 8));
    this.addField('s', cx - 110, y + 88, 220, '發車位置（格）', 8, (v) => v.slice(0, 8));
    const W = [
      { x: cx - 110, y: y + 128, w: 108, h: 20, label: '完成', onClick: () => this.submit() },
      { x: cx + 2, y: y + 128, w: 108, h: 20, label: '返回', onClick: () => this.back() },
    ];
    if (this.depot) W.push({ x: cx - 110, y: y + 154, w: 220, h: 20, label: '刪除車廠', onClick: () => this.del() });
    this.widgets = W;
    this.focus('name');
  }
  submit() {
    const g = this.game, M = MTR;
    const line = Number(this.lineId), s = Number(this.s);
    if (!M.lines.some((L) => L.id === line)) { this.say('冇呢條線路 ID', true); return; }
    if (!Number.isFinite(s) || s < 0) { this.say('發車位置要係數字', true); return; }
    if (this.depot) M.updateDepot(g, this.depot.id, { name: this.name, line, s });
    else M.addDepot(g, { name: this.name, line, s });
    g.ui.hideInput();
    g.ui.open(this.parent || new MTRDashboardScreen(g));
    g.ui.message('MTR：車廠「' + this.name + '」已儲存', '#7CD4FF');
  }
  del() {
    const g = this.game;
    MTR.removeDepot(g, this.depot.id);
    g.ui.hideInput();
    g.ui.open(this.parent || new MTRDashboardScreen(g));
    g.ui.message('MTR：車廠已刪除', '#FFB86B');
  }
  drawExtra(ui) { this.drawFields(ui); }
  back() { this.game.ui.hideInput(); this.game.ui.open(this.parent || new MTRDashboardScreen(this.game)); }
  onEsc() { this.back(); return true; }
}

class MTRDashboardScreen extends FormScreen {
  constructor(game, mode, parent) {
    const M = MTR_DASH_MODES[mode] || MTR_DASH_MODES.rail;
    super(game, M.cn + '   ·   ' + M.en, parent || null);
    this.mode = MTR_DASH_MODES[mode] ? mode : 'rail';
    this.tab = 'STATIONS';        // 官方 SelectedTab.STATIONS / ROUTES / DEPOTS
    this.q = '';                  // 官方 MinecraftClientData.DASHBOARD_SEARCH
    this.sel = -1;
    this.scroll = 0;
    this.zoom = 1;
    this.topView = true;          // 官方 buttonMapTopView / buttonMapCurrentY
    this.titleY = 12;
    this.bgDim = 0.72;
    this.blurBg = false;
    this.rows = [];
    this.mapR = { x: 0, y: 0, w: 0, h: 0 };
    this.layout();
  }

  get M() { return MTR_DASH_MODES[this.mode]; }
  get railOnly() { return this.mode !== 'rail'; }

  // ------------------------------------------------------------- 官方资料集
  data() {
    const out = [];
    if (typeof MTR === 'undefined') return out;
    const lines = MTR.lines || [];
    if (this.tab === 'STATIONS') {
      for (const L of lines) {
        const st = (L.nodes || []).filter((n) => n && n.station);
        if (st.length) out.push({ name: MTR.stationName(L), color: L.color || '#2f6fb5',
          sub: st.length + ' 个站台 · ' + (L.len || 0).toFixed(0) + ' 格', L });
        else if (L.plat) out.push({ name: MTR.stationName(L), color: L.color || '#2f6fb5',
          sub: '站台已建 · ' + (L.len || 0).toFixed(0) + ' 格', L });
      }
    } else if (this.tab === 'ROUTES') {
      for (const L of lines) out.push({ name: L.name || ('线路 ' + L.id), color: L.color || '#2f6fb5',
        sub: (L.len || 0).toFixed(0) + ' 格 · ' + (L.speed || 0) + ' km/h · ' + (L.nodes || []).length + ' 控制点', L });
    } else {
      // 官方 Depots：車廠資料（名稱／所屬線路／發車位置），由 Dashboard 新增／編輯／刪除
      for (const d of (MTR.depots || [])) {
        const L = MTR.lines.find((x) => x.id === d.line);
        out.push({ name: d.name, color: '#E8A33D',
          sub: (L ? (L.name || ('線路 ' + L.id)) : ('線路 ' + d.line)) + ' · 發車 s=' + d.s, d });
      }
    }
    const q = String(this.q || '').trim().toLowerCase();
    return q ? out.filter((d) => String(d.name).toLowerCase().indexOf(q) >= 0) : out;
  }

  // --------------------------------------------------------------- 版面
  layout() {
    const u = this.game.ui;
    const PW = Math.max(150, Math.min(240, Math.floor(u.w * 0.30)));
    const top = 28, bottom = u.h - 68;   // 底部两行官方按钮
    this.PW = PW;
    this.mapR = { x: PW + 8, y: top, w: Math.max(80, u.w - PW - 16), h: Math.max(80, bottom - top - 8) };
    this.listR = { x: 8, y: top + 46, w: PW - 16, h: Math.max(40, bottom - top - 52) };

    // 官方搜寻框（textField：原版文字输入框）
    this.fields = {};
    this.addField('q', 8, top + 20, PW - 16, '搜寻', 40, (v) => { this.sel = -1; return v; });

    const tabW = Math.floor((PW - 16) / 3);
    const tabY = top;
    const mk = (i, key, label) => ({
      x: 8 + i * tabW, y: tabY, w: tabW - 2, h: 18, label,
      blue: this.tab === key,
      tip: [key === 'STATIONS' ? '车站列表（官方 SelectedTab.STATIONS）' : key === 'ROUTES' ? '线路列表（官方 SelectedTab.ROUTES）' : '车厂列表（官方 SelectedTab.DEPOTS）'],
      onClick: () => { this.tab = key; this.sel = -1; this.layout(); },
    });
    this.tabs = [
      mk(0, 'STATIONS', '车站'), mk(1, 'ROUTES', '线路'), mk(2, 'DEPOTS', '车厂'),
    ];

    // 底部按钮：名同位照抄官方 DashboardScreen.java 第 71-94 行。
    // 分两行摆，全部都要出现，唔好再用视窗阔度做「窄画面就收起」嘅判断：
    // layout() 喺 constructor 跑嗰阵 ui.w 可能仲未初始化，会误判成窄画面。
    const S = 18, row1 = u.h - 58, row2 = u.h - 36;
    const W = this.tabs || [];
    const add = (x, y, w, label, tip, onClick, enabled) => W.push({ x, y, w, h: S, label, tip, onClick, enabled: enabled !== false });
    add(8, row1, 76, '新增车站', ['官方 GUI_MTR_ADD_STATION：喺附近轨道起车站设施'], () => this.addStation());
    add(88, row1, 76, '新增线路', ['官方 GUI_MTR_ADD_ROUTE'], () => this.addRoute());
    add(168, row1, 76, '新增车厂', ['官方 GUI_MTR_ADD_DEPOT：用原版 FormScreen 建立車廠'], () => this.addDepot());
    add(248, row1, 60, '完成', ['官方 gui.done：关闭仪表板'], () => this.back());
    // 右侧：官方 buttonZoomIn / buttonZoomOut / buttonMapTopView / buttonMapCurrentY
    const rx = Math.max(320, u.w - 8);
    add(rx - 40, row1, 20, '+', ['官方 buttonZoomIn'], () => { this.zoom = Math.min(8, this.zoom * 1.4); });
    add(rx - 62, row1, 20, '−', ['官方 buttonZoomOut'], () => { this.zoom = Math.max(0.4, this.zoom / 1.4); });
    add(rx - 130, row1, 66, '俯视图', ['官方 buttonMapTopView'], () => { this.topView = true; });
    add(rx - 198, row1, 66, '当前高度', ['官方 buttonMapCurrentY'], () => { this.topView = false; });
    // 第二行：官方 buttonRailActions / buttonOptions / buttonTransportSystemMap / buttonResourcePackCreator
    add(rx - 102, row2, 100, '资源包制作', ['官方 buttonResourcePackCreator：本网页版未移植'], () => this.notPorted('Resource Pack Creator'));
    add(rx - 196, row2, 92, '系统地图', ['官方 buttonTransportSystemMap：本网页版未移植'], () => this.notPorted('Transport System Map'));
    add(rx - 258, row2, 60, '选项', ['官方 buttonOptions：本网页版未移植'], () => this.notPorted('Config / Options'));
    add(rx - 344, row2, 84, '轨道操作', ['官方 buttonRailActions：本网页版未移植'], () => this.notPorted('Rail Actions'));
    this.widgets = W;
  }

  notPorted(name) {
    this.game.ui.message('MTR：' + name + ' 系官方 MTR 功能，本网页版未移植（唔会扮做完）', '#FFB86B');
  }
  addStation() {
    const g = this.game, p = g.player;
    if (typeof MTR === 'undefined' || !MTR.lines.length) { g.ui.message('MTR：先铺一条线，再用轨道铺设器标车站', '#FF8888'); return; }
    const at = [p.pos[0] + 0.5, p.pos[1] + 1, p.pos[2] + 0.5];
    let msg;
    try { msg = MTR.buildStation(g, at, 1); } catch (e) { msg = '附近冇可用轨道，先用轨道铺设器铺轨'; }
    MTR.save(); g.ui.message('MTR：' + msg, '#7CD4FF');
  }
  addRoute() {
    const g = this.game;
    if (typeof MTR === 'undefined') return;
    const L = MTR.newLine();
    MTR.save();
    g.ui.message('MTR：已新增 ' + (L.name || '线路') + '，用轨道铺设器右键逐点铺轨', '#7CD4FF');
  }
  addDepot() {
    const g = this.game;
    if (typeof MTR === 'undefined' || !MTR.lines.length) { g.ui.message('MTR：先铺一条线，再建车厂', '#FF8888'); return; }
    g.ui.open(new MTRDepotScreen(g, this, null));
  }

  // --------------------------------------------------------------- 绘制
  drawExtra(ui) {
    const c = ui.ctx, u = this.game.ui;
    // 左面板（官方 PANEL_WIDTH）
    c.fillStyle = 'rgba(16,18,22,0.82)'; c.fillRect(0, 26, this.PW, u.h - 26);
    c.fillStyle = '#2A2F38'; c.fillRect(this.PW, 26, 2, u.h - 26);

    // DashboardList：官方一列一列、带颜色方块
    const R = this.listR, rows = this.data();
    this.rows = [];
    c.save(); c.beginPath(); c.rect(R.x, R.y, R.w, R.h); c.clip();
    if (this.railOnly) {
      Font.draw(c, this.M.cn, R.x + 3, R.y + 4, '#FFD479');
      Font.draw(c, '官方有呢个 TransportMode，', R.x + 3, R.y + 20, '#C8C8C8');
      Font.draw(c, '但本网页版只移植铁路载具。', R.x + 3, R.y + 32, '#C8C8C8');
      Font.draw(c, '唔会扮有船／缆车／飞机。', R.x + 3, R.y + 44, '#C8C8C8');
    } else if (!rows.length) {
      const t = this.tab === 'DEPOTS' ? '未有车厂：用「新增车厂」建立' :
        (this.tab === 'STATIONS' ? '未有车站：先铺轨再标车站' : '未有线路：用轨道铺设器铺一条');
      Font.draw(c, t, R.x + 3, R.y + 4, '#9AA0A8');
    } else {
      for (let i = 0; i < rows.length; i++) {
        const d = rows[i], y = R.y + i * 22 - this.scroll * 22;
        if (y + 20 < R.y || y > R.y + R.h) continue;
        this.rows.push({ i, y, d });
        const hov = ui.hit({ x: R.x, y, w: R.w, h: 20 }, ui.mouse.x, ui.mouse.y);
        c.fillStyle = i === this.sel ? 'rgba(70,120,190,0.75)' : hov ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.05)';
        c.fillRect(R.x, y, R.w, 20);
        c.fillStyle = d.color || '#2f6fb5'; c.fillRect(R.x + 3, y + 3, 5, 14);
        Font.draw(c, String(d.name).slice(0, 22), R.x + 12, y + 3, '#FFFFFF');
        Font.draw(c, String(d.sub || '').slice(0, 26), R.x + 12, y + 12, '#9AA0A8');
      }
    }
    c.restore();

    // 右侧 WidgetMap：真实线路 + 车站 + **真实列车**
    this.drawMap(ui);
    // 官方搜寻框
    this.drawFields(ui);
  }

  drawMap(ui) {
    const c = ui.ctx, R = this.mapR;
    c.fillStyle = 'rgba(10,14,20,0.90)'; c.fillRect(R.x, R.y, R.w, R.h);
    c.strokeStyle = '#3A4450'; c.lineWidth = 1; c.strokeRect(R.x + .5, R.y + .5, R.w - 1, R.h - 1);

    const M = (typeof MTR === 'undefined') ? null : MTR;
    const lines = M ? (M.lines || []) : [];
    const trains = M ? (M.trains || []) : [];
    const p = this.game.player;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    const addPt = (x, z) => { if (!isFinite(x) || !isFinite(z)) return; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); };
    for (const L of lines) for (const n of (L.nodes || [])) if (n) addPt(n[0], n[2]);
    if (p) addPt(p.pos[0], p.pos[2]);
    if (!isFinite(x0)) { x0 = p ? p.pos[0] - 32 : -32; x1 = x0 + 64; z0 = p ? p.pos[2] - 32 : -32; z1 = z0 + 64; }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const sc = Math.min(R.w / Math.max(24, x1 - x0), R.h / Math.max(24, z1 - z0)) * 0.86 * this.zoom;
    const PX = (x) => R.x + R.w / 2 + (x - cx) * sc;
    const PZ = (z) => R.y + R.h / 2 + (z - cz) * sc;

    // 线路（官方 WidgetMap 画 saved rails）
    for (const L of lines) {
      const N = L.nodes || [];
      if (N.length < 2) continue;
      c.strokeStyle = L.color || '#2f6fb5'; c.lineWidth = Math.max(1.5, 2 * this.zoom);
      c.beginPath();
      for (let i = 0; i < N.length; i++) {
        const n = N[i]; if (!n) continue;
        if (i === 0) c.moveTo(PX(n[0]), PZ(n[2])); else c.lineTo(PX(n[0]), PZ(n[2]));
      }
      c.stroke();
      for (const n of N) {
        if (!n || !n.station) continue;
        const x = PX(n[0]), z = PZ(n[2]);
        c.fillStyle = '#FFFFFF'; c.fillRect(x - 3, z - 3, 6, 6);
        c.fillStyle = L.color || '#2f6fb5'; c.fillRect(x - 2, z - 2, 4, 4);
      }
    }

    // 玩家
    if (p) {
      const x = PX(p.pos[0]), z = PZ(p.pos[2]);
      c.fillStyle = '#55FF88'; c.beginPath(); c.arc(x, z, 4, 0, Math.PI * 2); c.fill();
    }

    // **真实列车**：官方 DashboardScreen 嘅 WidgetMap 会显示车；旧版完全冇画
    let shown = 0;
    if (!this.railOnly) {
      for (const t of trains) {
        let q = null;
        try { q = M.posAt(t.line, t.s); } catch (e) { }
        if (!q) continue;
        const x = PX(q.x), z = PZ(q.z);
        if (x < R.x || x > R.x + R.w || z < R.y || z > R.y + R.h) continue;
        c.fillStyle = '#FFD84D'; c.fillRect(x - 5, z - 3, 10, 6);
        c.fillStyle = '#20242C'; c.fillRect(x - 3, z - 1, 2, 2); c.fillRect(x + 1, z - 1, 2, 2);
        Font.draw(c, (M.VEH_NAMES && M.VEH_NAMES[t.vehKey]) || '列车', x + 7, z - 4, '#FFE9A8');
        shown++;
      }
    }
    // 地图标题列：模式 + 真实车数，四个控制台唔再一模一样
    c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(R.x + 4, R.y + 4, R.w - 8, 18);
    Font.draw(c, '线路图 · ' + this.M.en, R.x + 9, R.y + 8, '#FFFFFF');
    Font.draw(c, this.railOnly ? '本网页版未移植此载具' : ('列车 ' + trains.length + ' 班（地图内 ' + shown + '） · 线路 ' + lines.length + ' 条'),
      R.x + R.w - 210, R.y + 8, '#B8C4D0');
  }

  // --------------------------------------------------------------- 输入
  mouseDown(ui, mx, my, button, shift) {
    if (button !== 0) return;
    const f = this.fields.q;
    if (f && mx >= f.x && mx < f.x + f.w && my >= f.y && my < f.y + f.h) { this.focus('q'); return; }
    for (const w of this.widgets) {
      if (w.enabled !== false && ui.hit(w, mx, my)) { Sound.init(); Sound.click(); w.onClick(); return; }
    }
    for (const r of this.rows) {
      if (mx >= this.listR.x && mx < this.listR.x + this.listR.w && my >= r.y && my < r.y + 20) {
        Sound.init(); Sound.click(); this.sel = r.i;
        if (this.tab === 'DEPOTS') this.game.ui.open(new MTRDepotScreen(this.game, this, r.d.d || null));
        else this.game.ui.open(new MTRNameScreen(this.game, this));
        return;
      }
    }
  }
  scrollWheel(ui, d) {
    const rows = this.data().length;
    const max = Math.max(0, rows - Math.floor(this.listR.h / 22));
    this.scroll = Math.max(0, Math.min(max, (this.scroll || 0) + (d > 0 ? 1 : -1)));
    return true;
  }
  back() { this.game.ui.hideInput(); if (this.parent) this.game.ui.open(this.parent); else this.game.ui.close(); }
  onEsc() { this.back(); return true; }
}

MTRDashboardScreen.prototype.scroll = 0;

window.MTRDashboardScreen = MTRDashboardScreen;
window.MTRNameScreen = MTRNameScreen;
window.MTRDepotScreen = MTRDepotScreen;
window.MTR_DASH_MODES = MTR_DASH_MODES;
