'use strict';
// ===========================================================================
// Jade（Snownee / Jade Team，CC BY-NC-SA 4.0，Fabric 1.21 分支源码对齐）
// ---------------------------------------------------------------------------
// 本文件按官方源码 1:1 移植：
//   · 配置结构 = WailaConfig.General / Overlay / Accessibility（字段名、默认值、取值范围一致）
//   · 四个内置主题 = jade:top(默认) / jade:dark / jade:waila / jade:create，
//     九宫格贴图取自官方 jar（assets/jade/textures/gui/sprites），边框与拉伸方式按 .mcmeta
//   · 七个官方按键：打开配置(Numpad0) / 显示覆盖层(Numpad1) / 切换液体(Numpad2) /
//     显示合成(Numpad3) / 显示用途(Numpad4) / 朗读(Numpad5) / 显示详情(LSHIFT)
//   · Provider 注册表 = addon/vanilla 全部内置 provider + addon/core，插件设置屏可逐项开关
//   · 屏幕三层 = HomeConfigScreen（两颗大按钮）→ WailaConfigScreen（可滚动选项）/ PluginsConfigScreen
// 未移植（引擎无对应数据，界面上如实标示，不做假）：
//   · 合成/用途查询（showRecipes/showUses）——本引擎没有服务端配方查询通道
//   · 刷怪笼记录实体类型、漏斗锁定、村民补货计时、僵尸村民治愈计时、TNT 稳定性蓄力
//   · 服务端插件通道（Jade 的 server data / 网络同步），本引擎全部数据本地可取，无需同步
// ===========================================================================
const Jade = (() => {
  const KEY = 'jade.cfg.v3';

  // ---- 官方默认值（WailaConfig） ----
  const DEFAULTS = {
    general: {
      displayTooltip: true,      // display_tooltip
      displayEntities: true,     // display_entities
      displayBosses: true,       // display_bosses
      displayBlocks: true,       // display_blocks
      fluidMode: 'ANY',          // 官方 FluidMode：ANY / NONE（toggleLiquid 快捷键）
      builtinCamouflage: true,   // builtin_camouflage
      hideFromTabList: true,     // hide_from_tab_list（ExtraOptions）
      displayMode: 'TOGGLE',     // display_mode: TOGGLE / HOLD_KEY
      itemModName: true,         // item_mod_name
      hideFromGUIs: true,        // hide_from_guis
      bossBarOverlap: 'PUSH_DOWN',
      reach: 0,                  // reach_distance: 0 .. 20, step 0.5
      perspective: 'CAMERA',     // perspective_mode
      debug: false,
    },
    overlay: {
      theme: 'jade:top',         // overlay_theme
      posX: 0.5, posY: 1.0,      // 官方 overlay_pos 默认顶部居中
      anchorX: 0.5, anchorY: 0.0,
      autoScaleThreshold: 0.4,   // 官方 auto_scale_threshold
      themeStyle: '',            // 官方 theme_style（本引擎四套主题无额外样式变体）
      scale: 1,                  // overlay_scale: 0.2 .. 2
      alpha: 0.7,                // overlay_alpha
      iconMode: 'TOP',           // display_item: TOP / INLINE / HIDE
      animation: true,           // animation
      disappearDelay: 0,
    },
    accessibility: {
      enableAccessibilityPlugin: false,  // accessibility_plugin
      ttsMode: 'TOGGLE',                 // tts_mode
      enableTextToSpeech: false,
      narrateKeys: false,                // narrate_keys
      alwaysListMode: false,             // always_list_mode
      textBgOpacity: 0,                  // text_background_opacity
      flipMainHand: false,               // flip_main_hand
    },
    formatting: { itemModNameStyle: 'BLUE_ITALIC' },  // 官方 Formatting.itemModNameStyle（蓝色斜体）
    ignore: { blocks: [], entities: [] }, // 官方 jade/hide-blocks.json / hide-entities.json
    plugins: {},                 // providerId -> 开关（缺省 = 官方默认开）
    history: { hintOverlayToggle: true, hintNarrateToggle: true },
  };

  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  function merge(dst, src) {
    for (const k in src) {
      if (!(k in dst)) continue;
      if (isObj(dst[k]) && isObj(src[k])) merge(dst[k], src[k]);
      else if (src[k] !== undefined) dst[k] = src[k];
    }
    return dst;
  }
  let cfg = null;
  function load() {
    const d = JSON.parse(JSON.stringify(DEFAULTS));
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (isObj(raw)) merge(d, raw);
    } catch (e) { }
    cfg = d;
    return cfg;
  }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { } };
  const ensure = () => cfg || load();
  const reset = () => { cfg = JSON.parse(JSON.stringify(DEFAULTS)); save(); };

  const loaded = () => {
    try { return typeof Mods === 'undefined' || Mods.loadedFor('jade'); } catch (e) { return true; }
  };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // -------------------------------------------------------------------------
  // 主题：官方九宫格（border / padding 取自 jar 内 .mcmeta 与主题 json）
  // -------------------------------------------------------------------------
  const THEMES = {
    'jade:top': { name: 'Jade', frame: 'top', slim: 'top', border: 2, pad: [5, 4, 5, 4], titleCol: '#FFFFFF', textCol: '#FFFFFF', subCol: '#C8C8C8' },
    'jade:dark': { name: 'Dark', frame: 'dark_background', slim: 'dark_slim', border: 10, pad: [7, 6, 7, 6], titleCol: '#FFFFFF', textCol: '#E0E0E0', subCol: '#B0B0B0' },
    'jade:waila': { name: 'WAILA', frame: 'waila_background', slim: 'waila_slim', border: 10, pad: [7, 6, 7, 6], titleCol: '#FFFFFF', textCol: '#E6D8FF', subCol: '#C0A0FF' },
    'jade:create': { name: 'Create', frame: 'create_background', slim: 'create_slim', border: 10, pad: [7, 6, 7, 6], titleCol: '#FFE9B0', textCol: '#F0E6D8', subCol: '#C9BCA6' },
  };
  const themeOf = () => THEMES[ensure().overlay.theme] || THEMES['jade:top'];

  const IMG = {};
  function sprite(name) {
    if (IMG[name] !== undefined) return IMG[name];
    const src = window.JADE_THEME_ART && window.JADE_THEME_ART[name];
    if (!src) { IMG[name] = null; return null; }
    const im = new Image();
    im.src = src;
    IMG[name] = im;
    return im;
  }
  // 九宫格绘制：贴图 border 像素不拉伸，中间按 stretch_inner 拉伸  // 启动时预解码四套主题贴图，避免第一帧画成兜底黑框
  (function preloadThemes() { try { for (const k in THEMES) { sprite(THEMES[k].frame); sprite(THEMES[k].slim); } } catch (e) { } })();

  function nine(c, im, x, y, w, h, b) {
    if (!im || !im.complete || !im.width) return false;
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    if (w < b * 2 || h < b * 2) { c.drawImage(im, 0, 0, im.width, im.height, x, y, w, h); return true; }
    const iw = im.width, ih = im.height, iw2 = iw - 2 * b, ih2 = ih - 2 * b, dw = w - 2 * b, dh = h - 2 * b;
    c.drawImage(im, 0, 0, b, b, x, y, b, b);
    c.drawImage(im, iw - b, 0, b, b, x + w - b, y, b, b);
    c.drawImage(im, 0, ih - b, b, b, x, y + h - b, b, b);
    c.drawImage(im, iw - b, ih - b, b, b, x + w - b, y + h - b, b, b);
    c.drawImage(im, b, 0, iw2, b, x + b, y, dw, b);
    c.drawImage(im, b, ih - b, iw2, b, x + b, y + h - b, dw, b);
    c.drawImage(im, 0, b, b, ih2, x, y + b, b, dh);
    c.drawImage(im, iw - b, b, b, ih2, x + w - b, y + b, b, dh);
    c.drawImage(im, b, b, iw2, ih2, x + b, y + b, dw, dh);
    return true;
  }

  // -------------------------------------------------------------------------
  // Provider 注册表（顺序即官方 VanillaPlugin 注册顺序，越后越靠下）
  // impl 为 null 者 = 引擎无对应数据，界面上如实标「未移植」
  // -------------------------------------------------------------------------
  const REG = [];
  function add(o) { o.enabled = true; REG.push(o); return o; }
  const providerOn = (id) => { const p = ensure().plugins; return p[id] !== false; };

  const TOOL_CN = { pickaxe: '镐', axe: '斧', shovel: '锹', hoe: '锄', sword: '剑', shears: '剪刀' };
  const PROF_CN = {
    none: '无业', armorer: '盔甲匠', butcher: '屠夫', cartographer: '制图师', cleric: '牧师',
    farmer: '农民', fisherman: '渔夫', fletcher: '制箭师', leatherworker: '皮匠', librarian: '图书管理员',
    mason: '石匠', shepherd: '牧羊人', toolsmith: '工具匠', weaponsmith: '武器匠', nitwit: '傻子',
  };
  const EFFECT_CN = {
    speed: '速度', slowness: '缓慢', haste: '急迫', mining_fatigue: '挖掘疲劳', strength: '力量',
    instant_health: '瞬间治疗', instant_damage: '瞬间伤害', jump_boost: '跳跃提升', nausea: '反胃',
    regeneration: '生命恢复', resistance: '抗性提升', fire_resistance: '抗火', water_breathing: '水下呼吸',
    invisibility: '隐身', blindness: '失明', night_vision: '夜视', hunger: '饥饿', weakness: '虚弱',
    poison: '中毒', wither: '凋零', health_boost: '生命提升', absorption: '伤害吸收', saturation: '饱和',
    glowing: '发光', levitation: '飘浮', luck: '幸运', unluck: '霉运', slow_falling: '缓降', conduit_power: '潮涌能量',
    dolphins_grace: '海豚的恩惠', bad_omen: '不祥之兆', hero_of_the_village: '村庄英雄', darkness: '黑暗',
  };

  // —— 方块：名称 / 模组 / 注册名 ——
  add({
    id: 'minecraft:block_name', cat: 'block', name: '方块名称', cn: '方块名称', icon: 'block',
    impl(ctx, tip) { tip.title = ctx.b.cn || ctx.key; },
  });
  add({
    id: 'minecraft:mod_name', cat: 'both', name: '模组名称', cn: '所属模组', icon: 'book',
    impl(ctx, tip) {
      const m = modNameOf(ctx);
      if (!m) return;
      tip.sub = m;
    },
  });
  add({
    id: 'minecraft:block_id', cat: 'block', name: '注册名', cn: '注册名（需要按住显示详情）', icon: 'tag', detailsOnly: true,
    impl(ctx, tip) { tip.lines.push({ text: 'minecraft:' + ctx.key, color: '#8A8A8A' }); },
  });
  add({
    id: 'minecraft:block_face', cat: 'block', name: '方块面', cn: '朝向 / 面', icon: 'compass', detailsOnly: true,
    impl(ctx, tip) {
      const FACE = ['下', '上', '北', '南', '西', '东'];
      const parts = [];
      if (ctx.t && typeof ctx.t.face === 'number') parts.push('面：' + (FACE[ctx.t.face] || ctx.t.face));
      const st = ctx.g.world.getState ? ctx.g.world.getState(ctx.pos[0], ctx.pos[1], ctx.pos[2]) : null;
      if (st && st.facing) parts.push('朝向：' + st.facing);
      if (st && st.axis) parts.push('轴：' + st.axis);
      if (parts.length) tip.lines.push({ text: parts.join('  '), color: '#A0A0A0' });
    },
  });

  // —— 方块：挖掘工具 / 进度 ——
  add({
    id: 'minecraft:harvest_tool', cat: 'block', name: '有效工具', cn: '有效工具', icon: 'pickaxe',
    impl(ctx, tip) {
      const b = ctx.b;
      if (b.hardness < 0) { tip.lines.push({ text: '不可破坏', color: '#FF5555' }); return; }
      const held = ctx.g.player.inv.held, idef = held ? ITEMS[held.id] : null;
      const tool = idef && idef.tool ? idef.tool : null;
      const lvl = idef ? (idef.level || 0) : 0;
      const need = b.level || 0;
      if (!b.tool) { tip.lines.push({ text: '任意工具皆可', color: '#55FF55' }); return; }
      const ok = tool === b.tool && lvl >= need;
      if (ok) tip.lines.push({ text: '可用：' + (TOOL_CN[b.tool] || b.tool), color: '#55FF55' });
      else {
        const req = (TOOL_CN[b.tool] || b.tool) + (need ? '（等级 ' + need + '）' : '');
        tip.lines.push({ text: (b.needsTool ? '需要：' : '更快：') + req, color: b.needsTool ? '#FF5555' : '#FFFF55' });
      }
      if (b.hardness >= 0) tip.lines.push({ text: '硬度：' + b.hardness.toFixed(1), color: '#A0A0A0' });
    },
  });
  add({
    id: 'minecraft:breaking_progress', cat: 'block', name: '挖掘进度', cn: '挖掘进度', icon: 'pickaxe',
    impl(ctx, tip) {
      const br = ctx.g.breaking;
      if (!br || !br.pos || br.pos[0] !== ctx.pos[0] || br.pos[1] !== ctx.pos[1] || br.pos[2] !== ctx.pos[2]) return;
      const p = clamp(br.progress || 0, 0, 1);
      tip.lines.push({ text: '挖掘：' + Math.round(p * 100) + '%', color: p > 0.99 ? '#55FF55' : '#FFFF55', bar: p });
    },
  });
  add({
    id: 'minecraft:crop_progress', cat: 'block', name: '作物生长', cn: '作物生长百分比', icon: 'wheat',
    impl(ctx, tip) {
      const CROPS = { wheat: 7, carrots: 7, potatoes: 7, beetroots: 3, nether_wart: 3, sweet_berry_bush: 3 };
      const max = CROPS[ctx.key];
      if (!max) return;
      const age = ctx.meta & 0xF;
      const p = clamp(age / max, 0, 1);
      tip.lines.push({ text: '生长：' + Math.round(p * 100) + '%', color: p >= 1 ? '#55FF55' : '#FFFF55', bar: p });
    },
  });

  // —— 容器 / 机器 ——
  add({
    id: 'minecraft:item_storage', cat: 'block', name: '容器内容', cn: '容器内容（需要服务端数据，本引擎本地读取）', icon: 'chest',
    impl(ctx, tip) {
      const be = ctx.be;
      if (!be) return;
      if (be.slots && be.slots.length) {
        const items = [];
        for (let i = 0; i < be.slots.length; i++) { const s = be.slots[i]; if (s && s.count) items.push({ id: s.id, count: s.count, slot: i }); }
        tip.grid = items;
        tip.gridSlots = be.slots.length;
        if (!items.length) tip.lines.push({ text: '空', color: '#8A8A8A' });
        return;
      }
      if ('input' in be || 'fuel' in be || 'output' in be) {
        const items = [];
        for (const k of ['input', 'fuel', 'output']) { const s = be[k]; if (s && s.count) items.push({ id: s.id, count: s.count }); }
        if (items.length) { tip.grid = items; tip.gridSlots = 3; }
      }
    },
  });
  add({
    id: 'minecraft:furnace', cat: 'block', name: '熔炉进度', cn: '熔炉 / 烟熏炉 / 高炉', icon: 'furnace',
    impl(ctx, tip) {
      const be = ctx.be;
      if (!be || !('cook' in be)) return;
      const KIND_CN = { smelting: '烧炼', smoking: '烟熏', blasting: '高炉', campfire: '营火' };
      tip.lines.push({ text: (KIND_CN[be.kind] || '烧炼') + '进度：' + Math.round(clamp((be.cook || 0) / 200, 0, 1) * 100) + '%',
        color: '#FFFF55', bar: clamp((be.cook || 0) / 200, 0, 1) });
      if (be.burn > 0) tip.lines.push({ text: '燃料：' + Math.ceil(be.burn / 20) + ' 秒', color: '#A0A0A0' });
    },
  });
  add({
    id: 'minecraft:beehive', cat: 'block', name: '蜂巢', cn: '蜂巢蜜蜂 / 蜂蜜', icon: 'bee',
    impl(ctx, tip) {
      if (ctx.key !== 'beehive' && ctx.key !== 'bee_nest') return;
      const be = ctx.be || {};
      const honey = be.honey || 0;
      let bees = 0;
      try {
        for (const e of (ctx.g.entities || [])) if (e && e.type === 'bee' && e.hive && e.hive[0] === ctx.pos[0] && e.hive[1] === ctx.pos[1] && e.hive[2] === ctx.pos[2]) bees++;
      } catch (e) { }
      tip.lines.push({ text: '蜂蜜等级：' + honey + ' / 5', color: honey >= 5 ? '#55FF55' : '#FFFF55' });
      tip.lines.push({ text: '蜜蜂：' + bees + ' / 3', color: '#A0A0A0' });
    },
  });
  add({
    id: 'minecraft:note_block', cat: 'block', name: '音符盒', cn: '音符盒音调', icon: 'note',
    impl(ctx, tip) {
      if (ctx.key !== 'note_block') return;
      const NOTE = ['F♯', 'G', 'G♯', 'A', 'A♯', 'B', 'C', 'C♯', 'D', 'D♯', 'E', 'F'];
      const note = ctx.meta & 0x1F;
      const inst = (ctx.g.world.getState && ctx.g.world.getState(ctx.pos[0], ctx.pos[1] - 1, ctx.pos[2])) ? null : null;
      tip.lines.push({ text: '音调：' + NOTE[note % 12] + '（' + note + '）', color: '#FFFFFF' });
      if (inst) tip.lines.push({ text: '乐器：' + inst, color: '#A0A0A0' });
    },
  });
  add({
    id: 'minecraft:jukebox', cat: 'block', name: '唱片机', cn: '唱片机正在播放', icon: 'disc',
    impl(ctx, tip) {
      if (ctx.key !== 'jukebox') return;
      const be = ctx.be;
      if (be && be.disc) tip.lines.push({ text: '唱片：' + itemName(be.disc.id), color: '#55FFFF' });
      else tip.lines.push({ text: '唱片机：空', color: '#8A8A8A' });
    },
  });
  add({
    id: 'minecraft:lectern', cat: 'block', name: '讲台', cn: '讲台上的书', icon: 'book',
    impl(ctx, tip) {
      if (ctx.key !== 'lectern') return;
      const be = ctx.be;
      if (!be || !be.book) { tip.lines.push({ text: '没有书', color: '#8A8A8A' }); return; }
      tip.lines.push({ text: '书：' + itemName(be.book.id), color: '#55FFFF' });
      tip.lines.push({ text: '页码：' + ((be.page || 0) + 1), color: '#A0A0A0' });
    },
  });
  add({
    id: 'minecraft:shelf', cat: 'block', name: '书架', cn: '雕纹书架内容', icon: 'bookshelf',
    impl(ctx, tip) {
      if (ctx.key !== 'chiseled_bookshelf') return;
      const be = ctx.be;
      if (!be || !be.slots) { tip.lines.push({ text: '空', color: '#8A8A8A' }); return; }
      const items = [];
      for (const s of be.slots) if (s && s.count) items.push({ id: s.id, count: s.count });
      tip.grid = items; tip.gridSlots = 6;
    },
  });
  add({
    id: 'minecraft:enchantment_power', cat: 'block', name: '附魔能力', cn: '附魔台书架数', icon: 'book',
    impl(ctx, tip) {
      if (ctx.key !== 'enchanting_table') return;
      tip.lines.push({ text: '书架：' + enchantPower(ctx.g, ctx.pos), color: '#55FF55' });
    },
  });
  add({
    id: 'minecraft:total_enchantment_power', cat: 'block', name: '总附魔能量', cn: '总附魔能量（0-30）', icon: 'book',
    impl(ctx, tip) {
      if (ctx.key !== 'enchanting_table') return;
      const n = enchantPower(ctx.g, ctx.pos);
      tip.lines.push({ text: '附魔能量：' + Math.min(30, n * 2) + ' / 30', color: '#55FF55', bar: Math.min(1, n / 15) });
    },
  });
  add({
    id: 'minecraft:redstone', cat: 'block', name: '红石', cn: '红石信号', icon: 'redstone',
    impl(ctx, tip) {
      const g = ctx.g;
      let p = null;
      try { if (g.redstone && g.redstone.powerAt) p = g.redstone.powerAt(ctx.pos[0], ctx.pos[1], ctx.pos[2]); } catch (e) { }
      if (p === null || p === undefined) { tip.todo = (tip.todo || 0) + 1; return; }
      tip.lines.push({ text: '红石信号：' + p, color: p > 0 ? '#FF5555' : '#8A8A8A' });
    },
  });
  add({ id: 'minecraft:hopper_lock', cat: 'block', name: '漏斗锁定', cn: '漏斗锁定（引擎未移植）', icon: 'hopper', impl: null, todo: '引擎没有漏斗锁定状态' });
  add({ id: 'minecraft:mob_spawner', cat: 'block', name: '刷怪笼', cn: '刷怪笼实体类型（引擎未记录）', icon: 'spawner', impl: null, todo: '引擎刷怪笼不保存实体类型' });
  add({ id: 'minecraft:tnt_stability', cat: 'block', name: 'TNT 稳定性', cn: 'TNT 稳定性（引擎未移植蓄力）', icon: 'tnt', impl: null, todo: '引擎 TNT 没有引信蓄力状态' });
  add({
    id: 'minecraft:waxed', cat: 'both', name: '涂蜡', cn: '涂蜡状态', icon: 'honeycomb',
    impl(ctx, tip) {
      if (ctx.kind !== 'block') return;
      if (!/^(waxed_|.*_waxed)/.test(ctx.key)) return;
      tip.lines.push({ text: '已涂蜡', color: '#FFFF55' });
    },
  });
  add({
    id: 'minecraft:player_head', cat: 'block', name: '玩家头颅', cn: '头颅主人', icon: 'head',
    impl(ctx, tip) {
      if (!/_head$|_skull$/.test(ctx.key)) return;
      const be = ctx.be;
      if (be && be.name) tip.lines.push({ text: '主人：' + be.name, color: '#55FFFF' });
    },
  });

  // —— 实体 ——
  add({
    id: 'minecraft:entity_name', cat: 'entity', name: '实体名称', cn: '实体名称', icon: 'entity',
    impl(ctx, tip) {
      const e = ctx.e;
      tip.title = e.customName || (e.T && e.T.cn) || e.type || '实体';
    },
  });
  add({
    id: 'minecraft:entity_type', cat: 'entity', name: '实体类型', cn: '实体类型 / 标识', icon: 'tag', detailsOnly: true,
    impl(ctx, tip) { tip.lines.push({ text: '实体：' + (ctx.e.type || '?'), color: '#8A8A8A' }); },
  });
  add({
    id: 'minecraft:entity_health', cat: 'entity', name: '生命值', cn: '生命值（心形）', icon: 'heart',
    impl(ctx, tip) {
      const e = ctx.e;
      if (!(e.maxHealth > 0)) return;
      tip.hearts = { cur: Math.max(0, e.health || 0), max: e.maxHealth };
      tip.lines.push({ text: '生命：' + Math.ceil(e.health || 0) + ' / ' + e.maxHealth, color: '#FF5555' });
    },
  });
  add({
    id: 'minecraft:entity_armor', cat: 'entity', name: '护甲值', cn: '护甲值（图标）', icon: 'chestplate',
    impl(ctx, tip) {
      const e = ctx.e;
      const av = typeof e.armorValue === 'function' ? e.armorValue() : (e.armor || 0);
      if (!av) return;
      tip.armor = av;
      tip.lines.push({ text: '护甲：' + av, color: '#C0C0C0' });
    },
  });
  add({
    id: 'minecraft:status_effects', cat: 'entity', name: '状态效果', cn: '状态效果', icon: 'potion',
    impl(ctx, tip) {
      const e = ctx.e;
      const fx = e.effects;
      if (!fx) return;
      const names = Object.keys(fx).filter((k) => fx[k] && (fx[k].t === undefined || fx[k].t > 0));
      if (!names.length) return;
      const texts = names.slice(0, 7).map((k) => (EFFECT_CN[k] || k) + (fx[k].amp ? ' ' + (fx[k].amp + 1) : ''));
      tip.lines.push({ text: texts.join('、'), color: '#C080FF' });
      if (names.length > 7) tip.lines.push({ text: '…还有 ' + (names.length - 7) + ' 项', color: '#8A8A8A' });
    },
  });
  add({
    id: 'minecraft:mob_breeding', cat: 'entity', name: '繁殖', cn: '繁殖冷却', icon: 'heart',
    impl(ctx, tip) {
      const e = ctx.e;
      if (e.baby) return;
      if (e.loveT > 0) { tip.lines.push({ text: '繁殖中', color: '#FF5555' }); return; }
      if (e.breedCd > 0) tip.lines.push({ text: '冷却：' + Math.ceil(e.breedCd / 20) + ' 秒', color: '#FFFF55' });
      else if (e.breedCd !== undefined) tip.lines.push({ text: '可以繁殖', color: '#55FF55' });
    },
  });
  add({
    id: 'minecraft:mob_growth', cat: 'entity', name: '成长', cn: '幼年成长进度', icon: 'wheat',
    impl(ctx, tip) {
      const e = ctx.e;
      if (!e.baby) return;
      const p = clamp((e.growAge || e.age || 0) / (e.adultAge || 24000), 0, 1);
      tip.lines.push({ text: '成长：' + Math.round(p * 100) + '%', color: '#FFFF55', bar: p });
    },
  });
  add({
    id: 'minecraft:animal_owner', cat: 'entity', name: '主人', cn: '主人', icon: 'tag',
    impl(ctx, tip) {
      const e = ctx.e;
      if (!e.owner) return;
      tip.lines.push({ text: '主人：' + (e.owner.name || '玩家'), color: '#55FFFF' });
    },
  });
  add({
    id: 'minecraft:pet_armor', cat: 'entity', name: '宠物护甲', cn: '宠物护甲', icon: 'chestplate',
    impl(ctx, tip) {
      const e = ctx.e;
      if (!e.armorItem) return;
      tip.lines.push({ text: '护甲：' + itemName(e.armorItem.id), color: '#55FFFF' });
    },
  });
  add({
    id: 'minecraft:horse_stats', cat: 'entity', name: '马属性', cn: '马：速度 / 跳跃 / 生命', icon: 'saddle',
    impl(ctx, tip) {
      const e = ctx.e;
      if (e.spd === undefined && e.jumpStr === undefined) return;
      if (e.spd !== undefined) tip.lines.push({ text: '速度：' + (e.spd * 43).toFixed(2) + ' 格/秒', color: '#FFFFFF' });
      if (e.jumpStr !== undefined) tip.lines.push({ text: '跳跃：' + (e.jumpStr * 5.3).toFixed(2) + ' 格', color: '#FFFFFF' });
      if (e.maxHealth) tip.lines.push({ text: '生命：' + Math.ceil(e.health || 0) + ' / ' + e.maxHealth, color: '#FF5555' });
      if (e.tame) tip.lines.push({ text: '已驯服', color: '#55FF55' });
    },
  });
  add({
    id: 'minecraft:villager_profession', cat: 'entity', name: '村民职业', cn: '村民职业', icon: 'emerald',
    impl(ctx, tip) {
      const e = ctx.e;
      if (e.profession === undefined) return;
      tip.lines.push({ text: '职业：' + (PROF_CN[e.profession] || e.profession), color: '#55FF55' });
      if (e.vtype) tip.lines.push({ text: '类型：' + e.vtype, color: '#A0A0A0' });
    },
  });
  add({ id: 'minecraft:villager_restock', cat: 'entity', name: '村民补货', cn: '村民补货计时（引擎未移植）', icon: 'emerald', impl: null, todo: '引擎交易不记录补货计时' });
  add({ id: 'minecraft:zombie_villager', cat: 'entity', name: '僵尸村民', cn: '僵尸村民治愈计时（引擎未移植）', icon: 'zombie', impl: null, todo: '引擎没有治愈计时' });
  add({
    id: 'minecraft:painting', cat: 'entity', name: '画', cn: '画作名称 / 尺寸', icon: 'painting',
    impl(ctx, tip) {
      const e = ctx.e;
      if (e.type !== 'painting') return;
      if (e.art) tip.lines.push({ text: '画作：' + e.art, color: '#FFFFFF' });
      if (e.pw && e.ph) tip.lines.push({ text: '尺寸：' + e.pw + ' × ' + e.ph, color: '#A0A0A0' });
    },
  });
  add({
    id: 'minecraft:item_frame', cat: 'entity', name: '物品展示框', cn: '展示框内的物品', icon: 'frame',
    impl(ctx, tip) {
      const e = ctx.e;
      if (e.type !== 'item_frame' && e.type !== 'glow_item_frame') return;
      if (e.item && e.item.id) tip.lines.push({ text: '物品：' + itemName(e.item.id) + (e.item.count > 1 ? ' ×' + e.item.count : ''), color: '#55FFFF' });
      else tip.lines.push({ text: '展示框：空', color: '#8A8A8A' });
    },
  });
  add({
    id: 'minecraft:item_tooltip', cat: 'entity', name: '掉落物', cn: '掉落物名称 / 数量', icon: 'item',
    impl(ctx, tip) {
      const e = ctx.e;
      if (e.type !== 'item') return;
      const s = e.stack || e.item;
      if (!s) return;
      tip.title = itemName(s.id);
      tip.lines.push({ text: '数量：' + (s.count || 1), color: '#FFFFFF' });
    },
  });
  add({ id: 'minecraft:armor_stand', cat: 'entity', name: '盔甲架', cn: '盔甲架（引擎无姿势数据）', icon: 'armor_stand', impl: null, todo: '引擎盔甲架没有姿势字段' });

  // —— 通用 ——
  add({
    id: 'minecraft:distance', cat: 'both', name: '距离', cn: '与玩家的距离', icon: 'ruler', detailsOnly: true,
    impl(ctx, tip) {
      const e = ctx.e, g = ctx.g;
      const from = g.player.pos, p = e ? e.pos : [ctx.pos[0] + 0.5, ctx.pos[1] + 0.5, ctx.pos[2] + 0.5];
      const d = Math.hypot(p[0] - from[0], p[1] - from[1], p[2] - from[2]);
      tip.lines.push({ text: '距离：' + d.toFixed(1) + ' 格', color: '#8A8A8A' });
    },
  });

  // -------------------------------------------------------------------------
  // 工具函数
  // -------------------------------------------------------------------------
  function itemName(id) {
    const it = ITEMS[id];
    if (!it) return '未知物品';
    return it.cn || it.key || ('物品#' + id);
  }
  function modNameOf(ctx) {
    const k = (ctx.b && ctx.b.key) || '';
    if (/^mtr_|_station$|_platform$|_rail$/.test(k)) return 'Minecraft Transit Railway';
    if (/^create_|_cogwheel$|_shaft$/.test(k)) return 'Create';
    if (/^as_/.test(k)) return 'Actions & Stuff';
    return 'Minecraft';
  }
  // 附魔台周围书架数（官方 EnchantmentPowerProvider：每个书架 +1，最高 15）
  function enchantPower(g, pos) {
    let n = 0;
    try {
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
        if (Math.abs(dx) < 2 && Math.abs(dz) < 2) continue;
        for (let dy = 0; dy <= 1; dy++) {
          if (g.world.getBlock(pos[0] + dx, pos[1] + dy, pos[2] + dz) === BID.bookshelf) n++;
        }
      }
    } catch (e) { }
    return Math.min(15, n);
  }

  // -------------------------------------------------------------------------
  // 组装目标信息
  // -------------------------------------------------------------------------
  function detailsHeld(g) {
    try { return typeof bindDown === 'function' ? bindDown(g, 'jade.showDetails') : false; } catch (e) { return false; }
  }
  function build(g) {
    const c = ensure();
    const details = detailsHeld(g);
    const IG = c.ignore || {};
    const ignored = (arr, id) => Array.isArray(arr) && !!id &&
      (arr.indexOf(id) >= 0 || arr.indexOf('minecraft:' + id) >= 0 || arr.indexOf(String(id).replace(/^minecraft:/, '')) >= 0);
    const e = g.targetEntity;
    const useEnt = e && c.general.displayEntities && !(e.dead);
    if (useEnt && ignored(IG.entities, e.type)) return null;
    if (useEnt) {
      const tip = { title: null, sub: null, lines: [], hearts: null, armor: null, grid: null, iconE: e, details };
      const ctx = { g, kind: 'entity', e, pos: [e.pos[0], e.pos[1], e.pos[2]], details, t: null };
      runProviders(ctx, tip);
      if (!tip.title) tip.title = (e.T && e.T.cn) || e.type || '实体';
      return tip;
    }
    const t = g.target;
    if (!t || !c.general.displayBlocks) return null;
    const key = BLOCKS[g.world.getBlock(t.pos[0], t.pos[1], t.pos[2])];
    if (!key || !key.key) return null;
    if (c.general.fluidMode === 'NONE' && (key.key === 'water' || key.key === 'lava')) return null;
    if (ignored(IG.blocks, key.key)) return null;
    const be = g.blockEntities ? g.blockEntities.get(t.pos.join(',')) : null;
    const tip = { title: null, sub: null, lines: [], hearts: null, armor: null, grid: null, iconId: key.id, details };
    const ctx = { g, kind: 'block', b: key, key: key.key, pos: t.pos, meta: g.world.getMeta(t.pos[0], t.pos[1], t.pos[2]) || 0, be, details, t };
    runProviders(ctx, tip);
    if (!tip.title) tip.title = key.cn || key.key;
    return tip;
  }
  function runProviders(ctx, tip) {
    for (const p of REG) {
      if (!p.impl) continue;
      if (p.cat === 'block' && ctx.kind !== 'block') continue;
      if (p.cat === 'entity' && ctx.kind !== 'entity') continue;
      if (!providerOn(p.id)) continue;
      if (p.detailsOnly && !ctx.details) continue;
      try { p.impl(ctx, tip); } catch (err) { }
    }
  }

  // -------------------------------------------------------------------------
  // 绘制
  // -------------------------------------------------------------------------
  let fade = 0, lastTip = null;
  function draw(ui) {
    const g = ui.game, c = ui.ctx;
    const c0 = ensure();
    if (!loaded()) { fade = 0; return; }
    if (!c0.general.displayTooltip) { fade = 0; return; }
    if (ui.screen && c0.general.hideFromGUIs) { fade = 0; return; }
    if (g.mode === 'spectator' || g.state !== 'play') { fade = 0; return; }
    const hold = c0.general.displayMode === 'HOLD_KEY' ? (typeof bindDown === 'function' && bindDown(g, 'jade.showOverlay')) : true;
    const tip = build(g);
    if (!tip || !hold) {
      fade = c0.overlay.animation ? Math.max(0, fade - 0.18) : 0;
      if (fade <= 0) { lastTip = null; return; }
    } else {
      lastTip = tip;
      fade = c0.overlay.animation ? Math.min(1, fade + 0.35) : 1;
    }
    const T = lastTip;
    if (!T) return;
    const th = themeOf();
    const ov = c0.overlay;
    const sc = clamp(ov.scale || 1, 0.2, 2);
    const single = !T.lines.length && !T.sub && !T.hearts && !T.armor && !T.grid;

    // --- 版面（官方：图标与标题同一行，其余每行 10px；整体按 overlay_scale 缩放）---
    const pad = th.pad;
    const iconS = ov.iconMode === 'HIDE' ? 0 : 16;
    const inline = ov.iconMode === 'INLINE';
    const gridCols = T.grid ? Math.min(9, T.gridSlots || 9) : 0;
    const gridRows = T.grid ? Math.ceil((T.grid.length || 1) / Math.max(1, gridCols)) : 0;
    const cell = 18; // 官方容器预览格距（16px 图标 + 2px 间隙），避免数量数字压到邻格
    const iconRows = (T.hearts ? 1 : 0) + (T.armor ? 1 : 0);
    let bodyW = Font.width(T.title || '');
    if (T.sub) bodyW = Math.max(bodyW, Font.width(T.sub));
    for (const l of T.lines) bodyW = Math.max(bodyW, Font.width(l.text));
    if (T.hearts) bodyW = Math.max(bodyW, 80);
    if (T.armor) bodyW = Math.max(bodyW, 80);
    if (T.grid) bodyW = Math.max(bodyW, Math.min(gridCols, Math.max(1, T.grid.length)) * cell);
    const titleH = Math.max(10, iconS && !inline ? iconS : 10);
    let belowH = 0;
    if (T.sub) belowH += 10;
    for (const l of T.lines) belowH += 10 + (l.bar !== undefined ? 6 : 0);
    if (iconRows) belowH += 2 + iconRows * 10 + 1; // 图标组上下各留白，不与文字行黏在一起
    if (gridRows) belowH += 2 + gridRows * cell + 1; // 格子上方留白
    const contentW = bodyW + (iconS && !inline ? iconS + 3 : 0);
    const w0 = pad[3] + contentW + pad[1];
    const h0 = pad[0] + titleH + (belowH ? belowH + 1 : 0) + pad[2];
    const w = Math.ceil(w0 * sc), h = Math.ceil(h0 * sc);

    // --- 位置（官方 overlay_pos / anchor，夹在屏幕内）---
    let x = ov.posX * ui.w - ov.anchorX * w;
    let y = ov.posY * ui.h - ov.anchorY * h;
    x = clamp(Math.round(x), 2, Math.max(2, ui.w - w - 2));
    y = clamp(Math.round(y), 2, Math.max(2, ui.h - h - 2));

    c.save();
    c.translate(x, y); c.scale(sc, sc);
    c.imageSmoothingEnabled = false;
    // 背景框（只有背景受 overlay_alpha 影响，文字始终不透明）
    c.save();
    c.globalAlpha = clamp(ov.alpha, 0, 1) * fade;
    const im = sprite(single ? th.slim : th.frame);
    const border = single && th.slim !== th.frame ? 1 : th.border;
    if (!nine(c, im, 0, 0, w0, h0, border)) {
      c.fillStyle = 'rgba(16,0,16,0.90)'; c.fillRect(0, 0, w0, h0);
    }
    c.restore();

    // --- 内容 ---
    c.save();
    c.globalAlpha = fade;
    const tx0 = pad[3];
    const topY = pad[0];
    const textX = tx0 + (iconS && !inline ? iconS + 3 : 0);
    if (iconS && !inline) drawIcon(ui, T, tx0, topY + Math.round((titleH - iconS) / 2), iconS);
    const tyTitle = Math.floor(topY + (titleH - 8) / 2);
    if (inline && iconS) drawIcon(ui, T, tx0, tyTitle - 2, iconS - 3);
    Font.draw(c, T.title || '', textX, tyTitle, th.titleCol, false);
    let ty = topY + titleH + (belowH ? 1 : 0);
    if (T.sub) {
      const st = (c0.formatting && c0.formatting.itemModNameStyle) || 'BLUE_ITALIC';
      const col = st === 'GRAY' ? '#8A8A8A' : st === 'WHITE' ? '#FFFFFF' : '#5555FF';
      Font.draw(c, T.sub, textX, ty, col, false);
      ty += 10;
    }
    for (const l of T.lines) {
      Font.draw(c, l.text, textX, ty, l.color || th.textCol, false);
      if (l.bar !== undefined) {
        const bw = Math.min(64, Math.max(36, Font.width(l.text)));
        const py = ty + 9;
        c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(textX, py, bw, 4);
        c.fillStyle = '#1BD96A'; c.fillRect(textX, py, Math.max(1, Math.round(bw * clamp(l.bar, 0, 1))), 4);
        c.strokeStyle = 'rgba(255,255,255,0.30)'; c.lineWidth = 1; c.strokeRect(textX + 0.5, py + 0.5, bw, 4);
        ty += 6;
      }
      ty += 10;
    }
    if (iconRows) ty += 2;
    if (T.hearts) {
      const hv = T.hearts.cur || 0, hm = T.hearts.max || 20;
      const n = Math.ceil(hm / 2);
      for (let i = 0; i < Math.min(n, 10); i++) {
        const xx = tx0 + i * 8;
        ui.sprite('heart_container', xx, ty - 1);
        const v = hv - i * 2;
        if (v >= 1) ui.sprite(v >= 2 ? 'heart_full' : 'heart_half', xx, ty - 1);
      }
      ty += 10;
    }
    if (T.armor) {
      for (let i = 0; i < 10; i++) {
        const v = T.armor - i * 2;
        ui.sprite(v >= 2 ? 'armor_full' : v >= 1 ? 'armor_half' : 'armor_empty', tx0 + i * 8, ty - 1);
      }
      ty += 10;
    }
    if (iconRows) ty += 1;
    if (gridRows) ty += 2;
    if (T.grid) {
      const cols = Math.max(1, gridCols);
      T.grid.forEach((it, i) => {
        const gx = tx0 + (i % cols) * cell, gy = ty + Math.floor(i / cols) * cell;
        c.fillStyle = 'rgba(0,0,0,0.30)'; c.fillRect(gx, gy, 16, 16);
        c.strokeStyle = 'rgba(255,255,255,0.16)'; c.lineWidth = 1; c.strokeRect(gx + 0.5, gy + 0.5, 15, 15);
        const ic = ui.itemIcon(it.id);
        if (ic) c.drawImage(ic, gx, gy, 16, 16);
        if (it.count > 1) {
          const s = String(it.count);
          Font.draw(c, s, gx + 16 - Font.width(s), gy + 8, '#FFFFFF', true);
        }
      });
    }
    c.restore();
    c.restore();
  }
  function drawIcon(ui, T, x, y, s) {
    if (T.iconE) {
      // 实体：优先用刷怪蛋，其次不画
      const egg = ITEM_KEY[(T.iconE.type || '') + '_spawn_egg'];
      if (egg !== undefined) { const ic = ui.itemIcon(egg); if (ic) ui.ctx.drawImage(ic, x, y, s, s); }
      return;
    }
    if (T.iconId !== undefined && T.iconId !== null) {
      const ic = ui.itemIcon(T.iconId);
      if (ic) ui.ctx.drawImage(ic, x, y, s, s);
    }
  }

  // 供按键：切换 / 配置屏打开
  const toggleOverlay = () => {
    const c = ensure();
    c.general.displayTooltip = !c.general.displayTooltip;
    save();
    return c.general.displayTooltip;
  };
  const toggleFluid = () => { const c = ensure(); c.general.fluidMode = c.general.fluidMode === 'NONE' ? 'ANY' : 'NONE'; save(); return c.general.fluidMode !== 'NONE'; };

  load();
  return {
    DEFAULTS, THEMES, REG, THEMES_IDS: Object.keys(THEMES),
    get cfg() { return ensure(); },
    load, save, ensure, reset, enabled: loaded, draw, build,
    toggleOverlay, toggleFluid, providerOn, itemName,
    applyTheme(id) { if (THEMES[id]) { ensure().overlay.theme = id; save(); } },
    // 兼容旧接口
    get DEFAULTSV1() { return { show: ensure().general.displayTooltip }; },
  };
})();
Jade.load();
// 关键：drawHUD 挂接、main.js 的 KeyJ、controls.js 的快捷键都用 window.Jade 守卫，
// 顶层 const 不会自动成为 window 属性，必须显式导出，否则信息板在游戏里永远不画。
window.Jade = Jade;

