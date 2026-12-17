'use strict';
// ---------------------------------------------------------------------------
// Local rooms (multiplayer/ROOMS_TODO.md 房间政策「本地房间」): the host plays its own single-player world and up to
// 3 friends join it over WebRTC (the room service only does the matchmaking: multiplayer/rooms/p2p.js; with a TURN
// relay configured every connection goes through it, so nobody sees another player's address).
// A guest runs the normal game on a world of the same seed - generation is deterministic - and only what is shared
// travels: the chunks the host's world changed (asked for when the guest needs them), every block change both ways,
// chests / furnaces / other block entities (both ways, the newest wins), the host's mobs, dropped items and orbs
// (snapshots, drawn as mirrors), the players (where they are, what they hold, skins and capes), time, weather, chat,
// markers. A guest keeps its own inventory, crafting, health and hunger; what it hits goes to the host's mob, what
// hits it (the host's mobs pick their target among all players) comes back as damage. Its items dropped land in the
// host's world for anyone to pick up. Guests stay in the overworld; the host doesn't leave it while guests are in.
// The host's world is saved as always; a guest's inventory and place are kept in it for the next visit.
// ---------------------------------------------------------------------------
const P2P_MAX = 4;
// 2026-12-16：班級聊天室登入用 MCLogin（?u=&n=），原版 Account 是 B站/服務器帳號、喺呢度永遠 loggedIn=false，
// 所以之前房主名變 'Host'、客機變 'Steve623'。呢個 helper 先取 MCLogin 顯示名，再 fallback Account。
function p2pMyName() {
  try { if (typeof MCLogin !== 'undefined' && MCLogin.loggedIn) return MCLogin.name || (MCLogin.session && MCLogin.session.u) || ''; } catch (e) { }
  return (typeof Account !== 'undefined' && Account.loggedIn && Account.name) || '';
}
const p2pUrl = () => RoomService.base().replace(/^http/, 'ws') + '/p2p';
// LZTX Studio：信令通道。配置了 Firebase 就走 Firebase（不需要任何服务器），否则走原来的 WebSocket 配对服务器。
const p2pSignalReady = () => !!(window.P2PSignal && P2PSignal.available());
const p2pSignalWhy = () => (window.P2PSignal ? P2PSignal.why() : '信令组件没有加载');
const p2pSignalConnect = () => (p2pSignalReady() ? P2PSignal.connect() : new WebSocket(p2pUrl()));
async function p2pSignalHas(code) {
  if (p2pSignalReady()) return P2PSignal.has(code);
  if (!RoomService.base()) return false;
  try { const r = await RoomService.api('/api/p2p/has?code=' + encodeURIComponent(code)); return !!(r && r.has); } catch (e) { return false; }
}
const p2pBlocks = { applying: 0 };
// the record of a chunk <-> bytes (the save format: RLE blocks and metas, waterlogged cells)
function p2pPackChunk(rec) {
  const b = new Uint8Array(rec.b.buffer, rec.b.byteOffset, rec.b.byteLength), m = new Uint8Array(rec.m.buffer, rec.m.byteOffset, rec.m.byteLength);
  const w = rec.w ? new Uint8Array(rec.w.buffer, rec.w.byteOffset, rec.w.byteLength) : new Uint8Array(0);
  const out = new Uint8Array(12 + b.length + m.length + w.length), dv = new DataView(out.buffer);
  dv.setUint32(0, rec.b.length); dv.setUint32(4, rec.m.length); dv.setUint32(8, rec.w ? rec.w.length : 0);
  out.set(b, 12); out.set(m, 12 + b.length); out.set(w, 12 + b.length + m.length);
  return out;
}
function p2pUnpackChunk(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), nb = dv.getUint32(0), nm = dv.getUint32(4), nw = dv.getUint32(8);
  const copy = (o, n, T, sz) => { const a = new T(n); new Uint8Array(a.buffer).set(u8.subarray(o, o + n * sz)); return a; };
  const rec = { b: copy(12, nb, Uint16Array, 2), m: copy(12 + nb * 2, nm, Uint16Array, 2) };
  if (nw) rec.w = copy(12 + nb * 2 + nm * 2, nw, Uint32Array, 4);
  return rec;
}
// binary frames: [u8 kind][u32 request id][payload] (kind 1: a chunk record)
function p2pFrame(kind, id, payload) { const out = new Uint8Array(5 + payload.length); out[0] = kind; new DataView(out.buffer).setUint32(1, id); out.set(payload, 5); return out; }
// what a block entity is worth comparing (JSON without the parts that are only the client's)
const beJson = (be) => { try { return JSON.stringify(be, (k, v) => (k === 'open' || k === 'lid' || k === 'viewers' ? undefined : v)); } catch (e) { return ''; } };
const beKey = (k) => typeof k === 'string' && /^-?\d+,-?\d+,-?\d+$/.test(k);

