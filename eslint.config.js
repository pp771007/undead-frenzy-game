// 建置前檢查（npm run build 會先跑）：ESLint 官方推薦組（只收幾乎一定是錯的寫法，不含風格規則），再加這個專案自己的規則。
// 不用「全開」：官方說那組不適合實際專案，裡面有互相衝突的風格規則，而且每次改版都會多出新規則。
import js from '@eslint/js';
import globals from 'globals';

const CANVAS_MSG = '事先畫好的圖用 view.js 的 spriteCache() / spriteOnce() 拿畫布，每次都整張重畫的才用 scratchCanvas()：' +
    '自己建的畫布在顯示晶片重置（Windows 縮小視窗再打開）後會被清成空白，畫好的內容不會回來';

// 只抓得到 x.constructor.name 這個寫法；直接寫 某類別.name 的認不出來
const CLASS_NAME_RULE = {
    selector: "MemberExpression[property.name='name'][object.type='MemberExpression'][object.property.name='constructor']",
    message: '正式建置會把類別名稱壓成一個字母：存檔、成就、對照表的鍵要明寫成字串（例：config.js 的 BOSS_KINDS），不要拿類別的 name',
};

export default [
    js.configs.recommended,
    {
        files: ['src/**/*.js'],
        languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: globals.browser },
    },
    {
        files: ['src/sw.js'],
        languageOptions: { globals: globals.serviceworker },
    },
    {
        files: ['src/**/*.js'],
        rules: { 'no-restricted-syntax': ['error', CLASS_NAME_RULE] },
    },
    // 同一條規則後面的設定會整個蓋掉前面的，所以這裡要把上面那條一起帶著
    {
        files: ['src/**/*.js'],
        ignores: ['src/view.js'],
        rules: {
            'no-restricted-syntax': ['error',
                CLASS_NAME_RULE,
                { selector: "CallExpression[callee.property.name='createElement'][arguments.0.value=/^canvas$/i]", message: CANVAS_MSG },
                { selector: "NewExpression[callee.name='OffscreenCanvas']", message: CANVAS_MSG },
            ],
        },
    },
];
