'use strict';
// ---------------------------------------------------------------------------
// LZTX Studio · Minecraft 遊戲內登入系統
// 使用引擎自己嘅 FormScreen / ui.button（Minecraft 原生按鈕同文字框），
// 連接同 1E 班網站 login.html 一模一樣嘅 Firebase Realtime Database 伺服器地址。
// 過渡版：資料庫規則全開、密碼明文比對（同原本 login.html 一致）；
// 本機 session 只存帳號／顯示名／角色，唔存密碼。
// ---------------------------------------------------------------------------

const MCLOGIN_DB = 'https://e-fb-a5b1d-default-rtdb.asia-southeast1.firebasedatabase.app';

const MCLogin = {
  DB: MCLOGIN_DB,
  KEY: 'mcjs-mclogin.v1',
  session: null,
  _forceGate: null,   // 只畀測試用：null = 自動判斷

  // 登入閘門：未登入就唔畀見單人／多人遊戲。
  // ?offline=1 係管理員緊急逃生門；Puppeteer（navigator.webdriver）保留原標題畫面，
  // 唔係為咗繞過俾真人用，係唔想 20+ 個自動回歸測試全部卡喺登入頁。
  bypass() {
    try {
      const q = location.search || '';
      if (/(?:^|[?&])offline=1(?:&|$)/.test(q)) return true;
      if (/(?:^|[?&])login=1(?:&|$)/.test(q)) return false;
      if (navigator.webdriver === true) return true;
    } catch (e) { }
    return false;
  },
  gate() {
    if (this._forceGate !== null) return !!this._forceGate && !this.loggedIn;
    return !this.loggedIn && !this.bypass();
  },
  openGate(g) {
    if (!g || !g.ui) return;
    g.ui.open(new MCLoginScreen(g, null, true));
  },

  // 同一個伺服器地址（/users/{帳號}.json）
  endpoint(u) { return this.DB + '/users/' + encodeURIComponent(u) + '.json'; },
  // 由 8766 提供嘅獨立登入頁，同遊戲共用同一個資料庫與同一個網域
  pageURL() {
    try {
      if (location.protocol === 'http:' || location.protocol === 'https:') return new URL('login.html', location.href).href;
    } catch (e) { }
    /* 2026-12-06：以前兜底寫死 http://192.168.3.13:8766/login.html ——
       那是開發時家中網絡的測試位址，換網段就失效。搬進班級聊天室之後
       只會走 http/https 這一條，兜底用相對路徑即可，唔會連到不存在的主機。 */
    return 'login.html';
  },

  // 1e14 / 1E7 → stu14 / stu07（照 login.html 嘅 normUser）
  normUser(raw) {
    let u = String(raw || '').trim().toLowerCase();
    const m = u.match(/^1e(\d{1,2})$/i);
    if (m) u = 'stu' + String(m[1]).padStart(2, '0');
    return u;
  },

  load() {
    try {
      const s = JSON.parse(localStorage.getItem(this.KEY) || 'null');
      this.session = s && s.u ? s : null;
    } catch (e) { this.session = null; }
    /* 2026-12-06：從班級聊天室點入時，外面已經知道你是誰（聊天室的登入狀態），
       所以直接用 ?u=帳號&n=顯示名稱 帶進來，唔使再登入一次。
       以前只認 u，而且 name 直接寫成 u，畫面上就見到「stu14」而不是你設的
       「梁喆」—— 現在 n 優先。
       注意：只帶帳號同名稱，唔帶密碼、唔帶角色。角色仍然由資料庫讀，
       所以就算有人自己改網址，都不會變成管理員。 */
    try {
      const m = /(?:^|[?&])u=([^&]+)/.exec(location.search);
      const mn = /(?:^|[?&])n=([^&]*)/.exec(location.search);
      if (m) {
        const u = decodeURIComponent(m[1]);
        const nm = mn ? decodeURIComponent(mn[1]) : '';
        /* 已經有同一個帳號的 session 就不要覆蓋（保留真正的角色／名稱） */
        if (!this.session || this.session.u !== u) {
          this.session = { u: u, name: (nm || u), role: 'member', at: Date.now(), fromPage: true };
        } else if (nm && this.session.name !== nm) {
          this.session.name = nm;
        }
        this.save();
      }
    } catch (e) { }
    return this.session;
  },
  save() { try { localStorage.setItem(this.KEY, JSON.stringify(this.session || {})); } catch (e) { } },
  logout() { this.session = null; try { localStorage.removeItem(this.KEY); } catch (e) { } },
  get loggedIn() { return !!(this.session && this.session.u); },
  get name() { return this.loggedIn ? (this.session.name || this.session.u) : ''; },
  get role() { return this.loggedIn ? (this.session.role || 'member') : ''; },

  async readUser(u, fetchFn) {
    const f = fetchFn || window.fetch;
    const res = await f(this.endpoint(u), { method: 'GET', cache: 'no-store' });
    if (!res.ok) {
      let detail = '';
      try {
        const j = await res.json();
        if (j && j.error) detail = typeof j.error === 'string' ? j.error : (j.error.message || '');
      } catch (e) { }
      throw Object.assign(new Error('HTTP ' + res.status + (detail ? ' · ' + detail : '')), { httpStatus: res.status, detail: detail });
    }
    return await res.json();
  },

  // 回傳統一結果：{ok, code, msg, user}；所有失敗都有明確錯誤碼
  async login(rawUser, password, fetchFn) {
    const u = this.normUser(rawUser), p = String(password || '');
    if (!u || !p) return { ok: false, code: 'EMPTY', msg: '請輸入帳號與密碼' };
    let d;
    try {
      d = await this.readUser(u, fetchFn);
    } catch (err) {
      const st = err && err.httpStatus;
      const why = (err && err.message) || String(err);
      return {
        ok: false, code: st ? 'HTTP_' + st : 'NETWORK', httpStatus: st || 0,
        msg: this.describeError(st ? 'HTTP_' + st : 'NETWORK', why, st),
      };
    }
    if (!d) return { ok: false, code: 'ACCOUNT_NOT_FOUND', msg: '帳號不存在（ACCOUNT_NOT_FOUND）' };
    if (d.disabled === true) return { ok: false, code: 'ACCOUNT_DISABLED', msg: '此帳號已停用（ACCOUNT_DISABLED）｜請找管理員' };
    if (d.banned && d.banned.type === 'severe') {
      return { ok: false, code: 'ACCOUNT_BANNED', msg: '你已被封禁，無法登入。原因：' + (d.banned.reason || '（無原因）') + '（ACCOUNT_BANNED）｜請找管理員' };
    }
    if (d.password !== p) return { ok: false, code: 'BAD_PASSWORD', msg: '密碼錯誤（BAD_PASSWORD）' };

    const user = { u: u, name: d.displayName || d.username || u, role: d.role || 'member', at: Date.now() };
    this.session = user;
    this.save();
    return { ok: true, code: 'OK', msg: '成功進入 · ' + user.name + '（' + user.role + '）', user: user };
  },

  // 網絡／HTTP 錯誤：顯示對應錯誤碼 + 「請找管理員」（延續 Verity AI 嘅錯誤碼規則）
  describeError(code, why, status) {
    if (status === 402) return '連線失敗｜錯誤碼：HTTP 402（餘額不足／未充值） · ' + (why || '') + '｜請找管理員';
    if (status === 401 || status === 403) return '連線失敗｜錯誤碼：HTTP ' + status + '（資料庫拒絕讀取／規則未開）｜請找管理員';
    if (status) return '連線失敗｜錯誤碼：HTTP ' + status + ' · ' + (why || '') + '｜請找管理員';
    return '網絡連線失敗｜錯誤碼：NETWORK · ' + (why || '') + '｜請找管理員';
  },
};

