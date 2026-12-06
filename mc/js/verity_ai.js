'use strict';
// ===========================================================================
// Verity JE 网页版 · AI 设定层（由拥有者预先调好，同学零设定）
//
// 交付方式：Key 直接内嵌在单档 Minecraft.html 里。
//   ⚠ 这不是加密，也不可能是加密 —— 单档是纯文字，任何人按 F12 都能还原 Key。
//   下面的「分段拼接」只是避免被随手搜 "sk-" 命中，纯粹降低误用，不是保安措施。
//   真正要保住额度，唯一做法是把 Key 放到云端中继；此处按拥有者选择采内嵌。
//
// 保护措施（不改同学的任何设定）：
//   · 每分钟 / 每日请求上限，避免被滥用刷爆额度
//   · max_tokens 限制 + 对话历史截断，单次成本封顶
//   · 断网 / 超时 / 额度用尽 → 自动离线预设对话，游戏不会报错或卡住
//   · Key 只出现在 request header：不写入 localStorage、不写 console、不显示在 UI
//   · 所有错误都被吞掉并降级，不会 throw 到游戏主循环
//
// 本档只提供「设定 + 可呼叫的 AI 客户端」，不含黄球实体、动画箱、Demon、
// 极黑夜晚或聊天 UI —— Verity 玩法移植仍排在 Actions & Stuff 之后。
// ===========================================================================

window.AI_CONFIG = {
  provider: 'DeepSeek',
  base: 'https://api.deepseek.com',
  endpoint: '/chat/completions',
  model: 'deepseek-flash',        // DeepSeek-V4.1-Flash：快、便宜，适合游戏内短对话
  // 分段拼接 ≠ 加密，见上方说明
  key: ['sk-', 'cb8e05ba', '21834de4', 'a4be6229', 'b3763512'].join(''),
  enabled: true,
  maxTokens: 160,
  temperature: 0.8,
  historyLimit: 12,
  rpm: 8,                          // 每分钟最多 8 次
  rpd: 200,                        // 每日最多 200 次
  timeoutMs: 20000,
  systemPrompt: [
    '你是 Verity，一颗会说话的黄色小球，陪玩家在 Minecraft 世界里冒险。',
    '说话简短（每次不超过 40 个字）、带点小脾气，偶尔会闹别扭，但本质上是朋友。',
    '用玩家使用的语言回答。不要提及 API、Key、模型、程序或自己是 AI。',
    '不要输出 Markdown、代码块或表情符号。',
  ].join(''),
  fallback: [
    '……讯号有点差，不过我还在这儿。',
    '网络断开了，我先陪你走一段吧。',
    '嗯？我刚才没听清，再说一次好不好。',
    '别走太快呀，我跟不上这颗小身子。',
    '……安静得有点奇怪。你还在吗？',
    '我先记着这句话，等连上了再回你。',
    '哼，居然在这个关键时刻断线。',
    '没事，我还能陪你挖矿。',
  ],
};

