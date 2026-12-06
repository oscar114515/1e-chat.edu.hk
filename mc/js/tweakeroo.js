'use strict';
// ===========================================================================
// Tweakeroo（masa，LGPL-3.0）—— 实用 tweak 集合，官方 1:1 界面还原
//   数据来源：官方 GitHub maruohon/tweakeroo 分支 pre-rewrite/fabric/1.20.x
//     - config/FeatureToggle.java  -> TWEAKS 表（77 个 tweak，官方全量）
//     - config/Configs.java        -> GENERIC（参数）/ FIXES / LISTS / DISABLE
//     - gui/GuiConfigs.java        -> 六个 tab 的界面结构
//     - config/Hotkeys.java        -> 热键表
//   官方界面：顶部六个 tab（TWEAKS / GENERIC / FIXES / LISTS / DISABLES /
//   HOTKEYS），下面是可搜索的滚动配置列表，每条 = 开关 + 名称 + 热键。
//   本引擎不可行的官方项（自由视角、鞘翅相机、结构方块等）在列表里如实
//   标记「未移植」，可切换但无效，不假装做完。
// ===========================================================================
const Tweakeroo = (() => {
  const KEY = 'tweakeroo.cfg.v3';
  const MOD = 'tweakeroo';

  const CATS = [
    ['place', '放置与破坏'],
    ['move', '移动与视角'],
    ['item', '物品与快捷栏'],
    ['hud', '界面与 HUD'],
    ['chat', '聊天与命令'],
    ['render', '渲染与性能'],
    ['misc', '杂项'],
  ];

  // key, 中文名, 默认, 分类, 已实现(1)/未移植(0), 说明
  const TWEAKS = [
    ['tweakAccurateBlockPlacement', '精确方块放置', 0, 'place', 1, '简化版柔性放置（Carpet 精确放置协议）：只按点击面朝内/朝外'],
    ['tweakAfterClicker', '放置后连点', 0, 'place', 1, '放置方块后自动对它右键若干次，用来调红石元件延时；次数在「一般」里设'],
    ['tweakAimLock', '视角锁定', 0, 'move', 1, '锁定当前的偏航与俯仰，移动鼠标不再改变视角'],
    ['tweakAngelBlock', '天使方块', 0, 'place', 1, '创造模式可在空中直接放置方块（不依附任何面）'],
    ['tweakBlockReachOverride', '方块触及距离覆盖', 0, 'place', 1, '覆盖方块交互距离，数值在「一般」里设（服务端上限 8 放 / 6 挖）'],
    ['tweakBlockTypeBreakRestriction', '方块破坏限制', 0, 'place', 1, '只允许破坏名单内（或排除名单外）的方块，名单在「列表」里设'],
    ['tweakBreakingGrid', '网格破坏', 0, 'place', 1, '只能按网格间隔破坏方块；间隔在「一般」里设，按住热键滚动可快调'],
    ['tweakBreakingRestriction', '破坏模式限制', 0, 'place', 1, '只能按平面 / 层 / 面 / 柱 / 线 / 对角破坏方块'],
    ['tweakChatBackgroundColor', '聊天背景色', 0, 'chat', 1, '用「一般」里设的颜色覆盖聊天背景色'],
    ['tweakChatPersistentText', '聊天文本保留', 0, 'chat', 1, '关掉聊天框后保留已输入的文字，再打开时恢复'],
    ['tweakChatTimestamp', '聊天时间戳', 0, 'chat', 1, '每条聊天消息前加时间，格式在「一般」里设'],
    ['tweakCommandBlockExtraFields', '命令方块额外字段', 0, 'misc', 0, '未移植：本引擎没有命令方块 GUI'],
    ['tweakCustomFlyDeceleration', '飞行减速覆盖', 0, 'move', 1, '自定义创造 / 旁观飞行的停止速度，系数在「一般」里设'],
    ['tweakCustomInventoryScreenScale', '背包界面缩放', 0, 'hud', 1, '给容器界面单独指定 GUI 缩放，数值在「一般」里设'],
    ['tweakElytraCamera', '鞘翅视角', 0, 'move', 0, '未移植：本引擎没有鞘翅飞行'],
    ['tweakEntityTypeAttackRestriction', '实体攻击限制', 0, 'misc', 1, '只允许攻击名单内（或排除名单外）的实体类型，名单在「列表」里设'],
    ['tweakEmptyShulkerBoxesStack', '空潜影盒堆叠', 0, 'item', 1, '空潜影盒可堆叠到 64（单机也会影响盒子系统行为）'],
    ['tweakEmptyShulkerBoxesStackOnGround', '潜影盒地面堆叠', 0, 'item', 1, '掉在地上的空潜影盒也堆叠到 64'],
    ['tweakExplosionReducedParticles', '爆炸粒子简化', 0, 'render', 1, '爆炸只用普通粒子，不用大 / 巨型爆炸粒子'],
    ['tweakF3Cursor', 'F3 光标常显', 0, 'hud', 1, 'F3 调试界面始终显示鼠标光标'],
    ['tweakFakeSneaking', '假潜行', 0, 'move', 1, '不会从边缘掉下去，但移动速度不减（不真的潜行）'],
    ['tweakFakeSneakPlacement', '假潜行放置', 0, 'place', 1, '对着有交互的方块也能直接放方块（点击位置偏移到相邻空气面）'],
    ['tweakFastBlockPlacement', '快速方块放置', 0, 'place', 1, '鼠标扫过新方块时连续快速放置，每 tick 上限在「一般」里设'],
    ['tweakFastLeftClick', '快速左键', 0, 'place', 1, '按住攻击键时每 tick 自动连点，次数在「一般」里设'],
    ['tweakFastRightClick', '快速右键', 0, 'place', 1, '按住使用键时每 tick 自动连点，次数在「一般」里设'],
    ['tweakFillCloneLimit', 'fill/clone 上限', 0, 'misc', 1, '覆盖单人 /fill 与 /clone 的方块数量上限，数值在「一般」里设'],
    ['tweakFlySpeed', '飞行速度', 0, 'move', 1, '覆盖创造 / 旁观飞行速度，四档预设值在「一般」里设'],
    ['tweakFlexibleBlockPlacement', '柔性方块放置', 0, 'place', 1, '按住热键可换朝向 / 偏移放置，并记住第一个方块的朝向连续放置'],
    ['tweakFreeCamera', '自由视角', 0, 'move', 0, '未移植：需要分离相机实体，本引擎相机与玩家绑定'],
    ['tweakGammaOverride', '伽马覆盖', 0, 'render', 1, '用「一般」里的亮度值覆盖视频设置里的伽马（全亮）'],
    ['tweakHandRestock', '手持自动补给', 0, 'item', 1, '手里物品用完自动从背包补一组（可设提前补给阈值）'],
    ['tweakHangableEntityBypass', '跳过悬挂实体', 0, 'misc', 1, '不瞄准物品展示框和画，直接作用到后面的方块'],
    ['tweakHoldAttack', '持续攻击', 0, 'place', 1, '自动一直按住攻击键'],
    ['tweakHoldUse', '持续使用', 0, 'place', 1, '自动一直按住使用键'],
    ['tweakHotbarScroll', '滚轮换快捷栏', 0, 'item', 1, '滚轮循环切换快捷栏槽位（不打开物品栏时）'],
    ['tweakHotbarSlotCycle', '快捷栏循环', 0, 'item', 1, '每放一个方块自动切到下一格，到上限后回第一格'],
    ['tweakHotbarSlotRandomizer', '快捷栏随机', 0, 'item', 1, '每次使用物品后随机选一个快捷栏槽位'],
    ['tweakHotbarSwap', '快捷栏交换', 0, 'item', 1, 'HUD 角落显示快捷栏交换预览'],
    ['tweakInventoryPreview', '背包预览', 0, 'hud', 1, 'HUD 显示背包主栏内容'],
    ['tweakItemUnstackingProtection', '拆分保护', 0, 'item', 1, '防止误把整叠物品拆开（对名单内物品生效）'],
    ['tweakLavaVisibility', '岩浆可见', 0, 'render', 1, '岩浆改成半透明，能看见下面的东西'],
    ['tweakMapPreview', '地图预览', 0, 'hud', 1, '手持地图时在 HUD 上预览地图，按住 Shift 才显示'],
    ['tweakMovementKeys', '移动键', 0, 'move', 0, '未移植：本引擎移动输入每 tick 重建，没有独立的移动键层'],
    ['tweakPeriodicAttack', '周期攻击', 0, 'place', 1, '按固定间隔自动攻击，间隔在「一般」里设'],
    ['tweakPeriodicUse', '周期使用', 0, 'place', 1, '按固定间隔自动使用，间隔在「一般」里设'],
    ['tweakPeriodicHoldAttack', '周期持续攻击', 0, 'place', 1, '按固定间隔按住攻击键一段时间'],
    ['tweakPeriodicHoldUse', '周期持续使用', 0, 'place', 1, '按固定间隔按住使用键一段时间'],
    ['tweakPermanentSneak', '永久潜行', 0, 'move', 1, '一直保持潜行状态'],
    ['tweakPermanentSprint', '永久疾跑', 0, 'move', 1, '一直保持疾跑状态'],
    ['tweakPlacementGrid', '网格放置', 0, 'place', 1, '只能在网格对齐的位置放置方块，间隔在「一般」里设'],
    ['tweakPlacementLimit', '放置数量限制', 0, 'place', 1, '每次右键最多放置的方块数，数值在「一般」里设'],
    ['tweakPlacementRestriction', '放置限制', 0, 'place', 1, '只能按平面 / 层 / 面 / 柱 / 线 / 对角放置方块'],
    ['tweakPlacementRestrictionFirst', '首次放置限制', 0, 'place', 1, '按第一次点击的面来限制后续放置方向'],
    ['tweakPlacementRestrictionHand', '手持放置限制', 0, 'place', 1, '手持方块时启用放置限制模式'],
    ['tweakPlayerInventoryPeek', '玩家背包窥视', 0, 'hud', 0, '未移植：本引擎是单机，没有其他玩家背包可看'],
    ['tweakPotionWarning', '药水到期警告', 0, 'hud', 1, '状态效果快结束时在 HUD 提示，阈值在「一般」里设'],
    ['tweakPrintDeathCoordinates', '打印死亡坐标', 0, 'misc', 1, '死亡时在聊天栏打印死亡坐标'],
    ['tweakPickBeforePlace', '放置前拾取', 0, 'place', 1, '手上没有方块时自动从背包拿一组同类方块'],
    ['tweakPlayerListAlwaysOn', '玩家列表常显', 0, 'hud', 1, 'Tab 玩家列表一直显示，不用按住'],
    ['tweakRenderEdgeChunks', '渲染边缘区块', 0, 'render', 0, '未移植：本引擎渲染距离固定，没有边缘区块开关'],
    ['tweakRenderInvisibleEntities', '渲染隐形实体', 0, 'render', 0, '未移植：隐形实体在渲染管线里已跳过'],
    ['tweakRenderLimitEntities', '实体渲染限制', 0, 'render', 0, '未移植：本引擎实体数量少，没有每帧渲染上限'],
    ['tweakRepairMode', '修复模式', 0, 'item', 1, '工具耐久不满时自动消耗经验修复（需经验修补附魔）'],
    ['tweakSculkPulseLength', '幽匿脉冲长度', 0, 'render', 0, '未移植：本引擎没有幽匿相关方块与粒子'],
    ['tweakShulkerBoxDisplay', '潜影盒显示', 0, 'hud', 1, 'HUD 显示手持潜影盒里的内容'],
    ['tweakSignCopy', '告示牌复制', 0, 'misc', 0, '未移植：本引擎没有告示牌编辑 GUI'],
    ['tweakSnapAim', '吸附瞄准', 0, 'move', 1, '瞄准角度吸附到 22.5° 的整数倍'],
    ['tweakSnapAimLock', '吸附锁定', 0, 'move', 1, '把视角锁定在吸附后的角度上'],
    ['tweakSneak1_15_2', '1.15.2 潜行行为', 0, 'move', 0, '未移植：本引擎潜行已固定为 1.15.2 之后的新版行为'],
    ['tweakSpectatorTeleport', '旁观传送', 0, 'move', 1, '旁观模式下右键直接传送到瞄准的位置'],
    ['tweakStructureBlockLimit', '结构方块上限', 0, 'misc', 0, '未移植：本引擎没有结构方块'],
    ['tweakSwapAlmostBrokenTools', '快坏工具交换', 0, 'item', 1, '工具快坏时自动换成背包里的同类新工具，阈值在「一般」里设'],
    ['tweakTabCompleteCoordinate', '坐标补全', 0, 'chat', 1, '聊天框按 Tab 补全当前坐标'],
    ['tweakToolSwitch', '自动工具切换', 0, 'item', 1, '挖方块前自动换成最合适的工具'],
    ['tweakWeaponSwitch', '自动武器切换', 0, 'item', 1, '攻击前自动换成伤害最高的武器'],
    ['tweakYMirror', 'Y 轴镜像', 0, 'place', 0, '未移植：需要建造镜像工具与服务端配合'],
    ['tweakZoom', '缩放', 0, 'move', 0, '已由 Zoomify 模组完整实现，此处不重复'],
  ];

  // 「一般」参数：key, 中文名, 默认, 类型(bool/int/color/text), min, max, 说明
  const GENERIC = [
    ['afterClickerClickCount', '放置后连点次数', 1, 'int', 1, 32, '每个方块连点几次'],
    ['angelBlockPlacementDistance', '天使方块距离', 3, 'int', 1, 5, '空中放置离玩家多远'],
    ['blockReachDistance', '方块触及距离', 4.5, 'float', 0, 8, '覆盖后的交互距离'],
    ['breakingGridSize', '破坏网格间隔', 3, 'int', 1, 1000, '网格破坏的间隔'],
    ['chatBackgroundColor', '聊天背景色', '#80000000', 'color', 0, 0, 'ARGB 颜色'],
    ['chatTimeFormat', '聊天时间格式', '[HH:mm:ss]', 'text', 0, 0, '时间戳格式'],
    ['customInventoryGuiScale', '背包界面缩放', 2, 'int', 1, 10, '容器界面的 GUI 缩放'],
    ['fastBlockPlacementCount', '快速放置每 tick', 2, 'int', 1, 16, '每 tick 最多放几个'],
    ['fastLeftClickCount', '快速左键每 tick', 10, 'int', 1, 64, '每 tick 点几次'],
    ['fastRightClickCount', '快速右键每 tick', 10, 'int', 1, 64, '每 tick 点几次'],
    ['fillCloneLimit', 'fill/clone 上限', 10000000, 'int', 1, 1000000000, '方块数量上限'],
    ['flyDecelerationFactor', '飞行减速系数', 0.4, 'float', 0, 1, '松开方向键后的减速'],
    ['flySpeedPreset1', '飞行速度预设 1', 0.01, 'float', 0, 4, '最慢'],
    ['flySpeedPreset4', '飞行速度预设 4', 0.32, 'float', 0, 4, '最快'],
    ['gammaOverrideValue', '伽马覆盖值', 16, 'float', 0, 32, '亮度值'],
    ['handRestockPreThreshold', '提前补给阈值', 6, 'int', 1, 64, '剩余几个时提前补'],
    ['hotbarSlotCycleMax', '快捷栏循环上限', 2, 'int', 1, 9, '循环到第几格回第一格'],
    ['hotbarSlotRandomizerMax', '快捷栏随机上限', 5, 'int', 1, 9, '随机到第几格'],
    ['itemSwapDurabilityThreshold', '快坏工具阈值', 20, 'int', 5, 10000, '剩余耐久低于此值换新'],
    ['mapPreviewSize', '地图预览尺寸', 160, 'int', 16, 512, '预览图边长'],
    ['periodicAttackInterval', '周期攻击间隔', 20, 'int', 0, 9999, '多少 tick 攻击一次'],
    ['periodicUseInterval', '周期使用间隔', 20, 'int', 0, 9999, '多少 tick 使用一次'],
    ['periodicHoldAttackDuration', '周期按住攻击时长', 20, 'int', 0, 9999, '每次按住多少 tick'],
    ['periodicHoldAttackInterval', '周期按住攻击间隔', 20, 'int', 0, 9999, '两次之间隔多少 tick'],
    ['periodicHoldUseDuration', '周期按住使用时长', 20, 'int', 0, 9999, '每次按住多少 tick'],
    ['periodicHoldUseInterval', '周期按住使用间隔', 20, 'int', 0, 9999, '两次之间隔多少 tick'],
    ['placementGridSize', '放置网格间隔', 3, 'int', 1, 1000, '网格放置的间隔'],
    ['placementLimit', '放置数量限制', 3, 'int', 1, 10000, '每次右键最多放置数'],
    ['potionWarningThreshold', '药水警告阈值', 600, 'int', 1, 1000000, '剩余多少 tick 开始警告'],
    ['potionWarningBeneficialOnly', '只警告有益效果', 1, 'bool', 0, 0, '只对有益效果提示'],
    ['permanentSneakAllowInGUIs', 'GUI 内也保持潜行', 0, 'bool', 0, 0, '打开界面时仍潜行'],
    ['fastPlacementRememberOrientation', '记住放置朝向', 1, 'bool', 0, 0, '一直记住第一个方块朝向'],
  ];

  const FIXES = [
    ['elytraFix', '鞘翅落地修复', 0, 'bool', 0, 0, '未生效：本引擎没有鞘翅'],
    ['macHorizontalScroll', 'Mac 横向滚动', 0, 'bool', 0, 0, 'Mac 触控板横向滚动兼容'],
    ['ravagerClientBlockBreakFix', '劫掠兽客户端破块修复', 0, 'bool', 0, 0, '修复劫掠兽破块不同步'],
  ];

  const LISTS = [
    ['blockTypeBreakRestrictionListType', '方块破坏名单类型', 'BLACKLIST', 'opt', 0, 0, 'BLACKLIST / WHITELIST'],
    ['blockTypeBreakRestrictionBlackList', '方块破坏黑名单', '', 'text', 0, 0, '逗号分隔的方块 id'],
    ['blockTypeBreakRestrictionWhiteList', '方块破坏白名单', '', 'text', 0, 0, '逗号分隔的方块 id'],
    ['entityTypeAttackRestrictionListType', '实体攻击名单类型', 'BLACKLIST', 'opt', 0, 0, 'BLACKLIST / WHITELIST'],
    ['entityTypeAttackRestrictionBlackList', '实体攻击黑名单', '', 'text', 0, 0, '逗号分隔的实体 id'],
    ['entityTypeAttackRestrictionWhiteList', '实体攻击白名单', '', 'text', 0, 0, '逗号分隔的实体 id'],
    ['entityWeaponMapping', '实体武器映射', '', 'text', 0, 0, '按实体类型自动选武器'],
    ['fastPlacementItemListType', '快速放置名单类型', 'BLACKLIST', 'opt', 0, 0, 'BLACKLIST / WHITELIST'],
    ['fastPlacementItemBlackList', '快速放置黑名单', '', 'text', 0, 0, '逗号分隔的物品 id'],
    ['fastPlacementItemWhiteList', '快速放置白名单', '', 'text', 0, 0, '逗号分隔的物品 id'],
    ['fastRightClickBlockListType', '快速右键方块名单类型', 'BLACKLIST', 'opt', 0, 0, 'BLACKLIST / WHITELIST'],
    ['fastRightClickBlockBlackList', '快速右键方块黑名单', '', 'text', 0, 0, '逗号分隔的方块 id'],
    ['fastRightClickBlockWhiteList', '快速右键方块白名单', '', 'text', 0, 0, '逗号分隔的方块 id'],
    ['fastRightClickListType', '快速右键物品名单类型', 'NONE', 'opt', 0, 0, 'NONE / BLACKLIST / WHITELIST'],
    ['fastRightClickBlackList', '快速右键物品黑名单', '', 'text', 0, 0, '逗号分隔的物品 id'],
    ['fastRightClickWhiteList', '快速右键物品白名单', '', 'text', 0, 0, '逗号分隔的物品 id'],
    ['handRestockListType', '手持补给名单类型', 'NONE', 'opt', 0, 0, 'NONE / BLACKLIST / WHITELIST'],
    ['handRestockBlackList', '手持补给黑名单', '', 'text', 0, 0, '逗号分隔的物品 id'],
    ['handRestockWhiteList', '手持补给白名单', '', 'text', 0, 0, '逗号分隔的物品 id'],
    ['potionWarningListType', '药水警告名单类型', 'NONE', 'opt', 0, 0, 'NONE / BLACKLIST / WHITELIST'],
    ['potionWarningBlackList', '药水警告黑名单', '', 'text', 0, 0, '逗号分隔的效果 id'],
    ['potionWarningWhiteList', '药水警告白名单', '', 'text', 0, 0, '逗号分隔的效果 id'],
    ['repairModeSlots', '修复模式槽位', 'mainhand', 'text', 0, 0, 'mainhand / offhand / armor'],
    ['unstackingItems', '拆分保护物品', '', 'text', 0, 0, '逗号分隔的物品 id'],
    ['creativeExtraItems', '创造额外物品', '', 'text', 0, 0, '追加到物品组的物品'],
    ['flatWorldPresets', '超平坦预设', '', 'text', 0, 0, '自定义预设'],
  ];

  // 44 个 Disable 开关
  const DISABLES = [
    ['disableArmorStandRendering', '禁用盔甲架渲染', 0],
    ['disableAxeStripping', '禁用斧头去皮', 0],
    ['disableBatSpawning', '禁用蝙蝠生成', 0],
    ['disableBeaconBeamRendering', '禁用信标光束', 0],
    ['disableBlockBreakParticles', '禁用方块破坏粒子', 0],
    ['disableDoubleTapSprint', '禁用双击疾跑', 0],
    ['disableBossBar', '禁用 Boss 血条', 0],
    ['disableBossFog', '禁用 Boss 迷雾', 0],
    ['disableChunkRendering', '禁用区块渲染', 0],
    ['disableClientEntityUpdates', '禁用客户端实体更新', 0],
    ['disableClientLightUpdates', '禁用客户端光照更新', 0],
    ['disableConstantChunkSaving', '禁用持续区块保存', 0],
    ['disableCreativeInfestedBlocks', '禁用创造虫蚀方块', 0],
    ['disableDeadMobRendering', '禁用死亡生物渲染', 0],
    ['disableDeadMobTargeting', '禁用死亡生物瞄准', 0],
    ['disableEntityRendering', '禁用实体渲染', 0],
    ['disableEntityTicking', '禁用实体 tick', 0],
    ['disableFallingBlockRendering', '禁用下落方块渲染', 0],
    ['disableFirstPersonEffectParticles', '禁用第一人称效果粒子', 0],
    ['disableInventoryEffects', '禁用背包效果', 0],
    ['disableItemSwitchCooldown', '禁用物品切换冷却', 0],
    ['disableMobSpawnerMobRendering', '禁用刷怪笼生物渲染', 0],
    ['disableNauseaEffect', '禁用反胃效果', 0],
    ['disableNetherFog', '禁用下界迷雾', 0],
    ['disableNetherPortalSound', '禁用传送门音效', 0],
    ['disableObserver', '禁用观察者', 0],
    ['disableOffhandRendering', '禁用副手渲染', 0],
    ['disableParticles', '禁用粒子', 0],
    ['disablePortalGuiClosing', '禁用传送门关界面', 0],
    ['disableRainEffects', '禁用雨效果', 0],
    ['disableRenderingScaffolding', '禁用脚手架渲染', 0],
    ['disableRenderDistanceFog', '禁用视距迷雾', 0],
    ['disableScoreboardRendering', '禁用计分板渲染', 0],
    ['disableShulkerBoxTooltip', '禁用潜影盒提示', 0],
    ['disableShovelPathing', '禁用铲子铺路', 0],
    ['disableSignGui', '禁用告示牌 GUI', 0],
    ['disableSkyDarkness', '禁用天空变暗', 0],
    ['disableSlimeBlockSlowdown', '禁用黏液块减速', 0],
    ['disableStatusEffectHud', '禁用状态效果 HUD', 0],
    ['disableTileEntityRendering', '禁用方块实体渲染', 0],
    ['disableTileEntityTicking', '禁用方块实体 tick', 0],
    ['disableVillagerTradeLocking', '禁用村民交易锁定', 0],
    ['disableWallUnsprint', '禁用撞墙取消疾跑', 0],
    ['disableWorldViewBob', '禁用视角摇晃', 0],
  ];

  // 官方 Tweakeroo 所有 tweak 熱鍵預設都係未綁定，全部由 GuiConfigs → Hotkeys 頁自行設定。
  // （唔預置 X/V/B/N：會同原版 F3+N、路標 B/N、Xaero 路徑點 B 等功能搶鍵）
  const DEF_HK = {};

  // ---- 状态 -------------------------------------------------------------
  let cfg = null, hkMap = null;
  const load = () => {
    try {
      const o = JSON.parse(localStorage.getItem(KEY) || '{}');
      cfg = Object.assign({}, o.cfg || {});
      hkMap = Object.assign({}, DEF_HK, o.hk || {});
    } catch (e) { cfg = {}; hkMap = Object.assign({}, DEF_HK); }
    // 补默认
    for (const t of TWEAKS) if (typeof cfg[t[0]] !== 'boolean') cfg[t[0]] = !!t[2];
    for (const p of GENERIC) if (cfg[p[0]] === undefined) cfg[p[0]] = p[2];
    for (const p of FIXES) if (cfg[p[0]] === undefined) cfg[p[0]] = p[2];
    for (const p of LISTS) if (cfg[p[0]] === undefined) cfg[p[0]] = p[2];
    for (const d of DISABLES) if (typeof cfg[d[0]] !== 'boolean') cfg[d[0]] = false;
  };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ cfg, hk: hkMap })); } catch (e) { } };
  const ensure = () => { if (!cfg) load(); return cfg; };
  const enabled = () => { try { if (typeof Mods !== 'undefined' && !Mods.loadedFor(MOD)) return false; } catch (e) { } return true; };
  load();
  const on = (k) => !!(ensure()[k] && enabled());
  const toggle = (k) => { ensure()[k] = !ensure()[k]; save(); return ensure()[k]; };
  const setP = (k, v) => { ensure()[k] = v; save(); };
  const hkOf = (k) => (hkMap[k] || '');
  const setHk = (k, code) => { hkMap[k] = code || ''; save(); };
  // 官方 Hotkeys：每個 tweak 可綁一個鍵，按下即切換該 tweak 嘅開／關。
  // main.js keydown 會呼叫 hotkey(code)；回傳 true 代表已處理，唔好再落入原版按鍵綁定。
  function hotkey(code) {
    if (!code || !enabled()) return false;
    ensure();
    let hit = null;
    for (const k of Object.keys(hkMap)) if (hkMap[k] && hkMap[k] === code) { hit = k; break; }
    if (!hit) return false;
    const v = toggle(hit);
    const t = TWEAKS.find((x) => x[0] === hit);
    try {
      const gm = typeof window !== 'undefined' ? window.game : null;
      if (gm && gm.ui && typeof gm.ui.message === 'function') gm.ui.message('[Tweakeroo] ' + (t ? t[1] : hit) + '：' + (v ? '开' : '关'), '#55FFFF');
    } catch (e) { }
    return true;
  }

  // ---- 运行时状态 -------------------------------------------------------
  const st = {
    tick: 0, aim: null, snap: null,
    lastHeld: null, placed: false, placedAt: -1,
    grid: null, plane: null,
    periodicA: 0, periodicU: 0, holdA: 0, holdU: 0,
    bindKey: null, camYaw: 0, camPitch: 0,
  };

  // ---- 小工具 -----------------------------------------------------------
  const player = (g) => g && g.player;
  const held = (p) => (p && p.inv && p.inv.held) || null;
  const itemOf = (s) => (s && typeof ITEMS !== 'undefined' ? ITEMS[s.id] : null);
  const idKey = (s) => { const d = itemOf(s); return d ? d.key : null; };
  const mes = (g, txt) => { try { g.ui.message(txt, '#55FFFF'); } catch (e) { } };
  // 名单匹配（用物品 / 方块的 key，容错带 minecraft: 前缀）
  function listMatch(listStr, key) {
    if (!listStr || !key) return false;
    const norm = (s) => s.trim().replace(/^minecraft:/, '');
    return String(listStr).split(',').map(norm).filter(Boolean).includes(norm(key));
  }
  function listPass(listKey, typeKey, key) {
    const type = ensure()[typeKey] || 'NONE';
    if (type === 'NONE') return true;
    const hit = listMatch(ensure()[listKey], key);
    return type === 'WHITELIST' ? hit : !hit;
  }

  // ---- 每 tick 前置 ------------------------------------------------------
  function preTick(g) {
    if (!enabled()) return;
    const c = ensure(), p = player(g);
    if (!p) return;
    st.tick++;
    // 视角锁定
    if (c.tweakAimLock || c.tweakSnapAimLock) {
      if (!st.aim) st.aim = { yaw: p.yaw, pitch: p.pitch };
      if (c.tweakSnapAimLock) {
        const S = Math.PI / 8; // 22.5°
        st.aim.yaw = Math.round(st.aim.yaw / S) * S;
        st.aim.pitch = Math.round(st.aim.pitch / S) * S;
      }
      p.yaw = st.aim.yaw; p.pitch = st.aim.pitch;
    } else st.aim = null;
    // 吸附瞄准（不锁定）
    if (c.tweakSnapAim && !c.tweakSnapAimLock) {
      const S = Math.PI / 8;
      p.yaw = Math.round(p.yaw / S) * S;
      p.pitch = Math.round(p.pitch / S) * S;
    }
    // 永久潜行 / 疾跑
    if (c.tweakPermanentSneak) p.sneaking = true;
    if (c.tweakPermanentSprint) { g.sprintToggle = true; st.forcedSprint = true; }
    else if (st.forcedSprint) { g.sprintToggle = false; st.forcedSprint = false; }
    // 快速放置 / 点击
    if (c.tweakFastBlockPlacement || c.tweakFastRightClick) g.useCd = 0;
    if (c.tweakFastLeftClick) g.attackCd = 0;
    // 维持按住
    if (c.tweakHoldAttack) g.mouseBtn[0] = true;
    if (c.tweakHoldUse) g.mouseBtn[2] = true;
    // 周期攻击 / 使用
    const paI = Math.max(1, c.periodicAttackInterval | 0);
    if (c.tweakPeriodicAttack && st.tick % paI === 0) { try { if (g.targetEntity) g.attack(g.targetEntity); else if (g.target) g.breakBlock(...g.target.pos, false); } catch (e) { } }
    const puI = Math.max(1, c.periodicUseInterval | 0);
    if (c.tweakPeriodicUse && st.tick % puI === 0) { try { g.use(); } catch (e) { } }
    // 周期按住
    if (c.tweakPeriodicHoldAttack) {
      const iv = Math.max(1, c.periodicHoldAttackInterval | 0), du = Math.max(1, c.periodicHoldAttackDuration | 0);
      if (st.tick % iv === 0) st.holdA = du;
      if (st.holdA > 0) { g.mouseBtn[0] = true; st.holdA--; }
    }
    if (c.tweakPeriodicHoldUse) {
      const iv = Math.max(1, c.periodicHoldUseInterval | 0), du = Math.max(1, c.periodicHoldUseDuration | 0);
      if (st.tick % iv === 0) st.holdU = du;
      if (st.holdU > 0) { g.mouseBtn[2] = true; st.holdU--; }
    }
    // 飞行速度 / 减速
    if (p.flying && !p.spectator) {
      if (c.tweakFlySpeed) {
        const sp = Math.max(1, c.flySpeedPreset4 || 0.05);
        if (g.flySpeedOverride !== sp) g.flySpeedOverride = sp;
      } else if (g.flySpeedOverride !== undefined) g.flySpeedOverride = undefined;
      if (c.tweakCustomFlyDeceleration) {
        const f = Math.min(1, Math.max(0, c.flyDecelerationFactor));
        for (let i = 0; i < 3; i++) p.vel[i] *= f;
      }
    }
    // 伽马覆盖
    try {
      if (c.tweakGammaOverride) { if (g.renderer) g.renderer.gammaOverride = c.gammaOverrideValue; }
      else if (g.renderer && g.renderer.gammaOverride !== undefined) g.renderer.gammaOverride = undefined;
    } catch (e) { }
  }

  // ---- 每 tick 后置 ------------------------------------------------------
  function postTick(g) {
    if (!enabled()) return;
    const c = ensure(), p = player(g);
    if (!p || !p.inv) return;
    const cur = p.inv.slots[p.inv.sel];
    // 手持补给
    if (cur) st.lastHeld = cur.id;
    else if (c.tweakHandRestock && st.lastHeld != null) {
      const pre = c.handRestockPreThreshold | 0;
      for (let i = 9; i < 36; i++) {
        const s = p.inv.slots[i];
        if (s && s.id === st.lastHeld && listPass('handRestockBlackList', 'handRestockListType', idKey(s))) {
          p.inv.slots[p.inv.sel] = s; p.inv.slots[i] = null; break;
        }
      }
    } else if (cur && c.tweakHandRestock) {
      const pre = c.handRestockPreThreshold | 0;
      if (cur.count > 1 && cur.count <= pre) {
        for (let i = 9; i < 36; i++) {
          const s = p.inv.slots[i];
          if (s && s.id === cur.id) { const take = Math.min(cur.stack || 64, s.count); cur.count += take; s.count -= take; if (!s.count) p.inv.slots[i] = null; break; }
        }
      }
    }
    // 快捷栏循环（放置后）
    if (c.tweakHotbarSlotCycle && st.placed) {
      const max = Math.max(1, c.hotbarSlotCycleMax | 0);
      p.inv.sel = p.inv.sel + 1 >= max ? 0 : p.inv.sel + 1;
      st.placed = false;
    }
    // 快捷栏随机
    if (c.tweakHotbarSlotRandomizer && st.used) {
      const max = Math.max(1, c.hotbarSlotRandomizerMax | 0);
      p.inv.sel = (Math.random() * max) | 0;
      st.used = false;
    }
    // 快坏工具换新
    if (c.tweakSwapAlmostBrokenTools) {
      const h = held(p), d = itemOf(h);
      if (h && d && d.durability && (d.durability - (h.dmg || 0)) <= (c.itemSwapDurabilityThreshold | 0)) {
        for (let i = 9; i < 36; i++) {
          const s = p.inv.slots[i], sd = itemOf(s);
          if (s && sd && sd.key === d.key && (d.durability - (s.dmg || 0)) > (c.itemSwapDurabilityThreshold | 0)) {
            p.inv.slots[i] = h; p.inv.slots[p.inv.sel] = s; break;
          }
        }
      }
    }
    // 修复模式（经验修补）
    if (c.tweakRepairMode && p.xp > 0) {
      const h = held(p), d = itemOf(h);
      if (h && d && d.durability && (h.dmg || 0) > 0 && h.ench && h.ench.mending) {
        const n = Math.min(Math.ceil(h.dmg / 2), p.xp);
        if (n > 0) { h.dmg = Math.max(0, h.dmg - n * 2); p.xp -= n; }
      }
    }
    // 药水到期警告
    if (c.tweakPotionWarning && p.effects) {
      const th = c.potionWarningThreshold | 0;
      for (const k in p.effects) {
        const e = p.effects[k];
        if (!e || !e.dur) continue;
        if (e.dur === th) mes(g, '[Tweakeroo] ' + k + ' 效果即将结束');
      }
    }
  }

  // ---- 放置 / 破坏拦截 --------------------------------------------------
  function beforeUse(g) {
    if (!enabled()) return;
    const c = ensure(), p = player(g);
    if (!p) return;
    // 旁观者传送
    if (c.tweakSpectatorTeleport && p.spectator && g.target) {
      const t = g.target.pos;
      p.pos = [t[0] + 0.5, t[1] + 1, t[2] + 0.5];
      return;
    }
    // 网格放置
    if (c.tweakPlacementGrid && g.target) {
      const s = Math.max(1, c.placementGridSize | 0), t = g.target.pos;
      if (((t[0] % s) + s) % s !== 0 || ((t[2] % s) + s) % s !== 0) { g.useCd = 1; return false; }
    }
    // 放置限制（平面 / 层）
    if ((c.tweakPlacementRestriction || c.tweakPlacementRestrictionHand) && g.target) {
      const t = g.target.pos;
      if (!st.plane) st.plane = t[1];
      if (t[1] !== st.plane) { g.useCd = 1; return false; }
    }
    // 放置前拾取
    if (c.tweakPickBeforePlace) {
      const h = held(p);
      if (!h) {
        for (let i = 9; i < 36; i++) if (p.inv.slots[i]) { p.inv.slots[p.inv.sel] = p.inv.slots[i]; p.inv.slots[i] = null; break; }
      }
    }
    st.placed = true;
    if (c.tweakHotbarSlotCycle) st.placed = true;
  }

  function beforeBreak(g, x, y, z) {
    if (!enabled()) return true;
    const c = ensure();
    // 方块破坏名单
    if (c.tweakBlockTypeBreakRestriction) {
      const id = g.world.getBlock(x, y, z), b = (typeof BLOCKS !== 'undefined' ? BLOCKS[id] : null);
      if (b && !listPass('blockTypeBreakRestrictionBlackList', 'blockTypeBreakRestrictionListType', b.key)) return false;
    }
    // 网格破坏
    if (c.tweakBreakingGrid) {
      const s = Math.max(1, c.breakingGridSize | 0);
      if (((x % s) + s) % s !== 0 || ((z % s) + s) % s !== 0) return false;
    }
    // 破坏模式限制（平面）
    if (c.tweakBreakingRestriction) {
      if (st.bplane === undefined || st.bplane === null) st.bplane = y;
      if (y !== st.bplane) return false;
    }
    if (c.tweakToolSwitch) autoTool(g, x, y, z);
    return true;
  }

  function beforeAttack(g, e) {
    if (!enabled()) return true;
    const c = ensure();
    if (c.tweakHangableEntityBypass) {
      const t = e && e.type;
      if (t === 'item_frame' || t === 'painting' || t === 'glow_item_frame') return false;
    }
    if (c.tweakEntityTypeAttackRestriction && e) {
      if (!listPass('entityTypeAttackRestrictionBlackList', 'entityTypeAttackRestrictionListType', e.type)) return false;
    }
    if (c.tweakWeaponSwitch) autoWeapon(g);
    return true;
  }

  // 自动工具 / 武器
  function autoTool(g, x, y, z) {
    const p = player(g); if (!p) return;
    const id = g.world.getBlock(x, y, z), b = typeof BLOCKS !== 'undefined' ? BLOCKS[id] : null;
    if (!b) return;
    const want = b.tool || (b.hardness > 0.4 ? 'pickaxe' : null);
    if (!want) return;
    const h = held(p), hd = itemOf(h);
    if (hd && hd.tool && hd.tool.type === want) return;
    for (let i = 0; i < 9; i++) {
      const s = p.inv.slots[i], d = itemOf(s);
      if (s && d && d.tool && d.tool.type === want) { p.inv.sel = i; return; }
    }
  }
  function autoWeapon(g) {
    const p = player(g); if (!p) return;
    let best = -1, bestI = -1;
    for (let i = 0; i < 9; i++) {
      const s = p.inv.slots[i], d = itemOf(s);
      if (s && d && d.tool && d.tool.type === 'sword') {
        const dmg = d.tool.damage || 0;
        const left = d.durability ? d.durability - (s.dmg || 0) : 1;
        if (left > 1 && dmg > best) { best = dmg; bestI = i; }
      }
    }
    if (bestI >= 0 && bestI !== p.inv.sel) p.inv.sel = bestI;
  }

  // ---- 关闭：重置临时状态 ----------------------------------------------
  function reset() {
    st.aim = null; st.plane = null; st.bplane = null; st.grid = null;
    st.placed = false; st.used = false;
  }

  return {
    KEY, MOD, CATS, TWEAKS, GENERIC, FIXES, LISTS, DISABLES, DEF_HK, NOT_PORTED: [],
    get cfg() { return ensure(); },
    load, save, ensure, enabled, on, toggle, set: setP, setHk, hkOf, hotkey,
    preTick, postTick, beforeUse, beforeBreak, beforeAttack, reset, mes,
    get hk() { return hkMap; },
    _st: st,
  };
})();
window.Tweakeroo = Tweakeroo;

