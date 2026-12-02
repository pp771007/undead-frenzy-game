// 標題畫面最下方：正在跑的這一版是什麼時候的，以及有新版時的「更新到新版」按鈕
import { registerSW } from 'virtual:pwa-register';
import { BUILD_TIME } from 'virtual:build-info';

const p2 = n => String(n).padStart(2, '0');
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

export function showVersion(label) {
    const t = new Date(BUILD_TIME);
    if (Number.isNaN(t.getTime())) return;
    label.textContent = `更新 ${t.getFullYear()}/${p2(t.getMonth() + 1)}/${p2(t.getDate())} ${p2(t.getHours())}:${p2(t.getMinutes())}`;
}

// 新版在背景下載完、等著接手時才顯示按鈕；按下去新版接手並重新載入。
// App 一直開著不關的話瀏覽器不會自己去問有沒有新版，所以每次切回這個 App 時問一次
export function registerServiceWorker(updateButton) {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
    // 第一次開的時候 Service Worker 還沒接手，標題字型（Google Fonts）已經直接從網路載完、沒進快取；
    // 等它裝好，把這次載過的字型網址交給它補存（Workbox 的 CACHE_URLS 訊息，照 sw.js 的字型路由存），之後離線也有字型
    const firstVisit = !navigator.serviceWorker.controller;
    const updateSW = registerSW({
        onNeedRefresh() { updateButton.classList.remove('hidden'); },
        onRegisteredSW(swUrl, reg) {
            if (!reg) return;
            if (firstVisit) {
                navigator.serviceWorker.ready.then(ready => {
                    const urlsToCache = performance.getEntriesByType('resource').map(e => e.name).filter(u => FONT_HOSTS.includes(new URL(u).hostname));
                    ready.active.postMessage({ type: 'CACHE_URLS', payload: { urlsToCache } });
                });
            }
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'visible' && navigator.onLine) reg.update();
            });
        },
    });
    updateButton.addEventListener('click', () => updateSW(true));
}
