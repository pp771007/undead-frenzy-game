// tools/death-probe.mjs 用的計數器（掛在 playtest 的 PROBE=）：倒下前最後 TAIL 秒，每 1 秒記一筆主角的處境，
// 看是怎麼死的（被誰打、身邊幾隻、在不在走、有沒有回血、在躲什麼、在撿什麼），再決定要動卡、動數值還是動機器人。
// 另外每一波記一筆（掉多少被誰打、回多少、波末剩多少血）：慢慢流血死的局，最後 40 秒看不出血是哪幾波掉的。
// 結果放 window.__probe（tail、waves），局末由 playtest 印成 PROBE 那一行
(() => {
    const TAIL = 40, NEAR = 60, AROUND = 250;
    const P = window.__probe = { tail: [], waves: {} };
    let cur = null, acc = 0;
    const open = (p) => ({ w: gameState.currentWave, hp: +(p.currentHealth / p.maxHealth).toFixed(2), near: 0, around: 0, move: 0, lost: 0, heal: 0, by: {} });
    const wave = () => (P.waves[gameState.currentWave] ??= { lost: 0, heal: 0, by: {}, hp: 1 });
    const add = (o, k, v) => { o[k] = +((o[k] || 0) + v).toFixed(3); };
    // 這一格收尾時的處境：地上的經驗、會被機器人閃的東西（怪的預警、地上危險圈、近身前搖）、武僧蓄了多少氣
    function close(p) {
        if (!cur) return;
        let od = Infinity; for (const o of gameState.orbs) od = Math.min(od, Math.hypot(o.pos.x - p.pos.x, o.pos.y - p.pos.y));
        let mk = 0, wu = 0;
        for (const m of gameState.monsters) {
            if (!m.isAlive) continue;
            if (m.mark) mk++;
            if (m.windup > 0 && Math.hypot(m.pos.x - p.pos.x, m.pos.y - p.pos.y) < (m.config.novaRadius || m.config.slamRadius || 80) + 20) wu++;
        }
        let hz = 0; for (const h of gameState.hazards) if (Math.hypot(p.pos.x - h.x, p.pos.y - h.y) < h.r + 12) hz++;
        Object.assign(cur, { orbs: gameState.orbs.length, orbD: Number.isFinite(od) ? Math.round(od) : null, marks: mk, haz: hz, windup: wu, move: +cur.move.toFixed(1) });
        if (gameState.monk) cur.charge = +gameState.monk.charge.toFixed(1);
        P.tail.push(cur); if (P.tail.length > TAIL) P.tail.shift();
        cur = null;
    }
    const pu = Player.prototype.update;
    Player.prototype.update = function (dt, mv) {
        const out = pu.call(this, dt, mv);
        if (!this.isAlive || gameState.duel) return out;
        if (!cur) cur = open(this);
        wave().hp = +(this.currentHealth / this.maxHealth).toFixed(2);
        acc += dt;
        let n = 0, a = 0;
        for (const m of gameState.monsters) {
            if (!m.isAlive) continue;
            const d = Math.hypot(m.pos.x - this.pos.x, m.pos.y - this.pos.y);
            if (d < NEAR + m.radius) n++;
            if (d < AROUND) a++;
        }
        cur.near = Math.max(cur.near, n); cur.around = Math.max(cur.around, a);
        if (mv && Math.hypot(mv.x, mv.y) > 0.1) cur.move += dt;
        if (acc >= 1) { acc -= 1; close(this); }
        return out;
    };
    const h = Player.prototype.heal;
    Player.prototype.heal = function (amt) {
        const g = h.call(this, amt);
        if (g > 0) { if (cur) add(cur, 'heal', g / this.maxHealth); add(wave(), 'heal', g / this.maxHealth); }
        return g;
    };
    const lh = Player.prototype.loseHealth;
    Player.prototype.loseHealth = function (amt, source, ...r) {
        const hp0 = this.currentHealth, out = lh.call(this, amt, source, ...r);
        const lost = Math.max(0, hp0 - this.currentHealth) / this.maxHealth, k = source?.config?.type || source?.constructor?.name || '?';
        const W = wave(); add(W, 'lost', lost); add(W.by, k, lost);
        if (cur) { add(cur, 'lost', lost); add(cur.by, k, lost); }
        // 倒下的那一格不滿 1 秒也要收進來：致命的那一波常常就在最後半秒，不收的話最後一筆還是滿血、看不出被什麼打死
        if (!this.isAlive) { W.hp = 0; if (cur) { cur.dead = true; close(this); } }
        return out;
    };
})();
