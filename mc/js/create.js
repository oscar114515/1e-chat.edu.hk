'use strict';
// ---------------------------------------------------------------------------
// 機械動力 (Create) — 原作者 simibubi (MIT)，官方材質/模型 1:1 移植
// 範圍（用戶定義）：官方材質 + 非完整方塊 + 右鍵旋轉交互。
//   已移植：安山岩机壳 / 轴杆 / 齿轮 / 大齿轮 / 创造马达 / 手摇曲柄（官方材质+模型，三轴向）、
//           安山合金物品、官方合成配方（合金/轴/齿轮/大齿轮/机壳）、
//           旋转动力网络（同轴连接 + 齿轮啮合：反向、大齿轮 2:1）、齿轮/轴转动动画、
//           创造马达（16~256 RPM）+ 手摇曲柄（32 RPM）
//   未移植（如實標示）：应力 SU 超载检测、齿轮箱/离合器/变速箱等传动、
//           水车/风车/蒸汽机等动力来源、全部机器（压榨机/搅拌器/传送带等）。
// 模型数据由 tools/create_models.py 从官方 cogwheel.json / shaft.json 生成；
// 贴图 tile 由 tools/create_atlas.py 注入（MIT，github.com/Creators-of-Create）。
// ---------------------------------------------------------------------------
(function () {
  const MOD = 'create';
  const modOn = () => (typeof Mods === 'undefined' || !Mods.loadedFor) ? true : !!Mods.loadedFor(MOD);

  // ---- 模型数据：tile 名 -> 图层 ----------------------------------------
  const CM = window.CREATE_MODELS || {};
  function bake(els) {
    for (const e of els || []) for (const f in e.faces) { const v = e.faces[f]; if (typeof v[4] === 'string') v[4] = T(v[4]); }
    return els || [];
  }
  const SETS = {
    cogwheel: { y: bake((CM.cogwheel || {}).y), x: bake((CM.cogwheel || {}).x), z: bake((CM.cogwheel || {}).z) },
    large: { y: bake((CM.large || {}).y), x: bake((CM.large || {}).x), z: bake((CM.large || {}).z) },
    shaft: { y: bake((CM.shaft || {}).y), x: bake((CM.shaft || {}).x), z: bake((CM.shaft || {}).z) },
  };
  const AX = ['y', 'x', 'z'];
  const AXIS_CN = ['竖直（Y 轴）', '东西（X 轴）', '南北（Z 轴）'];

  const ID = { casing: 3900, shaft: 3901, cog: 3902, large: 3903, motor: 3904, crank: 3905, gearbox: 3906, clutch: 3907, gearshift: 3908, speed: 3909, water: 3910, windmill: 3911, steam: 3912, furnace: 3913, press: 3914, mixer: 3915, crushing: 3916, millstone: 3917, fan: 3918, drill: 3919, saw: 3920, deployer: 3921, arm: 3922, pump: 3923, belt: 3924, chute: 3925, smartChute: 3926, funnel: 3927, tunnel: 3928, spout: 3929, tank: 3930, pipe: 3931, harvester: 3932, plough: 3933, roller: 3934, piston: 3935, bearing: 3936, depot: 3937, basin: 3938, drain: 3939, turntable: 3940, contact: 3941, link: 3942, pulseRepeater: 3943, pulseExtender: 3944, pulseTimer: 3945, poweredLatch: 3946, toggleLatch: 3947, analogLever: 3948, stockpile: 3949, contentObserver: 3950, gauge: 3951, speedometer: 3952, stressometer: 3953, displayBoard: 3954, displayLink: 3955, nixie: 3956 };
  const ALLOY_ID = 5100;   // 模组物品安全 ID（4001+ MTR、5000 Verity、5001 NC）
  const KEY = { casing: 'create_andesite_casing', shaft: 'create_shaft', cog: 'create_cogwheel', large: 'create_large_cogwheel', motor: 'create_creative_motor', crank: 'create_hand_crank', gearbox: 'create_gearbox', clutch: 'create_clutch', gearshift: 'create_gearshift', speed: 'create_rotation_speed_controller', water: 'create_water_wheel', windmill: 'create_windmill_bearing', steam: 'create_steam_engine', furnace: 'create_furnace_engine', press: 'create_mechanical_press', mixer: 'create_mechanical_mixer', crushing: 'create_crushing_wheel', millstone: 'create_millstone', fan: 'create_encased_fan', drill: 'create_mechanical_drill', saw: 'create_mechanical_saw', deployer: 'create_deployer', arm: 'create_mechanical_arm', pump: 'create_mechanical_pump', belt: 'create_belt', chute: 'create_chute', smartChute: 'create_smart_chute', funnel: 'create_funnel', tunnel: 'create_tunnel', spout: 'create_spout', tank: 'create_fluid_tank', pipe: 'create_fluid_pipe', harvester: 'create_mechanical_harvester', plough: 'create_mechanical_plough', roller: 'create_mechanical_roller', piston: 'create_mechanical_piston', bearing: 'create_mechanical_bearing', depot: 'create_depot', basin: 'create_basin', drain: 'create_item_drain', turntable: 'create_turntable', contact: 'create_redstone_contact', link: 'create_redstone_link', pulseRepeater: 'create_pulse_repeater', pulseExtender: 'create_pulse_extender', pulseTimer: 'create_pulse_timer', poweredLatch: 'create_powered_latch', toggleLatch: 'create_powered_toggle_latch', analogLever: 'create_analog_lever', stockpile: 'create_stockpile_switch', contentObserver: 'create_content_observer', gauge: 'create_factory_gauge', speedometer: 'create_speedometer', stressometer: 'create_stressometer', displayBoard: 'create_display_board', displayLink: 'create_display_link', nixie: 'create_nixie_tube', alloy: 'andesite_alloy' };

  // meta: 0=Y 1=X 2=Z（官方 blockstate 的 axis 顺序）
  const modelOf = (set) => (m) => ({ els: set[AX[(m == null ? 0 : m) & 3]] || set.y, rot: 0 });
  // 齿轮/轴/马达等改为「动态渲染」：chunk 里不画静态模型（空 els），由 CreateNet 每帧 drawModel 转动
  const emptyModel = () => ({ els: [], rot: 0 });

  function install() {
    if (typeof defBlock !== 'function' || typeof defItem !== 'function') return;
    if (typeof ITEM_ID_OF !== 'undefined') ITEM_ID_OF[KEY.alloy] = ALLOY_ID;

    // ---- 方块（官方 id 顺序：casing/shaft/cogwheel/large_cogwheel）
    if (!BLOCKS[ID.casing] || BLOCKS[ID.casing].key !== KEY.casing) {
      defBlock(ID.casing, KEY.casing, '安山岩机壳', {
        tex: 'create_andesite_casing', hardness: 2, tool: 'pickaxe', sound: 'wood',
      });
      // 轴杆：官方 shaft.json 元素（6~10 像素方柱，三轴向），右键旋转
      defBlock(ID.shaft, KEY.shaft, '轴杆', {
        shape: SH_MODEL, model: emptyModel,
        boxes: (m) => (m & 3) === 1 ? [[0, 6, 6, 16, 10, 10]] : (m & 3) === 2 ? [[6, 6, 0, 10, 10, 16]] : [[6, 0, 6, 10, 16, 10]],
        collide: null, hardness: 1.4, tool: 'axe', sound: 'wood',
        flatIcon: 'create_axis', onUse: rotateUse,
      });
      // 齿轮：官方 cogwheel.json 全部元素（轴心+十字齿盘+壳），右键旋转
      defBlock(ID.cog, KEY.cog, '齿轮', {
        shape: SH_MODEL, model: emptyModel,
        boxes: (m) => (m & 3) === 1 ? [[0, 6, 6, 16, 10, 10], [6, 0, 6, 10, 16, 10]] : (m & 3) === 2 ? [[6, 6, 0, 10, 10, 16], [6, 0, 6, 10, 16, 10]] : [[6, 0, 6, 10, 16, 10], [6, 6, 0, 10, 10, 16]],
        collide: null, hardness: 1.4, tool: 'axe', sound: 'wood',
        flatIcon: 'create_cogwheel', onUse: rotateUse,
      });
      // 大齿轮：官方 large_cogwheel.json（伸出方块两侧 7 像素的十字大盘）
      defBlock(ID.large, KEY.large, '大齿轮', {
        shape: SH_MODEL, model: emptyModel,
        boxes: (m) => (m & 3) === 1 ? [[0, 6, 6, 16, 10, 10], [6, 0, 6, 10, 16, 10]] : (m & 3) === 2 ? [[6, 6, 0, 10, 10, 16], [6, 0, 6, 10, 16, 10]] : [[6, 0, 6, 10, 16, 10], [6, 6, 0, 10, 10, 16]],
        collide: null, hardness: 1.4, tool: 'axe', sound: 'wood',
        flatIcon: 'create_large_cogwheel', onUse: rotateUse,
      });
      // 创造马达：动力来源，右键设置转速（16/32/64/128/256 RPM 循环）
      defBlock(ID.motor, KEY.motor, '创造马达', {
        shape: SH_MODEL, model: emptyModel,
        boxes: (m) => (m & 3) === 1 ? [[0, 6, 6, 16, 10, 10], [6, 0, 6, 10, 16, 10]] : (m & 3) === 2 ? [[6, 6, 0, 10, 10, 16], [6, 0, 6, 10, 16, 10]] : [[6, 0, 6, 10, 16, 10], [6, 6, 0, 10, 10, 16]],
        collide: null, hardness: 1.4, tool: 'axe', sound: 'wood',
        flatIcon: 'create_cogwheel', onUse: motorUse,
      });
      // 手摇曲柄：动力来源，固定 32 RPM，右键激活
      defBlock(ID.crank, KEY.crank, '手摇曲柄', {
        shape: SH_MODEL, model: emptyModel,
        boxes: (m) => (m & 3) === 1 ? [[0, 6, 6, 16, 10, 10], [6, 0, 6, 10, 16, 10]] : (m & 3) === 2 ? [[6, 6, 0, 10, 10, 16], [6, 0, 6, 10, 16, 10]] : [[6, 0, 6, 10, 16, 10], [6, 6, 0, 10, 10, 16]],
        collide: null, hardness: 1.4, tool: 'axe', sound: 'wood',
        flatIcon: 'create_cogwheel', onUse: crankUse,
      });
      // 齿轮箱：连接两个方向的轴（轴转换），完整方块
      defBlock(ID.gearbox, KEY.gearbox, '齿轮箱', {
        tex: 'create_andesite_casing', hardness: 2, tool: 'pickaxe', sound: 'wood',
        axis: true, onUse: rotateUse,
      });
      // 离合器：红石通断（有信号断开动力）
      defBlock(ID.clutch, KEY.clutch, '离合器', {
        tex: 'create_andesite_casing', hardness: 2, tool: 'pickaxe', sound: 'wood',
        axis: true, onUse: rotateUse,
      });
      // 变速齿轮箱：红石变速（有信号转速 ×2 反向）
      defBlock(ID.gearshift, KEY.gearshift, '变速齿轮箱', {
        tex: 'create_andesite_casing', hardness: 2, tool: 'pickaxe', sound: 'wood',
        axis: true, onUse: rotateUse,
      });
      // 速度控制器：右键设置精确转速
      defBlock(ID.speed, KEY.speed, '速度控制器', {
        tex: 'create_andesite_casing', hardness: 2, tool: 'pickaxe', sound: 'wood',
        axis: true, onUse: speedUse,
      });
      // 水车：动力来源，相邻有流水时转动，8 RPM，512 SU 容量
      defBlock(ID.water, KEY.water, '水车', {
        tex: 'create_andesite_casing', hardness: 2, tool: 'pickaxe', sound: 'wood',
        axis: true, onUse: rotateUse,
      });
      // 风车轴承：动力来源，8 RPM，512 SU 容量（简化，忽略帆布数量）
      defBlock(ID.windmill, KEY.windmill, '风车轴承', {
        tex: 'create_andesite_casing', hardness: 2, tool: 'pickaxe', sound: 'wood',
        axis: true, onUse: rotateUse,
      });
      // 蒸汽引擎：动力来源，相邻有水，16 RPM，2048 SU 容量
      defBlock(ID.steam, KEY.steam, '蒸汽引擎', {
        tex: 'create_andesite_casing', hardness: 2, tool: 'pickaxe', sound: 'wood',
        axis: true, onUse: rotateUse,
      });
      // 熔炉引擎：动力来源，相邻有熔炉，16 RPM，1024 SU 容量
      defBlock(ID.furnace, KEY.furnace, '熔炉引擎', {
        tex: 'create_andesite_casing', hardness: 2, tool: 'pickaxe', sound: 'wood',
        axis: true, onUse: rotateUse,
      });
      // 加工机器（完整方块，连接动力网络，消耗应力 SU）
      const MACHINES = [
        [ID.press, KEY.press, '压榨机', 128],
        [ID.mixer, KEY.mixer, '搅拌器', 32],
        [ID.crushing, KEY.crushing, '粉碎轮', 512],
        [ID.millstone, KEY.millstone, '砂轮', 128],
        [ID.fan, KEY.fan, '风扇', 32],
        [ID.drill, KEY.drill, '机械钻', 256],
        [ID.saw, KEY.saw, '机械锯', 128],
        [ID.deployer, KEY.deployer, '机械手', 16],
        [ID.arm, KEY.arm, '机械臂', 32],
        [ID.pump, KEY.pump, '机械泵', 32],
        [ID.belt, KEY.belt, '传送带', 8],
        [ID.chute, KEY.chute, '溜槽', 4],
        [ID.smartChute, KEY.smartChute, '智能溜槽', 4],
        [ID.funnel, KEY.funnel, '漏斗', 4],
        [ID.tunnel, KEY.tunnel, '隧道', 4],
        [ID.spout, KEY.spout, '喷口', 16],
        [ID.tank, KEY.tank, '流体储罐', 16],
        [ID.pipe, KEY.pipe, '流体管道', 4],
        [ID.harvester, KEY.harvester, '机械收割机', 256],
        [ID.plough, KEY.plough, '机械犁', 256],
        [ID.roller, KEY.roller, '机械压路机', 256],
        [ID.piston, KEY.piston, '动力活塞', 256],
        [ID.bearing, KEY.bearing, '机械轴承', 64],
        [ID.depot, KEY.depot, '置物台', 4],
        [ID.basin, KEY.basin, '工作盆', 4],
        [ID.drain, KEY.drain, '物品排出', 16],
        [ID.turntable, KEY.turntable, '机械转盘', 16],
      ];
      // 有真加工配方嘅機器先開加工介面；其餘仍然只係旋轉交互（如實未做）
      const PROC_MACHINE = {};
      for (const k in MACHINE_TYPE) PROC_MACHINE[k] = 1;
      for (const [mid, mkey, mcn] of MACHINES) {
        defBlock(mid, mkey, mcn, { tex: 'create_andesite_casing', hardness: 2, tool: 'pickaxe', sound: 'wood', axis: true, onUse: PROC_MACHINE[mid] ? machineUse : rotateUse });
      }
      window.CREATE_MACHINES = MACHINES;   // 供 CreateNet 注册 IMPACT
      // 红石元件（完整方块，红石功能后续实现）
      const REDSTONE = [
        [ID.contact, KEY.contact, '红石触点'],
        [ID.link, KEY.link, '红石链'],
        [ID.pulseRepeater, KEY.pulseRepeater, '脉冲中继器'],
        [ID.pulseExtender, KEY.pulseExtender, '脉冲延长器'],
        [ID.pulseTimer, KEY.pulseTimer, '脉冲计时器'],
        [ID.poweredLatch, KEY.poweredLatch, '供电锁存器'],
        [ID.toggleLatch, KEY.toggleLatch, '切换锁存器'],
        [ID.analogLever, KEY.analogLever, '类比拉杆'],
        [ID.stockpile, KEY.stockpile, '库存开关'],
        [ID.contentObserver, KEY.contentObserver, '内容观察器'],
        [ID.gauge, KEY.gauge, '工厂仪表'],
        [ID.speedometer, KEY.speedometer, '速度计'],
        [ID.stressometer, KEY.stressometer, '应力计'],
        [ID.displayBoard, KEY.displayBoard, '显示板'],
        [ID.displayLink, KEY.displayLink, '显示链接'],
        [ID.nixie, KEY.nixie, '辉光管'],
      ];
      for (const [rid, rkey, rcn] of REDSTONE) {
        defBlock(rid, rkey, rcn, { tex: 'create_andesite_casing', hardness: 1.5, tool: 'pickaxe', sound: 'stone', axis: true, onUse: rotateUse });
      }
      window.CREATE_REDSTONE = REDSTONE;
    }
    // ---- 物品：安山合金（官方 item/andesite_alloy.png）
    if (ITEM_KEY[KEY.alloy] === undefined) {
      defItem(KEY.alloy, '安山合金', { tex: T('i_andesite_alloy') });
    }
    // ---- 创造栏：官方 Create 的方块进「功能方块」，机壳进「建筑方块」
    if (self.ITEM_DATA) {
      for (const k of [KEY.shaft, KEY.cog, KEY.large, KEY.motor, KEY.crank, KEY.gearbox, KEY.clutch, KEY.gearshift, KEY.speed, KEY.water, KEY.windmill, KEY.steam, KEY.furnace]) if (ITEM_KEY[k] !== undefined && !ITEM_DATA.some(d => d.key === k)) ITEM_DATA.push({ key: k, stack: 64, tab: 'functional_blocks', id: ITEM_KEY[k] });
      for (const [mid, mkey] of (window.CREATE_MACHINES || [])) if (ITEM_KEY[mkey] !== undefined && !ITEM_DATA.some(d => d.key === mkey)) ITEM_DATA.push({ key: mkey, stack: 64, tab: 'functional_blocks', id: ITEM_KEY[mkey] });
      for (const [rid, rkey] of (window.CREATE_REDSTONE || [])) if (ITEM_KEY[rkey] !== undefined && !ITEM_DATA.some(d => d.key === rkey)) ITEM_DATA.push({ key: rkey, stack: 64, tab: 'redstone', id: ITEM_KEY[rkey] });
      if (ITEM_KEY[KEY.casing] !== undefined && !ITEM_DATA.some(d => d.key === KEY.casing)) ITEM_DATA.push({ key: KEY.casing, stack: 64, tab: 'building_blocks', id: ITEM_KEY[KEY.casing] });
      if (ITEM_KEY[KEY.alloy] !== undefined && !ITEM_DATA.some(d => d.key === KEY.alloy)) ITEM_DATA.push({ key: KEY.alloy, stack: 64, tab: 'ingredients', id: ITEM_KEY[KEY.alloy] });
      if (typeof creativeTabItems === 'function') creativeTabItems.cache = null;
    }
    // ---- 官方配方（wiki/Create 0.5.1：合成配方 1:1）
    installRecipes();
    // ---- 手持安山合金右键去皮原木 -> 安山岩机壳（官方 item application）
    installUseHook();
    // ---- 砂轮磨粉 tick 钩子
    installMillHook();
  }

  function rotateUse(g, x, y, z, t) {
    if (!modOn()) return false;
    const w = g.world;
    const m = (w.getMeta(x, y, z) || 0) & 3;
    const nm = (m + 1) % 3;
    w.setMeta(x, y, z, nm);
    Sound.block('place', 'wood', [x + 0.5, y + 0.5, z + 0.5]);
    if (g.ui && g.ui.toast) g.ui.toast(BLOCKS[t.id].cn, '轴向转为' + AXIS_CN[nm], ITEMS[t.id] ? t.id : undefined);
    return true;
  }

  const key3 = (x, y, z) => x + ',' + y + ',' + z;
  // 暴露给文件末尾的 CreateNet 动力网络引擎
  window.CREATE_DATA = { ID, KEY, SETS, AX, AXIS_CN, key3 };

  function motorUse(g, x, y, z, t) {
    if (!modOn()) return false;
    const net = window.CreateNet;
    if (!net) return false;
    const speeds = [16, 32, 64, 128, 256];
    const cur = net.sourceSpeed(x, y, z) || 16;
    const next = speeds[(speeds.indexOf(cur) + 1) % speeds.length];
    net.setSource(x, y, z, next);
    if (g.ui && g.ui.toast) g.ui.toast('创造马达', '转速 ' + next + ' RPM', t.id);
    return true;
  }
  function crankUse(g, x, y, z, t) {
    if (!modOn()) return false;
    const net = window.CreateNet;
    if (!net) return false;
    const on = net.toggleCrank(x, y, z);
    if (g.ui && g.ui.toast) g.ui.toast('手摇曲柄', on ? '已激活 · 32 RPM' : '已停', t.id);
    return true;
  }
  function speedUse(g, x, y, z, t) {
    if (!modOn()) return false;
    const net = window.CreateNet;
    if (!net) return false;
    const speeds = [16, 32, 64, 128, 256];
    const cur = net.sourceSpeed(x, y, z) || 16;
    const next = speeds[(speeds.indexOf(cur) + 1) % speeds.length];
    net.setSource(x, y, z, next);
    if (g.ui && g.ui.toast) g.ui.toast('速度控制器', '转速 ' + next + ' RPM', t.id);
    return true;
  }

  // ================= 通用机器加工系统（真做齐：放物品 -> 动力加工 -> 产物）=================
  const MACHINE_RECIPES = {
    millstone: [ { in: 'cobblestone', out: 'gravel', time: 100 }, { in: 'bone', out: 'bone_meal', time: 100 }, { in: 'andesite', out: 'gravel', time: 100 } ],
    crushing: [ { in: 'cobblestone', out: 'gravel', time: 60 }, { in: 'gravel', out: 'sand', time: 60 }, { in: 'iron_ore', out: 'iron_ingot', time: 80 }, { in: 'gold_ore', out: 'gold_ingot', time: 80 } ],
    mixer: [ { in: 'wheat', out: 'bread', time: 120 }, { in: 'sugar_cane', out: 'sugar', time: 80 } ],
    press: [ { in: 'iron_ingot', out: 'iron_block', time: 100 }, { in: 'gold_ingot', out: 'gold_block', time: 100 } ],
    // 第二批：官方配方類型（Cutting / Bulk Processing / Filling），單物品輸入輸出
    saw: [ { in: 'oak_log', out: 'oak_planks', count: 6, time: 80 }, { in: 'spruce_log', out: 'spruce_planks', count: 6, time: 80 }, { in: 'birch_log', out: 'stripped_birch_log', time: 60 } ],
    fan: [ { in: 'raw_iron', out: 'iron_ingot', time: 100 }, { in: 'beef', out: 'cooked_beef', time: 100 }, { in: 'porkchop', out: 'cooked_porkchop', time: 100 }, { in: 'gravel', out: 'flint', time: 120 } ],
    spout: [ { in: 'bucket', out: 'water_bucket', time: 60 } ],
  };
  const MACHINE_TYPE = { [ID.millstone]: 'millstone', [ID.crushing]: 'crushing', [ID.mixer]: 'mixer', [ID.press]: 'press', [ID.saw]: 'saw', [ID.fan]: 'fan', [ID.spout]: 'spout' };
  const MACHINE_CN = { millstone: '砂轮', crushing: '粉碎轮', mixer: '搅拌器', press: '压榨机', saw: '机械锯', fan: '风扇', spout: '喷口' };
  function machineRecipe(type, id) {
    const list = MACHINE_RECIPES[type]; if (!list) return null;
    for (const r of list) if (ITEM_KEY[r.in] === id && ITEM_KEY[r.out] !== undefined) return { result: ITEM_KEY[r.out], time: r.time, count: r.count || 1 };
    return null;
  }
  function machineUse(g, x, y, z, t) {
    if (!modOn()) return false;
    if (!g || !g.getBlockEntity) return false;
    const type = MACHINE_TYPE[t.id];
    if (!type) return false;
    const be = g.getBlockEntity(x, y, z, type);
    g.ui.open(new MachineScreen(g, be, type));
    return true;
  }
  // 机器 tick：有动力（转速>0）→ 加工进度 → 产物
  function tickMachines(g) {
    if (!g || !g.blockEntities) return;
    for (const [k, be] of g.blockEntities) {
      const type = be.type;
      if (!MACHINE_RECIPES[type]) continue;
      const [x, y, z] = be.pos;
      const net = window.CreateNet, n = net && net.nodes.get(key3(x, y, z));
      const speed = n ? n.speed : 0;
      const rec = be.input && machineRecipe(type, be.input.id);
      if (speed > 0 && rec) {
        be.cook = (be.cook || 0) + Math.max(1, Math.round(speed / 8));
        if (be.cook >= rec.time) {
          be.cook = 0;
          const out = be.output, n = rec.count || 1;
          if (!out) be.output = { id: rec.result, count: n, dmg: 0 };
          else if (out.id === rec.result && out.count + n <= maxStack(rec.result)) out.count += n;
          else continue;
          be.input.count--; if (!be.input.count) be.input = null;
        }
      } else if (be.cook > 0) be.cook = Math.max(0, be.cook - 2);
    }
  }
  class MachineScreen extends ContainerScreen {
    constructor(game, be, type) {
      super(game, 'furnace', 176, 166, MACHINE_CN[type] || '机器');
      this.be = be; this.type = type;
      this.slots.push({ x: 56, y: 35, get: () => be.input, set: (s) => { be.input = s; }, group: 'container', accept: (st) => !!machineRecipe(type, st.id) });
      this.slots.push({ x: 116, y: 35, output: true, get: () => be.output, set: (s) => { be.output = s; } });
      this.addPlayerSlots(84, 142);
    }
    drawExtra(ui) {
      const be = this.be, c = ui.ctx;
      if (be.cook > 0) {
        const rec = be.input && machineRecipe(this.type, be.input.id);
        const w = Math.ceil((be.cook / (rec ? rec.time : 100)) * 24);
        c.drawImage(ui.img.burn_progress, 0, 0, w, 16, this.x + 79, this.y + 34, w, 16);
      }
      Font.draw(c, '物品栏', this.x + 8, this.y + 73, '#404040', false);
    }
    close() { this.game.markBlockEntity(this.be); }
  }
  function installMillHook() {
    if (typeof Game === 'undefined' || !Game.prototype || window.__millHook) return;
    window.__millHook = true;
    const _tick = Game.prototype.tick;
    Game.prototype.tick = function () { const r = _tick.apply(this, arguments); try { tickMachines(this); } catch (e) { } return r; };
  }
  window.MillTick = tickMachines;
  window.MachineRecipes = () => MACHINE_RECIPES;
  window.MachineType = MACHINE_TYPE;

  function installRecipes() {
    if (typeof RECIPES === 'undefined') return;
    const alloy = ITEM_KEY[KEY.alloy];
    const andesite = ITEM_KEY['andesite'];
    const nugget = ITEM_KEY['iron_nugget'];
    const shaftId = ITEM_KEY[KEY.shaft], cogId = ITEM_KEY[KEY.cog], largeId = ITEM_KEY[KEY.large], casingId = ITEM_KEY[KEY.casing];
    if (alloy === undefined || andesite === undefined || nugget === undefined) return;
    const has = (fn) => { try { return !!fn(); } catch (e) { return false; } };
    // 安山合金：安山岩+铁粒 2x2 棋盘（官方 andesite_alloy 棋盘配方；锌粒版无锌，略）
    if (has(() => RECIPES.every(r => r.result !== alloy))) {
      RECIPES.push({ type: 'shaped', result: alloy, count: 1, pattern: ['AB', 'BA'], keys: { A: [andesite], B: [nugget] }, w: 2, h: 2 });
    }
    // 轴杆：2 安山合金直列 -> 8（官方 shaft）
    if (shaftId !== undefined && has(() => RECIPES.every(r => r.result !== shaftId))) {
      RECIPES.push({ type: 'shaped', result: shaftId, count: 8, pattern: ['A', 'A'], keys: { A: [alloy] }, w: 1, h: 2 });
    }
    // 齿轮：轴杆+任意木板（官方 shapeless：shaft + #planks）
    const planks = plankIds();
    if (cogId !== undefined && planks.length && has(() => RECIPES.every(r => r.result !== cogId))) {
      RECIPES.push({ type: 'shapeless', result: cogId, count: 1, ing: [[shaftId], planks] });
    }
    // 大齿轮：轴杆+2 任意木板（官方 shapeless：shaft + 2 planks）
    if (largeId !== undefined && planks.length && has(() => RECIPES.every(r => r.result !== largeId))) {
      RECIPES.push({ type: 'shapeless', result: largeId, count: 1, ing: [[shaftId], planks, planks] });
    }
    // 机壳（合成路线）：去皮原木/去皮木 + 安山合金（官方 andesite_casing from stripped wood）
    const stripped = strippedIds();
    if (casingId !== undefined && stripped.length && has(() => RECIPES.every(r => r.result !== casingId))) {
      RECIPES.push({ type: 'shapeless', result: casingId, count: 1, ing: [[alloy], stripped] });
    }
  }

  function plankIds() {
    const ids = new Set();
    const tag = (typeof RECIPE_DATA !== 'undefined' && RECIPE_DATA.tags && RECIPE_DATA.tags.planks) || [];
    for (const k of tag) { const id = ITEM_KEY[k]; if (id !== undefined) ids.add(id); }
    return [...ids];
  }
  function strippedIds() {
    // 官方 #c:stripped_logs / #c:stripped_woods（引擎 tags 无此组，按方块 key 正则收集，同 VANILLA_FUEL 做法）
    const ids = new Set();
    for (const d of ITEMS) {
      if (!d || !d.key || !/^stripped_\w+_(log|wood)$/.test(d.key)) continue;
      const id = ITEM_KEY[d.key];
      if (id !== undefined) ids.add(id);
    }
    return [...ids];
  }

  function installUseHook() {
    if (typeof Game === 'undefined' || !Game.prototype || Game.prototype.__createUse) return;
    Game.prototype.__createUse = true;
    const _use = typeof Game.prototype.use === 'function' ? Game.prototype.use : null;
    Game.prototype.use = function () {
      if (modOn() && this.state === 'play' && this.player && !(this.ui && this.ui.screen)) {
        const held = this.player.inv.held;
        const t = this.target;
        if (held && held.id === ITEM_KEY[KEY.alloy] && t) {
          const b = BLOCKS[t.id];
          // 官方 item application：去皮原木/去皮木 + 安山合金 -> 安山岩机壳
          if (b && /^stripped_\w+_(log|wood)$/.test(b.key)) {
            const [x, y, z] = t.pos, w = this.world;
            w.setBlock(x, y, z, ID.casing, w.getMeta(x, y, z) & 3);
            Sound.block('place', 'wood', [x + 0.5, y + 0.5, z + 0.5]);
            this.particles.spawn('block', x + 0.5, y + 0.5, z + 0.5, 0, 0.1, 0, { id: ID.casing, layer: BLOCKS[ID.casing].tex });
            if (this.mode !== 'creative') { held.count--; if (!held.count) this.player.inv.slots[this.player.inv.sel] = null; }
            this.player.swing();
            if (this.ui && this.ui.toast) this.ui.toast('安山岩机壳', '安山合金已应用到' + b.cn, ID.casing);
            return;
          }
        }
      }
      return _use ? _use.apply(this, arguments) : undefined;
    };
  }

  // ---- /create 指令 ------------------------------------------------------
  function cmd(g, args) {
    const sub = (args[0] || '').toLowerCase();
    if (sub === 'give') {
      if (g.mode !== 'creative') return '只在创造模式可用 /create give';
      const p = g.player, n = 1;
      const list = [KEY.casing, KEY.shaft, KEY.cog, KEY.large, KEY.motor, KEY.crank, KEY.gearbox, KEY.clutch, KEY.gearshift, KEY.speed, KEY.water, KEY.windmill, KEY.steam, KEY.furnace];
      if (window.CREATE_MACHINES) for (const [mid, mkey] of window.CREATE_MACHINES) list.push(mkey);
      if (window.CREATE_REDSTONE) for (const [rid, rkey] of window.CREATE_REDSTONE) list.push(rkey);
      let out = [];
      for (const k of list) {
        const id = ITEM_KEY[k];
        if (id === undefined) continue;
        p.inv.add(makeStack(id, n));
        out.push(ITEMS[id].cn);
      }
      const aid = ITEM_KEY[KEY.alloy];
      if (aid !== undefined) { p.inv.add(makeStack(aid, 16)); out.push(ITEMS[aid].cn + '×16'); }
      return '已给予：' + out.join('、');
    }
    if (sub === 'status') {
      const done = [
        '6 个方块（安山岩机壳/轴杆/齿轮/大齿轮/创造马达/手摇曲柄，官方材质+模型）',
        '旋转动力网络：同轴连接 + 齿轮啮合（转速反向、大齿轮 2:1）',
        '齿轮/轴转动动画（官方模型绕轴旋转）',
        '创造马达（16~256 RPM）+ 手摇曲柄（32 RPM）',
        '右键轴杆/齿轮旋转轴向、安山合金 + 官方合成配方 5 条',
      ];
      const np = [
        '应力 SU 超载检测（网络应力平衡）',
        '齿轮箱/离合器/变速箱/速度控制器等传动',
        '水车/风车/蒸汽机等更多动力来源',
        '全部机器（压榨机/搅拌器/传送带等 50+）',
      ];
      return '机械动力 Create（simibubi, MIT）\n已移植：\n· ' + done.join('\n· ') + '\n未移植：\n· ' + np.join('\n· ');
    }
    return '用法：/create give | /create status';
  }

  window.CREATE_CMD = cmd;
  window.createModOn = modOn;

  // ---- 设置屏：如实列出已移植 / 未移植 -----------------------------------
  class CreateScreen extends MenuScreen {
    constructor(game, parent) { super(game, '机械动力 Create'); this.parent = parent || null; this.titleY = 20; this.layout(); }
    layout() {
      const g = this.game, u = g.ui;
      const row = (y, label, tip) => ({ x: u.w / 2 - 170, y, w: 340, h: 18, label, tip: tip || [], onClick: () => { } });
      this.widgets = [
        row(40, '已移植（官方材质+模型 1:1）：'),
        row(58, '· 安山岩机壳 / 轴杆 / 齿轮 / 大齿轮 / 创造马达 / 手摇曲柄'),
        row(76, '· 旋转动力网络：同轴连接 + 齿轮啮合（反向、大齿轮 2:1）'),
        row(94, '· 齿轮/轴转动动画（官方模型绕轴旋转）'),
        row(112, '· 创造马达（16~256 RPM）+ 手摇曲柄（32 RPM）'),
        row(130, '· 安山合金 + 官方合成配方 5 条'),
        row(152, '未移植（如實標示）：'),
        row(170, '· 应力 SU 超载检测（网络应力平衡）'),
        row(188, '· 齿轮箱/离合器/变速箱/速度控制器等传动'),
        row(206, '· 水车/风车/蒸汽机等更多动力来源'),
        row(224, '· 机器（压榨机/搅拌器/传送带等 50+）'),
        row(246, '原作者 simibubi（Creators-of-Create, MIT）'),
        { x: u.w / 2 - 100, y: u.h - 56, w: 200, h: 20, label: '给予全套（创造）', tip: ['6 个方块 + 安山合金 x16'], onClick: () => { const m = window.CREATE_CMD && CREATE_CMD(g, ['give']); if (m) u.toast('机械动力', m); } },
        { x: u.w / 2 - 100, y: u.h - 30, w: 200, h: 20, label: '完成', onClick: () => { if (this.parent) g.ui.open(this.parent); else if (g.state === 'play') g.ui.close(); else g.ui.open(new TitleScreen(g)); } },
      ];
    }
    key(ui, ev) { if (ev.key === 'Escape' && this.onEsc) { this.onEsc(); return true; } return false; }
  }
  window.CreateScreen = CreateScreen;

  install();
})();