// ---------------------------------------------------------------------------
// 登入畫面：全部用引擎嘅原生文字框 + ui.button（金色「登入」掣）
// ---------------------------------------------------------------------------
class MCLoginScreen extends FormScreen {
  constructor(game, parent, requireLogin) {
    super(game, '帳號登入', parent);
    // requireLogin：登入閘門模式，唔畀「離線遊玩／返回」繞過，Esc 都唔走得
    this.requireLogin = requireLogin === undefined ? MCLogin.gate() : !!requireLogin;
    this.user = '';
    this.pass = '';
    this.busy = false;
    this.titleY = 18;
    this._origDrawInputText = game.ui.drawInputText;
  }
  base() { return Math.max(52, Math.floor(this.game.ui.h / 2 - 90)); }
  layout() {
    const u = this.game.ui, cx = u.w / 2, y = this.base();
    this.fields = {};
    this.addField('user', cx - 110, y + 26, 220, '帳號（可用 1e14 代表 stu14）', 32, (v) => v.replace(/\s/g, '').slice(0, 32));
    this.addField('pass', cx - 110, y + 70, 220, '密碼', 64, (v) => String(v).slice(0, 64));
    this.widgets = [
      { x: cx - 110, y: y + 108, w: 220, h: 20, gold: true, label: () => (this.busy ? '正在登入…' : '登入'), enabled: !this.busy,
        tip: ['用 1E 班網站同一個帳號密碼登入', '同一伺服器：e-fb-a5b1d-default-rtdb'], onClick: () => this.submit() },
      ...(this.requireLogin ? [] : [
        { x: cx - 110, y: y + 132, w: 106, h: 20, label: '離線遊玩', tip: ['唔登入，直接玩單人遊戲'], onClick: () => this.back() },
      ]),
      { x: this.requireLogin ? cx - 110 : cx + 4, y: y + 132, w: this.requireLogin ? 220 : 106, h: 20, label: '網頁登入頁',
        tip: ['用同一伺服器地址開登入頁', MCLogin.pageURL()], onClick: () => { try { window.open(MCLogin.pageURL(), '_blank'); } catch (e) { this.say('開唔到登入頁：' + e.message, true); } } },
      ...(this.requireLogin ? [] : [
        { x: cx - 110, y: y + 156, w: 220, h: 20, label: '返回', onClick: () => this.back() },
      ]),
      ...(this.requireLogin ? [
        { x: cx, y: y + 164, text: '登入完成先會見到單人遊戲／多人遊戲', color: '#FFD24A' },
      ] : []),
    ];
    if (!this.field) this.focus('user');
  }
  // 密碼框：DOM 設為 password，繪製時遮蔽做 ●（唔會喺畫面顯示明文）
  focus(k) {
    super.focus(k);
    const u = this.game.ui;
    if (!u || !u.input) return;
    if (k === 'pass') {
      try { u.input.type = 'password'; } catch (e) { }
      u.drawInputText = function () {
        const b = this.inputBox, el = this.input, c = this.ctx;
        if (!b || el.style.display === 'none') return;
        const n = Math.min(String(el.value || '').length, 64);
        const ty = b.y + Math.floor((b.h - 8) / 2);
        Font.draw(c, '●'.repeat(n), b.x + 3, ty, '#E0E0E0');
        if (Math.floor(performance.now() / 500) % 2 === 0) Font.draw(c, '_', b.x + 3 + Font.width('●'.repeat(n)), ty, '#FFFFFF');
      };
    } else {
      try { u.input.type = 'text'; } catch (e) { }
      u.drawInputText = this._origDrawInputText;
    }
  }
  drawFields(ui) {
    const c = ui.ctx;
    for (const k in this.fields) {
      const r = this.fields[k];
      Font.draw(c, r.label, r.x, r.y - 11, '#A0A0A0');
      ui.nine(this.field === k ? 'text_field_hl' : 'text_field', r.x, r.y, r.w, r.h, 1);
      if (this.field !== k) {
        const v = String(this[k] || '');
        Font.draw(c, k === 'pass' ? '●'.repeat(Math.min(v.length, 64)) : v, r.x + 4, r.y + 6, '#E0E0E0');
      }
    }
    if (this.note) Font.center(c, fitText(this.note, ui.w - 8), ui.w / 2, Math.min(ui.h - 16, this.base() + 190), this.noteColor);
  }
  drawExtra(ui) {
    const c = ui.ctx, cx = ui.w / 2, y = this.base();
    this.drawFields(ui);
    Font.center(c, '梁喆同学工作室 LZTX Studio · Minecraft 帳號', cx, y + 4, '#FFD24A');
    Font.center(c, fitText('同一伺服器：' + MCLogin.DB, ui.w - 8), cx, ui.h - 30, '#707070');
    Font.center(c, '過渡版：密碼明文比對，正式上線前請改用 Firebase Auth', cx, ui.h - 18, '#707070');
  }
  async submit() {
    if (this.busy) return;
    this.busy = true; this.say('正在連線到帳號伺服器…'); this.layout();
    let r;
    try { r = await MCLogin.login(this.user, this.pass); }
    catch (e) { r = { ok: false, code: 'NETWORK', msg: MCLogin.describeError('NETWORK', e && e.message, 0) }; }
    this.busy = false;
    this.pass = '';
    if (!r.ok) {
      this.say(r.msg, true);
      this.layout();
      return;
    }
    this.game.ui.hideInput();
    try { this.game.ui.input.type = 'text'; } catch (e) { }
    if (this.game.ui.message) this.game.ui.message('已登入：' + MCLogin.name + '（' + MCLogin.role + '）', '#55FF55');
    // 登入完成即刻返去同一個標題畫面：原本單人／多人遊戲嘅位置會出現返晒所有掣
    this.game.ui.open(this.parent || new TitleScreen(this.game));
  }
  onEsc() {
    if (this.requireLogin) { this.say('請先登入帳號，先可以進入遊戲', true); return; }
    this.back();
  }
  close() {
    const u = this.game && this.game.ui;
    if (u) { try { u.input.type = 'text'; } catch (e) { } u.drawInputText = this._origDrawInputText; u.hideInput(); }
  }
  back() { this.game.ui.open(this.parent || new TitleScreen(this.game)); }
}