// ===========================================================================
// 屏幕一：HomeConfigScreen —— 官方两颗大按钮（Jade 设置 / 插件设置）+ 配置档图标
// ===========================================================================
class JadeHomeScreen extends MenuScreen {
  constructor(game, parent) {
    super(game, 'Jade 配置');
    this.parent = parent || null;
    this.titleY = 34;
    this.layout();
  }
  layout() {
    const u = this.game.ui, cx = u.w / 2, cy = u.h / 2;
    const bw = Math.min(140, Math.max(100, u.w / 2 - 40));
    this.widgets = [
      { x: cx - 5 - bw, y: cy - 14, w: bw, h: 20, label: 'Jade 设置', tip: ['主题 / 位置 / 透明度 / 按键 / 无障碍'], onClick: () => u.open(new JadeCfgScreen(this.game, this)) },
      { x: cx + 5, y: cy - 14, w: bw, h: 20, label: '插件设置', tip: ['逐项开关每个提供者（方块 / 实体）'], onClick: () => u.open(new JadePluginsScreen(this.game, this)) },
      { x: cx + 9 + bw, y: cy - 14, w: 20, h: 20, label: '≡', tip: ['配置档（官方 ProfileConfigScreen）'], onClick: () => this.game.ui.message('配置档：本引擎只保存一份 Jade 配置（官方可存 4 份）', '#FFAA00') },
      { x: cx - 50, y: cy + 16, w: 100, h: 20, label: '完成', onClick: () => this.back() },
    ];
  }
  back() {
    if (this.parent) this.game.ui.open(this.parent);
    else if (this.game.state === 'play') this.game.ui.close();
    else this.game.ui.open(new TitleScreen(this.game));
  }
  key(ui, ev) { if (ev.key === 'Escape') { this.back(); return true; } return false; }
}