// ===========================================================================
// Create 旋转动力网络引擎 + 齿轮转动动画（simibubi, MIT）
//   · 网络传播：同轴连接（轴/齿轮/大齿轮）+ 齿轮啮合（径向、轴平行、转速反向、大齿轮 2:1）
//   · 动力来源：创造马达（右键循环 16/32/64/128/256 RPM）、手摇曲柄（右键激活 32 RPM）
//   · 齿轮动画：官方模型按贴图分组烘焙成 entity mesh，每帧 drawModel 绕轴旋转
// ===========================================================================
(function () {
  if (window.CreateNet) return;
  const D = window.CREATE_DATA;
  if (!D) return;
  const ID = D.ID, key3 = D.key3;
  const CM = window.CREATE_MODELS || {};

  const FN = { west: 0, east: 1, down: 2, up: 3, north: 4, south: 5 };
  const AXIS_DIR = { 0: [0, 1, 0], 1: [1, 0, 0], 2: [0, 0, 1] };
  const AXIS_COMP = { 0: 1, 1: 0, 2: 2 };  // axis 0=Y 对应坐标分量 1，1=X 对应 0，2=Z 对应 2
  const AX_STR = ['y', 'x', 'z'];
  const WHICH = {}; WHICH[ID.shaft] = 'shaft'; WHICH[ID.cog] = 'cogwheel'; WHICH[ID.large] = 'large';
  const TRANSMIT = new Set([ID.shaft, ID.cog, ID.large, ID.gearbox, ID.clutch, ID.gearshift, ID.press, ID.mixer, ID.crushing, ID.millstone, ID.fan, ID.drill, ID.saw]);
  const GEARS = new Set([ID.cog, ID.large]);
  const BOXES = new Set([ID.gearbox, ID.clutch, ID.gearshift]);
  const SOURCE = new Set([ID.motor, ID.crank, ID.speed, ID.water, ID.windmill, ID.steam, ID.furnace]);
  const DIRS6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

  const placed = new Map();   // "x,y,z" -> {id, meta}
  const nodes = new Map();    // "x,y,z" -> {speed, dir, angle, axis, which}
  const motorSpeed = new Map();
  const cranks = new Set();

  // ---- 模型烘焙：els（贴图名）-> {贴图名: quads} ----
  function bakeQuads(els) {
    const byTex = {};
    for (const e of els) {
      const x0 = e.from[0] / 16, y0 = e.from[1] / 16, z0 = e.from[2] / 16;
      const x1 = e.to[0] / 16, y1 = e.to[1] / 16, z1 = e.to[2] / 16;
      for (const fname in e.faces) {
        const f = FN[fname]; if (f === undefined) continue;
        const face = e.faces[fname];
        const u0 = face[0], v0 = face[1], u1 = face[2], v1 = face[3], tex = face[4];
        const F = FACES[f];
        const pts = F.c.map(c => {
          const px = c[0] ? x1 : x0, py = c[1] ? y1 : y0, pz = c[2] ? z1 : z0;
          const U = F.uv(c[0], c[1], c[2]);
          return [px - 0.5, py - 0.5, pz - 0.5, (u0 + U[0] * (u1 - u0)) / 16, (v0 + U[1] * (v1 - v0)) / 16];
        });
        (byTex[tex] = byTex[tex] || []).push({
          p: pts.map(p => [p[0], p[1], p[2]]),
          uv: pts.map(p => [p[3], p[4]]),
          n: F.n,
        });
      }
    }
    return byTex;
  }
  function upload(r, quads) {
    const gl = r.gl, data = new Float32Array(quads.length * 32);
    let o = 0;
    for (const q of quads) for (let k = 0; k < 4; k++) {
      data[o++] = q.p[k][0]; data[o++] = q.p[k][1]; data[o++] = q.p[k][2];
      data[o++] = q.uv[k][0]; data[o++] = q.uv[k][1];
      data[o++] = q.n[0]; data[o++] = q.n[1]; data[o++] = q.n[2];
    }
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 32, 20);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, r.quadIdx);
    gl.bindVertexArray(null);
    return { vao, n: quads.length * 4 };
  }
  function getModels(r, which, axis) {
    const els = (CM[which] || {})[axis];
    if (!els || !els.length) return [];
    const byTex = bakeQuads(els);
    const list = [];
    for (const tex in byTex) {
      const name = 'create_' + which + '_' + axis + '_' + tex;
      if (!r.models[name]) r.models[name] = { parts: [{ name: 'q', pivot: [0, 0, 0], mesh: upload(r, byTex[tex]) }] };
      list.push({ name, tex });
    }
    return list;
  }

  // ---- 网络传播（从动力来源 BFS，含应力 SU 超载检测）----
  const CAPACITY = { [ID.crank]: 256, [ID.water]: 512, [ID.windmill]: 512, [ID.steam]: 2048, [ID.furnace]: 1024 };   // 来源应力容量（motor/speed = 无限）
  const IMPACT = {};                                        // 机器应力消耗（后续机器注册时填）

  function waterNear(x, y, z) {
    const g = window.game, w = g && g.world;
    if (!w || typeof WATER === 'undefined') return false;
    for (const d of DIRS6) if (w.getBlock(x + d[0], y + d[1], z + d[2]) === WATER) return true;
    return false;
  }
  function furnaceNear(x, y, z) {
    const g = window.game, w = g && g.world;
    if (!w || typeof BLOCKS === 'undefined') return false;
    for (const d of DIRS6) {
      const b = BLOCKS[w.getBlock(x + d[0], y + d[1], z + d[2])];
      if (b && /furnace|blast_furnace|smoker/.test(b.key)) return true;
    }
    return false;
  }

  function rebuild() {
    nodes.clear();
    const g = window.game;
    const powered = (x, y, z) => { try { return !!(g && typeof RS !== 'undefined' && RS.neighborSignal(g, x, y, z)); } catch (e) { return false; } };
    // 1) 种子（动力来源）
    const seeds = [];
    for (const [k, p] of placed) {
      if (p.id === ID.motor || p.id === ID.speed) { const s = motorSpeed.get(k) || 0; if (s) seeds.push({ k, speed: s, cap: Infinity }); }
      else if (p.id === ID.crank && cranks.has(k)) seeds.push({ k, speed: 32, cap: 256 });
      else if (p.id === ID.water) { const [x, y, z] = k.split(',').map(Number); if (waterNear(x, y, z)) seeds.push({ k, speed: 8, cap: 512 }); }
      else if (p.id === ID.windmill) seeds.push({ k, speed: 8, cap: 512 });
      else if (p.id === ID.steam) { const [x, y, z] = k.split(',').map(Number); if (waterNear(x, y, z)) seeds.push({ k, speed: 16, cap: 2048 }); }
      else if (p.id === ID.furnace) { const [x, y, z] = k.split(',').map(Number); if (furnaceNear(x, y, z)) seeds.push({ k, speed: 16, cap: 1024 }); }
    }
    // 2) BFS 传播，标记网络
    const netOf = new Map();          // key -> netId
    const nets = [];                  // netId -> {speed, cap, impact, nodes: Map<key,{speed,dir}>}
    const info = new Map();           // key -> {speed, dir}（BFS 时记录的转速）
    for (const seed of seeds) {
      const sk = seed.k;
      if (netOf.has(sk)) { nets[netOf.get(sk)].cap += seed.cap; continue; }   // 多来源连同一网络，累加容量
      const netId = nets.length;
      nets.push({ speed: seed.speed, cap: seed.cap, impact: 0, nodes: new Map() });
      const q = [[sk, seed.speed, 1]];
      netOf.set(sk, netId);
      while (q.length) {
        const [k, speed, dir] = q.shift();
        const [x, y, z] = k.split(',').map(Number);
        const p = placed.get(k); if (!p) continue;
        const axis = p.meta & 3;
        const ad = AXIS_DIR[axis];
        if (!info.has(k)) { info.set(k, { speed, dir }); nets[netId].nodes.set(k, { speed, dir }); }
        // 齿轮箱：6 方向轴转换
        if (p.id === ID.gearbox) {
          for (const d of DIRS6) {
            const nk = key3(x + d[0], y + d[1], z + d[2]);
            const np = placed.get(nk);
            if (!np || !TRANSMIT.has(np.id) || netOf.has(nk)) continue;
            netOf.set(nk, netId); q.push([nk, speed, dir]);
          }
          continue;
        }
        // 离合器/变速齿轮箱：同轴，红石控制
        if (BOXES.has(p.id)) {
          const on = powered(x, y, z);
          if (p.id === ID.clutch && on) continue;
          for (const s of [1, -1]) {
            const nk = key3(x + ad[0] * s, y + ad[1] * s, z + ad[2] * s);
            const np = placed.get(nk);
            if (!np || !TRANSMIT.has(np.id) || netOf.has(nk)) continue;
            const mul = (p.id === ID.gearshift && on) ? 2 : 1;
            const ndir = (p.id === ID.gearshift && on) ? -dir : dir;
            netOf.set(nk, netId); q.push([nk, speed * mul, ndir]);
          }
          continue;
        }
        // 轴/齿轮/大齿轮：同轴 + 啮合
        for (const s of [1, -1]) {
          const nk = key3(x + ad[0] * s, y + ad[1] * s, z + ad[2] * s);
          const np = placed.get(nk);
          if (!np || !TRANSMIT.has(np.id) || netOf.has(nk)) continue;
          if (np.id !== ID.gearbox && (np.meta & 3) !== axis) continue;
          netOf.set(nk, netId); q.push([nk, speed, dir]);
        }
        if (GEARS.has(p.id)) {
          for (const d of DIRS6) {
            if (d[AXIS_COMP[axis]] !== 0) continue;
            const nk = key3(x + d[0], y + d[1], z + d[2]);
            const np = placed.get(nk);
            if (!np || !GEARS.has(np.id) || netOf.has(nk)) continue;
            if ((np.meta & 3) !== axis) continue;
            let ratio = 1;
            if (p.id === ID.large && np.id !== ID.large) ratio = 2;
            else if (p.id !== ID.large && np.id === ID.large) ratio = 0.5;
            netOf.set(nk, netId); q.push([nk, speed * ratio, -dir]);
          }
        }
      }
    }
    // 3) 应力计算 + 超载检测
    for (const net of nets) {
      for (const [k] of net.nodes) {
        const p = placed.get(k);
        if (p && IMPACT[p.id]) net.impact += IMPACT[p.id];
      }
      const overstressed = net.impact > net.cap;
      for (const [k, v] of net.nodes) {
        const p = placed.get(k);
        if (!p) continue;
        const speed = overstressed ? 0 : v.speed;
        nodes.set(k, { speed, dir: v.dir, angle: 0, axis: p.meta & 3, which: WHICH[p.id], overstressed });
      }
    }
  }

  // ---- tick：角度累加（1 RPM = 6°/秒）----
  function tick(g) {
    if (!g || g.state !== 'play' || !nodes.size) return;
    const dt = 0.05;
    for (const n of nodes.values()) {
      if (n.speed) n.angle = (n.angle + n.speed * n.dir * 6 * Math.PI / 180 * dt) % (2 * Math.PI);
    }
  }

  // ---- 渲染：齿轮转动动画 ----
  function draw(g, env) {
    const r = g.renderer;
    if (!r || !nodes.size) return;
    const P = g.player && g.player.pos || [0, 0, 0];
    const RD = 48 * 48;
    for (const [k, n] of nodes) {
      const [x, y, z] = k.split(',').map(Number);
      const dx = x - P[0], dy = y - P[1], dz = z - P[2];
      if (dx * dx + dy * dy + dz * dz > RD) continue;
      const models = getModels(r, n.which, AX_STR[n.axis]);
      if (!models.length) continue;
      const m = M4.create();
      M4.translate(m, x + 0.5, y + 0.5, z + 0.5);
      const pose = n.axis === 0 ? { q: { ry: n.angle } } : n.axis === 1 ? { q: { rx: n.angle } } : { q: { rz: n.angle } };
      for (const md of models) {
        const tex = r.etex(md.tex);
        if (!tex) continue;
        r.drawModel(md.name, tex, m, pose, [1, 1], env, { bright: true });
      }
    }
  }

  // ---- 对外 API ----
  function sourceSpeed(x, y, z) { return motorSpeed.get(key3(x, y, z)); }
  function setSource(x, y, z, speed) { motorSpeed.set(key3(x, y, z), speed); rebuild(); }
  function toggleCrank(x, y, z) { const k = key3(x, y, z); if (cranks.has(k)) { cranks.delete(k); rebuild(); return false; } cranks.add(k); rebuild(); return true; }
  function setImpact(id, su) { IMPACT[id] = su; }

  // ---- 挂接 ----
  function install() {
    if (typeof Game === 'undefined' || !Game.prototype || window.__createNetInstalled) return;
    window.__createNetInstalled = true;
    // 注册机器应力消耗 + 加入动力网络（TRANSMIT）
    if (window.CREATE_MACHINES) for (const [mid, , , impact] of window.CREATE_MACHINES) { IMPACT[mid] = impact; TRANSMIT.add(mid); }
    const _tick = Game.prototype.tick;
    Game.prototype.tick = function () { const r = _tick.apply(this, arguments); try { tick(this); } catch (e) { } return r; };
    const _drawEntities = Game.prototype.drawEntities;
    Game.prototype.drawEntities = function (a, env) { const r = _drawEntities.apply(this, arguments); try { draw(this, env); } catch (e) { } return r; };
    if (typeof World !== 'undefined' && World.prototype && !World.prototype.__createNetWorld) {
      World.prototype.__createNetWorld = true;
      const _setBlock = World.prototype.setBlock;
      World.prototype.setBlock = function (x, y, z, id, meta, flags) {
        const k = key3(x, y, z), old = this.getBlock(x, y, z);
        const r = _setBlock.apply(this, arguments);
        if (r === false) return r;   // chunk 未加载/放置失败：不更新 placed
        if (TRANSMIT.has(id) || SOURCE.has(id)) { if (meta === undefined) meta = 0; placed.set(k, { id, meta: meta & 3 }); }
        else if (placed.has(k)) placed.delete(k);
        if (old !== id || (old === id && (this.getMeta(x, y, z) !== (meta === undefined ? 0 : meta)))) rebuild();
        return r;
      };
      const _setMeta = World.prototype.setMeta;
      World.prototype.setMeta = function (x, y, z, meta) {
        const k = key3(x, y, z);
        const r = _setMeta.apply(this, arguments);
        const p = placed.get(k);
        if (p) { p.meta = meta & 3; rebuild(); }
        return r;
      };
    }
    // 命令
    if (typeof window.runCommand === 'function') {
      const _run = window.runCommand;
      window.runCommand = function (g, text) {
        const t = String(text || '').trim();
        if (/^\/create\b/i.test(t)) {
          const sub = (t.split(/\s+/)[1] || '').toLowerCase();
          if (sub === 'net') { g.ui.message('[Create] 动力网络：' + nodes.size + ' 个传动方块 · ' + motorSpeed.size + ' 马达 · ' + cranks.size + ' 曲柄', '#8CE99A'); return; }
        }
        return _run.apply(this, arguments);
      };
    }
  }

  window.CreateNet = { install, rebuild, tick, draw, sourceSpeed, setSource, toggleCrank, setImpact, get nodes() { return nodes; }, get placed() { return placed; } };
  install();
})();