// ---- the matchmaking socket and one peer connection ----
class P2PLink {
  constructor(ice, onMsg, onState) { this.ice = ice; this.onMsg = onMsg; this.onState = onState; this.pending = []; }
  make(sendSignal) {
    const pc = this.pc = new RTCPeerConnection({ iceServers: this.ice.iceServers || [], iceTransportPolicy: this.ice.relayOnly ? 'relay' : 'all' });
    pc.onicecandidate = (e) => { if (e.candidate) sendSignal({ cand: e.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => this.onState(pc.connectionState);
    return pc;
  }
  wire(dc) {
    this.dc = dc; dc.binaryType = 'arraybuffer';
    dc.onopen = () => this.onState('open');
    dc.onclose = () => this.onState('closed');
    dc.onmessage = (e) => { try { this.onMsg(typeof e.data === 'string' ? JSON.parse(e.data) : new Uint8Array(e.data)); } catch (err) { console.warn('p2p message', err); } };
  }
  async signal(d, sendSignal) {
    const pc = this.pc;
    if (d.sdp) {
      await pc.setRemoteDescription(d.sdp);
      for (const c of this.pending) await pc.addIceCandidate(c).catch(() => { });
      this.pending = [];
      if (d.sdp.type === 'offer') { await pc.setLocalDescription(await pc.createAnswer()); sendSignal({ sdp: pc.localDescription.toJSON() }); }
    } else if (d.cand) { if (pc.remoteDescription) await pc.addIceCandidate(d.cand).catch(() => { }); else this.pending.push(d.cand); }
  }
  send(o) { const dc = this.dc; if (!dc || dc.readyState !== 'open') return false; if (dc.bufferedAmount > 8 << 20) return false; dc.send(o instanceof Uint8Array ? o : JSON.stringify(o)); return true; }
  close() { try { this.dc && this.dc.close(); } catch (e) { } try { this.pc && this.pc.close(); } catch (e) { } }
}

// ---- a guest's stand-in on the host: drawn like another player, hit by the host's mobs (the damage goes to the guest) ----
class GuestAvatar extends NetPlayer {
  constructor(game, peer, x, y, z) {
    super(game, x, y, z, peer.name);
    this.peer = peer; this.remote = true; this.alwaysTick = true; this.persistent = false; this.creative = false; this.spectator = false;
    this.mode = 'survival';   // 2026-12-16：房主端记住客机的完整模式（混合房间：生存/创造/旁观各自独立）
    // 2026-12-16 修：房主侧客机替身必须像客机侧的 NetPlayer 一样先初始化朝向，
    // 否则 netEntityTick 第一帧 angDiff(undefined, yaw)=NaN，yaw/bodyYaw/headYaw 全被污染成 NaN，
    // drawMob 旋转矩阵整体坏掉 → 实体明明在（挥拳能打中）却完全不画出来。
    this.netPos = [x, y, z]; this.lerpN = 0; this.netYaw = this.yaw; this.netHead = this.yaw; this.netPitch = 0; this.tick = netEntityTick;
    // (what mob code reads of "the player")
    const self = this;
    this.inv = { get held() { return self.heldId != null ? { id: self.heldId, count: 1, dmg: 0 } : null; }, get slots() { return [...new Array(36).fill(null), ...(self.armorItems || [null, null, null, null])]; }, armorPoints: () => 0, armorToughness: () => 0 };
  }
  eye() { return this.sneaking ? 1.27 : 1.62; }
  hurt(a, src) {
    if (this.creative || this.spectator || this.deadGuest) return false;
    const s = src || {}, from = s.attacker || s.entity || s.source;
    this.peer.link.send({ t: 'hurt', dmg: a, kind: s.type || 'mob', from: from && from.pos ? from.pos.map((v) => +v.toFixed(2)) : null, name: from && (from.name || from.type) });
    this.hurtTime = 10;
    return true;
  }
  isSavedEntity() { return false; }
}
(() => {
  // (avatars are never saved with the world, nor counted as mobs)
  const ise = Game.prototype.isSavedEntity;
  Game.prototype.isSavedEntity = function (e) { return e instanceof GuestAvatar || e.p2pMirror ? false : ise.call(this, e); };
})();

// ================================== the host ==================================
class LocalHost {
  constructor(g, code) { this.g = g; this.code = code; this.peers = new Map(); this.nextEnt = 1; this.blocks = []; this.beSent = new Map(); this.state = 'connecting'; this.chunkLists = new Map(); this.recentAllow = new Map(); }
  open() {
    return new Promise((res, rej) => {
      const ws = this.ws = p2pSignalConnect();
      // 世界名一起报上去，大厅列表里显示「谁的世界」，光有邀请码看不出是哪个存档
      const wn = (this.g.worldMeta && this.g.worldMeta.name) || (this.g.world && this.g.world.name) || '';
      ws.onopen = () => ws.send(JSON.stringify({ t: 'host', code: this.code, token: Account.token || undefined, name: p2pMyName() || this.g.settings.netName || 'Host', world: wn }));
      ws.onmessage = (e) => {
        let m; try { m = JSON.parse(e.data); } catch (err) { return; }
        if (m.t === 'hosted') { this.ice = m.ice; this.sponsor = m.sponsorText ? { text: m.sponsorText, seconds: m.sponsorSeconds } : null; this.state = 'open'; res(); }
        else if (m.t === 'error') { this.state = 'closed'; rej(new Error(m.reason)); }
        else if (m.t === 'peer') this.askPeer(m.id, m.name);
        else if (m.t === 'signal') { const p = this.peers.get(m.from); if (p) p.link.signal(m.data, (d) => this.sig(p.id, d)).catch((err) => console.warn('p2p signal', err)); }
        else if (m.t === 'gone') this.dropPeer(m.id, '离开了');
      };
      ws.onclose = () => { if (this.state === 'connecting') rej(new Error('连不上游戏服务器')); if (this.state === 'open') { this.state = 'closed'; this.g.ui.message('和游戏服务器的连接断了：已经在房间里的朋友不受影响，新的人进不来了', '#FFAA00'); } };
    });
  }
  sig(id, data) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify({ t: 'signal', to: id, data })); }
  // 有人要进来：先问房主（我的世界中国版那样，弹提示问允许不允许）
  askPeer(id, name) {
    // 2026-12-17：同一个身份（me）重试入房 —— 链接断了重新握手，或信令重连后重发 join。
    // 不重复弹「允许」框；120 秒内允许过的直接放行，否则保持排队等房主处理。
    if (this.recentAllow && this.recentAllow.get(id) && Date.now() - this.recentAllow.get(id) < 120000) {
      const ex = this.peers.get(id);
      if (ex && ex.state !== 'open') { this.dropPeer(id, '连接中断，正在重连'); }
      if (!this.peers.has(id)) this.addPeer(id, name || (ex && ex.name) || 'Guest');
      return;
    }
    if (!this.pending) this.pending = [];
    if (this.peers.has(id)) return;
    if (this.pending.some((q) => q.id === id)) return;
    if (this._asking && this._asking.id === id) return;
    this.pending.push({ id, name: String(name || 'Guest') });
    this.askNext();
  }
  askNext() {
    if (this._asking) return;
    if (!this.pending || !this.pending.length) return;
    const q = this.pending.shift();
    this._asking = q;
    let answered = false;
    // 2026-12-16 修：ConfirmScreen 的按钮只调用回调、自己唔会关界面。之前 done 只处理连接，
    // 冇关 JoinRequestScreen → 房主点「允许」/「拒绝」/Esc 之后「有人想加入」一直盖喺画面上走唔到。
    const prev = this.g.ui.screen;
    const done = (ok) => {
      if (answered) return;
      answered = true;
      this._asking = null;
      try {
        const ui = this.g.ui;
        if (ui.screen instanceof JoinRequestScreen) {
          // 原本係暂停菜单之类就恢复返去，否则直接返游戏
          if (prev && prev !== ui.screen && !(prev instanceof JoinRequestScreen) && prev.pauses) ui.open(prev);
          else ui.close();
        }
      } catch (e) { }
      if (ok) {
        // 2026-12-17：记住这次允许 —— 120 秒内同一个客人重试时不再弹框
        if (!this.recentAllow) this.recentAllow = new Map();
        this.recentAllow.set(q.id, Date.now());
        try { P2PLog.ev(this.code, 'allowed', '房主允许 ' + q.name); } catch (e) { }
        this.g.ui.message(q.name + ' 正在进入你的世界…', '#55FF55');
        this.addPeer(q.id, q.name);
      } else {
        // 让客人立刻收到「被拒绝」，而不是干等超时
        try { P2PLog.ev(this.code, 'denied', '房主拒绝 ' + q.name); } catch (e) { }
        try { this.sig(q.id, { t: 'rejected' }); } catch (e) { }
        try { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ t: 'leave', id: q.id })); } catch (e) { }
        this.g.ui.message('已拒绝 ' + q.name + ' 的加入请求', '#FFAA00');
      }
      setTimeout(() => this.askNext(), 250);
    };
    try { this.g.ui.open(new JoinRequestScreen(this.g, q, done)); }
    catch (e) { done(true); }   // 界面出错就放行，别把玩家卡住
  }
  // 房主正在考虑要不要放人进来（暂停菜单里显示一下，免得忘了）
  get askingName() { return this._asking ? this._asking.name : ''; }
  async addPeer(id, name) {
    const p = { id, name, avatar: null, state: null, look: null, joined: false, offerN: 0 };
    p.link = new P2PLink(this.ice, (m) => this.onMsg(p, m), (st) => {
      if (st === 'open') {
        p.state = 'open';
        try { P2PLog.iceType(p.link.pc, (t) => P2PLog.ev(this.code, 'p2p_open', name + ' 连通（' + t + '）')); } catch (e) { }
        this.welcome(p);
      }
      if ((st === 'failed' || st === 'closed' || st === 'disconnected') && this.peers.get(id) === p) {
        if (!p.joined) {
          try { P2PLog.ev(this.code, 'p2p_fail', name + ' 握手中断（' + st + '）'); } catch (e) { }
          this._offerWatch(id, p); return; // 还没进世界的：走重试，不一断就死
        }
        try { P2PLog.ev(this.code, 'p2p_fail', name + ' 游戏中断开（' + st + '）'); } catch (e) { }
        this.dropPeer(id, st === 'failed' ? '没连上（网络不通）' : '离开了');
      }
    });
    const pc = p.link.make((d) => this.sig(id, d));
    p.link.wire(pc.createDataChannel('game', { ordered: true }));
    this.peers.set(id, p);
    await pc.setLocalDescription(await pc.createOffer());
    this.sig(id, { sdp: pc.localDescription.toJSON() });
    p.offerN++;
    try { P2PLog.ev(this.code, 'offer_sent', '房主向 ' + p.name + ' 发 offer（第 ' + p.offerN + ' 次）'); } catch (e) { }
    // (no answer within 30 s: let go) —— 2026-12-17 改成先自动重发 2 次 offer 再放弃
    this._offerWatch(id, p);
  }
  // 2026-12-17：offer 发出去后 30 秒没人应答 —— 以前直接踢掉；现在重发最多 2 次
  // （客人那边断线重连、信令晚到都能接上），还不行才放弃。
  _offerWatch(id, p) {
    if (this.peers.get(id) !== p || p.state === 'open') return;
    clearTimeout(p._wt);
    p._wt = setTimeout(async () => {
      if (this.peers.get(id) !== p || p.state === 'open') return;
      p.offerN++;
      if (p.offerN <= 3) {
        try {
          // 2026-12-17：pc 已经死的话，同一个 offer 发多少次都没用 —— 重新生成
          const pcx = p.link.pc;
          if (!pcx || pcx.connectionState === 'closed' || pcx.connectionState === 'failed') {
            const op = pcx.setLocalDescription(await pcx.createOffer());
            if (op) await op;
          }
          this.sig(id, { sdp: pcx.localDescription.toJSON() });
        } catch (e) { }
        this.g.ui.message(`${p.name} 连接没建好，正在重发邀请（${p.offerN - 1}/2）…`, '#FFAA00');
        this._offerWatch(id, p);
      } else {
        this.dropPeer(id, '没连上（网络不通）');
      }
    }, 30000);
  }
  dropPeer(id, why) {
    const p = this.peers.get(id); if (!p) return;
    this.peers.delete(id);
    p.link.close();
    if (p.avatar) p.avatar.dead = true;
    try { P2PLog.ev(this.code, 'peer_drop', p.name + ' 离开：' + why); } catch (e) { }
    if (p.joined) { this.g.ui.message(`${p.name} ${why}`, '#FFFF55'); this.toAll({ t: 'chat', sys: true, text: `${p.name} ${why}` }); }
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ t: 'leave', id }));
  }
  // 2026-12-16：本地房间 = 混合模式。房主可以给房间里任何人设生存/创造/旁观
  // （原版局域网的 /gamemode <玩家> <模式>；客机自己的模式切换也放开，见文件尾 requestMode 钩子）。
  setPeerMode(id, mode) {
    if (!['survival', 'creative', 'spectator'].includes(mode)) return false;
    const p = this.peers.get(id); if (!p || !p.link) return false;
    p.link.send({ t: 'mode', mode });
    const a = p.avatar;
    if (a && !a.dead) { a.mode = mode; a.creative = mode === 'creative'; a.spectator = mode === 'spectator'; }
    this.g.ui.message(`${p.name} → ${mode === 'creative' ? '创造' : mode === 'spectator' ? '旁观' : '生存'}模式`, '#55FF55');
    this.toAll({ t: 'chat', sys: true, text: `房主把 ${p.name} 设置成了${mode === 'creative' ? '创造' : mode === 'spectator' ? '旁观' : '生存'}模式` }, p);
    return true;
  }
  toAll(o, except) { for (const p of this.peers.values()) if (p.joined && p !== except) p.link.send(o); }
  // the first message: the world (seed, settings, the host's changed chunks and its block entities), the guest's own
  // last visit, where to appear
  welcome(p) {
    if (p.joined) return; // 2026-12-17：pc 与 datachannel 都会报 'open'，只欢迎一次
    const g = this.g, w = g.world, m = g.worldMeta;
    const keys = new Set(w.savedIndex || []);
    for (const ch of w.chunks.values()) if (ch.modified) keys.add(ckey(ch.cx, ch.cz));
    let saved = (m.guests || {})[p.name.toLowerCase()] || null;
    // (left while dead: back at the spawn point, alive)
    if (saved && !(saved.health > 0)) saved = { ...saved, health: 20, food: 20, sat: 5, pos: [...(g.player.spawn || m.spawn || g.player.pos)] };
    const sp = g.player.pos;
    const bes = [...g.blockEntities].filter(([k]) => beKey(k)).map(([k, be]) => [k, JSON.parse(beJson(be) || 'null')]), parts = [];
    for (let i = 0, cur = [], n = 0; i <= bes.length; i++) {
      if (i === bes.length || n > 150000) { if (cur.length) parts.push({ t: 'wbes', list: cur }); cur = []; n = 0; if (i === bes.length) break; }
      cur.push(bes[i]); n += JSON.stringify(bes[i]).length;
    }
    const kl = [...keys];
    for (let i = 0; i < kl.length; i += 15000) parts.push({ t: 'wkeys', list: kl.slice(i, i + 15000) });
    for (const q of parts) p.link.send(q);
    p.link.send({
      t: 'welcome', name: m.name, seed: m.seed, gen: m.gen, mode: g.mode === 'spectator' ? 'survival' : g.mode, difficulty: g.difficulty, hardcore: !!g.hardcore,
      time: g.worldTime, weather: g.weather, rain: g.rainTarget, spawn: g.player.spawn || m.spawn, near: [sp[0], sp[1], sp[2]], host: p2pMyName() || 'Host',
      saved, sponsor: this.sponsor, players: [...this.peers.values()].filter((q) => q.joined).map((q) => q.name),
    });
    p.joined = true;
    p.avatar = new GuestAvatar(g, p, sp[0], sp[1], sp[2]);
    g.entities.push(p.avatar);
    g.ui.message(`${p.name} 加入了游戏`, '#FFFF55');
    this.toAll({ t: 'chat', sys: true, text: `${p.name} 加入了游戏` }, p);
    Telemetry.count && Telemetry.count('p2p_guest');
  }
  onMsg(p, m) {
    const g = this.g;
    if (m instanceof Uint8Array) return;
    switch (m.t) {
      case 'state': {
        p.state = m; const a = p.avatar; if (!a || !Array.isArray(m.pos)) return;
        a.netPos = m.pos.slice(0, 3); a.lerpN = 2; a.netYaw = m.yaw; a.netHead = m.yaw; a.netPitch = m.pitch; a.sneaking = !!m.sneak;
        if (m.swing) a.swingT = 6; a.heldId = m.held ?? null; a.armorItems = (m.armor || []).map((id) => (id == null ? null : { id, count: 1 }));
        a.creative = m.mode === 'creative'; a.spectator = m.mode === 'spectator'; a.mode = m.mode || a.mode; a.deadGuest = !!m.dead; a.flying = !!m.flying; a.netSwim = !!m.swim;
        if (m.look) a.look = m.look;
        break;
      }
      case 'chunk': {
        // a chunk the host's world changed: from memory (loaded) or the save
        const w = g.world, k = ckey(m.cx, m.cz), ch = w.chunks.get(k);
        const reply = (rec) => p.link.send(p2pFrame(1, m.id, rec ? p2pPackChunk(rec) : new Uint8Array(0)));
        if (ch && ch.modified) reply(encodeChunk(ch));
        else if (w.savedChunks && w.savedChunks.has(k)) reply(w.savedChunks.get(k));
        else DB.getChunk(w.savedStore, m.cx, m.cz).then((r) => reply(r || (ch ? encodeChunk(ch) : null)), () => reply(null));
        break;
      }
      case 'b': for (const [x, y, z, id, meta, wl] of m.list || []) { if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z) || !BLOCKS[id]) continue; p2pBlocks.from = p; g.world.setBlock(x, y, z, id, meta | 0, 3); if (wl !== undefined) g.world.setWaterlogged(x, y, z, !!wl); p2pBlocks.from = null; } break;
      case 'be': if (beKey(m.k) && m.data && typeof m.data === 'object') { const be = g.blockEntities.get(m.k); if (be) Object.assign(be, m.data); else g.blockEntities.set(m.k, m.data); this.beSent.set(m.k, beJson(g.blockEntities.get(m.k))); this.toAll({ t: 'be', k: m.k, data: m.data }, p); } break;
      case 'drop': if (m.stack && ITEMS[m.stack.id] && Array.isArray(m.pos)) { const e = g.dropItem(m.pos[0], m.pos[1], m.pos[2], fixSavedStack({ ...m.stack }), m.vel); if (e) e.pickup = 40; } break;
      case 'pickup': {
        const e = g.entities.find((q) => q.p2pId === m.id && !q.dead), a = p.avatar;
        // (an item just dropped waits its pickup delay, as for the host)
        if (!e || !a || (e.pickup > 0) || Math.hypot(e.pos[0] - a.pos[0], e.pos[1] - a.pos[1], e.pos[2] - a.pos[2]) > 4) break;
        if (e instanceof ItemEntity && e.stack) { p.link.send({ t: 'give', stack: e.stack }); e.dead = true; Sound.ev && Sound.ev('entity.item.pickup', e.pos, 0.2, 1.5); }
        else if (e instanceof ExperienceOrb) { p.link.send({ t: 'xp', n: e.value || e.v || 1 }); e.dead = true; }
        break;
      }
      case 'hit': {
        const e = g.entities.find((q) => q.p2pId === m.id && !q.dead);
        if (e && e.hurt && typeof m.dmg === 'number' && m.dmg > 0 && m.dmg < 100) e.hurt(m.dmg, { type: 'player', attacker: p.avatar, player: true, kb: m.kb });
        break;
      }
      case 'chat': { const t = String(m.text || '').slice(0, 256); if (!t) break; g.ui.message(`<${p.name}> ${t}`); this.toAll({ t: 'chat', name: p.name, text: t }, p); break; }
      case 'mark': if (Array.isArray(m.pos)) { Marks.add(p.name, m.pos.map((v) => v | 0)); g.ui.message(`${p.name} 标记了一个位置`, '#FFD24A'); this.toAll({ t: 'mark', name: p.name, pos: m.pos }, p); } break;
      case 'pstate': { const M = g.worldMeta; if (M && m.data) { (M.guests || (M.guests = {}))[p.name.toLowerCase()] = m.data; } break; }
    }
  }
  // every tick: block changes out; every other tick: what each guest sees; every half second: block entities that changed
  tick() {
    const g = this.g;
    if (!this.peers.size) { this.blocks.length = 0; return; }
    if (this.blocks.length) {
      const list = this.blocks.splice(0);
      this.toAll({ t: 'B', list });
    }
    if (g.tickCount % 2 === 0) for (const p of this.peers.values()) if (p.joined && p.avatar) p.link.send(this.snapshot(p));
    if (g.tickCount % 10 === 0) {
      for (const [k, be] of g.blockEntities) {
        if (!beKey(k)) continue;
        const j = beJson(be);
        if (this.beSent.get(k) !== j) { this.beSent.set(k, j); this.toAll({ t: 'be', k, data: JSON.parse(j) }); }
      }
    }
    if (g.tickCount % 40 === 0) this.toAll({ t: 'env', time: g.worldTime, weather: g.weather, rain: g.rainTarget, difficulty: g.difficulty });
  }
  // the entities near a guest: mobs, items, orbs, and the other players
  snapshot(p) {
    const g = this.g, a = p.avatar, R2 = 64 * 64, ents = [];
    for (const e of g.entities) {
      if (e.dead || e === a) continue;
      const dx = e.pos[0] - a.pos[0], dz = e.pos[2] - a.pos[2];
      if (dx * dx + dz * dz > R2) continue;
      if (!e.p2pId) e.p2pId = this.nextEnt++;
      const r = [e.p2pId, 0, +e.pos[0].toFixed(2), +e.pos[1].toFixed(2), +e.pos[2].toFixed(2), +(e.yaw || 0).toFixed(2)];
      if (e instanceof GuestAvatar) { r[1] = 'player'; r.push({ name: e.name, look: e.look || null, held: e.heldId ?? null, armor: (e.armorItems || []).map((s) => s && s.id), sneak: !!e.sneaking, swing: e.swingT > 0, pitch: e.netPitch || 0, swim: !!e.netSwim }); }
      else if (e instanceof ItemEntity) { if (!e.stack) continue; r[1] = 'item'; r.push({ id: e.stack.id, n: e.stack.count }); }
      else if (e instanceof ExperienceOrb) { r[1] = 'xp'; r.push({ v: e.value || e.v || 1 }); }
      else if (e instanceof Mob && e.type) {
        r[1] = e.type;
        r.push({ b: +(e.bodyYaw ?? e.yaw ?? 0).toFixed(2), h: +(e.headYaw || 0).toFixed(2), p: +(e.pitch || 0).toFixed(2), ls: +(e.limbSwing || 0).toFixed(2), la: +(e.limbAmt || 0).toFixed(2),
          baby: e.baby ? 1 : 0, sh: e.sheared ? 1 : 0, wc: e.woolColor || 0, sz: typeof e.size === 'number' ? e.size : undefined, fuse: e.fuse, ht: e.hurtTime || 0, dt: e.deathTime || 0, sw: e.swingT || 0, held: e.heldId ?? (e.hand && e.hand.id), name: e.customName });
      } else continue;
      ents.push(r);
    }
    // the host itself, as a player
    const hp = g.player;
    ents.push([-1, 'player', +hp.pos[0].toFixed(2), +hp.pos[1].toFixed(2), +hp.pos[2].toFixed(2), +hp.yaw.toFixed(2), { name: p2pMyName() || 'Host', look: typeof Skins !== 'undefined' ? Skins.mine(g) : null, held: hp.inv.held ? hp.inv.held.id : null, armor: hp.inv.slots.slice(36, 40).map((s) => s && s.id), sneak: !!hp.sneaking, swing: hp.swingT > 0, pitch: hp.pitch, swim: !!hp.swimming }]);
    return { t: 'E', list: ents };
  }
  // a block changed in the host's world (game play, not generation): to the guests, and the chunk marked changed
  onBlock(x, y, z, id, meta, wl) { if (this.peers.size) this.blocks.push([x, y, z, id, meta, wl]); }
  kick(id) { const p = this.peers.get(id); if (!p) return; p.link.send({ t: 'kicked', reason: '房主请你离开了房间' }); setTimeout(() => this.dropPeer(id, '被房主请出了房间'), 300); }
  close() {
    this.state = 'closed';
    for (const p of this.peers.values()) { p.link.send({ t: 'closed' }); p.link.close(); if (p.avatar) p.avatar.dead = true; }
    this.peers.clear();
    try { this.ws && this.ws.close(); } catch (e) { }
    if (this.g.p2pHost === this) this.g.p2pHost = null;
  }
}

