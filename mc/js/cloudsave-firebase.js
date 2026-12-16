'use strict';
// ---------------------------------------------------------------------------
// 雲端存檔 · Firebase 版（2026-12-06 為班級聊天室而寫）
//
// 為什麼要另寫一個：原本的 cloudsave.js 靠 RoomService.base()，也就是一部自己架的
// 遊戲伺服器（作者原本用 serve.py:8766）。搬進班級聊天室的 GitHub Pages 之後，
// Pages 只能提供靜態檔案，跑不到那種伺服器，所以存檔會一直失敗。
//
// 這裡的做法：完全不經 HTTP API，直接把存檔寫進已經接好的 Firebase Realtime Database。
// 帳號就用遊戲內的 MCLogin（也就是班級聊天室那套帳號），所以同一個帳號在手機、
// 電腦、平板登入，見到的都是同一份世界。
//
// 資料結構（Firebase）：
//   mcCloud/{帳號}/worlds/{世界id}
//     meta      ：世界記錄（名稱、種子、遊玩時間…），就是本機 putWorld 那一份
//     rev       ：版本號，每上傳一次 +1
//     at        ：最後上傳時間
//     played    ：最後遊玩時間
//     size      ：已用的位元組
//     chunks/{維度:cx:cz} ：單一區塊，base64 編碼
//
// 配額：每個帳號 100 MB（跟原作一致）。超過就不上傳並提示刪掉舊存檔。
// 只在「離開世界、每 10 分鐘、關頁面」三個時機同步，而且只傳改過的區塊。
// ---------------------------------------------------------------------------
const MCCloud = (() => {
  const ROOT = 'mcCloud';
  const QUOTA = 100 * 1024 * 1024;   // 100 MB / 帳號
  const EXPIRE_DAYS = 30;            // 超過 30 天沒開的雲端存檔自動清掉（本機的不動）

  /* Firebase 初始化：不靠別人先起一個 app。
     原本以為 signal-firebase.js 會 initializeApp，但那一支只在玩家真的開「多人遊戲」時
     才起，單人遊戲根本不會跑，所以這裡自己確保有一個。用同一個 databaseURL（mcop-5f092），
     如果真的已經有 [DEFAULT] 就直接用，不會重複初始化。 */
  let _app = null;
  const db = () => {
    try {
      if (typeof firebase === 'undefined' || !firebase.database) return null;
      if (!_app) {
        const cfg = (window.NET_CONFIG && NET_CONFIG.firebase) ? NET_CONFIG.firebase : null;
        if (!cfg || !cfg.databaseURL) return null;
        /* 2026-12-16 修：firebase.app(name) 係傳「name 字串」，唔可以傳 cfg 物件。
           多人模式（LocalHost 開咗 P2PSignal）會先 initializeApp，firebase.apps.length 變 1，
           再行 firebase.app(cfg) 就 throw，db() 變 null → MCCloud.ready=false → 自動備份
           「skipped」／done 0/1，成個新世界永遠上唔到雲端。用 firebase.app() 取預設 app。 */
        _app = (firebase.apps && firebase.apps.length) ? firebase.app() : firebase.initializeApp(cfg);
      }
      return _app.database();
    } catch (e) { return null; }
  };
  const uid = () => {
    try {
      const M = window.MCLogin;
      if (M && M.loggedIn && M.session && M.session.u) return String(M.session.u);
    } catch (e) { }
    return '';
  };
  const path = (u) => ROOT + '/' + u + '/worlds';
  const pathOf = (u, wid) => ROOT + '/' + u + '/worlds/' + wid;

  // Uint8Array <-> base64（Firebase 只能存字串／數字，不能存二進位）
  function b64(bytes) {
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    }
    return btoa(s);
  }
  function unb64(str) {
    const bin = atob(str);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // 把整個世界的存檔收集成一小包（含 meta）
  /* 2026-12-16 修：Firebase set() 遇到物件入面有 undefined（例如新世界存檔 meta.player.enchSeed
     未設定）會整包拒絕：「set failed: value argument contains undefined in property ...」→
     真正存過檔嘅世界永遠上傳失敗（雲端停留建世界時嘅空殼）。用 JSON round-trip 清走 undefined。 */
  function metaOut(m) {
    const o = Object.assign({}, m);
    delete o.cloud;
    try { return JSON.parse(JSON.stringify(o)); } catch (e) { return o; }
  }
  function sidOf(wid, d) { return d === 'o' ? wid : wid + '~' + (d === 'n' ? 'nether' : 'end'); }

  const api = {
    get ready() { return !!(uid() && db()); },
    get user() { return uid(); },

    /* 這一部裝置還有多少個區塊等上傳 */
    dirtyCount(wid) {
      try { return (window.CloudSave && CloudSave.dirtyCount) ? CloudSave.dirtyCount(wid) : 0; } catch (e) { return 0; }
    },

    /* 上傳。只傳 changes 指定的區塊；force=true 就整個世界重傳。
       changes 由呼叫方提供（陣列 ['o:3:5', 'n:-1:2', ...]）。 */
    async push(meta, changes, opts) {
      opts = opts || {};
      const u = uid(); const d = db();
      if (!u || !d) return { skipped: true };
      if (!meta || !meta.id) return { skipped: true };
      const wid = meta.id;

      // 先讀雲端現況（拿 rev、避免互相覆蓋）
      let cur = null;
      try { cur = (await d.ref(pathOf(u, wid)).once('value')).val(); } catch (e) { }

      const whole = opts.force || !cur || !cur.rev;
      let keys = whole ? null : (changes || []);
      if (whole) {
        keys = [];
        for (const dim of ['o', 'n', 'e']) {
          let list = [];
          try { list = await DB.chunkKeys(sidOf(wid, dim)); } catch (e) { list = []; }
          for (const k of list) {
            keys.push(dim + ':' + (Math.floor(k / 65536) - 32768) + ':' + ((k % 65536) - 32768));
          }
        }
      }
      if (!whole && (!keys || !keys.length)) {
        // 沒有新東西，只把 meta 的遊玩時間推上去
        try {
          await d.ref(pathOf(u, wid) + '/meta').set(metaOut(meta));
          await d.ref(pathOf(u, wid) + '/played').set(meta.lastPlayed || Date.now());
        } catch (e) { }
        return { upToDate: true };
      }

      // 逐個區塊編碼（跟原作同一套 encode：三段長度 + RLE，deflate）
      const chunkMap = {};
      let bytes = 0;
      for (const key of keys) {
        const parts = key.split(':');
        const dimKey = parts[0], cx = +parts[1], cz = +parts[2];
        let rec = null;
        try { rec = await DB.getChunk(sidOf(wid, dimKey), cx, cz); } catch (e) { }
        if (!rec) continue;
        let encoded;
        try { encoded = await encodeChunk(rec); } catch (e) { continue; }
        chunkMap[key] = b64(encoded);
        bytes += encoded.length;
      }

      /* 2026-12-16：新建世界後 6 秒自動備份嗰陣，遊戲仲未寫過任何區塊入 IndexedDB
         （首次 saveWorld 要等 45 秒或者退出）→ 會上傳一份 0 區塊、無玩家資料嘅空殼做 rev 1，
         之後被當成「雲端版本」下載就會變壞檔／進度消失。呢種空殼唔上傳，等真正存檔時再傳。 */
      if (whole && keys.length === 0 && !meta.player) return { upToDate: true, empty: true };

      // 配額檢查
      let used = 0;
      try {
        const all = (await d.ref(path(u)).once('value')).val() || {};
        for (const w of Object.values(all)) used += (w && w.size) || 0;
      } catch (e) { }
      if (used + bytes > QUOTA) return { full: true, used: used, quota: QUOTA };

      const rev = ((cur && cur.rev) || 0) + 1;
      const now = Date.now();
      const pack = {
        meta: metaOut(meta),
        rev: rev, at: now,
        played: meta.lastPlayed || now,
        size: ((cur && cur.size) || 0) + bytes,
        device: (window.Account && Account.device) ? Account.device() : '瀏覽器'
      };
      if (whole && !(cur && cur.size)) pack.size = bytes;

      try {
        if (whole || opts.force) {
          // 第一次上傳（或強制覆蓋）：寫一個完整的
          const full = Object.assign({}, pack, { chunks: chunkMap });
          await d.ref(pathOf(u, wid)).set(full);
        } else {
          const upd = {};
          for (const k of Object.keys(chunkMap)) upd['chunks/' + k] = chunkMap[k];
          upd.meta = pack.meta; upd.rev = pack.rev; upd.at = pack.at;
          upd.played = pack.played; upd.size = pack.size; upd.device = pack.device;
          await d.ref(pathOf(u, wid)).update(upd);
        }
      } catch (e) {
        return { error: '上傳失敗：' + (e.message || e.code || '') };
      }

      // 本機記住已經同步到第幾版
      try {
        meta.cloud = { rev: rev, at: now, played: meta.lastPlayed, size: pack.size };
        await DB.putWorld(meta);
        if (opts.game && opts.game.worldMeta && opts.game.worldMeta.id === wid) {
          opts.game.worldMeta.cloud = meta.cloud;
        }
      } catch (e) { }

      return { ok: true, sent: Object.keys(chunkMap).length, rev: rev, used: used + bytes, quota: QUOTA };
    },

    /* 這個帳號在雲端有哪幾個存檔 */
    async list() {
      const u = uid(); const d = db();
      if (!u || !d) return { worlds: [], used: 0, quota: QUOTA, expireDays: EXPIRE_DAYS };
      let val = null;
      try { val = (await d.ref(path(u)).once('value')).val(); } catch (e) {
        return { worlds: [], used: 0, quota: QUOTA, expireDays: EXPIRE_DAYS, error: '連不上伺服器' };
      }
      const worlds = [];
      let used = 0;
      for (const [wid, w] of Object.entries(val || {})) {
        if (!w) continue;
        used += w.size || 0;
        worlds.push({
          id: wid, rev: w.rev || 0, at: w.at || 0,
          played: w.played || 0, size: w.size || 0,
          device: w.device || '',
          meta: w.meta || {}
        });
      }
      worlds.sort((a, b) => (b.played || 0) - (a.played || 0));
      return { worlds: worlds, used: used, quota: QUOTA, expireDays: EXPIRE_DAYS };
    },

    /* 把雲端的某個存檔拉回這一部裝置 */
    async download(wid, progress) {
      const u = uid(); const d = db();
      if (!u || !d) throw new Error('未登入或連不上伺服器');
      const val = (await d.ref(pathOf(u, wid)).once('value')).val();
      if (!val) throw new Error('雲端沒有這個存檔');

      const local = await DB.getWorld(wid);
      // 本機有新改動還未上傳 → 不覆蓋（跟原作一樣：不自動合併，由玩家決定）
      const dirty = this.dirtyCount(wid);
      if (local && local.cloud && dirty > 0 && (local.cloud.rev || 0) < (val.rev || 0)) {
        throw new Error('這部裝置的存檔有未上傳的改動，請先選「用這部裝置的覆蓋雲端」');
      }

      const chunks = val.chunks || {};
      const keys = Object.keys(chunks);
      /* 2026-12-16：本機已有存檔時，如果雲端得個空殼（0 區塊＋無玩家資料）就唔好覆蓋本機，
         否則世界會變返啱啱建立嗰陣、玩家進度消失（「存檔壞咗」）。 */
      if (local && !keys.length && !(val.meta && val.meta.player)) throw new Error('雲端這份存檔還是空的（未上傳完整），不會用它覆蓋本機存檔');

      // 先清掉本機舊的（只有真的沒有本機改動時才敢清）
      if (!dirty) {
        try { await DB.deleteWorld(wid); } catch (e) { }
      }

      const byDim = { o: [], n: [], e: [] };
      let n = 0;
      for (const k of keys) {
        const parts = k.split(':');
        const dim = parts[0], cx = +parts[1], cz = +parts[2];
        let rec;
        try { rec = await decodeChunk(unb64(chunks[k])); } catch (e) { continue; }
        byDim[dim].push([cx, cz, rec]);
        n++;
        if (progress && n % 24 === 0) {
          progress(n / keys.length);
          await new Promise((r) => setTimeout(r, 0));
        }
      }
      for (const dim of ['o', 'n', 'e']) {
        for (let i = 0; i < byDim[dim].length; i += 64) {
          try { await DB.putChunks(sidOf(wid, dim), byDim[dim].slice(i, i + 64)); } catch (e) { }
        }
      }

      const meta = Object.assign({}, val.meta || {}, {
        id: wid,
        cloud: { rev: val.rev || 0, at: Date.now(), played: val.played || 0, size: val.size || 0 }
      });
      await DB.putWorld(meta);
      return meta;
    },

    /* 刪掉雲端的某個存檔（本機不動） */
    async remove(wid) {
      const u = uid(); const d = db();
      if (!u || !d) return;
      await d.ref(pathOf(u, wid)).remove();
      try {
        const m = await DB.getWorld(wid);
        if (m && m.cloud) { delete m.cloud; await DB.putWorld(m); }
      } catch (e) { }
    },

    /* 標記「最近有打開過」，令它不會被自動清掉 */
    async touch(wid) {
      const u = uid(); const d = db();
      if (!u || !d) return;
      try { await d.ref(pathOf(u, wid) + '/played').set(Date.now()); } catch (e) { }
    },

    /* 清掉太久沒開的（30 天）—— 只清雲端，本機不動 */
    async sweep() {
      const u = uid(); const d = db();
      if (!u || !d) return 0;
      const cut = Date.now() - EXPIRE_DAYS * 86400000;
      let val = null;
      try { val = (await d.ref(path(u)).once('value')).val(); } catch (e) { return 0; }
      let n = 0;
      for (const [wid, w] of Object.entries(val || {})) {
        if (w && (w.played || 0) && w.played < cut) {
          try { await d.ref(pathOf(u, wid)).remove(); n++; } catch (e) { }
        }
      }
      return n;
    }
  };

  /* 區塊編碼：沿用原作 cloudsave.js 的同一套格式（三段長度 + deflate），
     所以兩邊的存檔可以互通，不會出現「這部裝置的存檔另一邊讀不到」。 */
  async function encodeChunk(rec) {
    const b = new Uint8Array(rec.b.buffer, rec.b.byteOffset, rec.b.byteLength);
    const m = new Uint8Array(rec.m.buffer, rec.m.byteOffset, rec.m.byteLength);
    const w = rec.w ? new Uint8Array(rec.w.buffer, rec.w.byteOffset, rec.w.byteLength) : new Uint8Array(0);
    const out = new Uint8Array(12 + b.length + m.length + w.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, rec.b.length); dv.setUint32(4, rec.m.length); dv.setUint32(8, rec.w ? rec.w.length : 0);
    out.set(b, 12); out.set(m, 12 + b.length); out.set(w, 12 + b.length + m.length);
    return NBT.deflate(out, 'deflate');
  }
  async function decodeChunk(bytes) {
    const raw = await NBT.inflate(bytes, 'deflate');
    const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const nb = dv.getUint32(0), nm = dv.getUint32(4), nw = dv.getUint32(8);
    const copy = (o, n, T, sz) => { const a = new T(n); new Uint8Array(a.buffer).set(raw.subarray(o, o + n * sz)); return a; };
    const rec = { b: copy(12, nb, Uint16Array, 2), m: copy(12 + nb * 2, nm, Uint16Array, 2) };
    if (nw) rec.w = copy(12 + nb * 2 + nm * 2, nw, Uint32Array, 4);
    return rec;
  }

  return api;
})();

window.MCCloud = MCCloud;
