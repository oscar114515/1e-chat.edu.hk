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

// ICE 服务器列表。
// STUN 只告诉浏览器自己的公网地址（打洞），没有兜底；
// 2026-12-17 加 TURN 中继：住宅 Wi-Fi 的对称 NAT 打洞会失败（实测同一时间手机流量能连、
// 回家两边不同 Wi-Fi 就 30s 超时），没有中继就 100% 连不上。relayOnly 保持 false：
// 先走 P2P 直连（快、免费、不卡），打洞失败才自动落到中继。
// TURN 是可选的：在 netconfig.js 的 NET_CONFIG.turn 里填 {host, username, credential} 才启用。
// 不要硬编码公共 TURN —— openrelay.metered.ca 实测已解析成黑洞 IP，配了反而拖死 ICE。
// 免费获取：metered.ca 注册（每月免费额度）或 expressturn.com，填进 netconfig.js 即可。
const TURN_ICE = (window.NET_CONFIG && window.NET_CONFIG.turn) || null;
const SIGNAL_ICE = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    ...(TURN_ICE ? [{
      urls: ['turn:' + TURN_ICE.host + ':80?transport=udp', 'turn:' + TURN_ICE.host + ':443?transport=udp', 'turn:' + TURN_ICE.host + ':443?transport=tcp'],
      username: TURN_ICE.username,
      credential: TURN_ICE.credential,
    }] : []),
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