// ---------------------------------------------------------------------------
// 有人要加入：房主确认（跟我的世界中国版一样，弹提示问「允许 / 拒绝」）
// 房主在游戏里也能看到；允许之后对方才开始连，拒绝就立刻回绝，不用对方干等。
// 用游戏自带的 ConfirmScreen，所以样式和其他确认框一致。
// ---------------------------------------------------------------------------
class JoinRequestScreen extends ConfirmScreen {
  constructor(game, req, done) {
    super(game, '有人想加入', String(req.name || 'Guest') + ' 想加入你的世界，允许吗？', '允许', done);
    this.pauses = false;          // 房主的世界继续跑，不因为有人敲门就暂停
  }
  layout() {
    super.layout();
    if (this.widgets[1]) this.widgets[1].label = '拒绝';
  }
}

// 2026-12-17：入本地房间失败（握手超时、信令断、房主掉线）时的「重试 / 取消」界面。
// 可以无限点「重试」直到连上，只有「取消」才返回 —— 对应「断线后站在这里、可一直重试」。
class RetryJoinScreen extends MenuScreen {
  constructor(game, o) {
    super(game, (o && o.title) || '连接失败');
    this.reason = (o && o.reason) || '';
    this.tip = (o && o.tip) || '';
    this.onRetry = o && o.onRetry;
    this.onCancel = o && o.onCancel;
    this.titleY = 56;
    this.pauses = false;
  }
  layout() {
    const u = this.game.ui, cx = u.w / 2, y = Math.floor(u.h / 6 + 150);
    this.widgets = [
      { x: cx - 155, y, w: 150, h: 20, label: '重试', onClick: () => this.onRetry && this.onRetry() },
      { x: cx + 5, y, w: 150, h: 20, label: '取消', onClick: () => this.onCancel && this.onCancel() },
    ];
  }
  drawExtra(ui) {
    const c = ui.ctx, cx = ui.w / 2;
    let yy = 84;
    if (this.reason) { Font.center(c, fitText(this.reason, Math.min(ui.w - 24, 420)), cx, yy, '#FFFFFF'); yy += 16; }
    if (this.tip) { Font.center(c, fitText(this.tip, Math.min(ui.w - 24, 420)), cx, yy, '#A0A0A0'); }
  }
  onEsc() { if (this.onCancel) this.onCancel(); }
}

