'use strict';

/**
 * Scene rendering — portrait-first HUD plus enemy / background layers.
 * Reads from a local GameState instance via setFromGame().
 */

const CYAN = '#6cf0ff';
const ENEMY_COLOR = '#ff5a8a';
const HOT = '#ffffff';
const MANA_BLUE = '#5fa8ff';
const MANA_LOW = '#ff5577';
const SLOW_TINT = '#b27dff';
const HP_GREEN = '#7dffa6';
const HP_LOW = '#ff7d7d';
const GOLD = '#ffd166';

export class Scene {
  constructor() {
    this.enemies = [];
    this.score = 0;
    this.gauge = 0;
    this.mana = 100;
    this.maxMana = 100;
    this.coreHp = 1;
    this.maxCoreHp = 1;
    this.level = 1;
    this.shieldRemaining = 0;
    this.slowRemaining = 0;
    this.casterX = 270;
    this.casterY = 480;
    this.gameOver = false;
  }

  setFromGame(game) {
    if (game == null) return;
    this.enemies = game.enemies;
    this.score = game.score;
    this.gauge = game.gauge;
    this.mana = game.mana;
    this.maxMana = 100;
    this.coreHp = game.coreHp;
    this.maxCoreHp = game.maxCoreHp;
    this.level = game.level;
    this.shieldRemaining = game.shieldRemaining;
    this.slowRemaining = game.slowRemaining;
    this.casterX = game.cx;
    this.casterY = game.cy;
    this.gameOver = game.gameOver;
  }

  computeDanger() {
    let nearest = Infinity;
    for (const e of this.enemies) {
      if (e == null) continue;
      const d = Math.hypot(e.x - this.casterX, e.y - this.casterY);
      if (d < nearest) nearest = d;
    }
    if (!Number.isFinite(nearest)) return 0;
    if (nearest > 220) return 0;
    if (nearest < 80) return 1;
    return (220 - nearest) / 140;
  }

  drawBackground(ctx, w, h) {
    if (ctx == null) return;
    ctx.fillStyle = 'rgba(2, 2, 10, 0.32)';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.globalAlpha = 0.08;
    ctx.strokeStyle = CYAN;
    ctx.lineWidth = 1;
    const step = 56;
    ctx.beginPath();
    for (let x = 0; x <= w; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
    for (let y = 0; y <= h; y += step) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
    ctx.stroke();
    ctx.restore();
  }

  drawEnemies(ctx) {
    if (ctx == null || this.enemies.length === 0) return;
    ctx.save();
    ctx.shadowColor = ENEMY_COLOR;
    ctx.shadowBlur = 14;
    ctx.strokeStyle = ENEMY_COLOR;
    ctx.lineWidth = 1.6;
    for (const e of this.enemies) {
      if (e == null || !Number.isFinite(e.x) || !Number.isFinite(e.y)) continue;
      const r = Number.isFinite(e.r) ? e.r : 14;
      const sides = (e.shape | 0) || 6;
      ctx.beginPath();
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2 - Math.PI / 2;
        const px = e.x + Math.cos(a) * r;
        const py = e.y + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      // tiny HP dot if damaged
      if (Number.isFinite(e.maxHp) && e.maxHp > 1 && e.hp < e.maxHp) {
        ctx.fillStyle = HOT;
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.arc(e.x, e.y - r - 6, 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 14;
      }
    }
    ctx.restore();
  }

  drawHUD(ctx, w, _h) {
    if (ctx == null) return;
    ctx.save();
    ctx.font = 'bold 13px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    const padX = 14;
    const topY = 56;  // leave room for the #status pill

    // --- Top-left: LEVEL + SCORE -----------------------------------------
    ctx.shadowColor = GOLD;
    ctx.shadowBlur = 8;
    ctx.fillStyle = GOLD;
    ctx.fillText(`LV ${this.level}`, padX, topY);
    ctx.shadowColor = CYAN;
    ctx.shadowBlur = 6;
    ctx.fillStyle = CYAN;
    ctx.fillText(`${this.score | 0} pts`, padX, topY + 18);

    // --- Top-right: MP + HP bars (compact) -------------------------------
    const barW = 130;
    const barH = 6;
    const rightX = w - padX - barW;

    // MP
    const mpRatio = this.maxMana > 0 ? Math.max(0, Math.min(1, this.mana / this.maxMana)) : 0;
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(95, 168, 255, 0.18)';
    ctx.fillRect(rightX, topY + 4, barW, barH);
    ctx.fillStyle = mpRatio > 0.20 ? MANA_BLUE : MANA_LOW;
    ctx.fillRect(rightX, topY + 4, barW * mpRatio, barH);
    ctx.shadowColor = MANA_BLUE; ctx.shadowBlur = 6;
    ctx.fillStyle = HOT;
    ctx.textAlign = 'right';
    ctx.fillText(`MP ${Math.round(this.mana)}/${this.maxMana}`, w - padX, topY + 14);

    // HP
    const hpRatio = this.maxCoreHp > 0 ? Math.max(0, Math.min(1, this.coreHp / this.maxCoreHp)) : 0;
    const hpY = topY + 30;
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(125, 255, 166, 0.16)';
    ctx.fillRect(rightX, hpY + 4, barW, barH);
    ctx.fillStyle = hpRatio > 0.30 ? HP_GREEN : HP_LOW;
    ctx.fillRect(rightX, hpY + 4, barW * hpRatio, barH);
    ctx.shadowColor = HP_GREEN; ctx.shadowBlur = 6;
    ctx.fillStyle = HOT;
    ctx.fillText(`HP ${this.coreHp}/${this.maxCoreHp}`, w - padX, hpY + 14);

    // --- Active effects ---------------------------------------------------
    let effY = hpY + 30;
    ctx.textAlign = 'right';
    if (this.shieldRemaining > 0) {
      ctx.shadowColor = CYAN; ctx.shadowBlur = 6;
      ctx.fillStyle = HOT;
      ctx.fillText(`SHIELD ${this.shieldRemaining.toFixed(1)}s`, w - padX, effY);
      effY += 16;
    }
    if (this.slowRemaining > 0) {
      ctx.shadowColor = SLOW_TINT; ctx.shadowBlur = 8;
      ctx.fillStyle = SLOW_TINT;
      ctx.fillText(`SLOW   ${this.slowRemaining.toFixed(1)}s`, w - padX, effY);
    }
    ctx.restore();
  }
}
