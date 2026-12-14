'use strict';
// ---------------------------------------------------------------------------
// LZTX Studio：Firebase 信令通道（替代 WebSocket 配对服务器）
//
// 它只做一件事：让房主和客人互相找到、交换 WebRTC 握手信息。
// 游戏数据（位置、方块、聊天）走 P2P 直连，完全不经过 Firebase。
//
// 数据结构（Firebase Realtime Database）：
//   opusmc/rooms/{邀请码}/host              { id, name, ts }        房主在线标记（断线自动删）
//   opusmc/rooms/{邀请码}/guests/{id}       { name, ts }            在场客人（断线自动删）
//   opusmc/rooms/{邀请码}/sig/{收件人id}/{pushId}  { from, d }      握手信箱（收到即删）
//
// 对外接口与 WebSocket 一样：onopen / onmessage / onclose / onerror / send / close / readyState
// 所以 p2p.js 只要把 new WebSocket(p2pUrl()) 换成 P2PSignal.connect()，其余逻辑不用改。
// ---------------------------------------------------------------------------

const SIGNAL_ICE = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
  relayOnly: false,
};

const SIGNAL_ROOT = 'opusmc/rooms';
// 大厅索引：每间开着的房在这里留一条，别人的「多人游戏」列表靠它显示
//   opusmc/lobby/{邀请码}  { code, name, world, players, max, ts }
// 在线名单：打开网页版的人在这里留一条（不看房也能看见谁在线）
//   opusmc/presence/{名字}  { name, ts }
const LOBBY_ROOT = 'opusmc/lobby';
const PRESENCE_ROOT = 'opusmc/presence';
const LOBBY_TTL = 70000;   // 超过这个时间没心跳就当房间没了

// 把 Firebase 的英文报错翻成能看懂的话
function sigReason(e) {
  const raw = String((e && (e.message || e.code)) || e || '');
  if (/permission_denied|Permission denied|PERMISSION_DENIED/i.test(raw)) {
    return '联机服务还没开权限：请到 Firebase 控制台 → Realtime Database → 规则，把 opusmc 放行';
  }
  if (/network|unavailable|timeout|offline/i.test(raw)) return '连不上联机服务：检查一下网络（或代理/VPN）';
  return raw || '联机服务出错了';
}
const sigNormCode = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
const sigRid = () => {
  const b = new Uint8Array(6);
  crypto.getRandomValues(b);
  return Array.from(b).map((x) => x.toString(16).padStart(2, '0')).join('');
};

// 一条「像 WebSocket 一样」的信令连接
class SignalSocket {
  constructor() {
    this.readyState = 0;          // 0 连接中 / 1 已连 / 3 已关
    this.onopen = null;
    this.onmessage = null;
    this.onclose = null;
    this.onerror = null;
    this.role = null;
    this.code = null;
    this.me = null;
    this.hostId = null;
    this._db = null;
    this._room = null;
    this._subs = [];              // [ref, event, cb] —— close 时统一 off
    this._closed = false;
  }

  // ---- 内部工具 ----
  _emit(obj) {
    if (this._closed) return;
    try { this.onmessage && this.onmessage({ data: JSON.stringify(obj) }); }
    catch (e) { console.warn('signal emit', e); }
  }

  _listen(ref, event, cb) {
    ref.on(event, cb);
    this._subs.push([ref, event, cb]);
  }

  _shut() {
    for (const [ref, event, cb] of this._subs) { try { ref.off(event, cb); } catch (e) { } }
    this._subs = [];
    if (this._beat) { clearInterval(this._beat); this._beat = null; }
    this.readyState = 3;
  }

  // ---- 生命周期 ----
  boot() {
    try {
      const db = P2PSignal.db();
      this._db = db;
      this.readyState = 1;
      setTimeout(() => { if (!this._closed) this.onopen && this.onopen(); }, 0);
    } catch (e) {
      this.readyState = 3;
      setTimeout(() => { this.onerror && this.onerror(e); }, 0);
    }
  }