// ================================== the guest ==================================
class LocalGuest {
  constructor(g, code, name, parent) { this.g = g; this.code = code; this.name = name; this.parent = parent || null; this.reqs = new Map(); this.nextReq = 1; this.mirrors = new Map(); this.picks = new Map(); this.beSnap = new Map(); this.outBlocks = []; this.state = 'connecting';
    // 2026-12-17：整个入房会话用同一个身份。重试时房主端认得这位（120 秒内允许过就不再弹框），
    // 不会出现「重试一次、房主那边又弹一次允许/拒绝」。
    this.me = sigRid(); this._cancelled = false; }
  // 2026-12-17：入房流程重做。以前任何一步失败都直接弹「没能进入本地房间」丢回标题；
  // 现在失败停在「重试 / 取消」界面，可以无限重试（断线重连、房主刚掉线都能等回来），
  // 只有点「取消」才走人。
  join() {
    if (!this._pending) this._pending = new Promise((res, rej) => { this.res = res; this.rej = rej; });
    this._attempt();
    return this._pending;
  }
  _attempt() {
    if (this._cancelled) return;
    this.state = 'connecting';
    this.attemptN = (this.attemptN || 0) + 1;
    this._phase(this.attemptN === 1 ? '正在连接本地房间 ' + this.code + '…' : '正在重新连接（第 ' + this.attemptN + ' 次）…');
    const ws = this.ws = p2pSignalConnect();
    ws.onopen = () => ws.send(JSON.stringify({ t: 'join', code: this.code, token: Account.token || undefined, name: this.name, me: this.me }));
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch (err) { return; }
      if (m.t === 'joined') {
        this.hostName = m.host;
        // 2026-12-17：'joined' 只代表「请求已送到房主」，不是「房主已允许」。
        // 房主点「允许」之前，真正发生的事是等 offer —— 提示要如实说。
        this._phase('请求已发送，等待房主允许…');
        const link = new P2PLink(m.ice, (x) => { if (this.link === link) this.onMsg(x); }, (st) => {
          // 2026-12-17：this.link === link —— 上一次尝试的旧连接晚到的断开事件
          // 不能误杀正在进行的新一轮重试。
          if (this.link !== link) return;
          if (st === 'open') {
            try { P2PLog.iceType(link.pc, (t) => P2PLog.ev(this.code, 'p2p_open', this.name + ' 连通（' + t + '）')); } catch (e) { }
            return;
          }
          // 进房途中 和 游戏中 断开，都走「重试 / 取消」，不再一断就踢回标题。
          // 游戏中的重试 = 重新进一次房：位置和背包由房主那边存的 pstate 恢复。
          if (st === 'failed' || st === 'closed' || st === 'disconnected') {
            if (this.state === 'connecting') this._fail('和房主的连接还没建好就断了（网络可能不稳定，点「重试」再试）', 'p2p ' + st);
            else if (this.state === 'joined') this._fail('和房主的连接断开了', 'p2p ' + st);
          }
        });
        this.link = link;
        const pc = link.make((d) => { if (this.ws === ws) ws.send(JSON.stringify({ t: 'signal', data: d })); });
        pc.ondatachannel = (ev) => { if (this.link === link) link.wire(ev.channel); };
        this._hsTimer = setTimeout(() => { if (this.state === 'connecting' && !this._cancelled) this._fail('还没连上：可能房主还没允许，或两边网络没法直连（点「重试」再试，或让房主先允许）', '30s 握手超时'); }, 30000);
      } else if (m.t === 'signal') {
        // 房主点了「拒绝」：立刻告诉他，不用等 30 秒超时
        if (m.data && m.data.t === 'rejected') { this._fail('房主拒绝了你的加入请求', 'denied'); return; }
        // 收到 offer = 房主已允许，开始真正握手
        if (m.data && m.data.sdp) {
          this._phase('房主已允许，正在建立连接…');
          try { P2PLog.ev(this.code, 'offer_recv', this.name + ' 收到房主 offer'); } catch (e) { }
        }
        if (this.link) this.link.signal(m.data, (d) => { if (this.ws === ws) ws.send(JSON.stringify({ t: 'signal', data: d })); }).catch((err) => console.warn('p2p', err));
      }
      else if (m.t === 'error') { if (this.ws === ws) this._fail(String(m.reason || '联机服务出错了'), 'signal error: ' + (m.reason || '?')); }
      else if (m.t === 'closed') { if (this.ws === ws) this._fail('房主关闭了房间（或房主掉线了）', 'room closed'); }
    };
    // 2026-12-17：旧连接（上一次尝试的 ws）在重试之后才慢慢关闭/报错时，
    // 不能再把它当成「当前这次」的失败 —— 用 this.ws === ws 区分新旧。
    ws.onerror = () => { if (this.ws === ws && this.state === 'connecting' && !this._cancelled) this._fail('连不上联机服务（检查一下网络）', 'ws error'); };
  }
  // 失败（无论进房途中还是游戏中断开）：弹「重试 / 取消」，可以无限重试。
  // 客人在 Firebase 的在场标记保留（ws 的 onDisconnect 会兜底清理），
  // 重试时同一身份重新 join → 房主收到 child_changed → 认得这位（120 秒内允许过不弹框）。
  _fail(why, reason) {
    if (this.state === 'left' || this._cancelled) return;
    const was = this.state; this.state = 'left';
    if (this._hsTimer) { clearTimeout(this._hsTimer); this._hsTimer = null; }
    this._cleanupAttempt();
    try { P2PLog.ev(this.code, 'p2p_fail', this.name + ' 失败（' + (reason || why) + '）'); } catch (e) { }
    const g = this.g;
    if (was === 'joined') {
      // 游戏中断开：清掉本地世界状态，重试时重新加载
      g.p2pGuest = null; g.worldMeta = null; this.mirrors.clear();
      try { g.startTitle(); } catch (e) { }
    }
    g.ui.open(new RetryJoinScreen(g, {
      title: was === 'joined' ? '和房主的连接断开了' : '进入本地房间失败',
      reason: why,
      tip: '可以一直点「重试」，连上为止；点「取消」返回',
      onRetry: () => { this.mirrors.clear(); this.join(); },
      onCancel: () => this._cancel(was === 'joined'),
    }));
  }
  // 兼容旧调用（onMsg 里的 kicked / closed / welcome 失败）
  lost(why) { this._fail(why); }
  _cancel(fromGame) {
    if (this._cancelled) return;
    this._cancelled = true; this.state = 'left';
    if (this._hsTimer) { clearTimeout(this._hsTimer); this._hsTimer = null; }
    try { P2PLog.ev(this.code, 'join_cancel', this.name + ' 取消入房（第 ' + ((this.attemptN || 0) + 1) + ' 次尝试）'); } catch (e) { }
    this._cleanupAttempt();
    const g = this.g;
    g.p2pGuest = null;
    if (fromGame) { g.worldMeta = null; this.mirrors.clear(); }
    try { g.startTitle(); } catch (e) { }
    g.ui.open(this.parent || new TitleScreen(g));
    if (this._pending) { this._pending = null; this.res && this.res(); }
    this.attemptN = 0;
  }
  _cleanupAttempt() {
    try { this.link && this.link.close(); } catch (e) { } try { this.ws && this.ws.close(); } catch (e) { }
    this.link = null; this.ws = null;
  }
  // 入房阶段的载入画面：只显示真实阶段文字，带「取消」。
  // 2026-12-17：这里以前显示的「区块 N」其实是标题背景世界的生成数，跟房间毫无关系，
  // 但玩家一直盯着它以为在加载房间（数字会飙到一百几），误导成「一直在加载」。
  _phase(text) {
    if (this._cancelled) return;
    const g = this.g;
    let ls = (g.ui.screen instanceof LoadingScreen && !g.ui.screen.queue) ? g.ui.screen : null;
    if (!ls) { g.ui.open(new LoadingScreen(g, text)); ls = g.ui.screen; }
    else ls.text = text;
    ls.hideChunks = true;
    if (!ls.cancel) ls.setCancel(() => this._cancel());
  }
  leave() {
    if (this.state === 'left') return;
    this.sendState(true);
    this.state = 'left';
    setTimeout(() => { try { this.link && this.link.close(); } catch (e) { } try { this.ws && this.ws.close(); } catch (e) { } }, 300);
  }
  send(o) { return this.link && this.link.send(o); }
  // the host's world, as a world of this game: its store id makes the chunk reads go to the host
  async onWelcome(m) {
    const g = this.g, id = 'p2p~' + this.code;
    this.meta = {
      id, name: m.name + '（本地房间）', seed: String(m.seed), gen: m.gen || 2, mode: m.mode, flat: false, difficulty: m.difficulty, hardcore: m.hardcore, cheats: false,
      time: m.time, weather: m.weather, rainTarget: m.rain, spawn: m.spawn, tutorial: -1, dims: { overworld: { blockEntities: Object.fromEntries(this.wbes || []), mobs: [] } },
      player: m.saved || null, created: Date.now(), lastPlayed: Date.now(),
    };
    this.keys = new Set(this.wkeys || []);
    for (const [k, be] of this.wbes || []) this.beSnap.set(k, beJson(be));
    g.p2pGuest = this; this.state = 'joined';
    // 2026-12-17：进世界阶段换成真正的载入画面（这时「区块 N」才是房间里世界的进度）
    if (g.ui.screen instanceof LoadingScreen && !g.ui.screen.queue) g.ui.open(new LoadingScreen(g, '正在加载世界…'));
    try {
      await g.loadWorld(id);
    } catch (e) {
      // 进世界失败（比如存档读不出来）：别卡死在载入画面，给个能重试的出口
      this._fail('进入房间的世界时出错：' + e.message);
      return;
    }
    // a first visit: next to the host
    if (!m.saved && m.near) { const p = g.player; p.pos = [m.near[0] + 1, m.near[1] + 0.5, m.near[2] + 1]; p.prev = [...p.pos]; p.spawn = m.spawn; }
    if (m.sponsor && m.sponsor.text) g.pendingPin = { text: String(m.sponsor.text).slice(0, 80), ms: clamp(+m.sponsor.seconds || 30, 0, 300) * 1000 };
    g.ui.message(`已进入 ${m.host} 的本地房间` + (m.players && m.players.length ? `（还有 ${m.players.join('、')}）` : ''), '#55FF55');
    if (this._pending) { this._pending = null; this.res && this.res(); }
  }
  onMsg(m) {
    const g = this.g;
    if (m instanceof Uint8Array) {
      if (m[0] === 1) { const id = new DataView(m.buffer, m.byteOffset).getUint32(1), r = this.reqs.get(id); if (r) { this.reqs.delete(id); r(m.length > 5 ? p2pUnpackChunk(m.subarray(5)) : null); } }
      return;
    }
    switch (m.t) {
      case 'wkeys': (this.wkeys || (this.wkeys = [])).push(...m.list); break;
      case 'wbes': (this.wbes || (this.wbes = [])).push(...m.list); break;
      case 'welcome': this.onWelcome(m).catch((e) => this.lost('进入失败：' + e.message)); break;
      case 'B': {
        const w = g.world; if (!w || g.worldMeta !== this.meta) break;
        p2pBlocks.applying++;
        try {
          for (const [x, y, z, id, meta, wl] of m.list) {
            const k = ckey(x >> 4, z >> 4);
            this.keys.add(k); if (w.savedIndex) w.savedIndex.add(k);
            if (w.chunks.has(k)) { w.setBlock(x, y, z, id, meta, 3); if (wl !== undefined) w.setWaterlogged(x, y, z, !!wl); }
            else if (w.savedChunks) w.savedChunks.delete(k); // (read again from the host when it loads)
          }
        } finally { p2pBlocks.applying--; }
        break;
      }
      case 'be': if (beKey(m.k) && m.data) { const be = g.blockEntities.get(m.k); if (be) { for (const k in m.data) be[k] = m.data[k]; } else g.blockEntities.set(m.k, m.data); this.beSnap.set(m.k, beJson(g.blockEntities.get(m.k))); } break;
      case 'E': this.onEntities(m.list); break;
      case 'env': g.worldTime = m.time; g.weather = m.weather; g.rainTarget = m.rain; g.difficulty = m.difficulty; break;
      case 'hurt': {
        const p = g.player; if (!p || p.deathTime > 0) break;
        const from = m.from ? { pos: m.from, type: 'mob', name: m.name } : null;
        try { p.hurt(m.dmg, { type: m.kind === 'player' ? 'player' : m.kind || 'mob', attacker: from, entity: from }); } catch (e) { p.hurt(m.dmg, { type: 'generic' }); }
        break;
      }
      case 'give': { const st = fixSavedStack({ ...m.stack }); const left = g.player.inv.add(st); Sound.ev && Sound.ev('entity.item.pickup', null, 0.2, 1.5); if (left && left.count) this.send({ t: 'drop', stack: left, pos: g.player.pos.slice(0, 3) }); break; }
      case 'xp': g.addXp(m.n | 0); Sound.ev && Sound.ev('entity.experience_orb.pickup', null, 0.1, 1); break;
      case 'chat': g.ui.message(m.sys ? m.text : `<${m.name}> ${m.text}`, m.sys ? '#FFFF55' : '#FFFFFF'); break;
      case 'mark': Marks.add(String(m.name).slice(0, 16), (m.pos || []).map((v) => v | 0)); g.ui.message(`${m.name} 标记了一个位置`, '#FFD24A'); break;
      case 'mode': { // 2026-12-16：混合房间，房主给本客机设模式
        if (['survival', 'creative', 'spectator'].includes(m.mode)) { g.setMode(m.mode, true); g.ui.message('房主把你的游戏模式设置成了' + { survival: '生存', creative: '创造', spectator: '旁观' }[m.mode] + '模式', '#55FF55'); this.sendState(true); }
        break;
      }
      case 'kicked': this.lost(m.reason || '房主请你离开了房间'); break;
      case 'closed': this.lost('房主关闭了房间'); break;
    }
  }
  // the host's entities, as mirrors: made, moved, removed
  onEntities(list) {
    const g = this.g, seen = new Set();
    for (const r of list) {
      const [id, type, x, y, z, yaw, d] = r;
      seen.add(id);
      let e = this.mirrors.get(id);
      if (e && e.mirrorType !== type) { e.dead = true; e = null; }
      if (!e) {
        if (type === 'player') e = new NetPlayer(g, x, y, z, d.name);
        else if (type === 'item') { e = new ItemEntity(g, x, y, z, { id: d.id, count: d.n || 1 }, [0, 0, 0]); e.tick = netItemTick; e.pickup = 1e9; }
        else if (type === 'xp') { e = new ExperienceOrb(g, x, y, z, d.v || 1); e.tick = netItemTick; }
        else { try { e = createMob(g, type, x, y, z); } catch (err) { e = null; } if (!e) continue; }
        e.p2pMirror = true; e.p2pId = id; e.mirrorType = type; e.remote = true; e.alwaysTick = true; e.persistent = false;
        if (type !== 'item' && type !== 'xp') e.tick = netEntityTick;
        e.netPos = [x, y, z]; e.lerpN = 0; e.netYaw = e.yaw = e.bodyYaw = e.prevBodyYaw = yaw;
        // hitting a mirror hits the host's mob
        if (type !== 'item' && type !== 'xp') e.hurt = (dmg, src) => { if (type === 'player') return false; const p = g.player, k = [e.pos[0] - p.pos[0], e.pos[2] - p.pos[2]]; this.send({ t: 'hit', id, dmg, kb: k }); e.hurtTime = 10; return true; };
        g.entities.push(e); this.mirrors.set(id, e);
      }
      e.netPos = [x, y, z]; e.lerpN = 3; e.netYaw = yaw;
      if (type === 'player') { e.name = d.name; e.look = d.look; e.heldId = d.held; e.armorItems = (d.armor || []).map((i) => (i == null ? null : { id: i, count: 1 })); e.sneaking = d.sneak; if (d.swing && !(e.swingT > 0)) e.swingT = 6; e.netPitch = d.pitch; e.netHead = yaw; e.netSwim = d.swim; }
      else if (d && type !== 'item' && type !== 'xp') {
        e.netHead = yaw + (d.h || 0); e.netPitch = d.p; e.limbSwing = d.ls; e.limbAmt = d.la; e.prevLimb = d.ls;
        if (d.baby) e.baby = true; e.sheared = !!d.sh; e.woolColor = d.wc; if (d.sz !== undefined) e.size = d.sz; if (d.fuse !== undefined) e.fuse = d.fuse;
        if (d.ht > (e.hurtTime || 0)) e.hurtTime = d.ht; if (d.dt && !e.deathTime) e.deathTime = 1; if (d.sw) e.swingT = d.sw; e.heldId = d.held ?? null; if (d.name) e.customName = d.name;
      } else if (type === 'item' && e.stack && (e.stack.id !== d.id || e.stack.count !== d.n)) e.stack = { id: d.id, count: d.n, dmg: 0 };
    }
    for (const [id, e] of this.mirrors) if (!seen.has(id)) { if (!(e.deathTime > 0)) e.dead = true; this.mirrors.delete(id); }
  }
  // this player, ten times a second
  sendState(final) {
    const g = this.g, p = g.player; if (!p) return;
    this.send({ t: 'state', pos: p.pos.map((v) => +v.toFixed(2)), yaw: +p.yaw.toFixed(3), pitch: +p.pitch.toFixed(3), sneak: !!p.sneaking, swing: p.swingT > 0, held: p.inv.held ? p.inv.held.id : null,
      armor: p.inv.slots.slice(36, 40).map((s) => s && s.id), mode: g.mode, dead: p.deathTime > 0, flying: !!p.flying, swim: !!p.swimming, look: Skins.mine(g) });
    if (final || g.tickCount % 200 === 0) this.send({ t: 'pstate', data: { pos: [...p.pos], yaw: p.yaw, pitch: p.pitch, health: p.health, food: p.food, sat: p.saturation, xp: p.xp, inv: p.inv.slots, sel: p.inv.sel, flying: p.flying, effects: [] } });
  }
  // the guest's own tick: the player and the mirrors; the host simulates the world
  tick() {
    const g = this.g, p = g.player;
    if (g.tickCount % 2 === 0) this.sendState();
    for (const e of g.entities) if (!e.dead) g.tickEntity(e);
    g.entities = g.entities.filter((e) => !e.dead);
    g.guard('particles', () => g.particles.tick());
    if (g.dim === 'overworld' && g.weather > 0.2 && g.tickCount % 2 === 0) g.rainParticles();
    // items and orbs within reach: asked for (the host gives them if they are still there)
    for (const [id, e] of this.mirrors) {
      if (!(e instanceof ItemEntity || e instanceof ExperienceOrb) || p.deathTime > 0) continue;
      if (Math.hypot(e.pos[0] - p.pos[0], e.pos[1] + 0.25 - (p.pos[1] + 0.9), e.pos[2] - p.pos[2]) > 1.6) continue;
      const t = this.picks.get(id) || 0; if (performance.now() - t < 600) continue;
      this.picks.set(id, performance.now()); this.send({ t: 'pickup', id });
    }
    if (this.outBlocks.length) this.send({ t: 'b', list: this.outBlocks.splice(0) });
    // block entities this player changed (a chest it put things in): to the host
    if (g.tickCount % 10 === 0) for (const [k, be] of g.blockEntities) {
      if (!beKey(k)) continue;
      const j = beJson(be);
      if (this.beSnap.get(k) !== j) { this.beSnap.set(k, j); this.send({ t: 'be', k, data: JSON.parse(j) }); }
    }
  }
  // a chunk the host's world changed: read from the host
  requestChunk(cx, cz) {
    return new Promise((res) => {
      const id = this.nextReq++;
      this.reqs.set(id, res);
      if (!this.send({ t: 'chunk', id, cx, cz })) { this.reqs.delete(id); res(null); }
      setTimeout(() => { if (this.reqs.has(id)) { this.reqs.delete(id); res(null); } }, 20000);
    });
  }
}

