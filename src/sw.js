// 離線快取：裝成 App 之後沒網路也能玩，而且每次開都是一份完整、同一版的遊戲。
// 建置時 vite-plugin-pwa 把每個檔的內容雜湊填進 self.__WB_MANIFEST。發新版時瀏覽器發現這支檔變了，
// 裝一份新的 Service Worker：只下載雜湊變了的檔（沒變的直接沿用舊快取），全部到齊才算裝好；
// 玩家按標題畫面的「更新到新版」才切過去（見 app-update.js），之前一律用舊版那一整份，不會新舊混著跑。
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';
import { cacheNames } from 'workbox-core';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { RangeRequestsPlugin } from 'workbox-range-requests';
import { googleFontsCache } from 'workbox-recipes';

// 上一代手寫的 Service Worker 用的快取，換成這套之後用不到了
const LEGACY_CACHE = 'undead-frenzy-v1';

// 背景音樂用 <audio> 播，瀏覽器會分段要（Range）；預先快取的路由不會切段，所以音樂另外走這條，
// 從同一份預先快取裡切出要的那段。要排在 precacheAndRoute 前面才會先比對到
registerRoute(
    ({ request }) => request.destination === 'audio',
    new CacheFirst({
        cacheName: cacheNames.precache,
        // 預先快取的網址後面帶著版本參數（__WB_REVISION__）；<audio> 送的 Accept-Encoding 跟預先快取時不同，
        // 伺服器回應又帶 Vary: Accept-Encoding，不忽略的話永遠比對不到（離線時音樂放不出來）
        matchOptions: { ignoreSearch: true, ignoreVary: true },
        plugins: [new CacheableResponsePlugin({ statuses: [200] }), new RangeRequestsPlugin()],
    }),
);

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
// 標題字型（Google Fonts）：第一次連網時存下來，之後離線也有
googleFontsCache();

self.addEventListener('activate', e => e.waitUntil(caches.delete(LEGACY_CACHE)));

// 頁面按「更新到新版」時送來：新版立刻接手，頁面隨後重新載入
self.addEventListener('message', e => {
    if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});
