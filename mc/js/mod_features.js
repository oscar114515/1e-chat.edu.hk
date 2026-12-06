'use strict';
// ===========================================================================
// 模組功能層：Actions & Stuff + Verity JE
// 掛載方式同 MTR：Game.prototype 冪等 wrapper，唔改引擎源碼、唔改存檔結構。
// 停用即時生效、唔刪世界資料；重新加載即刻還原。
//
// 第二版修正：
//   · Verity 唔再係「原版經驗球染黃 + 兩點眼」，改用官方 jar 抽出嘅 16 張臉部貼圖，
//     官方黃球外觀 + 官方表情（neutral / happy / evil / crazy / hurt / sleep / talking …）。
//   · Actions & Stuff 唔再只得跑塵同水花，改用授權包內 22 組官方粒子 sprite sheet，
//     逐幀播放，覆蓋 14 種動作觸發點。骨骼動畫 / 3D 手持物品仍然係未移植項目。
//   · 第三版：Verity 照官方機制做成「地面實體」——掉落後約 1 秒 settle、貼地慢速跟隨，
//     空手右鍵／使用鍵可拾起變成真正入物品欄嘅 stack 1 物品，按 Q 或手持右鍵可再放落地。
// ===========================================================================
(function () {
  function modOn(id) {
    try { return typeof Mods !== 'undefined' && !!Mods.loadedFor(id); } catch (e) { return false; }
  }
  function safe(fn) { try { return fn(); } catch (e) { return null; } }
  function clampN(v, a, b) { return v < a ? a : v > b ? b : v; }
  const MV = () => window.ModVisuals;

  // ---------------------------------------------------------------- AS 音效
  const SND = window.AS_SOUNDS || {};
  const sndCache = {};
  function asSound(key, vol) {
    if (!modOn('as') || !SND[key]) return;
    safe(function () {
      let a = sndCache[key];
      if (!a) { a = sndCache[key] = new Audio(SND[key]); a.preload = 'auto'; }
      a.volume = clampN(vol == null ? 0.5 : vol, 0, 1);
      try { a.currentTime = 0; } catch (e) { }
      const p = a.play();
      if (p && p.catch) p.catch(function () { });
    });
  }

  // ------------------------------------------------------- AS 官方逐幀動作
  const AS = { dim: null, water: false };
  function emit(name, x, y, z, o) { const m = MV(); if (m) m.spawn(name, x, y, z, o); }
  function jitter(a) { return (Math.random() - 0.5) * a; }

  function asTick(g, pre) {
    const m = MV(); if (m) m.tick();
    if (!modOn('as') || !pre || !g.player || g.state !== 'play') return;
    const p = g.player, t = g.tickCount || 0, P = p.pos, yaw = p.yaw || 0;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const moving = (p.limbAmt || 0) > 0.28;
    const grounded = p.onGround !== false;

    // 1) 行走 / 跑步腳步塵（官方 dust_small 9 幀）
    if (moving && grounded && !p.sneaking && t % 3 === 0) {
      emit('dust_small', P[0] - fx * 0.28 + jitter(0.3), P[1] + 0.05, P[2] - fz * 0.28 + jitter(0.3),
        { size: 0.14, life: 14, fps: 1.5, vy: 0.004, grow: 0.004, alpha: 0.85 });
    }
    if (moving && grounded && t % 9 === 0) asSound('step', 0.18);

    // 2) 衝刺尾塵（官方 dust_medium / dust）
    if (moving && p.sprinting && t % 5 === 0) {
      emit('dust_medium', P[0] - fx * 0.55 + jitter(0.4), P[1] + 0.08, P[2] - fz * 0.55 + jitter(0.4),
        { size: 0.21, life: 18, fps: 1.8, vy: 0.006, grow: 0.006 });
      if (t % 15 === 0) emit('dust', P[0] - fx * 0.7, P[1] + 0.1, P[2] - fz * 0.7,
        { size: 0.3, life: 20, fps: 1.8, grow: 0.008 });
    }

    // 3) 起跳衝擊環（官方 ring）+ 蹬地塵
    if (pre.grounded && !p.onGround && p.vel && p.vel[1] > 0.12) {
      for (let i = 0; i < 3; i++) emit('dust_small', P[0] + jitter(0.6), P[1] + 0.04, P[2] + jitter(0.6),
        { size: 0.17, life: 13, fps: 1.4, grow: 0.006 });
      emit('ring', P[0], P[1] + 0.06, P[2], { size: 0.36, life: 12, fps: 2, grow: 0.014, alpha: 0.8 });
    }

    // 4) 落地：官方 dust + explosion_ring 逐幀 + 真落地音
    if (pre.grounded === false && p.onGround === true && (pre.fall || 0) > 0.35) {
      asSound('land', 0.34);
      for (let i = 0; i < 4; i++) emit('dust', P[0] + jitter(0.8), P[1] + 0.06, P[2] + jitter(0.8),
        { size: 0.24, life: 20, fps: 1.8, vy: 0.004, grow: 0.009 });
      emit('explosion_ring', P[0], P[1] + 0.05, P[2], { size: 0.5, life: 20, fps: 1.6, grow: 0.02, alpha: 0.75 });
    }

    // 5) 揮擊：官方 wave / shine / blast 逐幀掃擊 + 真揮擊音
    if (pre.swing <= 0 && p.swingT > 0) {
      asSound('swing', 0.42);
      const hx = P[0] + fx * 0.95, hy = P[1] + p.eye() - 0.28, hz = P[2] + fz * 0.95;
      emit('wave', hx, hy, hz, { size: 0.42, life: 14, fps: 2, roll: 0.25, grow: 0.02, alpha: 0.9 });
      emit('shine', hx + rx * 0.2, hy + 0.08, hz + rz * 0.2, { size: 0.2, life: 12, fps: 2, grow: 0.01 });
      if (t % 3 === 0) emit('blast', hx, hy, hz, { size: 0.5, life: 16, fps: 1.6, alpha: 0.6 });
    }

    // 6) 受傷：官方 stunned 星星 + 紅光
    if (p.hurtTime > 0 && pre.hurt <= 0) {
      emit('stunned', P[0], P[1] + p.eye() + 0.42, P[2], { size: 0.22, life: 22, fps: 2, vy: 0.004 });
      for (let i = 0; i < 3; i++) emit('glowing_red', P[0] + jitter(0.7), P[1] + 0.6 + jitter(0.6), P[2] + jitter(0.7),
        { size: 0.12, life: 16, fps: 2, grow: 0.005 });
    }

    // 7) 食用／飲用：官方 pop_heart / splash_small / dust_small 逐口
    if (p.useT > 0 && pre.use !== p.useT && p.useT > 6 && p.useT % 4 === 0) {
      asSound('eat', 0.38);
      const mx = P[0] + fx * 0.55, my = P[1] + p.eye() - 0.38, mz = P[2] + fz * 0.55;
      emit('pop_heart', mx + jitter(0.2), my, mz, { size: 0.14, life: 16, fps: 2, vy: 0.006 });
      emit(t % 8 === 0 ? 'splash_small' : 'dust_small', mx, my, mz,
        { size: 0.13, life: 12, fps: 1.8, vy: -0.004 });
    }

    // 8) 雨天：官方水花逐幀 + 真水聲
    if ((g.weather || 0) > 0.35 && moving && t % 5 === 0) {
      emit('splash_small', P[0] + jitter(0.9), P[1] + 0.04, P[2] + jitter(0.9),
        { size: 0.18, life: 14, fps: 1.8, alpha: 0.9 });
      if (t % 15 === 0) emit('water_impact', P[0] + jitter(0.6), P[1] + 0.03, P[2] + jitter(0.6),
        { size: 0.26, life: 16, fps: 1.8 });
      if (t % 25 === 0) asSound('splash', 0.22);
    }

    // 9) 落水／水中：官方 breath 氣泡 + splash_big 入水
    if (p.inWater && !AS.water) {
      emit('splash_big', P[0], P[1] + 0.1, P[2], { size: 0.55, life: 20, fps: 1.8, grow: 0.012 });
      asSound('splash', 0.3);
    }
    if (p.inWater && moving && t % 7 === 0) {
      emit('breath', P[0] + jitter(0.4), P[1] + 0.5, P[2] + jitter(0.4),
        { size: 0.12, life: 24, fps: 1.6, vy: 0.012, grow: 0.002 });
    }
    AS.water = !!p.inWater;

    // 10) 潛行：官方 cloud 細煙
    if (p.sneaking && moving && t % 12 === 0) {
      emit('cloud', P[0] - fx * 0.3, P[1] + 0.05, P[2] - fz * 0.3,
        { size: 0.18, life: 22, fps: 1.4, grow: 0.006, alpha: 0.42 });
    }

    // 11) 維度切換：官方 teleport_dust
    if (AS.dim !== null && g.dim !== AS.dim) {
      for (let i = 0; i < 12; i++) emit('teleport_dust', P[0] + jitter(1.6), P[1] + 0.3 + jitter(1.8), P[2] + jitter(1.6),
        { size: 0.2, life: 28, fps: 1.6, vy: 0.004 });
    }
    AS.dim = g.dim;

    // 12) 待機呼吸微光：官方 glowing
    if (!moving && t % 55 === 0 && Math.random() < 0.6) {
      emit('glowing', P[0] + jitter(1.4), P[1] + 0.9 + jitter(0.5), P[2] + jitter(1.4),
        { size: 0.07, life: 22, fps: 2, alpha: 0.5, vy: 0.003 });
    }
  }

  // 一次過播晒所有官方動畫（/as demo）
  function asDemo(g) {
    const m = MV(); if (!m) return;
    const P = g.player ? g.player.pos : [0, 64, 0];
    const keys = m.effects;
    keys.forEach((k, i) => {
      const a = i / keys.length * Math.PI * 2;
      m.spawn(k, P[0] + Math.cos(a) * 2.2, P[1] + 1.1 + (i % 3) * 0.5, P[2] + Math.sin(a) * 2.2,
        { size: 0.34, life: 90, fps: 1.4, alpha: 0.95 });
    });
    g.ui.message('Actions & Stuff：一次過播放 ' + keys.length + ' 組官方逐幀動畫', '#8CE99A');
  }

  // --------------------------------------------------------------- Verity
  // 官方 Verity JE 機制（Modrinth / wiki）：Verity 係一個只疊 1 個嘅物品；
  // 掉落地面約 1 秒後 settles 並生成會講嘢嘅黃球實體；空手右鍵個球會收回物品欄；
  // 對住方塊面放置／掉出可以再放落地；物品帶 mood tag 決定生成時嘅表情。
  // 舊版將球用 ballTarget() 綁死喺玩家右前方視線高度 —— 唔喺地上、亦冇得拾起，係實作錯誤。
  // 第三版：官方貼圖黃球貼地 + settle 落地 + 沿地慢速跟隨 + 真正嘅物品欄拾起／放置。
  const VERITY_KEY = 'verity_companion';
  let verityId = null;
  const V = {
    ball: null, held: false, synced: false, tick: 0, lastTalk: 0, hist: [], busy: false, voice: true,
    dark: false, nagged: false, expr: 'neutral', mood: '', moodUntil: 0,
    talkUntil: 0, hurtUntil: 0, blinkUntil: 0, nextBlink: 90,
    groundY: 64, settle: 0, roll: 0, lastUse: -999, tipShown: false,
  };
  const MOODS = ['neutral', 'happy', 'serious', 'serious2', 'serious3', 'evil', 'crazy', 'smile', 'sleep', 'hurt', 'blank'];

  // ---- 真正嘅物品欄物品（固定安全 ID，唔覆寫原版、唔入原版創造欄分頁） ----
  let iconImg = null, iconCv = null;
  function redrawIcon() {
    if (!iconCv) return;
    const c = iconCv.getContext('2d'), S = iconCv.width;
    c.clearRect(0, 0, S, S);
    if (iconImg && iconImg.complete && iconImg.naturalWidth) {
      c.imageSmoothingEnabled = true;
      c.drawImage(iconImg, 0, 0, iconImg.naturalWidth, iconImg.naturalHeight, 0, 0, S, S);
    } else {
      // 官方 data URL 未 decode 完嘅極短暫後備；唔係長期假貼圖
      c.fillStyle = '#FFD84D'; c.beginPath(); c.arc(S / 2, S / 2, S * 0.42, 0, Math.PI * 2); c.fill();
    }
  }
  function installVerityIcon() {
    const VV = window.VERITY_VISUAL;
    if (VV && VV.tex && VV.tex.neutral && !iconImg) {
      iconImg = new Image();
      iconImg.onload = redrawIcon;
      iconImg.src = VV.tex.neutral;
    }
    if (typeof UI === 'undefined' || UI.prototype.__verityIcon) return;
    UI.prototype.__verityIcon = true;
    const _icon = UI.prototype.itemIcon;
    UI.prototype.itemIcon = function (id) {
      if (id !== null && id === verityId) {
        const S = this.game.renderer.iconSize || 16;
        if (!iconCv || iconCv.width !== S) { iconCv = document.createElement('canvas'); iconCv.width = iconCv.height = S; redrawIcon(); }
        return iconCv;
      }
      return _icon.call(this, id);
    };
  }
  function ensureVerityItem() {
    if (verityId !== null) return verityId;
    if (typeof defItem !== 'function' || typeof ITEMS === 'undefined' || typeof ITEM_ID_OF === 'undefined') return null;
    if (typeof ITEM_KEY !== 'undefined' && ITEM_KEY[VERITY_KEY] !== undefined) {
      verityId = ITEM_KEY[VERITY_KEY]; installVerityIcon(); return verityId;
    }
    let id = 5000;                        // 固定安全區：MTR 用 4001~4290，原版固定 ID 到 3510
    while (ITEMS[id]) id++;
    ITEM_ID_OF[VERITY_KEY] = id;
    verityId = defItem(VERITY_KEY, 'Verity™', { stack: 1, tex: 0, verity: true }).id;
    installVerityIcon();
    return verityId;
  }

  // ---- 地面：由 hint 向下掃第一個固體方塊，回傳佢嘅頂面高度 ----
  function groundAt(g, x, z, hint) {
    const w = g.world;
    if (!w || typeof w.getBlock !== 'function') return Math.floor(hint);
    let y = Math.floor(hint + 1.2);
    for (let k = 0; k < 16; k++, y--) {
      const b = w.getBlock(Math.floor(x), y, Math.floor(z));
      if (b && (typeof BLOCKS === 'undefined' || !BLOCKS[b] || BLOCKS[b].solid)) return y + 1;
    }
    return Math.floor(hint);
  }
  function spawnBall(g, pos, settle) {
    const gy = groundAt(g, pos[0], pos[2], pos[1]);
    V.ball = [pos[0], Math.max(gy + 0.28, pos[1]), pos[2]];
    V.groundY = gy;
    V.settle = settle == null ? 20 : settle;   // 官方「約一秒後 settles」
    V.held = false; V.tipShown = false; V.roll = 0;
    const m = MV(); if (m) m.setVerity(null);
  }
  function ballInReach(g) {
    if (!V.ball || V.held || V.settle > 0 || !g.player) return false;
    const p = g.player, b = V.ball;
    const eye = [p.pos[0], p.pos[1] + p.eye(), p.pos[2]];
    const v = [b[0] - eye[0], b[1] - eye[1], b[2] - eye[2]];
    const len = Math.hypot(v[0], v[1], v[2]);
    if (len > 3.2) return false;
    if (len < 2.0) return true;             // 行到好近就唔使對準（手機觸控都執到）
    const d = g.lookDir();
    return (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / len > 0.55;
  }
  // 空手右鍵／使用鍵：將地上嘅球收回物品欄（官方「right-clicking the ball with an empty hand」）
  function pickup(g) {
    const id = ensureVerityItem();
    if (id === null || !ballInReach(g)) return false;
    const left = g.player.inv.add({ id, count: 1, dmg: 0 });
    if (left) { g.ui.message('物品欄滿咗，Verity 拎唔起', '#FF8888'); return false; }
    V.held = true; V.ball = null; V.tipShown = false;
    const m = MV(); if (m) { m.setVerity(null); m.verityBlip(); }
    g.ui.message('已拾起 Verity™ · 右鍵／按 Q 可以放返地上', '#FFE066');
    return true;
  }
  // 手持右鍵放置 / 按 Q 掉落：轉成地面實體，唔生成原版掉落物方塊圖標
  function place(g, dropPos) {
    const id = ensureVerityItem();
    if (id === null) return false;
    const inv = g.player.inv;
    if (!dropPos && inv.count(id) === 0) return false;
    if (!dropPos) inv.remove(id, 1);        // Q 掉落嘅消耗由引擎自己負責，唔好重複扣
    let pos;
    if (dropPos) pos = dropPos.slice();
    else {
      const p = g.player, d = g.lookDir(), n = Math.hypot(d[0], d[2]) || 1;
      pos = [p.pos[0] + d[0] / n * 1.4, p.pos[1] + 0.7, p.pos[2] + d[2] / n * 1.4];
    }
    spawnBall(g, pos, 20);
    const m = MV(); if (m) m.verityBlip();
    g.ui.message('Verity™ 已放落地 · 約 1 秒後 settle 完成就可以再拾起', '#FFE066');
    return true;
  }

  function verityTick(g) {
    if (!modOn('verity')) {
      V.dark = false;
      const m0 = MV(); if (m0) m0.setVerity(null);
      return;                                // 球／物品／存檔資料全部保留，重新加載即還原
    }
    if (g.state !== 'play' || !g.player) return;
    // 關咗顯示就唔再生成／更新黃球（資料同物品欄保持不變，隨時開返）
    const mvVis = MV();
    if (mvVis && mvVis.verityVisible && !mvVis.verityVisible()) {
      if (mvVis.setVerity) mvVis.setVerity(null);
      V.dark = false;
      return;
    }
    V.tick++;
    const p = g.player;
    const id = ensureVerityItem();
    if (!V.synced && id !== null) { V.synced = true; V.held = p.inv.count(id) > 0; }
    // 第一次進入世界 / 重新加載模組：官方係 Verity 實體喺地上，唔係浮喺眼前
    if (!V.ball && !V.held && V.settle === 0) {
      const d = g.lookDir(), n = Math.hypot(d[0], d[2]) || 1;
      const x = p.pos[0] + d[0] / n * 1.9, z = p.pos[2] + d[2] / n * 1.9;
      spawnBall(g, [x, groundAt(g, x, z, p.pos[1]) + 0.28, z], 20);
    }
    V.dark = (g.dayTime ? g.dayTime() : 6000) >= 13000;

    if (p.hurtTime > 0) V.hurtUntil = V.tick + 22;
    if (V.tick >= V.nextBlink) { V.blinkUntil = V.tick + 6; V.nextBlink = V.tick + 90 + Math.floor(Math.random() * 80); }
    let expr = 'neutral';
    if (V.tick < V.hurtUntil) expr = 'hurt';
    else if (V.tick < V.moodUntil) expr = V.mood || 'neutral';
    else if (V.tick < V.blinkUntil) expr = 'sleep';
    else if (V.tick % 260 < 55) expr = ['serious', 'serious2', 'serious3'][Math.floor(V.tick / 260) % 3];
    else if (V.tick % 420 < 70) expr = 'happy';
    V.expr = expr;

    // 收咗入物品欄：唔再畫球，但對話／表情狀態繼續保留
    if (V.held || !V.ball) {
      const m1 = MV(); if (m1) m1.setVerity(null);
    } else {
      const b = V.ball;
      const gy = groundAt(g, b[0], b[2], V.groundY);
      V.groundY = gy;
      // 落地／settle：由掉落高度跌到地面，settling 期間用官方無臉幀
      const targetY = gy + 0.28 + (V.settle > 0 ? 0 : Math.sin(V.tick * 0.06) * 0.018);
      b[1] += (targetY - b[1]) * 0.2;
      if (V.settle > 0) V.settle--;

      // 只喺地面慢速跟隨，唔再飄喺準心前面；遇到大高低差就停低，唔穿牆
      const dx = p.pos[0] - b[0], dz = p.pos[2] - b[2];
      const dist = Math.hypot(dx, dz);
      if (dist > 7 && V.settle === 0) {
        const step = Math.min(0.055, (dist - 6) * 0.012);
        const nx = b[0] + dx / dist * step, nz = b[2] + dz / dist * step;
        const ngy = groundAt(g, nx, nz, gy);
        if (Math.abs(ngy - gy) <= 1.2) { b[0] = nx; b[2] = nz; V.roll += step * 2.4; }
      }
      const m = MV();
      if (m) m.setVerity({
        pos: [b[0], b[1], b[2]], size: 0.27,
        expr: V.settle > 0 ? 'blank' : expr,
        talking: V.settle === 0 && (V.busy || V.tick < V.talkUntil),
        t: V.tick,
        roll: Math.sin(V.tick * 0.028) * 0.06 + Math.sin(V.roll) * 0.12,
        alpha: V.settle > 0 ? 0.85 : 1,
      });
      if (!V.tipShown && dist < 2.8 && V.settle === 0) {
        V.tipShown = true;
        g.ui.message('Verity 喺地上 · 右鍵／使用鍵（手機）可拾起；按 Q 放返落地', '#FFE066');
      }
    }

    if (!V.nagged && V.tick - V.lastTalk > 1800) {
      V.nagged = true;
      const line = safe(function () { return window.VerityAI && VerityAI.offlineReply(); });
      if (line) g.ui.message('Verity：' + line, '#FFE066');
    }
  }

  function speak(text) {
    if (!V.voice) return;
    safe(function () {
      if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
      const u = new SpeechSynthesisUtterance(String(text).slice(0, 120));
      u.lang = 'zh-CN'; u.rate = 1.05; u.pitch = 1.35; u.volume = 0.75;
      speechSynthesis.speak(u);
    });
  }

  const MEAN = /笨|蠢|垃圾|去死|討厭|讨厌|恨你|白痴|閉嘴|闭嘴|stupid|idiot|hate you|shut up/i;
  const NICE = /謝謝|谢谢|thx|thanks|好棒|厲害|厉害|喜歡|喜欢|love you|good|nice/i;

  function verityChat(g, text) {
    if (!modOn('verity')) return;
    V.lastTalk = V.tick; V.nagged = false;
    if (MEAN.test(text)) { V.mood = 'evil'; V.moodUntil = V.tick + 160; }
    else if (NICE.test(text)) { V.mood = 'happy'; V.moodUntil = V.tick + 160; }
    const AI = window.VerityAI;
    if (!AI || V.busy) { g.ui.message('Verity：' + (AI ? AI.offlineReply() : '……'), '#FFE066'); return; }
    V.busy = true;
    V.hist.push({ role: 'user', content: String(text).slice(0, 600) });
    if (V.hist.length > 12) V.hist = V.hist.slice(-12);
    g.ui.message('Verity：……', '#FFE066');
    Promise.resolve(AI.chat(V.hist)).then(function (res) {
      const reply = (res && res.text) || AI.offlineReply();
      V.hist.push({ role: 'assistant', content: reply });
      V.talkUntil = V.tick + Math.max(28, Math.min(90, String(reply).length * 2));
      const m = MV(); if (m) m.verityBlip();
      if (res && res.offline) {
        // 用戶要求：連線失敗要顯示對應錯誤碼 + 請找管理員，唔好只回一句離線對白就算
        const info = (AI.describe ? AI.describe(res) : (res.code || res.reason || 'UNKNOWN'));
        g.ui.message('⚠ 網絡連線失敗｜錯誤碼：' + info + '｜請找管理員', '#FF6B6B');
      }
      g.ui.message('Verity：' + reply + (res && res.offline ? '（離線對白）' : ''), '#FFE066');
      speak(reply);
    }).catch(function () {
      g.ui.message('Verity：' + AI.offlineReply(), '#FFE066');
    }).then(function () { V.busy = false; });
  }

  function verityCmd(g, text) {
    const a = text.trim().split(/\s+/).slice(1);
    const sub = (a[0] || 'status').toLowerCase();
    const AI = window.VerityAI, m = MV();
    if (sub === 'voice') {
      V.voice = !V.voice;
      g.ui.message('Verity 語音：' + (V.voice ? '開' : '關'), '#FFE066');
    } else if (sub === 'reset' && AI) {
      V.hist = []; AI.resetQuota();
      g.ui.message('Verity：對話記憶同用量計數已重置', '#FFE066');
    } else if (sub === 'off') {
      Mods.toggleFor('verity');
      g.ui.message('Verity 已停用（存檔資料全部保留）', '#7CD4FF');
    } else if (sub === 'hide' || sub === 'show') {
      const vis = sub === 'show';
      const mm = MV();
      if (mm && mm.setVerityVisible) mm.setVerityVisible(vis);
      g.ui.message('Verity 黃球顯示：' + (vis ? '開' : '關（已即時隱藏）'), '#7CD4FF');
    } else if (sub === 'face') {
      const want = (a[1] || '').toLowerCase();
      if (MOODS.indexOf(want) < 0) g.ui.message('可用表情：' + MOODS.join(' / '), '#AAAAAA');
      else { V.mood = want; V.moodUntil = V.tick + 600; g.ui.message('Verity 表情：' + want, '#FFE066'); }
    } else if (sub === 'pickup') {
      g.ui.message(pickup(g) ? '已拾起 Verity™' : 'Verity 唔喺附近／仲未 settle', '#FFE066');
    } else if (sub === 'drop') {
      g.ui.message(V.held && place(g, null) ? 'Verity™ 已放落地' : 'Verity 唔喺物品欄', '#FFE066');
    } else {
      const st = AI ? AI.status() : { provider: '?', model: '?', quota: { minute: 0, day: 0 } };
      g.ui.message('Verity · ' + st.provider + ' / ' + st.model + ' · 剩餘 '
        + st.quota.minute + ' 次/分、' + st.quota.day + ' 次/日 · 語音' + (V.voice ? '開' : '關'), '#FFE066');
      g.ui.message(V.held ? '狀態：已拾起（物品欄 stack 1）' : V.settle > 0 ? '狀態：落地 settle 中' : '狀態：地面實體 · 可靠近右鍵拾起', '#7CD4FF');
      g.ui.message('官方表情 ' + (m ? m.faces.length : 0) + ' 張 · 官方動作 '
        + (m ? m.effects.length : 0) + ' 組 · 目前 ' + (m ? m.count : 0) + ' 個粒子', '#AAAAAA');
      g.ui.message('/verity pickup | drop | face <表情> | voice | hide | show | reset | off；/as demo', '#AAAAAA');
    }
  }

  // ------------------------------------------------------------------ 挂接
  function install() {
    if (typeof Game === 'undefined' || !Game.prototype || window.__modFeaturesInstalled) return;
    window.__modFeaturesInstalled = true;

    // 右鍵／使用鍵（手機觸控嘅使用鍵都行同一條 use()）：拾起或放置
    const _use = Game.prototype.use;
    Game.prototype.use = function () {
      if (modOn('verity') && this.state === 'play' && this.player && !(this.ui && this.ui.screen)) {
        const id = ensureVerityItem();
        const now = this.tickCount || 0;
        if (id !== null && now - V.lastUse > 10) {
          const held = this.player.inv.held;
          if (V.held && held && held.id === id) {
            if (place(this, null)) { V.lastUse = now; return; }
          } else if (!V.held && ballInReach(this)) {
            if (pickup(this)) { V.lastUse = now; return; }
          }
        }
      }
      return _use.apply(this, arguments);
    };

    // Q／死亡／任何 drop 途徑：Verity 物品一律轉成地面實體，唔生成原版掉落物方塊圖標
    const _dropItem = Game.prototype.dropItem;
    Game.prototype.dropItem = function (x, y, z, stack, vel) {
      const id = ensureVerityItem();
      if (modOn('verity') && id !== null && stack && stack.id === id && this.state === 'play' && this.player) {
        place(this, [x, y, z]);
        return null;                       // dropFromPlayer 會檢查回傳值，null 係安全嘅
      }
      return _dropItem.apply(this, arguments);
    };

    // 手持 Verity 唔好畫圖集第 0 格（石頭）當物品；改由 ModVisuals 喺手上畫官方黃球
    const _itemLayers = Game.prototype.itemLayers;
    Game.prototype.itemLayers = function (st, def, vim, b) {
      if (def && def.key === VERITY_KEY) return [];
      return _itemLayers.apply(this, arguments);
    };
    const _drawHand = Game.prototype.drawHand;
    Game.prototype.drawHand = function (a, env) {
      const out = _drawHand.apply(this, arguments);
      if (!modOn('verity') || this.state !== 'play') return out;
      const id = ensureVerityItem(), held = this.player && this.player.inv.held, mv = MV(), r = this.renderer;
      if (id === null || !held || held.id !== id || !mv || !r) return out;
      if (mv.verityVisible && !mv.verityVisible()) return out;
      const savedVP = r.vp, savedCam = r.camPos;
      const proj = M4.create();
      M4.perspective(proj, 70 * Math.PI / 180, r.canvas.width / r.canvas.height, 0.05, 10);
      r.vp = proj; r.camPos = [0, 0, 0];
      try { mv.drawHeld(this, { ...env, fogNear: 1e8, fogFar: 2e8 }, V.expr, V.tick); }
      catch (e) { }
      finally { r.vp = savedVP; r.camPos = savedCam; }
      return out;
    };

    // V 鍵：就近拾起 / 放落地，方便鍵盤同Web測試（手機照用右鍵／使用鍵）
    window.addEventListener('keydown', function (e) {
      if (e.code !== 'KeyV' || e.repeat) return;
      const g = window.game;
      if (!g || g.state !== 'play' || (g.ui && g.ui.screen) || !modOn('verity')) return;
      if (V.held) place(g, null); else pickup(g);
      e.preventDefault(); e.stopImmediatePropagation();
    }, true);

    const _tick = Game.prototype.tick;
    Game.prototype.tick = function () {
      const p = this.player;
      const pre = p ? {
        swing: p.swingT || 0, use: p.useT || 0, hurt: p.hurtTime || 0,
        grounded: p.onGround, fall: p.vel ? Math.max(0, -p.vel[1]) : 0,
      } : null;
      const r = _tick.apply(this, arguments);
      if (this.state === 'play') {
        safe(function () { asTick(this, pre); }.bind(this));
        safe(function () { verityTick(this); }.bind(this));
      }
      return r;
    };

    const _drawEntities = Game.prototype.drawEntities;
    Game.prototype.drawEntities = function (a, env) {
      const r = _drawEntities.apply(this, arguments);
      const m = MV();
      if (m) safe(function () { m.draw(this, env); }.bind(this));
      return r;
    };

    const _render = Game.prototype.render;
    Game.prototype.render = function () {
      if (!modOn('verity') || this.state !== 'play' || !this.settings || !V.dark) return _render.apply(this, arguments);
      const s = this.settings, old = s.gamma, r = this.renderer, oldR = r && r.gamma;
      s.gamma = Math.min(old, 0.16);
      if (r) r.gamma = s.gamma;
      try { return _render.apply(this, arguments); }
      finally { s.gamma = old; if (r && oldR !== undefined) r.gamma = oldR; }
    };

    if (typeof window.runCommand === 'function') {
      const _run = window.runCommand;
      window.runCommand = function (g, text) {
        const t = String(text || '').trim();
        if (modOn('verity') && t && /^\/verity\b/i.test(t)) { verityCmd(g, t); return; }
        if (t && /^\/as\b/i.test(t)) {
          const sub = (t.split(/\s+/)[1] || 'demo').toLowerCase();
          if (sub === 'demo') asDemo(g);
          else {
            const m = MV();
            g.ui.message('Actions & Stuff · 官方逐幀動畫 ' + (m ? m.effects.length : 0)
              + ' 組 / 目前 ' + (m ? m.count : 0) + ' 個粒子 · /as demo 一次過播放', '#8CE99A');
          }
          return;
        }
        if (modOn('verity') && t && t.charAt(0) !== '/') {
          _run.apply(this, arguments);
          safe(function () { verityChat(g, t); });
          return;
        }
        return _run.apply(this, arguments);
      };
    }
  }

  window.ModFeatures = {
    install: install, asSound: asSound, asDemo: asDemo,
    pickup: pickup, place: place, spawnBall: spawnBall,
    get ball() { return V.ball; }, get held() { return V.held; },
    get verityId() { return ensureVerityItem(); },
    get state() { return V; }, get moods() { return MOODS.slice(); },
  };
  install();
})();