  close() {
    if (this._closed) return;
    this._closed = true;
    this._shut();
    // 房主关房：整棵树删掉（客人监听 host 消失，会收到 closed）；大厅条目也一起撤掉
    if (this.role === 'host' && this._room) {
      try { this._room.remove(); } catch (e) { }
      if (this._lobby) { try { this._lobby.remove(); } catch (e) { } }
    }
    // 客人离开：删掉自己的在场标记
    if (this.role === 'guest' && this._room && this.me) {
      try { this._room.child('guests/' + this.me).remove(); } catch (e) { }
    }
    setTimeout(() => { this.onclose && this.onclose({}); }, 0);
  }

  // ---- 发送（与 WebSocket.send 同签名，收 JSON 字符串）----
  async send(raw) {
    let m;
    try { m = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return; }
    if (!m || !m.t) return;
    try {
      if (m.t === 'host') return await this._host(m);
      if (m.t === 'join') return await this._join(m);
      if (m.t === 'signal') return await this._signal(m);
      if (m.t === 'leave') return await this._kick(m);
    } catch (e) {
      console.warn('signal send', e);
      this._emit({ t: 'error', reason: sigReason(e) });
    }
  }

  // ---- 房主开房间 ----
  async _host(m) {
    const code = sigNormCode(m.code);
    if (code.length < 6) { this._emit({ t: 'error', reason: '邀请码太短' }); return; }
    this.role = 'host';
    this.code = code;
    this.me = sigRid();

    const room = this._room = this._db.ref(SIGNAL_ROOT + '/' + code);

    // 若这个码上还挂着上次没清干净的旧房主，先确认是不是「活的」
    const oldHost = (await room.child('host').get()).val();
    if (oldHost && oldHost.id && oldHost.id !== this.me && (Date.now() - (oldHost.ts || 0)) < 45000) {
      this._emit({ t: 'error', reason: '这个邀请码已经被占用了，换一个吧' });
      return;
    }

    const hostName = String(m.name || 'Host').slice(0, 16);
    const hostRef = room.child('host');
    await hostRef.set({ id: this.me, name: hostName, ts: Date.now() });
    hostRef.onDisconnect().remove();

    // ---- 大厅索引：写一条，别人打开「多人游戏」就能看见这间房 ----
    this._seen = new Set();
    const lobbyRef = this._lobby = this._db.ref(LOBBY_ROOT + '/' + code);
    this._lobbyPush = (extra) => {
      try {
        lobbyRef.update(Object.assign({
          code, name: hostName,
          world: String(m.world || '世界').slice(0, 24),
          players: 1 + this._seen.size, max: 4, ts: Date.now(),
        }, extra || {}));
      } catch (e) { }
    };
    try { await lobbyRef.set({ code, name: hostName, world: String(m.world || '世界').slice(0, 24), players: 1, max: 4, ts: Date.now() }); lobbyRef.onDisconnect().remove(); }
    catch (e) { console.warn('lobby', e); }

    // 有人进场 / 离场
    const guests = room.child('guests');
    this._listen(guests, 'child_added', (snap) => {
      const gid = snap.key;
      if (this._seen.has(gid)) return;
      this._seen.add(gid);
      const g = snap.val() || {};
      this._lobbyPush();
      this._emit({ t: 'peer', id: gid, name: g.name || 'Guest' });
    });
    this._listen(guests, 'child_removed', (snap) => {
      this._seen.delete(snap.key);
      this._lobbyPush();
      this._emit({ t: 'gone', id: snap.key });
    });

    // 心跳：每 20 秒更新一次时间戳（用于判断房主是否还活着，也顺手刷新大厅条目）
    this._beat = setInterval(() => {
      try { hostRef.child('ts').set(Date.now()); } catch (e) { }
      this._lobbyPush();
    }, 20000);

    this._listenMail();

    this._emit({ t: 'hosted', ice: SIGNAL_ICE, id: this.me });
  }

  // ---- 客人加入 ----
  async _join(m) {
    const code = sigNormCode(m.code);
    this.role = 'guest';
    this.code = code;
    this.me = sigRid();

    const room = this._room = this._db.ref(SIGNAL_ROOT + '/' + code);
    const hs = await room.child('host').get();
    const host = hs.val();
    if (!host || !host.id) {
      this._emit({ t: 'error', reason: '没有这个本地房间（房主可能已经关闭）' });
      return;
    }
    this.hostId = host.id;

    const meRef = room.child('guests/' + this.me);
    await meRef.set({ name: String(m.name || 'Guest').slice(0, 16), ts: Date.now() });
    meRef.onDisconnect().remove();
    this._joined = true;

    // 房主关房 / 掉线 → 通知游戏
    this._listen(room.child('host'), 'value', (snap) => {
      if (!snap.exists() && this.readyState === 1) this._emit({ t: 'closed' });
    });
    // 自己被房主踢掉 → 也当作房间关闭
    this._listen(meRef, 'value', (snap) => {
      if (!snap.exists() && this.readyState === 1 && this._joined) this._emit({ t: 'closed' });
    });

    this._listenMail();

    this._emit({ t: 'joined', host: host.name || 'Host', ice: SIGNAL_ICE, id: this.me });
  }