// ===========================================================================
// 设置屏 —— 照官方 GuiConfigs：顶部六个 tab，下面可搜索滚动列表
//   每行：开关 / 名称（+ key）/ 热键；数字与文本参数可点。
// ===========================================================================
class TweakerooScreen extends MenuScreen {
  constructor(game, parent) {
    super(game, 'Tweakeroo');
    this.parent = parent || null;
    this.tab = 'TWEAKS';
    this.q = '';
    this.scroll = 0;
    this.bind = null;      // 正在绑定热键的 tweak key
    this.edit = null;      // { key, val } 文本编辑中
    this.searchFocus = false;
  }
  tabs() { return ['TWEAKS', 'GENERIC', 'FIXES', 'LISTS', 'DISABLES', 'HOTKEYS']; }
  tabLabel(t) {
    return ({ TWEAKS: 'Tweaks', GENERIC: 'Generic', FIXES: 'Fixes', LISTS: 'Lists', DISABLES: 'Disables', HOTKEYS: 'Hotkeys' })[t] || t;
  }
  // 当前 tab 的行数据
  rows() {
    const q = this.q.trim().toLowerCase();
    const hit = (cn, key, desc) => !q || cn.toLowerCase().includes(q) || key.toLowerCase().includes(q) || (desc || '').toLowerCase().includes(q);
    let out = [];
    if (this.tab === 'TWEAKS') {
      out = Tweakeroo.TWEAKS.filter((t) => hit(t[1], t[0], t[5])).map((t) => ({ kind: 'bool', key: t[0], cn: t[1], cat: t[3], impl: t[4], desc: t[5], hk: true }));
    } else if (this.tab === 'GENERIC') {
      out = Tweakeroo.GENERIC.filter((p) => hit(p[1], p[0], p[6])).map((p) => ({ kind: p[3], key: p[0], cn: p[1], min: p[4], max: p[5], desc: p[6] }));
    } else if (this.tab === 'FIXES') {
      out = Tweakeroo.FIXES.filter((p) => hit(p[1], p[0], p[6])).map((p) => ({ kind: p[3], key: p[0], cn: p[1], min: p[4], max: p[5], desc: p[6] }));
    } else if (this.tab === 'LISTS') {
      out = Tweakeroo.LISTS.filter((p) => hit(p[1], p[0], p[6])).map((p) => ({ kind: p[3], key: p[0], cn: p[1], min: p[4], max: p[5], desc: p[6] }));
    } else if (this.tab === 'DISABLES') {
      out = Tweakeroo.DISABLES.filter((d) => hit(d[1], d[0], '')).map((d) => ({ kind: 'bool', key: d[0], cn: d[1], impl: 1, desc: '禁用：' + d[1] }));
    } else {
      // 热键表：所有已绑定的条目
      for (const t of Tweakeroo.TWEAKS) {
        const code = Tweakeroo.hkOf(t[0]);
        if (!code) continue;
        if (!hit(t[1], t[0], '')) continue;
        out.push({ kind: 'hotkey', key: t[0], cn: t[1], code });
      }
    }
    return out;
  }
  perPage() {
    const u = this.game.ui;
    return Math.max(4, Math.floor((u.h - 44 - 46 - 24) / 24));
  }
  clampScroll() {
    const max = Math.max(0, this.rows().length - this.perPage());
    this.scroll = Math.min(Math.max(0, this.scroll), max);
  }
  // ---- 绘制 -------------------------------------------------------------
  draw(ui) {
    const c = ui.ctx, W = ui.w, H = ui.h;
    ui.menuBackground();
    c.save();
    c.font = 'bold 13px monospace';
    c.fillStyle = '#FFFFFF';
    c.fillText('Tweakeroo  ·  ' + Tweakeroo.tabLabel(this.tab) + '  (' + this.rows().length + ')', 12, 26);
    // tab 按钮
    let x = 12;
    for (const t of this.tabs()) {
      const w = 88, y = 34, h = 18;
      const act = this.tab === t;
      c.fillStyle = act ? '#4a6ea8' : '#33383f';
      c.fillRect(x, y, w, h);
      c.strokeStyle = act ? '#8fb4ff' : '#20242a';
      c.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      c.fillStyle = act ? '#FFFFFF' : '#b9c2cf';
      c.font = '11px monospace';
      c.fillText(this.tabLabel(t), x + 8, y + 13);
      x += w + 3;
    }
    // 列表
    const rows = this.rows();
    const top = 58, rowH = 24, per = this.perPage();
    const listH = per * rowH;
    c.fillStyle = 'rgba(0,0,0,0.35)';
    c.fillRect(10, top, W - 20, listH);
    c.strokeStyle = '#20242a';
    c.strokeRect(10.5, top + 0.5, W - 21, listH - 1);
    this._layoutRows = [];
    for (let i = 0; i < per; i++) {
      const r = rows[this.scroll + i];
      if (!r) break;
      const y = top + i * rowH;
      this._layoutRows.push({ y, h: rowH, r });
      const dead = r.impl === 0;
      // 开关
      const v = r.kind === 'hotkey' ? false : !!Tweakeroo.cfg[r.key];
      const onW = 34;
      c.fillStyle = r.kind === 'hotkey' ? '#2a2f36' : (v ? '#2f7d32' : '#4a3030');
      c.fillRect(14, y + 3, onW, 18);
      c.fillStyle = dead ? '#7c7c7c' : '#FFFFFF';
      c.font = '11px monospace';
      c.fillText(r.kind === 'hotkey' ? '·' : (v ? '开' : '关'), 21, y + 16);
      // 名称
      c.fillStyle = dead ? '#8a8a8a' : '#e8eef7';
      c.font = '12px monospace';
      let label = r.cn;
      if (dead) label += '  〔未移植〕';
      c.fillText(label, 54, y + 11);
      c.fillStyle = '#7d8794';
      c.font = '10px monospace';
      c.fillText(r.key, 54, y + 21);
      // 右侧值 / 热键
      if (r.kind === 'bool' && r.hk) {
        const code = Tweakeroo.hkOf(r.key);
        const bw = 64, bx = W - 20 - bw;
        c.fillStyle = this.bind === r.key ? '#a85a2a' : '#2a2f36';
        c.fillRect(bx, y + 3, bw, 18);
        c.fillStyle = this.bind === r.key ? '#fff' : '#c9d4e2';
        c.font = '10px monospace';
        c.fillText(this.bind === r.key ? '按任意键' : (code ? tkHkName(code) : '未绑定'), bx + 6, y + 16);
        this._layoutRows[this._layoutRows.length - 1].hkRect = [bx, y + 3, bw, 18];
      } else if (r.kind === 'int' || r.kind === 'float') {
        const bw = 92, bx = W - 20 - bw;
        c.fillStyle = '#2a2f36';
        c.fillRect(bx, y + 3, bw, 18);
        c.fillStyle = '#e8eef7';
        c.font = '10px monospace';
        const val = Tweakeroo.cfg[r.key];
        c.fillText('◀ ' + (typeof val === 'number' ? (r.kind === 'float' ? val.toFixed(2) : val) : val) + ' ▶', bx + 6, y + 16);
        this._layoutRows[this._layoutRows.length - 1].valRect = [bx, y + 3, bw, 18];
      } else if (r.kind === 'color' || r.kind === 'text' || r.kind === 'opt') {
        const bw = 150, bx = W - 20 - bw;
        c.fillStyle = this.edit && this.edit.key === r.key ? '#a85a2a' : '#2a2f36';
        c.fillRect(bx, y + 3, bw, 18);
        c.fillStyle = '#e8eef7';
        c.font = '10px monospace';
        const val = (this.edit && this.edit.key === r.key) ? this.edit.val : String(Tweakeroo.cfg[r.key] ?? '');
        const shown = val.length > 22 ? val.slice(0, 21) + '…' : val;
        c.fillText(shown || '(空)', bx + 6, y + 16);
        this._layoutRows[this._layoutRows.length - 1].textRect = [bx, y + 3, bw, 18];
      } else if (r.kind === 'hotkey') {
        c.fillStyle = '#c9d4e2';
        c.font = '11px monospace';
        c.fillText(tkHkName(r.code), W - 20 - 70, y + 16);
      }
    }
    // 滚动条
    const maxScroll = Math.max(1, rows.length - per);
    if (rows.length > per) {
      const barH = Math.max(20, listH * per / rows.length);
      const barY = top + (listH - barH) * (this.scroll / maxScroll);
      c.fillStyle = 'rgba(180,200,230,0.35)';
      c.fillRect(W - 8, barY, 4, barH);
    }
    // 搜索框
    const sy = top + listH + 8;
    if (Tweakeroo.tabLabel(this.tab) !== 'Hotkeys') {
      c.fillStyle = this.searchFocus ? '#1d2836' : '#121820';
      c.fillRect(10, sy, W - 140, 20);
      c.strokeStyle = this.searchFocus ? '#8fb4ff' : '#20242a';
      c.strokeRect(10.5, sy + 0.5, W - 141, 19);
      c.fillStyle = this.q ? '#FFFFFF' : '#5d6773';
      c.font = '11px monospace';
      c.fillText((this.q || '搜索…') + (this.searchFocus ? '▏' : ''), 18, sy + 14);
    }
    // 底部按钮
    const by = H - 28;
    tkDrawBtn(c, W - 200, by, 90, 20, '恢复默认', false, ui.mouse.x, ui.mouse.y);
    tkDrawBtn(c, W - 100, by, 88, 20, '完成', false, ui.mouse.x, ui.mouse.y);
    this._btn = { reset: [W - 200, by, 90, 20], done: [W - 100, by, 88, 20] };
    // 提示
    if (this._hoverRow) {
      const r = this._hoverRow;
      const lines = tkWrap(r.desc || '', 52).slice(0, 6);
      const tw = Math.min(420, W - 60);
      const th = 16 + lines.length * 14;
      let tx = Math.min(ui.mouse.x + 12, W - tw - 8), ty = Math.max(8, ui.mouse.y - th - 8);
      c.fillStyle = 'rgba(10,14,20,0.95)';
      c.fillRect(tx, ty, tw, th);
      c.strokeStyle = '#3a4556'; c.strokeRect(tx + 0.5, ty + 0.5, tw - 1, th - 1);
      c.fillStyle = '#dbe5f3'; c.font = '11px monospace';
      lines.forEach((l, i) => c.fillText(l, tx + 8, ty + 17 + i * 14));
    }
    c.restore();
  }
  // ---- 交互 -------------------------------------------------------------
  mouseDown(ui, mx, my, button) {
    if (button !== 0) return;
    const W = ui.w, H = ui.h;
    // tab
    let x = 12;
    for (const t of this.tabs()) {
      if (mx >= x && mx <= x + 88 && my >= 34 && my <= 52) {
        this.tab = t; this.scroll = 0; this.edit = null; this.bind = null; this.searchFocus = false;
        Sound.click(); return;
      }
      x += 91;
    }
    // 列表行
    for (const L of this._layoutRows || []) {
      const r = L.r;
      if (my < L.y || my >= L.y + L.h) continue;
      if (r.impl === 0 && !(r.hk && L.hkRect)) { Sound.click(); return; } // 未移植：不可操作
      if (L.hkRect && mx >= L.hkRect[0] && mx <= L.hkRect[0] + L.hkRect[2]) {
        this.bind = r.key; Sound.click(); return;
      }
      if (L.valRect && mx >= L.valRect[0] && mx <= L.valRect[0] + L.valRect[2]) {
        const cur = Number(Tweakeroo.cfg[r.key]) || 0;
        const step = r.kind === 'float' ? 0.01 : Math.max(1, Math.round((r.max - r.min) / 40));
        const dir = mx < L.valRect[0] + L.valRect[2] / 2 ? -1 : 1;
        let v = cur + dir * step * (ui.keys && ui.keys.shift ? 10 : 1);
        v = Math.min(r.max, Math.max(r.min, v));
        Tweakeroo.set(r.key, r.kind === 'float' ? +v.toFixed(2) : Math.round(v));
        Sound.click(); return;
      }
      if (L.textRect && mx >= L.textRect[0] && mx <= L.textRect[0] + L.textRect[2]) {
        this.edit = { key: r.key, val: String(Tweakeroo.cfg[r.key] ?? '') };
        this.searchFocus = false; Sound.click(); return;
      }
      if (r.kind === 'bool') { Tweakeroo.toggle(r.key); Sound.click(); return; }
    }
    // 搜索框
    const top = 58, per = this.perPage(), listH = per * 24;
    const sy = top + listH + 8;
    if (Tweakeroo.tabLabel(this.tab) !== 'Hotkeys' && my >= sy && my <= sy + 20) { this.searchFocus = true; this.edit = null; return; }
    // 底部按钮
    if (this._btn) {
      if (tkHitRect(this._btn.reset, mx, my)) {
        for (const t of Tweakeroo.TWEAKS) Tweakeroo.set(t[0], !!t[2]);
        for (const p of Tweakeroo.GENERIC) Tweakeroo.set(p[0], p[2]);
        for (const p of Tweakeroo.LISTS) Tweakeroo.set(p[0], p[2]);
        for (const p of Tweakeroo.FIXES) Tweakeroo.set(p[0], p[2]);
        for (const d of Tweakeroo.DISABLES) Tweakeroo.set(d[0], false);
        Sound.click(); return;
      }
      if (tkHitRect(this._btn.done, mx, my)) {
        if (this.parent) ui.open(this.parent); else if (this.game.state === 'play') ui.close(); else ui.open(new TitleScreen(this.game));
        return;
      }
    }
    this.searchFocus = false;
  }
  mouseMove(ui, mx, my) {
    this._hoverRow = null;
    for (const L of this._layoutRows || []) {
      if (my >= L.y && my < L.y + L.h) { this._hoverRow = L.r; break; }
    }
  }
  wheel(ui, dy) {
    this.scroll += Math.sign(dy) * 3;
    this.clampScroll();
  }
  key(ui, ev) {
    // 绑定热键
    if (this.bind) {
      if (ev.key !== 'Escape') Tweakeroo.setHk(this.bind, ev.code || ev.key);
      this.bind = null;
      return true;
    }
    // 文本编辑
    if (this.edit) {
      if (ev.key === 'Enter') { Tweakeroo.set(this.edit.key, this.edit.val); this.edit = null; return true; }
      if (ev.key === 'Escape') { this.edit = null; return true; }
      if (ev.key === 'Backspace') { this.edit.val = this.edit.val.slice(0, -1); return true; }
      if (ev.key.length === 1) { this.edit.val += ev.key; return true; }
      return true;
    }
    // 搜索输入
    if (this.searchFocus) {
      if (ev.key === 'Enter' || ev.key === 'Escape') { this.searchFocus = false; return true; }
      if (ev.key === 'Backspace') { this.q = this.q.slice(0, -1); this.scroll = 0; return true; }
      if (ev.key.length === 1) { this.q += ev.key; this.scroll = 0; return true; }
      return true;
    }
    if (ev.key === 'Escape') {
      if (this.parent) ui.open(this.parent); else if (this.game.state === 'play') ui.close(); else ui.open(new TitleScreen(this.game));
      return true;
    }
    return false;
  }
}

