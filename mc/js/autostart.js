'use strict';
// ---------------------------------------------------------------------------
// 直接进游戏（2026-12-14 用户要求）
//
// 从班级聊天室点「我的世界」，以前会先经过一串自己画的页面：
//   用户协议 → 你是哪种玩家 → 选画质 → 选设备 → 这个版本有什么不一样
//   → 标题屏幕 → 多人游戏表单
// 这些都删掉。现在一进来就是原版那种直接进世界：
//   读上次玩的那个存档，进世界；第一次玩（没有任何存档）就按原版默认建一个。
//
// 想换存档 / 新建世界：游戏里按 Esc →「保存并退回到标题屏幕」，那边是原版界面。
// 想让同学进来：游戏里按 Esc →「开放房间」（跟中国版一样，在游戏里开，不用回标题页）。
// ---------------------------------------------------------------------------
(() => {
  const origTitle = Game.prototype.startTitle;
  let used = false;

  // 关掉所有模组：Mods 里的开关全部置 false，再加上不归 Mods 管的那几个 HUD
  const MOD_IDS = ['as', 'verity', 'appleskin', 'zoomify', 'neat', 'invhud', 'betterf3', 'tweakeroo',
    'jade', 'xaero', 'naturecompass', 'dynlights', 'jei', 'rei', 'create'];
  function killAllMods(g) {
    // 注意：mods.js / invhud.js 用的是顶层 const，不会挂到 window 上，
    // 所以只能用 typeof 判断，写 window.Mods 会永远跳过。
    try {
      if (typeof Mods !== 'undefined' && Mods.state) {
        const st = Mods.state;
        for (const k of MOD_IDS) st[k] = false;
        st.loaded = false;                 // MTR（铁路）
        if (Mods.save) Mods.save();
        if (Mods.sync) Mods.sync();
      }
    } catch (e) { console.warn('[关闭模组]', e); }
    // Inventory HUD+：背包 / 药水 / 装备三个 HUD 不归 Mods 管，单独关
    try {
      if (typeof InvHud !== 'undefined' && InvHud.cfg) {
        InvHud.cfg.inventoryhud = false;
        InvHud.cfg.potionshud = false;
        InvHud.cfg.armorhud = false;
      }
    } catch (e) { }
    // 引擎自带的小地图（不是模组）也一起关，屏幕上不要那块方块
    try {
      if (g && g.settings) { g.settings.minimap = false; g.saveSettings && g.saveSettings(); }
    } catch (e) { }
  }

  Game.prototype.startTitle = function (...a) {
    // 从世界里退出、或者已经不是第一次起来 → 照原样显示标题屏幕
    if (used || this.state !== 'boot') return origTitle.apply(this, a);
    // 2026-12-16：嵌入直達（world= / new=1 / open=）由 mc/index.html 自己 loadWorld / createWorld，
    // 这里不要再自動進世界，否則兩邊各建一個新世界（實測出現「世界」＋「新的世界」兩個空存檔）。
    if (window.__mcEmbedDirect) return origTitle.apply(this, a);
    used = true;
    // 把首启向导全部标成「看过了」：任何一条旧钩子都不会再把协议页 /
    //「这个版本有什么不一样」弹出来
    const s = this.settings;
    s.onboarded = true;
    if (typeof LEGAL !== 'undefined' && LEGAL.v) s.legalV = LEGAL.v;
    if (typeof GAME_BUILD !== 'undefined') s.seenBuild = GAME_BUILD;
    try { this.saveSettings(); } catch (e) { }
    this.autoEnterWorld();
  };

  // ---------------------------------------------------------------------------
  // 云端自动同步（2026-12-14 建立，2026-12-15 改成「备份全部存档」）
  // 实测发现：原本「退出世界时上传」的钩子在这套自动进游戏的流程里没有触发，
  // 云端 mcCloud 一直是空的 —— 手机玩得到（本机 8 个存档），电脑却一个都看不到。
  // 2026-12-14 的修复只传「当前进入的那一个」，另外 7 个仍留在手机上，不够。
  // 现在改成：进入世界后把本机所有存档依次备份到 Firebase。
  //   - 没传过的（meta.cloud 没有 rev）→ force 全量传一次
  //   - 传过的 → 只补增量，不每次重传整个世界，省流量也省 100MB 免费额度
  //   - 额度满 → 立刻停，不把剩余存档反复失败
  // 同一个账号在别的设备打开，存档列表就会出现并可直接进去。
  // ---------------------------------------------------------------------------
  // 诊断记录：让测试和玩家自己都看得到同步到底做到哪一步
  const diag = window.__mcCloudDiag = window.__mcCloudDiag || { runs: [] };
  window.__mcAutoCloudSync = autoCloudSync;   // 2026-12-15：嵌入分支（小遊戲 → 我的世界）都要自動備份
  async function autoCloudSync(g) {
    const rec = { at: Date.now(), logged: false, hasCloudSave: (typeof CloudSave !== 'undefined'), hasDB: (typeof DB !== 'undefined'), result: null };
    try {
      const logged = (typeof MCLogin !== 'undefined' && MCLogin.loggedIn)
        || (typeof Account !== 'undefined' && Account.loggedIn);
      rec.logged = !!logged;
      diag.runs.push(rec); if (diag.runs.length > 20) diag.runs.shift();
      if (!logged || typeof CloudSave === 'undefined' || typeof DB === 'undefined') { rec.result = 'skip'; return; }
      // 等世界真正可玩、区块建好再传，避免跟进场初始化抢资源
      await new Promise(r => setTimeout(r, 6000));
      const list = await DB.listWorlds();
      if (!list || !list.length) { rec.result = 'no-local-worlds'; return; }
      let done = 0, full = 0, fail = 0;
      for (const meta of list) {
        if (!meta || !meta.id) continue;
        try {
          const firstTime = !(meta.cloud && meta.cloud.rev);
          const r = await CloudSave.sync(meta, { force: firstTime, game: g });
          if (r && r.full) { full++; console.warn('[云存档] 空间已满，停止备份余下存档', r); break; }
          if (r && (r.ok || r.upToDate)) done++;
          else if (r && r.skipped) { rec.result = 'skipped'; break; }
          else { fail++; console.warn('[云存档] 备份未成功', meta.id, r); }
        } catch (e) { fail++; console.warn('[云存档] 备份出错', meta.id, e); }
      }
      rec.result = 'done ' + done + '/' + list.length + (full ? ' full' : '') + (fail ? ' fail ' + fail : '');
      console.log('[云存档] 自动备份完成：' + done + '/' + list.length + ' 个存档' + (full ? '（空间已满）' : '') + (fail ? '（失败 ' + fail + '）' : ''));
    } catch (e) { rec.result = 'error: ' + (e && e.message || e); console.warn('[云存档] 自动备份出错', e); }
  }

  Game.prototype.autoEnterWorld = async function () {
    const g = this;
    // 关掉所有模组（用户要求：我的世界那边不要模组那些东西）
    // 包括小地图、护甲 / 背包 / 药水 HUD、JEI / REI 侧栏、Jade 提示、MTR、Create 等。
    // 写在进世界之前，这样旧存档里加载过的模组也会被压掉。
    killAllMods(g);
    // boot 状态下主循环只画 UI、不生成区块（game.js 的 frame：state==='boot' 直接 return），
    // 而 loadWorld 里 genSpawn / initDims 要靠主循环跑区块，所以这里必须先离开 boot。
    g.state = 'loading';
    try {
      const list = await DB.listWorlds();
      if (list && list.length) {
        const ok = await g.loadWorld(list[0].id);
        if (!ok) throw new Error('存档读不到：' + list[0].id);
        autoCloudSync(g);
        return;
      }
      // 本地没有存档、但云端有：交给玩家在标题屏幕自己选，
      // 不要在他不知道的情况下建一个空世界把云端那条挤掉
      if (typeof CloudSave !== 'undefined') {
        try {
          const c = await CloudSave.list();
          if (c && c.worlds && c.worlds.length) {
            // 云端有而本机没有：直接下载第一份，不用玩家自己去标题屏幕找
            let downloaded = false;
            for (const w of c.worlds) {
              try {
                await CloudSave.download(w.id);
                const ok = await g.loadWorld(w.id);
                if (ok) { autoCloudSync(g); downloaded = true; break; }
              } catch (e) { console.warn('[云存档] 自动下载失败', w.id, e); }
            }
            if (!downloaded) {
              // 云端有但全部下载／载入失败：退回标题屏之前至少在同一画面提示，
              // 不要只把玩家弹回标题屏当作「什么都没有发生」。
              try { g.ui.message('云端存档下载失败，请返回后点击「云端存档」重试', '#FF5555'); } catch (e) { }
              origTitle.call(g, false);
            }
            return;
          }
        } catch (e) { }
      }
      await g.createWorld('世界', '', 'survival', false);
      autoCloudSync(g);
    } catch (e) {
      console.warn('[直接进游戏失败]', e);
      try { if (g.ui) g.ui.close(); } catch (x) { }
      origTitle.call(g, false);
    }
  };
})();
