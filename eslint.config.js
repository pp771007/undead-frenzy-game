// 建置前檢查（npm run build 會先跑）。只放「寫錯了遊戲照跑、只有特定情況才壞」的規則，不放風格規則。
const CANVAS_MSG = '事先畫好的圖用 view.js 的 spriteCache() / spriteOnce() 拿畫布，每次都整張重畫的才用 scratchCanvas()：' +
    '自己建的畫布在顯示晶片重置（Windows 縮小視窗再打開）後會被清成空白，畫好的內容不會回來';

export default [
    {
        files: ['src/**/*.js'],
        ignores: ['src/view.js'],
        languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
        rules: {
            'no-restricted-syntax': ['error',
                { selector: "CallExpression[callee.property.name='createElement'][arguments.0.value=/^canvas$/i]", message: CANVAS_MSG },
                { selector: "NewExpression[callee.name='OffscreenCanvas']", message: CANVAS_MSG },
            ],
        },
    },
];