function tkHitRect(r, x, y) { return r && x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]; }
function tkDrawBtn(c, x, y, w, h, label, act, mx, my) {
  const hov = mx >= x && mx <= x + w && my >= y && my <= y + h;
  c.fillStyle = act ? '#4a6ea8' : (hov ? '#4a5568' : '#33383f');
  c.fillRect(x, y, w, h);
  c.strokeStyle = '#20242a'; c.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  c.fillStyle = '#e8eef7'; c.font = '11px monospace';
  c.fillText(label, x + (w - label.length * 6.2) / 2, y + 14);
}
function tkHkName(code) {
  if (!code) return '未绑定';
  return String(code).replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num')
    .replace('Control', 'Ctrl').replace('Shift', 'Shift').replace('Alt', 'Alt').replace('Space', '空格');
}
function tkWrap(s, n) {
  const out = []; let cur = '';
  for (const ch of String(s || '')) {
    cur += ch;
    if (cur.length >= n) { out.push(cur); cur = ''; }
  }
  if (cur) out.push(cur);
  return out;
}
window.TweakerooScreen = TweakerooScreen;

// ===========================================================================
// 引擎挂接（全部容错，缺 API 不影响其它模组）
// ===========================================================================
(() => {
  if (typeof Game === 'undefined' || !Game.prototype) return;
  const P = Game.prototype;

  // 1) 每 tick：preTick / postTick
  if (P.handleInteraction && !P.__tkHi) {
    P.__tkHi = true;
    const _hi = P.handleInteraction;
    P.handleInteraction = function () {
      const tk = typeof Tweakeroo !== 'undefined' && Tweakeroo.enabled();
      if (tk) { try { Tweakeroo.preTick(this); } catch (e) { } }
      const r = _hi.apply(this, arguments);
      if (tk) { try { Tweakeroo.postTick(this); } catch (e) { } }
      return r;
    };
  }
  // 2) 使用（放置限制 / 旁观传送 / 拾取）
  if (P.use && !P.__tkUse) {
    P.__tkUse = true;
    const _use = P.use;
    P.use = function () {
      if (typeof Tweakeroo !== 'undefined' && Tweakeroo.enabled()) {
        try { if (Tweakeroo.beforeUse(this) === false) return; } catch (e) { }
      }
      return _use.apply(this, arguments);
    };
  }
  // 3) 破坏（名单 / 网格 / 平面 / 自动工具）
  if (P.breakBlock && !P.__tkBrk) {
    P.__tkBrk = true;
    const _brk = P.breakBlock;
    P.breakBlock = function (x, y, z) {
      if (typeof Tweakeroo !== 'undefined' && Tweakeroo.enabled()) {
        try { if (Tweakeroo.beforeBreak(this, x, y, z) === false) return false; } catch (e) { }
      }
      return _brk.apply(this, arguments);
    };
  }
  // 4) 攻击（实体名单 / 悬挂跳过 / 自动武器）
  if (P.attack && !P.__tkAtk) {
    P.__tkAtk = true;
    const _atk = P.attack;
    P.attack = function (e) {
      if (typeof Tweakeroo !== 'undefined' && Tweakeroo.enabled()) {
        try { if (Tweakeroo.beforeAttack(this, e) === false) return false; } catch (err) { }
      }
      return _atk.apply(this, arguments);
    };
  }
  // 5) 触及距离
  if (P.reach && !P.__tkReach) {
    P.__tkReach = true;
    const _reach = P.reach;
    P.reach = function () {
      try {
        if (Tweakeroo.enabled() && Tweakeroo.cfg.tweakBlockReachOverride) return +Tweakeroo.cfg.blockReachDistance || 4.5;
      } catch (e) { }
      return _reach.apply(this, arguments);
    };
  }
  // 6) 死亡坐标
  if (P.onPlayerDeath && !P.__tkDeath) {
    P.__tkDeath = true;
    const _d = P.onPlayerDeath;
    P.onPlayerDeath = function (src) {
      const r = _d.apply(this, arguments);
      try {
        if (Tweakeroo.enabled() && Tweakeroo.cfg.tweakPrintDeathCoordinates && this.player) {
          const p = this.player;
          this.ui.message('死亡坐标: ' + p.pos[0].toFixed(1) + ', ' + p.pos[1].toFixed(1) + ', ' + p.pos[2].toFixed(1), '#FFAA00');
        }
      } catch (e) { }
      return r;
    };
  }
})();