// ---- the game around them ----
(() => {
  // the guest's world lives in the host: its store reads go there, nothing of it is saved here
  const isP2P = (id) => typeof id === 'string' && id.startsWith('p2p~');
  const gw = DB.getWorld.bind(DB), pw = DB.putWorld.bind(DB), pc = DB.putChunks.bind(DB), gc = DB.getChunk.bind(DB), ck = DB.chunkKeys.bind(DB);
  DB.getWorld = (id) => (isP2P(id) ? Promise.resolve(game.p2pGuest && game.p2pGuest.meta) : gw(id));
  DB.putWorld = (w) => (isP2P(w && w.id) ? Promise.resolve() : pw(w));
  DB.putChunks = (id, list) => (isP2P(id) ? Promise.resolve() : pc(id, list));
  DB.chunkKeys = (id) => { if (!isP2P(id)) return ck(id); const G = game.p2pGuest, out = new Set(); if (G && !id.includes('~nether') && !/~end$/.test(id.replace(/^p2p~/, ''))) for (const k of G.keys) out.add(k); return Promise.resolve(out); };
  DB.getChunk = (id, cx, cz) => (isP2P(id) ? (game.p2pGuest ? game.p2pGuest.requestChunk(cx, cz) : Promise.resolve(undefined)) : gc(id, cx, cz));
  // block changes: the host's go to the guests; the guest's to the host (unless they came from there)
  const sb = World.prototype.setBlock, sm = World.prototype.setMeta, swl = World.prototype.setWaterlogged;
  const relay = (w, x, y, z) => {
    const g = typeof game !== 'undefined' && game; if (!g || g.world !== w) return;
    const id = w.getBlock(x, y, z), meta = w.getMeta(x, y, z), wl = w.isWaterlogged(x, y, z) ? 1 : 0;
    if (g.p2pHost) g.p2pHost.onBlock(x, y, z, id, meta, wl);
    else if (g.p2pGuest && !p2pBlocks.applying && g.p2pGuest.state === 'joined') g.p2pGuest.outBlocks.push([x, y, z, id, meta, wl]);
  };
  World.prototype.setBlock = function (x, y, z, ...a) { const r = sb.call(this, x, y, z, ...a); if (r !== false) relay(this, x, y, z); return r; };
  World.prototype.setMeta = function (x, y, z, meta) { const before = this.getMeta(x, y, z); const r = sm.call(this, x, y, z, meta); if (before !== meta) relay(this, x, y, z); return r; };
  World.prototype.setWaterlogged = function (x, y, z, v) { const r = swl.call(this, x, y, z, v); relay(this, x, y, z); return r; };
  // a guest's dropped items land in the host's world (anyone may pick them up)
  const di = Game.prototype.dropItem;
  Game.prototype.dropItem = function (x, y, z, stack, vel) {
    if (this.p2pGuest && this.p2pGuest.state === 'joined' && stack && stack.count > 0) { this.p2pGuest.send({ t: 'drop', stack: { ...stack }, pos: [x, y, z], vel }); return null; }
    return di.call(this, x, y, z, stack, vel);
  };
  // the host's hostile mobs: each one's tick sees its nearest player as "the player" (who it chases, hits, and whose
  // distance keeps it from despawning)
  const te = Game.prototype.tickEntity;
  Game.prototype.tickEntity = function (e) {
    const H = this.p2pHost;
    if (!H || !H.peers.size || !(e instanceof Mob) || e instanceof GuestAvatar || !(e.T && e.T.hostile)) return te.call(this, e);
    let best = this.player, bd = e.distTo(this.player);
    for (const p of H.peers.values()) { const a = p.avatar; if (a && !a.dead && !a.deadGuest && !a.creative && !a.spectator) { const d = e.distTo(a); if (d < bd) { bd = d; best = a; } } }
    if (best === this.player) return te.call(this, e);
    const hp = this.player; this.player = best;
    try { return te.call(this, e); } finally { this.player = hp; }
  };
  // while a room is open nothing pauses the world (the others go on playing)
  const tick = Game.prototype.tick;
  Game.prototype.tick = function () {
    const sc = this.ui && this.ui.screen, hold = sc && sc.pauses && (this.p2pHost || this.p2pGuest);
    if (hold) sc.pausesWas = sc.pauses, sc.pauses = false;
    try { tick.call(this); } finally { if (hold) sc.pauses = sc.pausesWas; }
    if (this.p2pHost && this.state === 'play') this.guard('p2p host', () => this.p2pHost.tick());
  };
  // chat: a guest's goes to the host; the host's (not commands) to the guests
  const rc = runCommand;
  runCommand = function (g, text) {
    if (g.p2pGuest) { if (text.startsWith('/')) { g.ui.message('本地房间里客人不能用命令', '#FF5555'); return; } g.ui.message(`<${g.p2pGuest.name}> ${text}`); g.p2pGuest.send({ t: 'chat', text }); return; }
    if (g.p2pHost && !text.startsWith('/')) { const n = p2pMyName() || '房主'; g.ui.message(`<${n}> ${text}`); g.p2pHost.toAll({ t: 'chat', name: n, text }); return; }
    return rc(g, text);
  };
  // markers in a local room go through the host
  const mp = Marks.place;
  Marks.place = function (g) {
    if (g.p2pGuest || g.p2pHost) {
      const t = g.target, pos = t ? [...t.pos] : g.player.pos.map(Math.floor), me = g.p2pGuest ? g.p2pGuest.name : p2pMyName() || '房主';
      if (g.p2pGuest) g.p2pGuest.send({ t: 'mark', pos }); else g.p2pHost.toAll({ t: 'mark', name: me, pos });
      Marks.add(me, pos, '#55FF55'); return;
    }
    return mp.call(this, g);
  };
  // other dimensions: guests stay in the overworld, and the host stays with them
  const cd = Game.prototype.changeDimension;
  Game.prototype.changeDimension = function (...a) {
    if (this.p2pGuest) { this.ui.pinMessage('本地房间里客人暂时不能去其他维度', 3000, '#FF8080'); return; }
    if (this.p2pHost && this.p2pHost.peers.size) { this.ui.pinMessage('房间里有朋友时不能去其他维度（先关掉本地房间）', 3000, '#FF8080'); return; }
    return cd.apply(this, a);
  };
  // leaving: the host closes the room, a guest leaves it (its inventory stays with the host's world)
  const q = Game.prototype.quitToTitle;
  Game.prototype.quitToTitle = async function () {
    if (this.p2pGuest) {
      const G = this.p2pGuest; G.leave(); this.p2pGuest = null; this.worldMeta = null;
      /* 2026-12-15 用戶改稿：標題畫面唔要；喺 iframe 入面直接叫外殼關掉 MC 返小遊戲首頁 */
      if (window.parent && window.parent !== window) { try { this.ui.close(); } catch (e) { } try { window.parent.postMessage({ type: 'closeGames' }, '*'); } catch (e) { } return; }
      this.startTitle(); return;
    }
    if (this.p2pHost) this.p2pHost.close();
    return q.call(this);
  };
  // a guest's own tick (the world is the host's): in game.js tick, where the server branch is
  // saving a guest's world does nothing here (the host keeps it)
  const sw = Game.prototype.saveWorld;
  Game.prototype.saveWorld = async function (quiet) { if (this.p2pGuest) { this.p2pGuest.sendState(true); return; } return sw.call(this, quiet); };
})();

