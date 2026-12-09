// tools/damage-source.mjs 用的計數器（掛在 playtest 的 PROBE=）：每一大波的怪海裡，小怪（不含首領、不含首領戰）被哪一段程式打掉多少血。
// 來源記成「檔名:行號」（呼叫 takeDamage 的那一行），彈道記成「proj:兵種」；結果放 window.__probe，局末由 playtest 印成 PROBE 那一行
(() => {
    const P = window.__probe = {};
    const td = Monster.prototype.takeDamage;
    let proj = null;
    const pu = Projectile.prototype.update;
    Projectile.prototype.update = function (...a) { proj = this; try { return pu.apply(this, a); } finally { proj = null; } };
    const where = (line) => {
        const m = /src\/([\w-]+)\.js[^:]*:(\d+):\d+/.exec(line || '');
        return m ? m[1] + ':' + m[2] : '?';
    };
    Monster.prototype.takeDamage = function (amt, ...rest) {
        if (this instanceof BossMonster || gameState.duel) return td.call(this, amt, ...rest);
        const hp0 = this.currentHealth;
        const out = td.call(this, amt, ...rest);
        const dealt = Math.max(0, hp0 - Math.max(0, this.currentHealth));
        const st = Math.ceil(gameState.currentWave / 5);
        const S = P[st] || (P[st] = { t0: worldTime, t1: worldTime, by: {}, kills: 0 });
        S.t1 = worldTime;
        // 第 0 行是 Error、第 1 行是這個包裝；往下跳過怪自己覆寫的 takeDamage（小偷、鑽地蟲在 foes.js 先經過自己的再呼叫 super），
        // 才是真正打它的那一段。兵的 takeDamage（有反彈傷害的兵在裡面把傷害打回去）不跳，記成反彈
        const lines = new Error().stack.split('\n');
        let at = 2;
        while (/\.takeDamage\b.*src\/(foes|monsters|bosses)\.js/.test(lines[at] || '')) at++;
        let fr = where(lines[at]);
        if (proj && /Projectile\.update/.test(lines[at] || '')) fr = 'proj:' + (proj.mage ? 'soulBolt' : proj.owner?.config?.type || proj.boltStyle || '?');
        S.by[fr] = (S.by[fr] || 0) + dealt;
        if (!this.isAlive && hp0 > 0) S.kills++;
        return out;
    };
})();
