import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { minify as minifyHtml } from 'html-minifier-terser';

// 開發工具（tools/playtest.mjs、tools/ui-check.mjs）預設連這個 port
const DEV_PORT = 8765;
// 預先快取的檔案上限：背景音樂一首就超過 Workbox 預設的 2MB
const PRECACHE_MAX_BYTES = 6 * 1024 * 1024;
const NEVER_MATCH = /(?!)/;
// 套件（node_modules）裡的模組輸出到 assets/vendor/，不然會帶著本機的資料夾路徑
const outputName = chunk => (chunk.facadeModuleId && chunk.facadeModuleId.includes('/node_modules/') ? `assets/vendor/${path.posix.basename(chunk.facadeModuleId).replace(/\.m?js$/, '')}.js` : 'assets/[name].js');

// 標題畫面顯示的版本：最後一次改到遊戲內容（會進建置結果的檔）的 commit 時間。
// 不用建置當下的時間：只改文件也會重新建置，版本跟著變的話，玩家每次都會被提示更新一份一模一樣的東西
const BUILD_INPUTS = ['index.html', 'src', 'public', 'vite.config.js', 'package-lock.json'];
const gameVersion = execSync(`git log -1 --format=%cI -- ${BUILD_INPUTS.join(' ')}`, { encoding: 'utf8' }).trim();

// import { BUILD_TIME } from 'virtual:build-info'：獨立成一個小檔，版本變了只有它跟著變
function buildInfo() {
    const id = 'virtual:build-info';
    const resolved = '\0' + id;
    return {
        name: 'build-info',
        resolveId: source => (source === id ? resolved : null),
        load: file => (file === resolved ? `export const BUILD_TIME = ${JSON.stringify(gameVersion)};` : null),
    };
}

// JS、CSS 由 Vite 自己壓縮；index.html 它不壓，建置時另外壓（gzip 後約少兩成）
function htmlMinify() {
    return {
        name: 'html-minify',
        apply: 'build',
        transformIndexHtml: {
            order: 'post',
            handler: html => minifyHtml(html, { collapseWhitespace: true, removeComments: true, minifyJS: true, minifyCSS: true }),
        },
    };
}

export default defineConfig({
    // 用相對路徑：GitHub Pages 的網址在 /undead-frenzy-game/ 底下，本機預覽在根目錄，兩邊都能開
    base: './',
    server: { port: DEV_PORT, strictPort: true },
    preview: { port: DEV_PORT, strictPort: true },
    plugins: [
        buildInfo(),
        htmlMinify(),
        VitePWA({
            strategies: 'injectManifest',
            srcDir: 'src',
            // 跟上一代手寫的同名：已經裝過 App 的玩家，瀏覽器會把舊的直接換成這支
            filename: 'sw.js',
            registerType: 'prompt',
            injectRegister: false,
            // 用 public/manifest.webmanifest，不讓外掛另外產生
            manifest: false,
            injectManifest: {
                globPatterns: ['**/*.{html,js,css,png,jpg,webp,mp3,webmanifest}'],
                maximumFileSizeToCacheInBytes: PRECACHE_MAX_BYTES,
                // 外掛預設把 assets/ 底下當成「檔名已帶雜湊」而不記內容雜湊（revision: null），那樣改了檔玩家永遠拿不到。
                // 這裡的檔名刻意固定（見下方 build），每個檔都要照內容雜湊判斷：給一個比對不到任何網址的規則
                dontCacheBustURLsMatching: NEVER_MATCH,
            },
        }),
    ],
    build: {
        // 目標瀏覽器都認得 modulepreload，不用另外載一段補丁
        modulePreload: { polyfill: false },
        rolldownOptions: {
            // 引用了別的模組沒匯出的名字：執行時是 undefined，建置當下就擋下來，不要部署出去
            onwarn(warning, warn) {
                if (warning.code === 'IMPORT_IS_UNDEFINED' || warning.code === 'MISSING_EXPORT') throw new Error(warning.message);
                warn(warning);
            },
            output: {
                // 每個原始檔各自輸出一個檔、檔名固定（不帶內容雜湊）：
                // 改了哪個檔，玩家就只重新下載那個檔。版本靠 Service Worker 清單裡每個檔的內容雜湊判斷（見 src/sw.js），
                // 檔名帶雜湊的話，被改的檔一換名，所有 import 它的檔內容跟著變，又得整串重新下載
                preserveModules: true,
                preserveModulesRoot: 'src',
                entryFileNames: outputName,
                chunkFileNames: outputName,
                assetFileNames: 'assets/[name][extname]',
            },
        },
    },
});
