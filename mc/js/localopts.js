// ===== LZTX Studio 本地版 · 「游戏助手」设置页 =====
// 原作里有一批「只有新手才有」的东西（小地图、情景提示、死亡点标记、新手教程……）。
// 这里不改任何默认值 —— 新手进来照样自然就有；只是把它们全部摊开成开关：
// 本来有的可以关，本来没有的也可以开。
(() => {
  'use strict';
  if (typeof Minimap === 'undefined' || typeof OptionsListScreen === 'undefined') return;

  // ---------- 小地图：尺寸可调（原作写死 64） ----------
  const MM_SIZES = [48, 64, 96];
  const mmN = (g) => { const v = Number(g.settings.minimapSize); return MM_SIZES.indexOf(v) >= 0 ? v : 64; };
  const mmRect = Minimap.rect, mmUpdate = Minimap.update, mmDraw = Minimap.draw;
  Minimap.rect = function (ui) {
    const N = mmN(ui.game), sf = ui.safe ? ui.safe() : { l: 0, t: 0 };
    return { x: 4 + sf.l, y: 4 + sf.t, w: N, h: N };
  };
  Minimap.update = function (g) {
    const N = mmN(g);
    if (this.cv && this.cv.width !== N) { this.cv = null; this.img = null; } // 尺寸变了就重做缓冲
    const o = this.N; this.N = N;
    try { return mmUpdate.call(this, g); } finally { this.N = o; }
  };
  Minimap.draw = function (ui) {
    const o = this.N; this.N = mmN(ui.game);
    try { return mmDraw.call(this, ui); } finally { this.N = o; }
  };

  // ---------- 路标：总开关（原作只能一个个隐藏） ----------
  if (typeof Waypoints !== 'undefined') {
    const wpList = Waypoints.list;
    Waypoints.list = function (g) { return g.settings.waypoints === false ? [] : wpList.call(this, g); };
  }

  // ---------- 「游戏助手」页 ----------
  const opts = OptionsListScreen.prototype.options;
  OptionsListScreen.prototype.options = function () {
    const list = opts.call(this);
    if (this.page !== 'helper') return list;
    const g = this.game, s = g.settings;
    const onoff = (v) => (v ? '开' : '关');
    // 三态默认：还没设置过的时候，按原作自己的规则显示（不写回设置，除非你点了）
    const def = (key, fallback) => (s[key] === undefined ? !!fallback : !!s[key]);
    const bt = (label, fn, tip, extra) => ({ label, tip, onClick: () => { fn(); g.applySettings(); g.saveSettings(); }, ...extra });
    const head = (t) => ({ text: t, color: '#FFD24A', wide: true }); // wide: 独占一行，不和按钮挤在一起

    return [
      head('—— 显示 ——'),
      bt(() => '小地图：' + onoff(Minimap.on(g)), () => { s.minimap = !Minimap.on(g); },
        ['屏幕左上角的地形俯视图', '原作里「第一次玩」的玩家默认打开，其他人默认关闭']),
      bt(() => '小地图尺寸：' + ({ 48: '小', 64: '中', 96: '大' }[mmN(g)]), () => {
        const i = MM_SIZES.indexOf(mmN(g)); s.minimapSize = MM_SIZES[(i + 1) % MM_SIZES.length];
      }, ['只影响小地图那块画面，不影响渲染距离']),
      bt(() => '死亡点标记：' + onoff(def('deathMarker', s.playerKind === 'new')),
        () => { s.deathMarker = !def('deathMarker', s.playerKind === 'new'); },
        ['死亡后屏幕上那个红色标记，5 分钟内带你回去捡东西']),
      bt(() => '路标标记：' + onoff(s.waypoints !== false), () => { s.waypoints = s.waypoints === false; },
        ['按 B 加的路标要不要显示在屏幕和小地图上', '关掉只是不显示，路标本身不会删除']),
      bt(() => '标题背景动画：' + onoff(s.titleScenes !== false), () => { s.titleScenes = s.titleScenes === false; },
        ['标题画面后面那个会动、会打雷的世界', '关掉省一点显卡，下次回到标题画面时生效']),

      head('—— 新手辅助 ——'),
      bt(() => '新手教程：' + (g.state !== 'play' ? '—' : g.tutorial >= 0 ? '开' : '关'),
        () => { if (g.state === 'play') g.tutorial = g.tutorial >= 0 ? -1 : 0; },
        ['右上角那串一步一步的引导（移动、砍树、合成……）', '只对当前这个世界有效，要在世界里才能改'], { enabled: g.state === 'play' }),
      bt(() => '情景提示：' + onoff(s.tips), () => { s.tips = !s.tips; },
        ['天黑、饿了、血少、第一次死亡时弹出来的那几句话']),
      bt(() => '配方书默认打开：' + onoff(s.recipeBook === true), () => { s.recipeBook = s.recipeBook !== true; },
        ['打开物品栏时，左边那本配方书要不要默认展开']),
      bt(() => '高级提示框：' + onoff(s.advTooltips), () => { s.advTooltips = !s.advTooltips; },
        ['鼠标停在方块上时，提示框里多显示一行物品 ID（也可以按 H 切换）']),
      bt(() => '耐久警告：' + onoff(s.durabilityWarn !== false), () => { s.durabilityWarn = s.durabilityWarn === false; },
        ['工具快坏掉的时候，快捷栏上那一格闪红']),
      bt('重置已读提示', () => {
        delete s.tipsSeen;
        if (typeof Tips !== 'undefined' && Tips.shown) Tips.shown.clear();
        g.ui.message('提示已重置：情景提示会重新出现', '#55FF55');
      }, ['把「已经看过」的记录清掉，所有情景提示会再弹一遍']),

      head('—— 玩法 ——'),
      bt(() => '自动跳跃：' + onoff(s.autoJump), () => { s.autoJump = !s.autoJump; },
        ['走到一格高的坎会自动跳上去', '手机默认开，电脑默认关']),
      bt(() => '创造模式生成生物：' + onoff(s.creativeMobs !== false), () => { s.creativeMobs = s.creativeMobs === false; },
        ['关掉后创造模式不再自然刷怪，已经存在的生物不受影响']),
    ];
  };

  // ---------- 主选项画面：把原来那颗「游戏提示」换成入口 ----------
  if (typeof OptionsScreen !== 'undefined') {
    const lay = OptionsScreen.prototype.layout;
    OptionsScreen.prototype.layout = function () {
      lay.call(this);
      const g = this.game, u = g.ui, cx = u.w / 2, s = g.settings;
      // 去掉 onboard.js 追加的「游戏提示：开/关」（已经被下面的入口取代）
      this.widgets = this.widgets.filter((w) => {
        try { return !(typeof w.label === 'function' && /^游戏提示/.test(String(w.label()))); } catch (e) { return true; }
      });
      const proto = this.widgets.find((w) => w.label === '用户协议和隐私说明');
      const y = proto ? proto.y : Math.max(...this.widgets.filter((w) => w.y < u.h - 40).map((w) => w.y)) + 24;
      proto && Object.assign(proto, { x: cx + 5, w: 150 });
      this.widgets.push({
        x: cx - 155, y, w: 150, h: 20, label: '游戏助手…', gold: true,
        tip: ['小地图、情景提示、新手教程、死亡点标记、路标……', '每一项都能单独开或关，默认值和原作一样'],
        onClick: () => g.ui.open(new OptionsListScreen(g, this, '游戏助手', 'helper')),
      });
    };
  }
})();