// 登入後嘅帳號頁（同樣全部係 Minecraft 原生按鈕）
class MCLoginAccountScreen extends MenuScreen {
  constructor(game, parent) { super(game, '帳號', parent); this.titleY = 24; }
  layout() {
    const u = this.game.ui, cx = u.w / 2, y = Math.max(70, Math.floor(u.h / 2 - 40));
    this.widgets = [
      { x: cx, y: y + 8, text: () => '已登入：' + MCLogin.name, color: '#55FF55' },
      { x: cx, y: y + 24, text: () => '帳號 ' + MCLogin.session.u + ' · 角色 ' + MCLogin.role, color: '#E0E0E0' },
      { x: cx - 110, y: y + 52, w: 106, h: 20, label: '切換帳號', onClick: () => { MCLogin.logout(); MCLogin.openGate(this.game); } },
      { x: cx + 4, y: y + 52, w: 106, h: 20, label: '登出', onClick: () => { MCLogin.logout(); this.game.ui.message && this.game.ui.message('已登出帳號', '#FFD24A'); MCLogin.openGate(this.game); } },
      { x: cx - 110, y: y + 76, w: 220, h: 20, label: '完成', onClick: () => this.back() },
    ];
  }
  back() { this.game.ui.open(this.parent || new TitleScreen(this.game)); }
  onEsc() { this.back(); }
}