  // ---- 收信令信箱 ----
  _listenMail() {
    const box = this._room.child('sig/' + this.me);
    this._listen(box, 'child_added', (snap) => {
      const v = snap.val() || {};
      try { snap.ref.remove(); } catch (e) { }        // 用完即删，避免堆积
      if (v && v.from && v.d) this._emit({ t: 'signal', from: v.from, data: v.d });
    });
  }

  // ---- 发信令 ----
  async _signal(m) {
    const to = this.role === 'host' ? m.to : this.hostId;
    if (!to || !this._room) return;
    await this._room.child('sig/' + to).push({ from: this.me, d: m.data });
  }

  // ---- 房主踢人 ----
  async _kick(m) {
    if (this.role === 'host' && this._room && m.id) {
      await this._room.child('guests/' + m.id).remove();
      await this._room.child('sig/' + m.id).remove();
    }
  }
}

const P2PSignal = {
  _db: null,
  _app: null,

  cfg() {
    const c = window.NET_CONFIG || {};
    const f = c.firebase;
    return f && f.databaseURL ? f : null;
  },

  available() {
    if (!this.cfg()) return false;
    if (typeof firebase === 'undefined') return false;
    return true;
  },

  // 为什么会不可用（给界面显示的人话）
  why() {
    if (!this.cfg()) return '还没有填 Firebase 地址（js/netconfig.js 里的 firebase.databaseURL）';
    if (typeof firebase === 'undefined') return 'Firebase 组件没有加载（检查网络能否打开 gstatic.com）';
    return '';
  },

  db() {
    if (this._db) return this._db;
    const cfg = this.cfg();
    if (!cfg) throw new Error('还没有配置 Firebase 地址');
    if (typeof firebase === 'undefined') throw new Error('Firebase 组件没有加载');
    if (!this._app) {
      this._app = (firebase.apps && firebase.apps.length) ? firebase.app() : firebase.initializeApp(cfg);
    }
    this._db = this._app.database();
    return this._db;
  },

  // 与 WebSocket 同用法
  connect() {
    const s = new SignalSocket();
    s.boot();
    return s;
  },

  // 邀请码上有没有活着的房间（替代 /api/p2p/has）
  async has(code) {
    const c = sigNormCode(code);
    if (!c || !this.available()) return false;
    try {
      const snap = await this.db().ref(SIGNAL_ROOT + '/' + c + '/host').get();
      const h = snap.val();
      return !!(h && h.id);
    } catch (e) { return false; }
  },

  // 探一下规则有没有放行：返回 '' = 正常，否则是给人看的原因
  async probe() {
    if (!this.available()) return this.why();
    try {
      await this.db().ref(SIGNAL_ROOT).get();
      return '';
    } catch (e) { return sigReason(e); }
  },

  // ---- 大厅：现在有哪些房间开着 ----
  // 返回 [{ code, name, world, players, max, ts, age }]，新的排前面。
  // 超过 LOBBY_TTL 没心跳的（房主掉线、关页面）自动剔除，不用人去清。
  async lobby() {
    if (!this.available()) return [];
    const snap = await this.db().ref(LOBBY_ROOT).get();
    const now = Date.now(), out = [];
    snap.forEach((c) => {
      const v = c.val() || {};
      const ts = Number(v.ts) || 0;
      if (!ts || now - ts > LOBBY_TTL) return;
      out.push({
        code: c.key,
        name: String(v.name || 'Host').slice(0, 16),
        world: String(v.world || '世界').slice(0, 24),
        players: Math.max(1, Math.min(4, Number(v.players) || 1)),
        max: Number(v.max) || 4,
        ts, age: Math.max(0, Math.round((now - ts) / 1000)),
      });
    });
    out.sort((a, b) => b.ts - a.ts);
    return out;
  },

  // ---- 大厅写入：房主开房时把自己的房间挂上去，别人在列表里就能看见 ----
  // 每 25 秒心跳一次；关页面 / 断网由 onDisconnect 自动清掉。
  _lobbyTimers: {},
  _lobbyInfo: {},
  publishRoom(code, info) {
    if (!this.available()) return;
    const c = sigNormCode(code);
    if (!c) return;
    this._lobbyInfo[c] = Object.assign({}, this._lobbyInfo[c] || {}, info || {});
    const beat = () => {
      const i = this._lobbyInfo[c] || {};
      try {
        this.db().ref(LOBBY_ROOT + '/' + c).set({
          code: c,
          name: String(i.name || 'Host').slice(0, 16),
          world: String(i.world || '世界').slice(0, 24),
          players: Math.max(1, Number(i.players) || 1),
          max: Math.max(2, Number(i.max) || 4),
          ts: Date.now(),
        });
      } catch (e) { }
    };
    beat();
    try { this.db().ref(LOBBY_ROOT + '/' + c).onDisconnect().remove(); } catch (e) { }
    if (this._lobbyTimers[c]) clearInterval(this._lobbyTimers[c]);
    this._lobbyTimers[c] = setInterval(beat, 25000);
  },
  // 人数变了（有人进 / 有人走），下一次心跳带上新数字
  updateRoom(code, info) {
    const c = sigNormCode(code);
    if (!c) return;
    this._lobbyInfo[c] = Object.assign({}, this._lobbyInfo[c] || {}, info || {});
  },
  unpublishRoom(code) {
    const c = sigNormCode(code);
    if (!c) return;
    if (this._lobbyTimers[c]) { clearInterval(this._lobbyTimers[c]); delete this._lobbyTimers[c]; }
    delete this._lobbyInfo[c];
    try { this.db().ref(LOBBY_ROOT + '/' + c).remove(); } catch (e) { }
  },
};