// ---------------------------------------------------------------------------
// 联机事件日志（2026-12-17）：Firebase 只存「现在的状态」，房间一关就蒸发，
// 出了「为什么连不上」根本无从查起。所以每次入房会话的关键节点都写一条到这里：
//   opusmc/events/{邀请码}/{pushId}  { ts, ev, peer?, detail?, del }
// ev 的取值：room_open / room_close / join_request / allowed / denied /
//           offer_sent / offer_recv / p2p_open / p2p_fail / host_gone /
//           peer_drop / join_cancel
// 每条带 del 时间戳（30 天后），新日志入库时顺手把过期的删掉 —— 自动清理，不留垃圾。
// 查询脚本 out/mc_test/p2p_log.py 可以直接拉出来给人看。
// ---------------------------------------------------------------------------
const EVENT_ROOT = 'opusmc/events';
const EVENT_TTL = 30 * 86400000;   // 保留 30 天
const P2PLog = {
  peer: '',
  ev(code, ev, detail) {
    const c = sigNormCode(code);
    if (!c || !P2PSignal.available()) return;
    try {
      const db = P2PSignal.db();
      const rec = { ts: Date.now(), ev, del: Date.now() + EVENT_TTL };
      if (this.peer) rec.peer = this.peer;
      if (detail !== undefined) rec.detail = String(detail).slice(0, 120);
      const ref = db.ref(EVENT_ROOT + '/' + c);
      ref.push(rec).catch(() => { });
      // 顺手清掉已过期的旧日志（del 早于现在 = 超过 30 天）
      setTimeout(() => {
        try {
          ref.orderByChild('del').endAt(Date.now()).once('value', (snap) => {
            let n = 0; const ops = {};
            snap.forEach((c2) => { if (n++ < 20) ops['/' + c2.key] = null; });
            if (Object.keys(ops).length) ref.update(ops).catch(() => { });
          });
        } catch (e) { }
      }, 5000);
    } catch (e) { }
  },
  // WebRTC 实际走的是哪种连接：host=同网直连 / srflx·prflx=STUN 打洞 / relay=TURN 中继。
  // 排查「为什么连不上」时，这个字段直接说明打洞成功没有。
  iceType(pc, cb) {
    try {
      if (!pc || !pc.getStats) return cb('unknown');
      pc.getStats().then((stats) => {
        let best = null;
        stats.forEach((s) => {
          if (s.type !== 'candidate-pair' || s.nominated !== true) return;
          if (best == null || (s.bytesSent || 0) > (best.bytesSent || 0)) best = s;
        });
        if (!best) return cb('unknown');
        const id = best.localCandidateId;
        let t = 'unknown';
        stats.forEach((c) => {
          if (c.id === id && c.type === 'local-candidate' && c.candidateType) t = c.candidateType;
        });
        cb(t);
      }).catch(() => cb('unknown'));
    } catch (e) { cb('unknown'); }
  },
};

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
      try { P2PLog.ev(this.code, 'room_close', '房主关房/退出 ' + P2PLog.peer); } catch (e) { }
    }
    // 客人离开：删掉自己的在场标记
    if (this.role === 'guest' && this._room && this.me) {
      try { this._room.child('guests/' + this.me).remove(); } catch (e) { }
    }
    setTimeout(() => { this.onclose && this.onclose({}); }, 0);
  }

  // 2026-12-17：客人主动清除自己的在场标记（断线重试前调用）。
  // 让房主那边立刻收到 child_removed → dropPeer → 重试时重新加入走干净的握手，
  // 而不是和残留的旧 peer 纠缠。不关闭整个信令连接（重试马上要用）。
  selfRemove() {
    if (this.role === 'guest' && this._room && this.me && !this._closed) {
      try { this._room.child('guests/' + this.me).remove(); } catch (e) { }
    }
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
    // 2026-12-17 修：写完后回读验证。之前 set 成功但 id 可能没真正落库（部分写入/冲突），
    // 留下「只有 ts 没有 id」的鬼节点 → 大厅还挂着这间房、客人一进去就报「房主已关闭」。
    try {
      const back = (await hostRef.get()).val();
      if (!back || back.id !== this.me) throw new Error('host id 没写成功');
    } catch (e) {
      this._emit({ t: 'error', reason: '开房间失败：联机服务没接受（再试一次）' });
      this._shut();
      return;
    }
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
    this._joinTs = new Map(); // 客人 -> 最近一次 join 的时间戳（识别断线重连）
    this._listen(guests, 'child_added', (snap) => {
      const gid = snap.key;
      if (this._seen.has(gid)) return;
      this._seen.add(gid);
      const g = snap.val() || {};
      P2PLog.ev(code, 'join_request', '房主收到：' + (g.name || 'Guest') + ' 请求加入');
      this._joinTs.set(gid, g.ts || 0);
      this._lobbyPush();
      this._emit({ t: 'peer', id: gid, name: g.name || 'Guest' });
    });
    // 2026-12-17：断线重连 —— 客人用同一个身份重新 join 时，key 已存在、只更新 ts，
    // Firebase 不会重新触发 child_added。这里看 ts 变新了就再报一次 peer，
    // 房主端据此（120 秒内允许过的）直接重新握手，不弹新的允许框。
    this._listen(guests, 'child_changed', (snap) => {
      const gid = snap.key;
      const g = snap.val() || {};
      const old = this._joinTs.get(gid) || 0;
      if ((g.ts || 0) > old) {
        P2PLog.ev(code, 'join_request', '房主收到：' + (g.name || 'Guest') + ' 重新入房（断线重连）');
        this._joinTs.set(gid, g.ts || 0);
        if (this._seen.has(gid)) this._emit({ t: 'peer', id: gid, name: g.name || 'Guest' });
      }
    });
    this._listen(guests, 'child_removed', (snap) => {
      this._seen.delete(snap.key);
      this._joinTs.delete(snap.key);
      this._lobbyPush();
      this._emit({ t: 'gone', id: snap.key });
    });

    // 心跳：每 20 秒更新一次时间戳（用于判断房主是否还活着，也顺手刷新大厅条目）。
    // 2026-12-17 修：整体 update({id, name, ts}) 而不再只写 ts —— 万一 id/name 被断线清理
    // 掉（「鬼房」），下一个心跳会自动补回来，鬼房自己就愈合。
    this._beat = setInterval(() => {
      try { hostRef.update({ id: this.me, name: hostName, ts: Date.now() }); } catch (e) { }
      this._lobbyPush();
    }, 20000);

    this._listenMail();

    P2PLog.peer = hostName;
    P2PLog.ev(code, 'room_open', '房主开房 ' + hostName);
    this._emit({ t: 'hosted', ice: SIGNAL_ICE, id: this.me });
  }

  // ---- 客人加入 ----
  async _join(m) {
    const code = sigNormCode(m.code);
    this.role = 'guest';
    this.code = code;
    // 2026-12-17：客人整个入房会话（含重试）用同一个身份。
    // 之前每次 _join 都随机新 id → 房主把每次重试当成新的人，反复弹「允许」框。
    this.me = (typeof m.me === 'string' && m.me.length >= 6 && m.me.length <= 32) ? m.me : sigRid();

    const room = this._room = this._db.ref(SIGNAL_ROOT + '/' + code);
    P2PLog.peer = String(m.name || 'Guest');
    const hs = await room.child('host').get();
    const host = hs.val();
    P2PLog.ev(code, 'join_request', P2PLog.peer + ' 请求加入');
    // 2026-12-17：心跳每 20 秒一次；超过 45 秒没心跳 = 房主已经掉线（哪怕 id 还在）。
    // 之前只查 id 在不在，掉线后 id 残留时客人会傻等 WebRTC 30 秒才失败。
    if (!host || !host.id) {
      P2PLog.ev(code, 'p2p_fail', '加入失败：房间不存在（房主可能已关闭）');
      this._emit({ t: 'error', reason: '没有这个本地房间（房主可能已经关闭）' });
      return;
    }
    if (Date.now() - (host.ts || 0) > 45000) {
      P2PLog.ev(code, 'p2p_fail', '加入失败：房主心跳中断（已掉线）');
      this._emit({ t: 'error', reason: '这个房间的房主好像掉线了（心跳已中断），请让房主重新开房，或稍后再试' });
      return;
    }
    this.hostId = host.id;

    const meRef = room.child('guests/' + this.me);
    await meRef.set({ name: String(m.name || 'Guest').slice(0, 16), ts: Date.now() });
    meRef.onDisconnect().remove();
    this._joined = true;

    // 房主关房 / 掉线 → 通知游戏
    this._listen(room.child('host'), 'value', (snap) => {
      if (!snap.exists() && this.readyState === 1) {
        P2PLog.ev(code, 'host_gone', P2PLog.peer + '：房主节点消失（关房或断线）');
        this._emit({ t: 'closed' });
      }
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
  // 2026-12-17：「活着」= 有 id 且心跳 45 秒内更新过。掉线后 id 可能残留，
  // 之前 has() 只看 id 在不在 → 大厅还显示这间房、点进去才报「房主已关闭」，
  // 两边状态对不上。现在掉线的房在这里直接判死，列表里就不会再出现鬼房。
  async has(code) {
    const c = sigNormCode(code);
    if (!c || !this.available()) return false;
    try {
      const snap = await this.db().ref(SIGNAL_ROOT + '/' + c + '/host').get();
      const h = snap.val();
      if (!h || !h.id) return false;
      return Date.now() - (h.ts || 0) < 45000;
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