// ================================== the screens ==================================
// 开本地房间: the warning, the device check, the invite code
class LocalRoomScreen extends FormScreen {
  static genCode() {
    const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < 8; i++) s += A[(Math.random() * A.length) | 0];
    return s;
  }
  constructor(game, parent) {
    super(game, '开房间', parent); this.pauses = false; this.titleY = 8; this.code = LocalRoomScreen.genCode(); this.busy = false;
    const fps = game.fps || 0, mem = navigator.deviceMemory || 8;
    this.weak = (fps && fps < 30) || mem <= 2 || TouchDevice.kind === 'phone';
  }
  layout() {
    const u = this.game.ui, cx = u.w / 2;
    this.fields = {};
    this.addField('code', cx - 100, u.h - 82, 200, '邀请码（已自动生成；同学在同一网络里会自动看到，不用手输）', 12, (v) => v.replace(/[^A-Za-z0-9]/g, '').slice(0, 12));
    this.widgets = [
      { x: cx - 100, y: u.h - 54, w: 98, h: 20, gold: true, label: () => (this.busy ? '正在开房间…' : '开房间'), enabled: !this.busy, onClick: () => this.submit() },
      { x: cx + 2, y: u.h - 54, w: 98, h: 20, label: '换一个码', onClick: () => { this.code = LocalRoomScreen.genCode(); this.layout(); } },
      { x: cx - 100, y: u.h - 28, w: 200, h: 20, label: '返回', onClick: () => this.back() },
    ];
    this.focus('code');
  }
  async submit() {
    const g = this.game;
    if (!/^[A-Za-z0-9]{6,12}$/.test(this.code)) { this.say('邀请码要 6–12 位英文字母或数字', true); return; }
    if (!p2pSignalReady() && !RoomService.base()) { this.say(p2pSignalWhy(), true); return; }
    this.busy = true; this.say('正在开房间…'); this.layout();
    const h = new LocalHost(g, this.code);
    try { await h.open(); g.p2pHost = h; g.ui.hideInput(); g.ui.close(); g.ui.message(`本地房间已经开好：邀请码 ${this.code}（暂停 → 本地房间 可以复制邀请、查看在场的人）`, '#55FF55'); Telemetry.count && Telemetry.count('p2p_host'); }
    catch (e) { this.busy = false; this.say(e.message, true); this.layout(); }
  }
  drawExtra(ui) {
    const c = ui.ctx, cx = ui.w / 2, w = Math.min(340, ui.w - 16), x = Math.floor(cx - w / 2);
    drawCard(c, x, 22, w, 92, true);
    const lines = [['本地房间会用你的设备运行整个世界：', '#FFD24A'], ['手机 / 电脑会更耗电、发热，人多时可能卡顿；你的网络不好时，其他人也会卡；', '#FFFFFF'],
      ['你关掉游戏、切到后台或者断网，房间里所有人都会被断开。', '#FF8080'], ['建议：用电脑 + 有线或稳定的 Wi-Fi。本地房间最多 4 人（含你）。', '#A0A0A0'],
      ['朋友在时你不能去下界 / 末地；朋友的背包会保存在你的存档里。', '#A0A0A0']];
    let y = 28;
    for (const [t, col] of lines) { let s = t; while (s.length) { let n = s.length; while (n > 1 && Font.width(s.slice(0, n)) > w - 12) n--; Font.draw(c, s.slice(0, n), x + 6, y, col); s = s.slice(n); y += 10; } }
    if (this.weak) Font.center(c, fitText(TouchDevice.kind === 'phone' ? '在手机上开房间不太推荐：发热和后台断开都很常见' : '你的设备现在帧率偏低，不太推荐开本地房间', ui.w - 8), cx, 118, '#FF8080');
    this.drawFields(ui);
  }
}
// 本地房间 (pause menu, hosting): the code, who is in, sending someone away, closing the room
class LocalRoomStatusScreen extends MenuScreen {
  constructor(game, parent) { super(game, '本地房间'); this.parent = parent; this.pauses = false; this.titleY = 10; this.note = ''; }
  get H() { return this.game.p2pHost; }
  layout() {
    const u = this.game.ui, cx = u.w / 2, H = this.H;
    this.widgets = [];
    if (H) {
      const MODE_C = { survival: '生存', creative: '创造', spectator: '旁观' };
      const MODE_N = { survival: 'creative', creative: 'spectator', spectator: 'survival' };
      const ps = [...H.peers.values()].filter((p) => p.joined);
      ps.forEach((p, i) => {
        const cur = (p.avatar && p.avatar.mode) || 'survival';
        // 房主点一下切对方的模式（生存→创造→旁观循环，同原版 /gamemode）
        this.widgets.push({ x: cx - 88, y: 66 + i * 22, w: 80, h: 18, label: () => MODE_C[(p.avatar && p.avatar.mode) || 'survival'], tip: ['（房主）点一下切换 ' + p.name + ' 的游戏模式', '生存 → 创造 → 旁观'], onClick: () => { H.setPeerMode(p.id, MODE_N[(p.avatar && p.avatar.mode) || 'survival']); setTimeout(() => this.layout(), 60); } });
        this.widgets.push({ x: cx + 80, y: 66 + i * 22, w: 60, h: 18, label: '请离开', onClick: () => { H.kick(p.id); setTimeout(() => this.layout(), 400); } });
      });
      this.widgets.push(
        { x: cx - 152, y: 30, w: 98, h: 20, gold: true, label: '复制邀请', onClick: async () => { this.note = (await copyText(`来我的 OpusMC 本地房间玩：多人游戏 → 输入邀请码 ${H.code}`)) ? '已复制，发给朋友吧' : '复制失败：邀请码 ' + H.code; } },
        { x: cx - 50, y: 30, w: 98, h: 20, label: '复制邀请码', onClick: async () => { this.note = (await copyText(H.code)) ? '邀请码已复制' : '复制失败'; } },
        { x: cx + 52, y: 30, w: 100, h: 20, label: '关闭房间', onClick: () => { H.close(); this.game.ui.message('本地房间已关闭', '#AAAAAA'); this.game.ui.open(this.parent); } },
      );
    }
    this.widgets.push({ x: cx - 100, y: u.h - 28, w: 200, h: 20, label: '完成', onClick: () => this.game.ui.open(this.parent) });
  }
  drawExtra(ui) {
    const c = ui.ctx, cx = ui.w / 2, H = this.H;
    if (!H) { Font.center(c, '没有开本地房间', cx, 50, '#A0A0A0'); return; }
    const ps = [...H.peers.values()].filter((p) => p.joined);
    Font.draw(c, `邀请码 ${H.code}　·　${ps.length + 1} / ${P2P_MAX} 人　·　混合模式（生存 + 创造）`, cx - 152, 54, '#FFFF55');
    // 玩家名画在按钮左边空出来的位置（模式按钮占 cx-88..cx-8，请离开占 cx+80..cx+140）
    const rows = [{ name: (p2pMyName() || '你') + '（房主）' }, ...ps];
    rows.forEach((p, i) => { const y = 66 + i * 22; c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(cx - 152, y, 290, 18); Font.draw(c, p.name, cx - 148, y + 5, '#FFFFFF'); });
    if (!ps.length) Font.draw(c, '还没有人进来：把邀请码发给朋友，他们在「多人游戏」里输入', cx - 152, 66 + 26, '#A0A0A0');
    if (this.note) Font.center(c, this.note, cx, ui.h - 40, '#80FF80');
  }
  onEsc() { this.game.ui.open(this.parent); }
}
(() => {
  // the pause menu: open a local room (single player), or see it (hosting)
  const lay = PauseScreen.prototype.layout;
  PauseScreen.prototype.layout = function () {
    lay.call(this);
    const g = this.game;
    // 自己开的本地房间（p2pHost）必须一直有这个入口，否则开了房关不掉：
    // 以前这里一看到 g.net.room 就 return，用户只能关网页。
    if (g.p2pGuest) return;
    if (g.net && g.net.room && !g.p2pHost) return;
    const b = this.widgets.find((w) => typeof w.label === 'function' && String(w.label()).startsWith('模式：'));
    if (!b) return;
    /* 2026-12-14：以前是把「模式」按钮压成 48 宽、右边塞一个 48 宽的小按钮，
       字被挤到看不见，用户根本找不到哪里开房。改成下面单独一整行，
       并把「保存并退回到标题屏幕」往下挪一行让出位置。 */
    /* 2026-12-15 用戶改稿：遊戲內唔要「開放房間」「本地房間（已開放）…」兩個按鈕；
       開多人世界改為喺存檔列表揀「開成多人世界」（game.html openMinecraftRooms → &multi=1）。 */
    /* 2026-12-16：房主開咗本地房間時，喺模式按鈕右边加一個「房間」入口，
       入到 LocalRoomStatusScreen 可以切換每個人嘅生存/創造模式（混合模式）。
       之前 LocalRoomStatusScreen 完全冇入口，房主根本打唔到。
       y+72 右格喺本地房間係空嘅（「房間…」只係連伺服器房先有），模式按鈕保持原樣。
       注意：cx / y 係 PauseScreen.layout 嘅局部變量，呢度要自己算返（公式同 screens.js 一致）。 */
    if (g.p2pHost) {
      const u = g.ui, pcx = u.w / 2, py = Math.floor((u.h - 166) / 4) + 50;
      this.widgets.push({ x: pcx + 4, y: py + 72, w: 98, h: 20, label: () => '房间（' + (1 + [...g.p2pHost.peers.values()].filter((p) => p.joined).length) + ' 人）', tip: ['查看在房间里的人，切换他们的游戏模式（生存/创造/旁观），或请人离开'], onClick: () => g.ui.open(new LocalRoomStatusScreen(g, this)) });
    }
  };
  // joining by code: a local room when one is open under it, else a room on the service
  const sub = MultiplayerScreen.prototype.submit;
  MultiplayerScreen.prototype.submit = async function () {
    const code = String(this.code || '').replace(/[^A-Za-z0-9]/g, '');
    if (code.length >= 6) {
      if (await p2pSignalHas(code)) return joinLocalRoom(this.game, code, this);
    }
    return sub.call(this);
  };
  // (local room codes may be longer than the service's)
  const lay2 = MultiplayerScreen.prototype.layout;
  MultiplayerScreen.prototype.layout = function () { lay2.call(this); if (this.fields.code) this.fields.code.max = 12; if (this.fields.code) this.fields.code.filter = (v) => v.replace(/[^A-Za-z0-9]/g, '').slice(0, 12); };
})();
async function joinLocalRoom(g, code, parent) {
  const name = p2pMyName() || nameOnly(g.settings.netName || '') || ('Steve' + Math.floor(Math.random() * 900 + 100));
  g.ui.hideInput();
  const G = new LocalGuest(g, code, name, parent);
  await G.join();
}