// ---------------------------------------------------------------------------
// 在线名单（OpusMC 的「谁在线」）
//
// 它不是「房间」的一部分：只要网页版开着就会留一条，所以朋友即使还没开房，
// 你也能看见他在线。key 用玩家名（同名会互相覆盖，一个班里正合适）。
// 关页面 / 断网由 onDisconnect 自动清掉，另有 25 秒心跳兜底。
// ---------------------------------------------------------------------------
const P2PLobby = {
  _ref: null, _timer: null, _name: '',

  _key(n) { return String(n || '').replace(/[.#$/\[\]]/g, '_').slice(0, 24) || 'guest'; },

  // 开始报自己在场（重复调用无副作用）
  start(name) {
    const nm = String(name || '').trim().slice(0, 16);
    if (!nm) return;
    if (this._name === nm && this._ref) return;
    this.stop();
    if (!window.P2PSignal || !P2PSignal.available()) return;
    try {
      const ref = this._ref = P2PSignal.db().ref(PRESENCE_ROOT + '/' + this._key(nm));
      this._name = nm;
      const beat = () => { try { ref.set({ name: nm, ts: Date.now() }); } catch (e) { } };
      beat();
      try { ref.onDisconnect().remove(); } catch (e) { }
      this._timer = setInterval(beat, 25000);
    } catch (e) { this._ref = null; }
  },

  stop() {
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
    if (this._ref) { try { this._ref.remove(); } catch (e) { } this._ref = null; }
    this._name = '';
  },

  // 现在在线的人 [{ name, ts, age }]，安静的先排前面
  async list() {
    if (!window.P2PSignal || !P2PSignal.available()) return [];
    try {
      const snap = await P2PSignal.db().ref(PRESENCE_ROOT).get();
      const now = Date.now(), out = [];
      snap.forEach((c) => {
        const v = c.val() || {};
        const ts = Number(v.ts) || 0;
        if (!ts || now - ts > 80000) return;
        out.push({ name: String(v.name || c.key).slice(0, 16), ts, age: Math.round((now - ts) / 1000) });
      });
      out.sort((a, b) => a.name.localeCompare(b.name, 'zh'));
      return out;
    } catch (e) { return []; }
  },
};

window.P2PSignal = P2PSignal;
window.P2PLobby = P2PLobby;
