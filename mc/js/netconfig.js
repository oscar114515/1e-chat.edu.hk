// Where the room service is (multiplayer/rooms): its HTTPS address, e.g. 'https://mc.example.com'.
// share: the page address put into invite links (default: this page's own); ?rooms=<address> overrides rooms for testing.
window.NET_CONFIG = {
  // ---------------------------------------------------------------------------
  // LZTX Studio 本地版
  // rooms：作者原本的「公开房间服务器」地址。这里留空 = 用不到它。
  //   （公开房间列表那套界面原样保留，想恢复就把地址填回来、主菜单入口换回 MultiplayerScreen）
  //
  // firebase：我们自己用来「牵线」的 Firebase 实时数据库。
  //   它只负责让房主和客人互相找到、交换 WebRTC 握手信息；游戏数据走 P2P 直连，不经过它。
  // ---------------------------------------------------------------------------
  rooms: '',
  share: '',
  // ---------------------------------------------------------------------------
  // turn（可选，2026-12-17 加）：WebRTC 中继。住宅 Wi-Fi 的对称 NAT 打洞失败时需要它兜底。
  // 格式：{ host: 'turn.example.com', username: 'xxx', credential: 'yyy' }
  // 免费获取：metered.ca 注册（每月 0.5–20GB 免费）、expressturn.com（每月 100GB 免费）。
  // 没填就只用 STUN 直连（手机流量之间一般够用）；不要填 openrelay.metered.ca（已失效）。
  // ---------------------------------------------------------------------------
  turn: null,
  firebase: {
    apiKey: 'AIzaSyCLjcrOkV16YDyzSo9Rqyb_7Dgz5qnGc_Q',
    authDomain: 'mcop-5f092.firebaseapp.com',
    databaseURL: 'https://mcop-5f092-default-rtdb.asia-southeast1.firebasedatabase.app',
    projectId: 'mcop-5f092',
    storageBucket: 'mcop-5f092.firebasestorage.app',
    messagingSenderId: '338167530967',
    appId: '1:338167530967:web:15856b5ebed20651503792',
    measurementId: 'G-VVBXD6DVHN',
  },
};