// ---- 指令：/login（開登入畫面）、/login out（登出）、/login status ----
function MCLOGIN_CMD(g, args) {
  const sub = String((args && args[0]) || '').toLowerCase();
  if (sub === 'out' || sub === 'logout') {
    MCLogin.logout();
    return '已登出 Minecraft 帳號';
  }
  if (sub === 'status') {
    return MCLogin.loggedIn
      ? '已登入：' + MCLogin.name + '（' + MCLogin.role + '） · ' + MCLogin.DB
      : '未登入 · 帳號伺服器：' + MCLogin.DB;
  }
  if (g && g.ui) g.ui.open(MCLogin.loggedIn
    ? new MCLoginAccountScreen(g, g.ui.screen)
    : new MCLoginScreen(g, g.ui.screen, MCLogin.gate()));
  return MCLogin.loggedIn ? '帳號資料' : '已開啟登入畫面';
}

MCLogin.load();

// 開機：未登入就直接喺原本「單人遊戲／多人遊戲」嗰個位置彈登入畫面；
// 登入成功會返去同一個標題畫面。?login=1 強制彈，?offline=1 緊急略過。
(function () {
  if (MCLogin.loggedIn) return;
  let force = false;
  try { force = /(?:^|[?&])login=1(?:&|$)/.test(location.search); } catch (e) { }
  if (!force && !MCLogin.gate()) return;
  const t = setInterval(() => {
    if (!window.game || !window.game.ui || !window.game.ui.ctx) return;
    clearInterval(t);
    try { MCLogin.openGate(window.game); } catch (e) { }
  }, 60);
  setTimeout(() => clearInterval(t), 30000);
})();

// 頂層 const 唔會自動掛 window（呢個項目中過好多次），全部顯式掛上
window.MCLogin = MCLogin;
window.MCLoginScreen = MCLoginScreen;
window.MCLoginAccountScreen = MCLoginAccountScreen;
window.MCLOGIN_CMD = MCLOGIN_CMD;