// ---------------------------------------------------------------------------
// LZTX Studio：多人游戏入口（Firebase 信令版）。
// 原来作者的 MultiplayerScreen（公开房间列表那套）**原样保留**，只是主菜单不再进入它。
// 以后要用回公开房间，把 screens.js 里的入口换回 MultiplayerScreen 即可。
// ---------------------------------------------------------------------------
class LocalPlayScreen extends FormScreen {
  constructor(game, parent) {
    super(game, '多人游戏', parent);
    this.pauses = false;
    this.titleY = 8;
    const s = game.settings;
    this.name = nameOnly(s.netName || '') || (Nicknames.load()[0] || '');
    this.code = '';
    this.names = Nicknames.load();
    this.busy = false;
    this.rooms = null;      // 大厅里开着的房间（null＝还在读）
    this.online = null;     // 现在在网页版里的人
    this.lobbyErr = '';
    const why = p2pSignalReady() ? '' : p2pSignalWhy();
    if (why) this.say(why, true);
    else if (window.P2PSignal && P2PSignal.probe) {
      P2PSignal.probe().then((bad) => { if (bad) { this.say(bad, true); this.layout(); } }, () => { });
    }
    this.tickLobby();
  }

  // ---- 大厅轮询 ----
  myName() {
    return nameOnly(this.name || '') || nameOnly(this.game.settings.netName || '') || p2pMyName() || '';
  }
  // 只刷新数据，不重建控件：重建会把焦点抢回「名字」，正在打邀请码的人会被打断
  tickLobby() {
    const g = this.game;
    if (window.P2PLobby) P2PLobby.start(this.myName());
    if (p2pSignalReady() && window.P2PSignal && P2PSignal.lobby) {
      P2PSignal.lobby().then((r) => { this.rooms = r; }, (e) => { this.rooms = []; this.lobbyErr = (typeof sigReason === 'function' ? sigReason(e) : String(e)); });
      if (window.P2PLobby) P2PLobby.list().then((o) => { this.online = o; }, () => { });
    } else this.rooms = [];
    clearTimeout(this._lt);
    this._lt = setTimeout(() => { if (g.ui.screen === this) this.tickLobby(); }, 8000);
  }
  lobbyLabel() {
    if (this.rooms === null) return '正在找开着的房间…';
    const n = this.rooms.length, on = this.online ? this.online.length : 0;
    if (!n) return on ? `附近的房间 · 在线 ${on} 人` : '附近的房间 · 暂无人开房';
    return `附近的房间（${n} 个开放 · 在线 ${on} 人）`;
  }
  layout() {
    const u = this.game.ui, cx = u.w / 2;
    this.fields = {};
    this.addField('name', cx - 100, 100, 200, '你的名字（英文、数字、下划线）', 16, nameOnly);
    this.addField('code', cx - 100, 146, 200, '房主给你的邀请码', 12, (v) => v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12));
    const ok = p2pSignalReady() && !this.busy;
    this.widgets = [
      // v1.41：附近开着的房间（大厅）——不用问邀请码，看见就能进
      { x: cx - 100, y: 62, w: 200, h: 20, label: () => this.lobbyLabel(), enabled: ok, onClick: () => this.openLobby(),
        tip: ['现在开着房的人都在这里：点进去直接加入', '房间是房主的浏览器在跑，房主关网页房间就消失'] },
      { x: cx - 100, y: 172, w: 98, h: 20, gold: true, label: () => (this.busy ? '正在进入…' : '加入'), enabled: ok, onClick: () => this.join() },
      { x: cx + 2, y: 172, w: 98, h: 20, label: '开一个房间', enabled: ok, onClick: () => this.openRoom() },
      // 1E 班共用世界：连我们自己的服务端（mc-server/），所有人进同一个世界
      // （http 页面用本机地址；线上 https 页面用 mc/server.json 里的公网 wss 地址）
      ...((location.protocol === 'http:' || (typeof CLASS_SERVER_WSS === 'string' && CLASS_SERVER_WSS)) ? [{
        x: cx - 100, y: 196, w: 200, h: 20, gold: true, label: '班级服务器（1E 共用世界）',
        tip: ['连到我们自己开的服务器：全班在同一个世界', '地址：' + ((location.protocol === 'https:' && typeof CLASS_SERVER_WSS === 'string' && CLASS_SERVER_WSS) || ('ws://' + (location.hostname || 'localhost') + ':8780')), '进去之后按 Esc 可以解除鼠标锁定'],
        onClick: () => { this.rememberName(); this.game.ui.hideInput && this.game.ui.hideInput(); this.game.ui.open(new DirectConnectScreen(this.game, this)); },
      }] : []),
      { x: cx - 100, y: u.h - 28, w: 200, h: 20, label: '返回', onClick: () => this.back() },
    ];
    // 用过的名字：一行横排，点一下就填进去
    this.names.filter((n) => n !== nameOnly(this.name)).slice(0, 3).forEach((n, i) => {
      this.widgets.push({ x: cx - 100 + i * 68, y: 124, w: 64, h: 14, label: () => fitText(n, 58), tip: ['用这个昵称'], onClick: () => { this.name = n; this.layout(); this.focus('name'); } });
    });
    this.focus('name');
  }
  // 把名字写进设置（LocalHost / joinLocalRoom 都从 settings.netName 取）
  rememberName() {
    const nm = nameOnly(this.name);
    if (!nm) return '';
    this.game.settings.netName = nm;
    try { this.game.saveSettings && this.game.saveSettings(); } catch (e) { }
    Nicknames.remember(nm);
    return nm;
  }
  async join() {
    const g = this.game;
    const code = String(this.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 6) { this.say('邀请码要 6–12 位，问房主要', true); this.focus('code'); return; }
    if (!this.rememberName()) { this.say('先填一个名字', true); this.focus('name'); return; }
    this.busy = true; this.say('正在找房主的房间…'); this.layout();
    let has = false;
    try { has = await p2pSignalHas(code); } catch (e) { }
    if (!has) {
      this.busy = false;
      this.say('找不到这个房间：确认邀请码没打错、房主还开着', true);
      this.layout();
      return;
    }
    this.busy = false;
    g.ui.hideInput();
    await joinLocalRoom(g, code, this);
  }
  openRoom() {
    if (!this.rememberName()) { this.say('先填一个名字', true); this.focus('name'); return; }
    this.game.ui.hideInput();
    this.game.ui.open(new LocalRoomScreen(this.game, this));
  }
  openLobby() {
    this.rememberName();
    this.game.ui.hideInput();
    this.game.ui.open(new RoomBrowserScreen(this.game, this));
  }
  back() { clearTimeout(this._lt); this.game.ui.open(this.parent); }
  drawExtra(ui) {
    const c = ui.ctx, cx = ui.w / 2, w = Math.min(360, ui.w - 16), x = Math.floor(cx - w / 2);
    drawCard(c, x, 20, w, 40, true);
    const lines = [
      ['房主的设备在跑整个世界，其他人直连房主', '#FFD24A'],
      ['同一个 WiFi、手机热点、或者各自在家里都可以', '#FFFFFF'],
    ];
    let y = 26;
    for (const [t, col] of lines) {
      let s = t;
      while (s.length) { let n = s.length; while (n > 1 && Font.width(s.slice(0, n)) > w - 12) n--; Font.draw(c, s.slice(0, n), x + 6, y, col); s = s.slice(n); y += 10; }
    }
    this.drawFields(ui);
  }
}