window.VerityAI = (() => {
  const CFG = window.AI_CONFIG;
  const QKEY = 'opusmc:verity:quota';   // 只存计数，绝不存 Key
  let stamps = [];
  let fbIdx = 0;

  function loadQuota() {
    try {
      const s = JSON.parse(localStorage.getItem(QKEY) || '{}');
      const today = new Date().toISOString().slice(0, 10);
      if (s.day === today) return { day: today, count: Math.max(0, Number(s.count) || 0) };
    } catch (e) { }
    return { day: new Date().toISOString().slice(0, 10), count: 0 };
  }
  let q = loadQuota();
  function saveQuota() {
    try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch (e) { }
  }
  function rollDay() {
    const today = new Date().toISOString().slice(0, 10);
    if (q.day !== today) { q = { day: today, count: 0 }; saveQuota(); }
  }
  function quotaLeft() {
    rollDay();
    const now = Date.now();
    stamps = stamps.filter(t => now - t < 60000);
    return {
      minute: Math.max(0, CFG.rpm - stamps.length),
      day: Math.max(0, CFG.rpd - q.count),
    };
  }
  function takeQuota() {
    rollDay();
    stamps.push(Date.now());
    q.count += 1;
    saveQuota();
  }

  // 纯函数：方便测试，且保证 payload 里永远不含 Key
  function buildPayload(messages) {
    const hist = (Array.isArray(messages) ? messages : [])
      .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .slice(-CFG.historyLimit)
      .map(m => ({ role: m.role, content: String(m.content).slice(0, 600) }));
    return {
      model: CFG.model,
      messages: [{ role: 'system', content: CFG.systemPrompt }].concat(hist),
      max_tokens: CFG.maxTokens,
      temperature: CFG.temperature,
      stream: false,
    };
  }

  function offlineReply() {
    const a = CFG.fallback;
    return a[(fbIdx++) % a.length];
  }

  // 失敗一律回傳可顯示嘅錯誤碼 + 原始訊息，唔再靜靜吞掉（用戶要求：顯示對應錯誤碼 + 請找管理員）
  function fail(reason, extra) {
    const e = extra || {};
    return {
      ok: false, offline: true, reason: reason,
      code: e.code || String(reason || 'UNKNOWN').toUpperCase(),
      message: e.message || '',
      httpStatus: e.httpStatus || null,
      text: offlineReply(),
    };
  }

  // 給 UI 用：HTTP 402 · Insufficient Balance · Insufficient Balance（餘額不足）
  const HINT = {
    401: 'API Key 無效或未授權',
    402: '餘額不足／未充值',
    403: '無權限使用此模型',
    404: '模型或端點不存在',
    429: '請求過於頻繁或額度用盡',
    500: '服務端錯誤',
    502: '服務端閘道錯誤',
    503: '服務暫不可用',
  };
  function describe(res) {
    if (!res) return 'UNKNOWN';
    if (res.ok) return 'OK';
    const bits = [];
    if (res.httpStatus) bits.push('HTTP ' + res.httpStatus + (HINT[res.httpStatus] ? '（' + HINT[res.httpStatus] + '）' : ''));
    if (res.code && res.code !== 'HTTP_' + res.httpStatus) bits.push(res.code);
    if (res.message && (!res.code || res.message !== res.code)) bits.push(res.message);
    return bits.join(' · ') || (res.reason || 'UNKNOWN');
  }

  async function chat(messages, opts) {
    if (!CFG.enabled || !CFG.key) return fail('disabled');
    const left = quotaLeft();
    if (left.minute <= 0) return fail('rate_minute');
    if (left.day <= 0) return fail('rate_day');

    const payload = buildPayload(messages);
    if (!payload.messages.some(m => m.role === 'user')) return fail('no_input');

    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => { try { ctl.abort(); } catch (e) { } }, CFG.timeoutMs) : null;
    try {
      takeQuota();
      const res = await fetch(CFG.base + CFG.endpoint, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',          // file:// 的 Origin 是 null，服务端会回 ACAO: null
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'Authorization': 'Bearer ' + CFG.key,
        },
        body: JSON.stringify(payload),
        signal: ctl ? ctl.signal : undefined,
      });
      if (!res.ok) {
        // 讀取 DeepSeek 回傳嘅 JSON 錯誤本體（例如 402 Insufficient Balance），原碼原訊息交畀 UI 顯示
        let apiCode = '', apiMsg = '';
        try {
          const raw = await res.clone().text();
          let j = null; try { j = JSON.parse(raw); } catch (e) { }
          const e = j && (j.error || j);
          if (e && typeof e === 'object') {
            apiCode = String(e.code || e.type || e.error_type || '').slice(0, 80);
            apiMsg = String(e.message || e.msg || '').slice(0, 160);
          } else if (raw) apiMsg = raw.slice(0, 160);
        } catch (e) { }
        return fail('http_' + res.status, {
          httpStatus: res.status,
          code: apiCode || 'HTTP_' + res.status,
          message: apiMsg || res.statusText || '',
        });
      }
      const data = await res.json();
      const txt = data && data.choices && data.choices[0] && data.choices[0].message
        ? String(data.choices[0].message.content || '').trim() : '';
      if (!txt) return fail('empty');
      return { ok: true, offline: false, text: txt.slice(0, 500), usage: data.usage || null };
    } catch (e) {
      const aborted = e && (e.name === 'AbortError' || e.name === 'TimeoutError');
      return fail(aborted ? 'timeout' : 'network', {
        code: aborted ? 'TIMEOUT' : 'NETWORK_ERROR',
        message: String((e && e.message) || '').slice(0, 160),
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  return {
    chat, buildPayload, offlineReply, describe,
    // 管理用途（例如仪表板「重置用量」）；同学不需要碰
    resetQuota() {
      stamps = [];
      q = { day: new Date().toISOString().slice(0, 10), count: 0 };
      saveQuota();
      return quotaLeft();
    },
    get quota() { return quotaLeft(); },
    get model() { return CFG.model; },
    get provider() { return CFG.provider; },
    get enabled() { return !!CFG.enabled && !!CFG.key; },
    // 给模组中心 / 将来的仪表板用：不回传 Key
    status() {
      return { provider: CFG.provider, model: CFG.model, enabled: this.enabled, quota: quotaLeft() };
    },
  };
})();