// HUD 挂接
(() => {
  if (typeof UI === 'undefined' || !UI.prototype || !UI.prototype.drawHUD) return;
  const _hud = UI.prototype.drawHUD;
  UI.prototype.drawHUD = function () {
    const r = _hud.apply(this, arguments);
    try { if (Tweakeroo.enabled()) drawTweakHud(this); } catch (e) { }
    return r;
  };
  function drawTweakHud(ui) {
    const g = ui.game, c = ui.ctx, W = ui.w, H = ui.h, p = g.player;
    if (!p) return;
    const cf = Tweakeroo.cfg;
    // 背包预览
    if (cf.tweakInventoryPreview) {
      const x0 = 6, y0 = H - 250;
      c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(x0 - 2, y0 - 2, 9 * 18 + 4, 3 * 18 + 4);
      for (let r2 = 0; r2 < 3; r2++) for (let i = 0; i < 9; i++) {
        const s = p.inv.slots[9 + r2 * 9 + i];
        if (!s) continue;
        drawItemIcon(c, s, x0 + i * 18, y0 + r2 * 18);
      }
    }
    // 潜影盒内容
    if (cf.tweakShulkerBoxDisplay) {
      const h = p.inv.held;
      if (h && h.items && h.items.length) {
        const x0 = W - 9 * 18 - 8, y0 = H - 240;
        c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(x0 - 2, y0 - 2, 9 * 18 + 4, 3 * 18 + 4);
        for (let i = 0; i < Math.min(27, h.items.length); i++) {
          const s = h.items[i]; if (!s) continue;
          drawItemIcon(c, s, x0 + (i % 9) * 18, y0 + ((i / 9) | 0) * 18);
        }
      }
    }
    // 药水警告（HUD 顶部）
    if (cf.tweakPotionWarning && p.effects) {
      const th = cf.potionWarningThreshold | 0;
      let yy = 26;
      for (const k in p.effects) {
        const e = p.effects[k];
        if (e && e.dur > 0 && e.dur <= th) {
          c.fillStyle = '#FFAA00'; c.font = '11px monospace';
          c.fillText('⚠ ' + k + ' ' + Math.ceil(e.dur / 20) + 's', 10, yy); yy += 13;
        }
      }
    }
  }
  function drawItemIcon(c, s, x, y) {
    try {
      const d = ITEMS[s.id];
      if (!d) return;
      c.fillStyle = 'rgba(255,255,255,0.08)'; c.fillRect(x, y, 16, 16);
      c.fillStyle = '#cfe0f5'; c.font = '9px monospace';
      const t = (d.cn || d.key || '?').slice(0, 2);
      c.fillText(t, x + 2, y + 11);
      if (s.count > 1) { c.fillStyle = '#fff'; c.fillText(String(s.count), x + 8, y + 15); }
    } catch (e) { }
  }
})();

