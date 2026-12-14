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
  // 云端自动同步（2026-12-14）
  // 实测发现：原本「退出世界时上传」的钩子在这套自动进游戏的流程里没有触发，
  // 云端 mcCloud 一直是空的 —— 手机玩得到（本机存档），电脑却看不到（云端没有）。
  // 因此在「进入世界成功后」补一次强制同步：整个世界上传到 Firebase，
  // 同一个账号在别的设备打开就能在存档列表看到并下载。
  // 只上传、不下载：下载仍由存档列表的「更新 / 下载」按钮处理，避免覆盖本机的新改动。
  // ---------------------------------------------------------------------------
  function autoCloudSync(g) {
    const logged = (typeof MCLogin !== 'undefined' && MCLogin.loggedIn)
      || (typeof Account !== 'undefined' && Account.loggedIn);
    if (!logged || typeof CloudSave === 'undefined' || !g.worldMeta) return;
    setTimeout(async () => {
      try {
        // 等世界真正可玩、区块都建好再传；force:true 保证第一次就把整个世界送上去
        if (g.state !== 'play' || !g.worldMeta) return;
        const r = await CloudSave.sync(g.worldMeta, { force: true, game: g });
        if (r && r.ok) console.log('[云存档] 已自动上传', r.sent, '个区块');
        else console.warn('[云存档] 自动上传未成功', r);
      } catch (e) { console.warn('[云存档] 自动上传出错', e); }
    }, 6000);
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
            try {
              await CloudSave.download(c.worlds[0].id);
              const ok = await g.loadWorld(c.worlds[0].id);
              if (ok) { autoCloudSync(g); return; }
            } catch (e) { console.warn('[云存档] 自动下载失败', e); }
            origTitle.call(g, false);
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