// ===========================================================================
// 屏幕二：WailaConfigScreen —— 可滚动选项列表 + 右侧实时预览（官方 PreviewOptionsScreen）
// ===========================================================================
class JadeCfgScreen extends MenuScreen {
  constructor(game, parent) {
    super(game, null);
    this.parent = parent || null;
    this.hot = []; this.scroll = 0; this.maxScroll = 0;
    this.titleY = 12;
    this.layout();
  }
  layout() {
    const u = this.game.ui;
    this.listX = 6; this.listW = Math.min(268, Math.floor(u.w * 0.56));
    this.top = 30; this.bottom = u.h - 32;
    this.viewH = this.bottom - this.top;
  }
  // ---- 选项行定义：与官方 WailaConfigScreen 顺序一致 ----
  rows() {
    const c = Jade.cfg, G = c.general, O = c.overlay, A = c.accessibility, F = c.formatting;
    const cyc = (arr, cur) => arr[(arr.indexOf(cur) + 1) % arr.length];
    const on = (v) => (v ? '开' : '关');
    const R = [];
    const title = (t) => R.push({ type: 'title', text: t });
    const toggle = (label, get, set, tip, badgeAct) => R.push({ type: 'btn', label: () => label + '：' + on(get()), tip, act: () => { set(!get()); Jade.save(); }, badge: badgeAct ? '[=]' : null, badgeAct });
    const choice = (label, arr, get, set, tip, fmt) => R.push({ type: 'btn', label: () => label + '：' + (fmt ? fmt(get()) : get()), tip, act: () => { set(cyc(arr, get())); Jade.save(); } });
    const slide = (label, min, max, get, set, fmt) => R.push({ type: 'slider', label: () => label + '：' + fmt(get()), tip: [], value: () => (get() - min) / (max - min), set: (v) => { set(min + v * (max - min)); Jade.save(); } });

    title('通用');
    toggle('显示提示框', () => G.displayTooltip, (v) => G.displayTooltip = v, ['总开关，也可用 Numpad1 切换']);
    toggle('显示实体', () => G.displayEntities, (v) => G.displayEntities = v, ['准星指向生物时的信息板', '右侧 [=] 编辑忽略清单'], () => this.game.ui.open(new JadeIgnoreScreen(this.game, this, 'entities')));
    toggle('显示 Boss', () => G.displayBosses, (v) => G.displayBosses = v, ['Boss 血条信息']);
    toggle('显示方块', () => G.displayBlocks, (v) => G.displayBlocks = v, ['准星指向方块时的信息板', '右侧 [=] 编辑忽略清单'], () => this.game.ui.open(new JadeIgnoreScreen(this.game, this, 'blocks')));
    choice('液体显示', ['ANY', 'NONE'], () => G.fluidMode, (v) => G.fluidMode = v, ['水 / 熔岩（官方 FluidMode，Numpad2 切换）'], (v) => v === 'ANY' ? '显示' : '隐藏');
    choice('显示模式', ['TOGGLE', 'HOLD_KEY'], () => G.displayMode, (v) => G.displayMode = v, ['切换：按一次开关；按住：按住才显示'], (v) => v === 'TOGGLE' ? '切换' : '按住');
    toggle('物品模组名', () => G.itemModName, (v) => G.itemModName = v, ['物品名下方显示所属模组']);
    toggle('界面中隐藏', () => G.hideFromGUIs, (v) => G.hideFromGUIs = v, ['打开任何界面时不显示']);
    toggle('Tab 列表隐藏', () => G.hideFromTabList, (v) => G.hideFromTabList = v, ['官方 ExtraOptions.hideFromTabList']);
    toggle('内建伪装', () => G.builtinCamouflage, (v) => G.builtinCamouflage = v, ['官方 builtinCamouflage']);
    choice('Boss 条重叠', ['PUSH_DOWN', 'OVERLAP'], () => G.bossBarOverlap, (v) => G.bossBarOverlap = v, [], (v) => v === 'PUSH_DOWN' ? '下推' : '重叠');
    slide('触及距离', 0, 20, () => G.reach, (v) => G.reach = Math.round(v * 2) / 2, (v) => v.toFixed(1));
    choice('视角模式', ['CAMERA', 'CENTER'], () => G.perspective, (v) => G.perspective = v, [], (v) => v === 'CAMERA' ? '摄像机' : '屏幕中心');

    title('覆盖层');
    R.push({ type: 'btn', label: () => '覆盖层位置：调整', tip: ['用下面两项滑块微调'], act: () => { } });
    choice('主题', Jade.THEMES_IDS, () => O.theme, (v) => O.theme = v, ['Jade / Dark / WAILA / Create（官方四套）'], (v) => (Jade.THEMES[v] || {}).name || v);
    R.push({ type: 'btn', label: () => '主题样式：' + (O.themeStyle || '默认'), tip: ['官方 theme_style：本引擎四套主题均无额外样式变体，故显示默认'], act: () => { } });
    slide('不透明度', 0, 1, () => O.alpha, (v) => O.alpha = v, (v) => Math.round(v * 100) + '%');
    slide('缩放', 0.2, 2, () => O.scale, (v) => O.scale = v, (v) => v.toFixed(2) + '×');
    slide('自动缩放阈值', 0, 1, () => O.autoScaleThreshold, (v) => O.autoScaleThreshold = v, (v) => Math.round(v * 100) + '%');
    choice('图标位置', ['TOP', 'INLINE', 'HIDE'], () => O.iconMode, (v) => O.iconMode = v, [], (v) => ({ TOP: '上方', INLINE: '同行', HIDE: '隐藏' }[v] || v));
    toggle('动画', () => O.animation, (v) => O.animation = v, ['淡入淡出']);
    slide('水平位置', 0, 1, () => O.posX, (v) => O.posX = v, (v) => Math.round(v * 100) + '%');
    slide('垂直位置', 0, 1, () => O.posY, (v) => O.posY = v, (v) => Math.round(v * 100) + '%');

    title('按键');
    const K = [['jade.config', '打开 Jade 配置'], ['jade.showOverlay', '显示 / 隐藏 Jade'], ['jade.toggleLiquid', '切换液体显示'],
      ['jade.showRecipes', '显示合成（未移植）'], ['jade.showUses', '显示用途（未移植）'], ['jade.narrate', '朗读'], ['jade.showDetails', '显示详情']];
    for (const [n, cn] of K) {
      R.push({ type: 'key', label: () => cn + '：' + (typeof keyLabel === 'function' ? keyLabel(keyOf(this.game, n)) : n), key: n,
        tip: n.startsWith('jade.showRe') || n === 'jade.showUses' ? ['引擎没有配方查询通道，官方此项在本版本无对应功能'] : ['点击后按下新按键'] });
    }

    title('格式');
    choice('模组名样式', ['BLUE_ITALIC', 'GRAY', 'WHITE'], () => F.itemModNameStyle, (v) => F.itemModNameStyle = v,
      ['官方 Formatting.itemModNameStyle：默认蓝色斜体（像素字体无斜体，以颜色还原）'],
      (v) => ({ BLUE_ITALIC: '蓝色斜体', GRAY: '灰色', WHITE: '白色' }[v] || v));

    title('无障碍');
    toggle('启用朗读', () => A.enableTextToSpeech, (v) => A.enableTextToSpeech = v, ['官方 enableTextToSpeech']);
    toggle('无障碍插件', () => A.enableAccessibilityPlugin, (v) => A.enableAccessibilityPlugin = v, []);
    choice('朗读模式', ['TOGGLE', 'HOLD_KEY'], () => A.ttsMode, (v) => A.ttsMode = v, [], (v) => v === 'TOGGLE' ? '切换' : '按住');
    toggle('朗读按键', () => A.narrateKeys, (v) => A.narrateKeys = v, []);
    toggle('总是列表模式', () => A.alwaysListMode, (v) => A.alwaysListMode = v, ['信息板一律按列表排布']);
    slide('文字背景不透明度', 0, 1, () => A.textBgOpacity, (v) => A.textBgOpacity = v, (v) => Math.round(v * 100) + '%');
    toggle('左右手互换', () => A.flipMainHand, (v) => A.flipMainHand = v, []);

    title('危险区');
    R.push({ type: 'btn', label: () => '重新加载插件', tip: ['重置 provider 开关'], act: () => { Jade.cfg.plugins = {}; Jade.save(); this.game.ui.message('Jade：插件已重新加载', '#55FF55'); } });
    R.push({ type: 'btn', label: () => '重置设置', tip: ['官方 ConfirmScreen 二次确认后恢复默认值'], act: () => {
      this.game.ui.open(new ConfirmScreen(this.game, '重置 Jade 设置？', '所有配置与忽略清单将恢复官方默认值', '重置', (yes) => {
        if (yes) { Jade.reset(); this.game.ui.message('Jade：已恢复默认设置', '#FF5555'); }
        this.game.ui.open(this);
      }));
    } });
    return R;
  }
  scrollTo() { this.maxScroll = Math.max(0, this.rows().length * 22 + 14 - this.viewH); this.scroll = clampJ(this.scroll, 0, this.maxScroll); }
  draw(ui) {
    const c = ui.ctx;
    ui.menuBackground();
    Font.draw(c, 'Jade 设置', this.listX + 2, 10, '#FFFFFF', true);
    ui.listBackground(this.top, this.bottom);
    this.hot = [];
    const R = this.rows();
    this.maxScroll = Math.max(0, R.length * 22 + 10 - this.viewH);
    this.scroll = clampJ(this.scroll, 0, this.maxScroll);
    c.save();
    c.beginPath(); c.rect(0, this.top, this.listW, this.viewH); c.clip();
    let y = this.top + 4 - this.scroll;
    for (const r of R) {
      if (r.type === 'title') {
        Font.draw(c, r.text, this.listX + 6, y + 5, '#FFFF55', true);
        c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect(this.listX + 4, y + 16, this.listW - 10, 1);
        y += 22; continue;
      }
      if (y + 20 > this.top - 2 && y < this.bottom + 2) {
        if (r.type === 'slider') {
          const w = this.listW - 10;
          ui.slider({ x: this.listX + 5, y, w, h: 20, value: r.value(), label: r.label, onChange: (v) => r.set(v) });
          this.hot.push({ x: this.listX + 5, y, w, h: 20, tip: r.tip });
        } else {
          const badgeW = r.badge ? 26 : 0;
          const b = { x: this.listX + 5, y, w: this.listW - 10 - badgeW, h: 20, label: r.label() };
          ui.button(b);
          this.hot.push({ x: b.x, y: b.y, w: b.w, h: b.h, act: r.act, tip: r.tip });
          if (r.badge) {
            const bb = { x: this.listX + this.listW - 5 - 22, y, w: 22, h: 20, label: r.badge };
            ui.button(bb);
            this.hot.push({ x: bb.x, y: bb.y, w: bb.w, h: bb.h, act: r.badgeAct, tip: ['编辑忽略清单（官方 jade/hide-*.json）'] });
          }
        }
      }
      y += 22;
    }
    c.restore();
    // 滚动条
    if (this.maxScroll > 0) {
      const x = this.listX + this.listW - 3, h = this.viewH, th = Math.max(20, h * h / (h + this.maxScroll));
      c.fillStyle = 'rgba(255,255,255,0.18)';
      c.fillRect(x, this.top + (h - th) * (this.scroll / this.maxScroll), 3, th);
    }
    // 右侧预览：用当前主题画一个样例信息板
    this.preview(ui, this.listX + this.listW + 8, this.top, Math.max(80, ui.w - (this.listX + this.listW) - 14), this.viewH);
    // 底部按钮
    const by = ui.h - 26;
    const done = { x: ui.w / 2 - 50, y: by, w: 100, h: 20, label: '完成' };
    ui.button(done); this.hot.push({ ...done, act: () => this.back() });
    const pl = { x: this.listX + 5, y: by, w: 88, h: 20, label: '插件设置' };
    ui.button(pl); this.hot.push({ ...pl, act: () => ui.open(new JadePluginsScreen(this.game, this)) });
    for (const h of this.hot) if (h.tip && h.tip.length && ui.hit(h)) ui.tooltip(h.tip.map((t) => ({ text: t })), ui.mouse.x, ui.mouse.y);
  }
  preview(ui, x, y, w, h) {
    const c = ui.ctx, O = Jade.cfg.overlay, th = 'jade:' + (Jade.THEMES[O.theme] ? O.theme.split(':')[1] : 'top');
    c.save();
    c.fillStyle = 'rgba(0,0,0,0.30)'; c.fillRect(x, y, w, h);
    c.fillStyle = 'rgba(255,255,255,0.10)'; c.fillRect(x, y, w, 1);
    Font.draw(c, '预览', x + 6, y + 6, '#A0A0A0', true);
    // 样例：石头（与官方预览一致：图标 + 名称 + 两行信息）
    const lines = ['硬度：1.5', '可用：镐'];
    let bw = Font.width('石头');
    for (const l of lines) bw = Math.max(bw, Font.width(l));
    const sc = clampJ(O.scale, 0.2, 2);
    const pad = Jade.THEMES[th].pad;
    const bw2 = Math.ceil((bw + 21 + pad[1] + pad[3]) * sc), bh2 = Math.ceil((10 + 2 * 10 + 20 + pad[0] + pad[2]) * sc);
    const bx = x + Math.round((w - bw2) / 2), by = y + Math.round((h - bh2) / 2) + 6;
    // 直接复用 Jade 主题绘制（通过临时绘制函数）
    c.globalAlpha = clampJ(O.alpha, 0, 1);
    const im = jadeSprite(Jade.THEMES[th].frame);
    if (!jadeNine(c, im, bx, by, bw2, bh2, Jade.THEMES[th].border)) { c.fillStyle = 'rgba(16,0,16,0.9)'; c.fillRect(bx, by, bw2, bh2); }
    c.globalAlpha = 1;
    const stone = ITEM_KEY.stone;
    if (stone !== undefined) { const ic = ui.itemIcon(stone); if (ic) c.drawImage(ic, bx + pad[3], by + pad[0], 18 * sc, 18 * sc); }
    Font.draw(c, '石头', bx + pad[3] + Math.round(21 * sc), by + pad[0] + Math.round(19 * sc), Jade.THEMES[th].titleCol, false);
    let ty = by + pad[0] + Math.round(29 * sc);
    for (const l of lines) { Font.draw(c, l, bx + pad[3] + Math.round(21 * sc), ty, Jade.THEMES[th].textCol, false); ty += 10; }
    c.restore();
  }
  back() { if (this.parent) this.game.ui.open(this.parent); else if (this.game.state === 'play') this.game.ui.close(); else this.game.ui.open(new TitleScreen(this.game)); }
  mouseDown(ui, mx, my, button) {
    if (button !== 0) return;
    for (let i = this.hot.length - 1; i >= 0; i--) {
      const h = this.hot[i];
      if (ui.hit(h, mx, my) && h.act) { try { Sound.init(); Sound.click(); } catch (e) { } h.act(); return; }
    }
  }
  wheel(ui, dy) { this.scroll = clampJ(this.scroll + (dy > 0 ? 36 : -36), 0, this.maxScroll); }
  key(ui, ev) {
    if (ev.key === 'Escape') { this.back(); return true; }
    return false;
  }
}
const clampJ = (v, a, b) => (v < a ? a : v > b ? b : v);
function jadeSprite(n) {
  const src = window.JADE_THEME_ART && window.JADE_THEME_ART[n];
  if (!src) return null;
  const im = new Image(); im.src = src; return im;
}
function jadeNine(c, im, x, y, w, h, b) {
  if (!im || !im.complete || !im.width) return false;
  const iw = im.width, ih = im.height, iw2 = iw - 2 * b, ih2 = ih - 2 * b, dw = w - 2 * b, dh = h - 2 * b;
  if (dw < 0 || dh < 0) { c.drawImage(im, 0, 0, iw, ih, x, y, w, h); return true; }
  c.drawImage(im, 0, 0, b, b, x, y, b, b); c.drawImage(im, iw - b, 0, b, b, x + w - b, y, b, b);
  c.drawImage(im, 0, ih - b, b, b, x, y + h - b, b, b); c.drawImage(im, iw - b, ih - b, b, b, x + w - b, y + h - b, b, b);
  c.drawImage(im, b, 0, iw2, b, x + b, y, dw, b); c.drawImage(im, b, ih - b, iw2, b, x + b, y + h - b, dw, b);
  c.drawImage(im, 0, b, b, ih2, x, y + b, b, dh); c.drawImage(im, iw - b, b, b, ih2, x + w - b, y + b, b, dh);
  c.drawImage(im, b, b, iw2, ih2, x + b, y + b, dw, dh);
  return true;
}

