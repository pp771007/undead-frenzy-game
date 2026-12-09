// tools/death-probe.mjs 用的計數器（掛在 playtest 的 PROBE=）：倒下前最後 TAIL 秒，每 1 秒記一筆主角的處境，
// 看是怎麼死的（被誰打、身邊幾隻、在不在走、有沒有回血、在躲什麼、在撿什麼），再決定要動卡、動數值還是動機器人。
// 結果放 window.__probe.tail，局末由 playtest 印成 PROBE 那一行
(() => {
    const TAIL = 40, NEAR = 60, AROUND = 250;
    const P = window.__probe = { tail: [] };
    let cur = null, acc = 0;
    const open = (p) => ({ w: gameState.currentWave, hp: +(p.currentHealth / p.maxHealth).toFixed(2), near: 0, around: 0, move: 0, lost: 0, heal: 0, by: {} });
    const close = () => { if (cur) { P.tail.push(cur); if (P.tail.length > TAIL) P.tail.shift(); } };
    const pu = Player.prototype.update;
    Player.prototype.update = function (dt, mv) {
        const out = pu.call(this, dt, mv);
        if (!this.isAlive || gameState.duel) return out;
        if (!cur) cur = open(this);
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
        if (acc >= 1) {
            acc -= 1;
            // 秒末的處境：地上的經驗、會被機器人閃的東西（怪的預警、地上危險圈、近身前搖）、武僧蓄了多少氣
            let od = Infinity; for (const o of gameState.orbs) od = Math.min(od, Math.hypot(o.pos.x - this.pos.x, o.pos.y - this.pos.y));
            let mk = 0, wu = 0;
            for (const m of gameState.monsters) {
                if (!m.isAlive) continue;
                if (m.mark) mk++;
                if (m.windup > 0 && Math.hypot(m.pos.x - this.pos.x, m.pos.y - this.pos.y) < (m.config.novaRadius || m.config.slamRadius || 80) + 20) wu++;
            }
            let hz = 0; for (const h of gameState.hazards) if (Math.hypot(this.pos.x - h.x, this.pos.y - h.y) < h.r + 12) hz++;
            Object.assign(cur, { orbs: gameState.orbs.length, orbD: Number.isFinite(od) ? Math.round(od) : null, marks: mk, haz: hz, windup: wu, move: +cur.move.toFixed(1) });
            if (gameState.monk) cur.charge = +gameState.monk.charge.toFixed(1);
            close(); cur = open(this);
        }
        return out;
    };
    const h = Player.prototype.heal;
    Player.prototype.heal = function (amt) { const g = h.call(this, amt); if (cur && g > 0) cur.heal = +(cur.heal + g / this.maxHealth).toFixed(3); return g; };
    const lh = Player.prototype.loseHealth;
    Player.prototype.loseHealth = function (amt, source, ...r) {
        const hp0 = this.currentHealth, out = lh.call(this, amt, source, ...r);
        if (cur) {
            const lost = Math.max(0, hp0 - this.currentHealth) / this.maxHealth, k = source?.config?.type || source?.constructor?.name || '?';
            cur.lost = +(cur.lost + lost).toFixed(3); cur.by[k] = +((cur.by[k] || 0) + lost).toFixed(3);
        }
        return out;
    };
})();
