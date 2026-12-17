/* 1E 班網站 · PWA Service Worker
   原則：只快取靜態資源；Firebase / Google / 任何跨域資料一律不碰，
   否則訊息會被快取成舊的。導覽頁用 network-first，離線才回退快取。 */
const CACHE = '1e-chat-static-v3';
/* 只預快取體積小、必定存在的檔案。
   之前把 chat.html／game.html／2MB 字型一起 add()，在本機單執行緒伺服器上
   install 會卡住，SW 永遠停從 installing，頁面拿不到 controller。
   大型資源改由上線後的 fetch 事件按需快取。 */
const SHELL = [
  './chat.manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './fa/fa.css'
];

self.addEventListener('install', (ev) => {
  ev.waitUntil(
    (async () => {
      const c = await caches.open(CACHE);
      await Promise.all(SHELL.map((u) => c.add(u).catch(() => null)));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 跨域資料完全不介入

  // 導覽：先網路，離線才用快取的首頁
  if (req.mode === 'navigate') {
    ev.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => (await caches.match('./chat.html')) || Response.error())
    );
    return;
  }

  // 靜態資源：2026-12-17 改成「網路優先 + 離線才用快取」。
  // 之前是「快取優先 + 背景更新」——部署了新代碼（例如 mc/js/p2p.js 修了斷線重試），
  // 同學瀏覽器卻一直用緩存的舊 JS，看到的永遠是舊界面，以為「沒有更新」。
  // 現在：每次加載都先問網絡要最新版，網絡不通（離線）才落回快取。
  const isStatic = /\.(css|js|mjs|png|jpe?g|gif|svg|webp|woff2?|ttf|ogg|m4a|mp3|glb|json|webmanifest)$/i.test(url.pathname);
  if (!isStatic) return;
  ev.respondWith(
    (async () => {
      const net = await fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => (await caches.match(req)) || Response.error());
      return net;
    })()
  );
});