// ===========================================================================
// 屏幕三：PluginsConfigScreen —— 官方插件设置（逐项开关 + 分类筛选）
// ===========================================================================
class JadePluginsScreen extends MenuScreen {
  constructor(game, parent) {
    super(game, null);
    this.parent = parent || null;
    this.cat = 'all'; this.scroll = 0; this.hot = [];
    this.layout();
  }
  layout() {
    const u = this.game.ui;
    this.pw = Math.min(360, u.w - 20); this.px = Math.floor((u.w - this.pw) / 2);
    this.top = 56; this.bottom = u.h - 30;
    this.viewH = this.bottom - this.top;
  }
  list() {
    const c = Jade.cfg;
    return Jade.REG.filter((p) => this.cat === 'all' ? true : this.cat === 'todo' ? !p.impl : p.cat === this.cat || p.cat === 'both');
  }
  draw(ui) {
    const c = ui.ctx;
    ui.menuBackground();
    Font.draw(c, 'Jade 插件设置', this.px, 10, '#FFFFFF', true);
    const chips = [['all', '全部'], ['block', '方块'], ['entity', '实体'], ['todo', '未移植']];
    let cx = this.px;
    this.hot = [];
    for (const [k, label] of chips) {
      const w = Font.width(label) + 14, r = { x: cx, y: 24, w, h: 18 };
      const on = this.cat === k;
      c.fillStyle = on ? 'rgba(80,255,120,0.30)' : 'rgba(255,255,255,0.10)';
      c.fillRect(r.x, r.y, r.w, r.h);
      c.strokeStyle = on ? '#55FF55' : 'rgba(255,255,255,0.25)'; c.lineWidth = 1; c.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
      Font.center(c, label, r.x + r.w / 2, r.y + 5, on ? '#FFFFFF' : '#C0C0C0');
      this.hot.push({ ...r, act: () => { this.cat = k; this.scroll = 0; } });
      cx += w + 6;
    }
    ui.listBackground(this.top, this.bottom);
    const L = this.list();
    const rowH = 22;
    this.maxScroll = Math.max(0, L.length * rowH + 8 - this.viewH);
    this.scroll = clampJ(this.scroll, 0, this.maxScroll);
    c.save(); c.beginPath(); c.rect(0, this.top, ui.w, this.viewH); c.clip();
    let y = this.top + 4 - this.scroll;
    for (const p of L) {
      if (y + rowH > this.top - 2 && y < this.bottom + 2) {
        const on = p.impl ? Jade.providerOn(p.id) : false;
        const b = { x: this.px + this.pw - 52, y, w: 48, h: 18, label: p.impl ? (on ? '开' : '关') : '未移植', enabled: !!p.impl };
        Font.draw(c, p.name, this.px + 6, y + 5, p.impl ? '#FFFFFF' : '#7A7A7A', true);
        const catTxt = p.cat === 'block' ? '方块' : p.cat === 'entity' ? '实体' : '两者';
        Font.draw(c, catTxt, this.px + 6 + Font.width(p.name) + 8, y + 5, '#8A8A8A', true);
        ui.button(b);
        this.hot.push({ ...b, act: p.impl ? () => { const pl = Jade.cfg.plugins; pl[p.id] = !Jade.providerOn(p.id); Jade.save(); } : null,
          tip: p.impl ? [p.cn || p.name] : [p.todo || '引擎无对应数据'] });
      }
      y += rowH;
    }
    c.restore();
    const by = ui.h - 26;
    const done = { x: ui.w / 2 - 50, y: by, w: 100, h: 20, label: '完成' };
    ui.button(done); this.hot.push({ ...done, act: () => { if (this.parent) ui.open(this.parent); else this.back(); } });
    for (const h of this.hot) if (h.tip && ui.hit(h)) ui.tooltip(h.tip.map((t) => ({ text: t })), ui.mouse.x, ui.mouse.y);
  }
  back() { if (this.game.state === 'play') this.game.ui.close(); else this.game.ui.open(new TitleScreen(this.game)); }
  mouseDown(ui, mx, my, button) { if (button !== 0) return; for (let i = this.hot.length - 1; i >= 0; i--) { const h = this.hot[i]; if (h.act && ui.hit(h, mx, my)) { try { Sound.init(); Sound.click(); } catch (e) { } h.act(); return; } } }
  wheel(ui, dy) { this.scroll = clampJ(this.scroll + (dy > 0 ? 36 : -36), 0, this.maxScroll); }
  key(ui, ev) { if (ev.key === 'Escape') { if (this.parent) this.game.ui.open(this.parent); else this.back(); return true; } return false; }
}