// 聊天挂接：时间戳
(() => {
  if (typeof UI === 'undefined' || !UI.prototype || !UI.prototype.drawChat) return;
  const _chat = UI.prototype.drawChat;
  UI.prototype.drawChat = function () {
    try {
      if (Tweakeroo.enabled() && Tweakeroo.cfg.tweakChatTimestamp) {
        const list = this.chatLog || this.messages || this.chat;
        if (Array.isArray(list)) {
          for (const m of list) {
            if (m && !m.__tk && typeof m.text === 'string') {
              const d = new Date();
              const pad = (n) => String(n).padStart(2, '0');
              m.text = '[' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + '] ' + m.text;
              m.__tk = true;
            }
          }
        }
      }
    } catch (e) { }
    return _chat.apply(this, arguments);
  };
})();

// 热键 / 滚轮 / Tab 补全（捕获阶段）
(() => {
  window.addEventListener('keydown', (e) => {
    try {
      if (!Tweakeroo.enabled()) return;
      const ui = window.game && game.ui;
      if (ui && ui.screen) return; // 界面里交给屏幕自己处理
      for (const t of Tweakeroo.TWEAKS) {
        const code = Tweakeroo.hkOf(t[0]);
        if (code && code === e.code) {
          const on = Tweakeroo.toggle(t[0]);
          Tweakeroo.mes(window.game, '[Tweakeroo] ' + t[1] + '：' + (on ? '开' : '关'));
          e.preventDefault(); e.stopPropagation();
          return;
        }
      }
    } catch (err) { }
  }, true);
  window.addEventListener('wheel', (e) => {
    try {
      if (!Tweakeroo.enabled() || !window.game || game.ui.screen) return;
      if (!Tweakeroo.cfg.tweakHotbarScroll) return;
      const p = game.player; if (!p) return;
      p.inv.sel = (p.inv.sel + (e.deltaY > 0 ? 1 : -1) + 9) % 9;
      e.preventDefault();
    } catch (err) { }
  }, { passive: false });
})();
