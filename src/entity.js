// 所有戰場單位的基礎：位置、半徑、圖、受擊閃白、畫出來
import { CONFIG } from './config.js';
import { images } from './classes.js';
import { getSprite } from './sprites.js';

export class GameObject {
    constructor(x, y, radius, color, imageName = null, imgScaleMultiplier = 2.5) {
        this.pos = { x, y };
        this.radius = radius;
        this.color = color;
        this.isAlive = true;
        this.id = `go_${Date.now()}_${Math.random()}`;
        this.facingDirection = 1;
        // 一定要有初值：批次繪製用 `hitFlash <= 0` 跳過，undefined 會被當成「正在閃白」
        this.hitFlash = 0;
        this.setImage(imageName, imgScaleMultiplier);
    }
    // 換一張圖（巨骨的巨人換成自己的圖）：尺寸照新圖重算，存在身上的左右兩張貼圖也作廢重做
    setImage(imageName, imgScaleMultiplier) {
        this.image = imageName && images[imageName] ? images[imageName] : null;
        this.imgScaleMultiplier = imgScaleMultiplier;
        this.imageWidth = this.image ? this.radius * this.imgScaleMultiplier : this.radius * 2;
        this.imageHeight = this.image ? this.radius * this.imgScaleMultiplier : this.radius * 2;
        if (this.image && this.image.naturalWidth > 0) {
            this.imageHeight = this.imageWidth * (this.image.naturalHeight / this.image.naturalWidth);
        }
        this._sprites = null; this._flashSprites = null; this._spriteW = undefined;
    }

    draw(ctx) {
        if (!this.isAlive) return;

        if (this.image) {
            const s = this.drawScale || 1;
            const w = this.imageWidth * s, h = this.imageHeight * s;
            // 上千隻時每隻 save/restore、切換矩陣、查貼圖表都很貴：左右兩張貼圖預先備好、存在自己身上，直接貼
            const flipped = this.facingDirection < 0;
            const x = this.pos.x - w / 2, y = this.pos.y - h / 2;
            ctx.drawImage(this.getCachedSprite(flipped), x, y, w, h);
            if (this.hitFlash > 0) {
                ctx.globalAlpha = Math.min(1, this.hitFlash / CONFIG.visuals.hitFlashDuration) * 0.85;
                ctx.drawImage(this.getFlashSprite(flipped), x, y, w, h);
                ctx.globalAlpha = 1;
            }
        } else {
            ctx.fillStyle = this.color;
            ctx.beginPath();
            ctx.arc(this.pos.x, this.pos.y, this.radius, 0, Math.PI * 2);
            ctx.fill();
        }
        this.drawHealthBar(ctx);
    }

    drawHealthBar(ctx) {
        if (this.isAlive && typeof this.currentHealth === 'number' && typeof this.maxHealth === 'number' && this.currentHealth < this.maxHealth) {
            const barWidth = this.radius * 1.6;
            const barHeight = 4;
            const barYOffset = this.imageHeight ? this.imageHeight * 0.5 + 5 : this.radius + 5;
            const barX = this.pos.x - barWidth / 2;
            const barY = this.pos.y - barYOffset;
            const healthPercent = this.currentHealth / this.maxHealth;

            ctx.fillStyle = '#555';
            ctx.fillRect(barX, barY, barWidth, barHeight);
            ctx.fillStyle = healthPercent > 0.5 ? '#4CAF50' : (healthPercent > 0.2 ? '#FFC107' : '#F44336');
            ctx.fillRect(barX, barY, barWidth * healthPercent, barHeight);
            ctx.strokeStyle = '#222';
            ctx.lineWidth = 1;
            ctx.strokeRect(barX, barY, barWidth, barHeight);
        }
    }


    update() { }

    // 上千隻每格都會呼叫：直接比對欄位，不要每次組字串當鍵
    // 圖還沒載入（或載入失敗）時回 null：殘影、衝刺這類在更新時就抓貼圖的特效，拿到 null 就只畫光痕不畫身影
    getCachedSprite(flipped) {
        if (!this.image) return null;
        if (this._spriteTint !== this.tint || this._spriteStrength !== this.tintStrength || this._spriteW !== this.imageWidth) {
            this._sprites = [
                getSprite(this.image, this.imageWidth, this.imageHeight, this.tint, this.tintStrength || 0.45, false),
                getSprite(this.image, this.imageWidth, this.imageHeight, this.tint, this.tintStrength || 0.45, true),
            ];
            this._spriteTint = this.tint;
            this._spriteStrength = this.tintStrength;
            this._spriteW = this.imageWidth;
            this._flashSprites = null;
        }
        return this._sprites[flipped ? 1 : 0];
    }
    getFlashSprite(flipped) {
        if (!this._flashSprites) {
            this._flashSprites = [
                getSprite(this.image, this.imageWidth, this.imageHeight, '#FFFFFF', 1, false),
                getSprite(this.image, this.imageWidth, this.imageHeight, '#FFFFFF', 1, true),
            ];
        }
        return this._flashSprites[flipped ? 1 : 0];
    }

    tickFlash(deltaTime) {
        if (this.hitFlash > 0) this.hitFlash -= deltaTime;
    }

    updateFacingDirection(moveX) {
        if (moveX > 0.1) {
            this.facingDirection = 1;
        } else if (moveX < -0.1) {
            this.facingDirection = -1;
        }
    }
}
