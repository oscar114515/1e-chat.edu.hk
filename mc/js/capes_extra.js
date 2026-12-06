'use strict';
// ---------------------------------------------------------------------------
// 披风扩展包：104 款全新静态披风，全部是真·游戏格式（调色板 + 16 行 x 10 字符
// 的像素图），与 capes.js 的 ART 完全同构 —— 游戏内渲染、衣柜图标（drawFlat）、
// 3D 翅膀（EXTRA_WING）与 capes.html 预览页共用同一份数据。
// 新款一律免解锁（free），不需要三连也不需要关注。
// 图案按主题程序化生成（seeded，每次结果一致），字符 a-e 对应 pal 五色。
// ---------------------------------------------------------------------------
(function () {
  // ---- 可复现随机数 ----
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---- HSL -> hex ----
  function hsl(h, s, l) {
    h = ((h % 360) + 360) % 360; s = clamp(s, 0, 1); l = clamp(l, 0, 1);
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; } else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; } else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    const to = (v) => Math.round(clamp(v + m, 0, 1) * 255).toString(16).padStart(2, '0');
    return '#' + to(r) + to(g) + to(b);
  }

  // ---- 主题名单（104）----
  const NAMES = [
    // 自然 / 四季 / 风物（52）
    '赤焰', '霜羽', '星陨', '幽蓝', '翠鳞', '金鳞', '紫电', '墨影', '流光', '碧落',
    '焚天', '寒霜', '苍穹', '绯樱', '玄铁', '青冥', '赤霄', '银月', '赤鸦', '碧波',
    '炎狱', '霜华', '星河', '幽冥', '苍雷', '紫宸', '金乌', '幻夜', '丹枫', '玄霜',
    '破晓', '残月', '惊鸿', '凌霄', '听雨', '浮光', '栖梧', '揽星', '踏雪', '逐风',
    '望舒', '扶摇', '归墟', '烬灭', '琅嬛', '长庚', '太初', '溟海', '朝雾', '暮雪',
    '夏荷', '秋菊',
    // 神兽 / 瑞兽（52）
    '青丘', '白泽', '重明', '毕方', '烛龙', '腾蛇', '凤皇', '麒麟', '獬豸', '九尾',
    '陆吾', '英招', '天吴', '烛阴', '乘黄', '犀渠', '孟极', '幽鴳', '诸犍', '白鵺',
    '酸与', '狰兽', '朏朏', '帝江', '狌狌', '猾褢', '长右', '蠪侄', '青耕', '跂踵',
    '凤鸣', '鸾鸟', '竦斯', '鲲鹏', '应龙', '夔牛', '饕餮', '混沌', '梼杌', '穷奇',
    '玄武', '朱雀', '白虎', '青龙', '金乌', '玉兔', '天马', '白鹿', '玄鹤', '锦鲤',
    '云鹤', '雪狐',
  ];
  const CATS = ['纯色', '渐变', '条纹', '棋盘', '几何', '徽章', '纹样', '星空'];
  const PATS = [
    ['solid', 0], ['gradV', 1], ['gradH', 1], ['diag', 1], ['hstripe', 2], ['vstripe', 2],
    ['dstripe', 2], ['checker', 3], ['dots', 6], ['border', 6], ['diamond', 4], ['cross', 4],
    ['heart', 5], ['star', 5], ['chevron', 4], ['brick', 6], ['waves', 6], ['cracked', 6],
    ['scales', 6], ['moonstar', 7],
  ];
  // 每个图案的取色（返回字符 a-e）：i 横 0-9，j 纵 0-15，r 每格独立随机
  function painter(pat, r) {
    const at = { a: 0, b: 1, c: 2, d: 3, e: 4 };
    const f = [];
    for (let j = 0; j < 16; j++) for (let i = 0; i < 10; i++) {
      let ch = 'a';
      const d = Math.hypot(i - 4.5, (j - 7.5) * 10 / 16);          // 到中心的归一距离
      const sym = i < 5 ? i : 9 - i;                                // 左右对称的半边
      switch (pat) {
        case 'solid': ch = 'a'; break;
        case 'gradV': ch = j < 4 ? 'a' : j < 8 ? 'b' : j < 12 ? 'c' : 'd'; break;
        case 'gradH': ch = i < 3 ? 'a' : i < 6 ? 'b' : 'c'; break;
        case 'diag': ch = (i + j) < 9 ? 'a' : (i + j) < 14 ? 'b' : (i + j) < 19 ? 'c' : 'd'; break;
        case 'hstripe': ch = (j >> 1) % 2 ? 'b' : 'a'; break;
        case 'vstripe': ch = (i >> 1) % 2 ? 'b' : 'a'; break;
        case 'dstripe': ch = ((i + j) >> 1) % 2 ? 'b' : 'a'; break;
        case 'checker': ch = ((i >> 1) + (j >> 1)) % 2 ? 'b' : 'a'; break;
        case 'dots': ch = (j % 4 === 1 && (i + (j >> 2)) % 4 === 1) ? 'c' : 'a'; break;
        case 'border': ch = (i === 0 || i === 9 || j === 0 || j === 15) ? 'c' : (i === 1 || i === 8 || j === 1 || j === 14) ? 'b' : 'a'; break;
        case 'diamond': ch = (Math.abs(i - 4.5) + Math.abs(j - 7.5) < 6) ? (((Math.abs(i - 4.5) + Math.abs(j - 7.5)) < 2) ? 'c' : 'b') : 'a'; break;
        case 'cross': ch = (Math.abs(i - 4.5) < 1.5 || Math.abs(j - 7.5) < 1.5) ? 'b' : 'a'; break;
        case 'heart': ch = (Math.pow(sym - 2, 2) * 1.1 + Math.pow(j - 6, 2) * 0.8 < 9 && j < 11) ? (j < 4 ? 'c' : 'b') : 'a'; break;
        case 'star': {
          const ang = Math.atan2(j - 7.5, sym - 4.5), rad = Math.hypot(sym - 4.5, (j - 7.5) * 16 / 10);
          const sp = 2.2 + 1.3 * Math.cos(ang * 5);
          ch = rad < sp ? (rad < sp * 0.4 ? 'd' : 'c') : 'a'; break;
        }
        case 'chevron': ch = ((j + Math.abs(sym - 4.5) * 1.6) >> 1) % 2 ? 'b' : 'a'; break;
        case 'brick': ch = (j % 4 === 0 || (i + (j >> 2) * 3) % 5 === 0) ? 'c' : 'a'; break;
        case 'waves': ch = (j + Math.round(2 * Math.sin(i * 1.1 + 1))) % 5 < 1 ? 'b' : (j % 10 < 5 ? 'a' : 'd'); break;
        case 'cracked': {
          const n = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453;
          ch = (n - Math.floor(n)) > 0.88 ? 'c' : (j > 12 ? 'd' : 'a'); break;
        }
        case 'scales': ch = (((i + (j % 2 ? 1 : 0)) % 3 === 0) && j % 3 === 0) ? 'b' : (((i + (j % 2 ? 1 : 0)) % 3 === 0) ? 'c' : 'a'); break;
        case 'moonstar': {
          const m = Math.hypot(i - 6, j - 5) < 3.4 && !(Math.hypot(i - 7.2, j - 4.4) < 3.1);
          ch = m ? 'c' : (r() > 0.93 ? 'd' : (j > 13 ? 'b' : 'a')); break;
        }
      }
      f.push(at[ch] !== undefined ? ch : ch);
    }
    return (i, j, rnd) => f[j * 10 + i];
  }

  // ---- 生成 104 款 ----
  const DEFS = [];
  for (let k = 0; k < NAMES.length; k++) {
    const r = mulberry32((k + 1) * 7919 + 0x51ed);
    const [pat, cat] = PATS[Math.floor(r() * PATS.length)];
    const hue = Math.floor(r() * 360);
    const dark = r() < 0.35;                                      // 深色系主题
    const L = dark ? 0.22 : 0.5;
    const pal = {
      a: hsl(hue, 0.55, L),                                       // 主色
      b: hsl(hue + 18, 0.6, L + 0.13),                            // 主亮
      c: hsl(hue + 36, 0.65, L + 0.26),                           // 高亮 / 徽章
      d: hsl(hue - 20, 0.5, dark ? L + 0.2 : L - 0.24),           // 暗纹
      e: hsl(hue + 180, 0.5, dark ? L + 0.3 : L + 0.05),          // 对比点缀
    };
    const paint = painter(pat, r);
    const rows = [];
    for (let j = 0; j < 16; j++) {
      let row = '';
      for (let i = 0; i < 10; i++) row += paint(i, j, r);
      rows.push(row);
    }
    DEFS.push({ id: 'x' + String(k + 1).padStart(3, '0'), name: NAMES[k], pat, cat: CATS[cat] || '纹样', pal, rows });
  }

  window.CAPE_EXTRA_DEFS = DEFS;
  window.CAPE_EXTRA_CATS = CATS;
  // 游戏内注册（const Capes 不挂 window，用裸名检测；capes.html 预览页没有 capes.js 就只取数据自己画）
  if (typeof Capes !== 'undefined' && Capes.addStatic) Capes.addStatic(DEFS);
})();