// ---------------------------------------------------------------------------
// 附近的房间：现在开着房的人，点一下直接进，不用问邀请码
// 数据来自 Firebase 的 opusmc/lobby，房主开房时写一条、关房时删掉
// ---------------------------------------------------------------------------
class RoomBrowserScreen extends MenuScreen {
  constructor(game, parent) {
    super(game, '附近的房间', parent);
    this.pauses = false;
    this.titleY = 8;
    this.rooms = null;     // null＝还在读
    this.online = null;
    this.note = '';
    this.refresh();
  }
  myName() {
    return nameOnly(this.game.settings.netName || '') || p2pMyName() || '';
  }
  refresh() {
    const g = this.game;
    if (window.P2PLobby) P2PLobby.start(this.myName());
    if (p2pSignalReady() && window.P2PSignal && P2PSignal.lobby) {
      P2PSignal.lobby().then((r) => { this.rooms = r; if (g.ui.screen === this) this.layout(); },
        (e) => { this.rooms = []; this.note = (typeof sigReason === 'function' ? sigReason(e) : String(e)); if (g.ui.screen === this) this.layout(); });
    } else { this.rooms = []; this.note = p2pSignalWhy(); }
    if (window.P2PLobby) P2PLobby.list().then((o) => { this.online = o; if (g.ui.screen === this) this.layout(); }, () => { });
    clearTimeout(this._t);
    this._t = setTimeout(() => { if (g.ui.screen === this) this.refresh(); }, 8000);
  }
  close() { clearTimeout(this._t); }
  layout() {
    const u = this.game.ui, cx = u.w / 2;
    this.widgets = [];
    const top = 40, rowH = 22, bottom = u.h - 32;
    const maxRows = Math.max(1, Math.floor((bottom - top) / rowH));
    const list = this.rooms || [];
    list.slice(0, maxRows).forEach((r, i) => {
      this.widgets.push({
        x: cx - 150, y: top + i * rowH, w: 300, h: 20,
        label: () => fitText(r.name + ' · ' + r.world + '　' + r.players + '/' + r.max, 288),
        tip: ['房主 ' + r.name + ' 的世界：' + r.world, '现在 ' + r.players + ' / ' + r.max + ' 人', '点一下直接进去'],
        onClick: () => this.join(r),
      });
    });
    this.widgets.push({ x: cx - 100, y: u.h - 26, w: 98, h: 20, label: '刷新', onClick: () => this.refresh() });
    this.widgets.push({ x: cx + 2, y: u.h - 26, w: 98, h: 20, label: '返回', onClick: () => this.back() });
  }
  async join(r) {
    const g = this.game;
    const nm = this.myName();
    if (!nm) { this.note = '先回去填一个名字，再点房间'; this.layout(); return; }
    g.settings.netName = nm;
    try { g.saveSettings && g.saveSettings(); } catch (e) { }
    Nicknames.remember(nm);
    clearTimeout(this._t);
    g.ui.hideInput && g.ui.hideInput();
    await joinLocalRoom(g, r.code, this);
  }
  back() { clearTimeout(this._t); this.game.ui.open(this.parent); }
  drawExtra(ui) {
    const c = ui.ctx, cx = ui.w / 2;
    if (this.online && this.online.length) {
      const names = this.online.map((o) => o.name).join('、');
      Font.center(c, fitText('在线 ' + this.online.length + ' 人：' + names, ui.w - 12), cx, 24, '#A0A0A0');
    } else Font.center(c, '现在没有别人在线', cx, 24, '#808080');
    if (this.rooms === null) Font.center(c, '正在读取…', cx, ui.h / 2, '#A0A0A0');
    else if (!this.rooms.length) {
      Font.center(c, '现在没有开着的房间', cx, ui.h / 2, '#A0A0A0');
      Font.center(c, '让朋友开一个房间，这里几秒内就会出现', cx, ui.h / 2 + 12, '#808080');
    }
    if (this.note) Font.center(c, fitText(this.note, ui.w - 12), cx, ui.h - 38, '#FF8080');
  }
  onEsc() { this.back(); }
}