// 兼容：旧版设置屏名字（模组详情页的「Jade 设置…」按钮）
class JadeScreen extends JadeHomeScreen { }

// ===========================================================================
// 屏幕四：忽略清单（官方 WailaConfigScreen.editIgnoreList 的 ☰ 按钮
// → jade/hide-blocks.json / jade/hide-entities.json）
// 浏览器没有外部 JSON 文件，改为内置注册表清单编辑，功能等价；用键盘输入筛选，
// 不使用 window.prompt（原版 MTR 规则同样适用）。
// ===========================================================================
class JadeIgnoreScreen extends MenuScreen {
  constructor(game, parent, kind) {
    super(game, 'Jade 忽略清单 · ' + (kind === 'blocks' ? '方块' : '实体'));
    this.parent = parent || null; this.kind = kind;
    this.titleY = 10; this.filter = ''; this.scroll = 0; this.hot = [];
    this.top = 46; this.bottom = game.ui.h - 32;
    this.listX = 8; this.listW = Math.min(300, game.ui.w - 22);
    try {
      this.items = kind === 'blocks'
        ? (typeof BLOCKS !== 'undefined' ? BLOCKS.filter((b) => b && b.key).map((b) => ({ id: 'minecraft:' + b.key, cn: b.cn || b.key })) : [])
        : (typeof MOB_TYPES !== 'undefined' ? Object.keys(MOB_TYPES).map((k) => ({ id: 'minecraft:' + k, cn: (MOB_TYPES[k] && MOB_TYPES[k].cn) || k })) : []);
    } catch (e) { this.items = []; }
  }
  ignoreArr() {
    const ig = Jade.cfg.ignore || (Jade.cfg.ignore = { blocks: [], entities: [] });
    return ig[this.kind] || (ig[this.kind] = []);
  }
  list() {
    const f = this.filter.toLowerCase();
    return this.items.filter((it) => !f || it.id.toLowerCase().indexOf(f) >= 0 || String(it.cn).toLowerCase().indexOf(f) >= 0);
  }
  isOn(id) { return this.ignoreArr().indexOf(id) >= 0; }
  toggle(it) {
    const a = this.ignoreArr(), i = a.indexOf(it.id);
    if (i >= 0) a.splice(i, 1); else a.push(it.id);
    Jade.save();
  }
  maxScroll() { return Math.max(0, this.list().length * 18 - (this.bottom - this.top) + 4); }
  draw(ui) {
    const c = ui.ctx;
    ui.menuBackground();
    Font.draw(c, this.title, 10, 10, '#FFFFFF', true);
    Font.draw(c, '直接输入英文 ID 筛选 · Backspace 删除 · Esc 返回', 10, 24, '#A0A0A0', true);
    const f = { x: this.listX, y: 30, w: this.listW, h: 14 };
    c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(f.x, f.y, f.w, f.h);
    c.strokeStyle = 'rgba(255,255,255,0.25)'; c.strokeRect(f.x + 0.5, f.y + 0.5, f.w - 1, f.h - 1);
    Font.draw(c, this.filter ? this.filter + '_' : '搜索：_', f.x + 4, f.y + 3, '#E0E0E0', true);
    ui.listBackground(this.top, this.bottom);
    this.hot = [];
    const L = this.list(), ms = this.maxScroll();
    this.scroll = clampJ(this.scroll, 0, ms);
    c.save(); c.beginPath(); c.rect(0, this.top, this.listW + 10, this.bottom - this.top); c.clip();
    L.forEach((it, i) => {
      const y = this.top + 3 + i * 18 - this.scroll;
      if (y + 16 < this.top || y > this.bottom) return;
      const r = { x: this.listX + 3, y, w: this.listW - 6, h: 16 };
      const on = this.isOn(it.id), tag = on ? '[x] ' : '[+] ';
      c.fillStyle = on ? 'rgba(200,60,60,0.35)' : (ui.hit(r) ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.05)');
      c.fillRect(r.x, r.y, r.w, r.h);
      Font.draw(c, tag + it.id, r.x + 4, r.y + 4, on ? '#FF8888' : '#E0E0E0', true);
      const nx = r.x + Math.min(this.listW - 92, Font.width(tag + it.id) + 12);
      Font.draw(c, String(it.cn), nx, r.y + 4, '#8A8A8A', true);
      this.hot.push({ ...r, act: () => this.toggle(it) });
    });
    c.restore();
    // 右侧：已忽略项目（官方 hide-*.json 内容可视化，点击移除）
    const a = this.ignoreArr();
    const rx = this.listX + this.listW + 12, rw = ui.w - rx - 10;
    if (rw > 70) {
      c.fillStyle = 'rgba(0,0,0,0.30)'; c.fillRect(rx, this.top, rw, this.bottom - this.top);
      c.fillStyle = 'rgba(255,255,255,0.10)'; c.fillRect(rx, this.top, rw, 1);
      Font.draw(c, '已忽略 ' + a.length + ' 项', rx + 6, this.top + 6, '#FFAAAA', true);
      Font.draw(c, '点击条目可移除', rx + 6, this.top + 18, '#8A8A8A', true);
      a.forEach((id, i) => {
        const y = this.top + 32 + i * 16;
        if (y + 14 > this.bottom) return;
        const r = { x: rx + 4, y, w: rw - 8, h: 14 };
        c.fillStyle = ui.hit(r) ? 'rgba(255,255,255,0.14)' : 'rgba(200,60,60,0.22)';
        c.fillRect(r.x, r.y, r.w, r.h);
        Font.draw(c, id, r.x + 4, r.y + 3, '#FFCCCC', true);
        this.hot.push({ ...r, act: () => { const kk = a.indexOf(id); if (kk >= 0) { a.splice(kk, 1); Jade.save(); } } });
      });
      if (!a.length) Font.draw(c, '（清单为空）', rx + 6, this.top + 32, '#707070', true);
    }
    const by = ui.h - 26;
    const done = { x: ui.w / 2 - 50, y: by, w: 100, h: 20, label: '完成' };
    ui.button(done); this.hot.push({ ...done, act: () => this.back() });
    const clr = { x: this.listX + 3, y: by, w: 96, h: 20, label: '清空清单' };
    ui.button(clr); this.hot.push({ ...clr, act: () => { Jade.cfg.ignore[this.kind] = []; Jade.save(); } });
    Font.draw(c, '已忽略 ' + this.ignoreArr().length + ' / ' + this.items.length, ui.w - 140, by + 6, '#A0A0A0', true);
    if (ms > 0) {
      const hh = this.bottom - this.top, th = Math.max(20, hh * hh / (hh + ms));
      c.fillStyle = 'rgba(255,255,255,0.20)'; c.fillRect(this.listX + this.listW + 1, this.top + (hh - th) * (this.scroll / ms), 3, th);
    }
  }
  back() { if (this.parent) this.game.ui.open(this.parent); else this.game.ui.close(); }
  mouseDown(ui, mx, my, button) {
    if (button !== 0) return;
    for (let i = this.hot.length - 1; i >= 0; i--) { const h = this.hot[i]; if (ui.hit(h, mx, my)) { h.act(); return; } }
  }
  wheel(ui, dy) { this.scroll = clampJ(this.scroll + (dy > 0 ? 36 : -36), 0, this.maxScroll()); }
  key(ui, ev) {
    if (ev.key === 'Escape') { this.back(); return true; }
    if (ev.key === 'Backspace') { this.filter = this.filter.slice(0, -1); this.scroll = 0; return true; }
    if (ev.key && ev.key.length === 1 && /[a-z0-9_:\-.]/.test(ev.key)) { this.filter += ev.key.toLowerCase(); this.scroll = 0; return true; }
    return false;
  }
}
window.JadeIgnoreScreen = JadeIgnoreScreen;

// 屏幕类统一在文件末尾挂到 window（class 有 TDZ，不能在声明前引用）
window.JadeHomeScreen = JadeHomeScreen;
window.JadeCfgScreen = JadeCfgScreen;
window.JadePluginsScreen = JadePluginsScreen;
window.JadeScreen = JadeScreen;

// —— 挂接：drawHUD 之后画信息板 ——
(() => {
  const _dh = UI.prototype.drawHUD;
  UI.prototype.drawHUD = function () {
    _dh.call(this);
    try {
      const g = this.game;
      if (window.Jade && g && g.state === 'play' && !this.hideHud) Jade.draw(this);
    } catch (err) { }
  };
})();
