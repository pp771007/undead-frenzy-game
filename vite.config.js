import { defineConfig } from 'vite';

// 開發工具（tools/playtest.mjs、tools/ui-check.mjs）預設連這個 port
const DEV_PORT = 8765;

export default defineConfig({
    // 用相對路徑：GitHub Pages 的網址在 /undead-frenzy-game/ 底下，本機預覽在根目錄，兩邊都能開
    base: './',
    server: { port: DEV_PORT, strictPort: true },
    preview: { port: DEV_PORT, strictPort: true },
    build: {
        // 目標瀏覽器都認得 modulepreload，不用另外載一段補丁
        modulePreload: { polyfill: false },
        rolldownOptions: {
            output: {
                // 每個原始檔各自輸出一個檔、檔名固定（不帶內容雜湊）：
                // 改了哪個檔，玩家就只重新下載那個檔。版本靠 Service Worker 清單裡每個檔的內容雜湊判斷（見 src/sw.js），
                // 檔名帶雜湊的話，被改的檔一換名，所有 import 它的檔內容跟著變，又得整串重新下載
                preserveModules: true,
                preserveModulesRoot: 'src',
                entryFileNames: 'assets/[name].js',
                chunkFileNames: 'assets/[name].js',
                assetFileNames: 'assets/[name][extname]',
            },
        },
    },
});
