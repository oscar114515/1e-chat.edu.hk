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
