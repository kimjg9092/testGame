'use strict';

/**
 * Scene rendering — portrait HUD, multi-kind enemies, combo display.
 * The HELP button is drawn here (hit-tested by the HelpOverlay capture
 * listener so it works without piping click events through Scene).
 */

const CYAN = '#6cf0ff';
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
    this.combo = 0;
    this.comboMul = 1;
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
    this.combo = game.combo;
    this.comboMul = game.comboMultiplier;
    this.shieldRemaining = game.shieldRemaining;
    this.slowRemaining = game.slowRemaining;
    this.casterX = game.cx;
    this.casterY = game.cy;
    this.gameOver = game.gameOver;
  }

  computeDanger() {
    let nearest = Infinity;
    for (const e of this.enemies) {
      if (e == null || (e.contactDmg | 0) <= 0) continue;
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
    for (const e of this.enemies) {
      if (e == null || !Number.isFinite(e.x) || !Number.isFinite(e.y)) continue;
      const r = Number.isFinite(e.r) ? e.r : 14;
      const sides = (e.shape | 0);
      const color = e.color || '#ff5a8a';

      ctx.shadowColor = color;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 1.6;

      if (sides <= 0) {
        // Mana orb — soft filled circle with a glowing halo.
        ctx.shadowBlur = 22;
        ctx.globalAlpha = 0.35;
        ctx.beginPath(); ctx.arc(e.x, e.y, r * 1.4, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
        ctx.shadowBlur = 14;
        ctx.beginPath(); ctx.arc(e.x, e.y, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = HOT;
        ctx.shadowColor = HOT; ctx.shadowBlur = 8;
        ctx.beginPath(); ctx.arc(e.x, e.y, r * 0.35, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.shadowBlur = 14;
        ctx.beginPath();
        for (let i = 0; i <= sides; i++) {
          const a = (i / sides) * Math.PI * 2 - Math.PI / 2;
          const px = e.x + Math.cos(a) * r;
          const py = e.y + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();

        // HP pip if multi-HP and damaged
        if (Number.isFinite(e.maxHp) && e.maxHp > 1) {
          const ratio = Math.max(0, e.hp / e.maxHp);
          ctx.shadowBlur = 0;
          ctx.fillStyle = 'rgba(255,255,255,0.2)';
          ctx.fillRect(e.x - r, e.y - r - 6, r * 2, 2);
          ctx.fillStyle = HOT;
          ctx.fillRect(e.x - r, e.y - r - 6, r * 2 * ratio, 2);
        }
      }
    }
    ctx.restore();
  }

  drawHUD(ctx, w, _h, helpOverlay) {
    if (ctx == null) return;
    ctx.save();
    ctx.font = 'bold 13px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    const padX = 14;
    const topY = 56;

    // --- Top-left: LEVEL + SCORE + COMBO ---------------------------------
    ctx.shadowColor = GOLD; ctx.shadowBlur = 8;
    ctx.fillStyle = GOLD;
    ctx.fillText(`LV ${this.level}`, padX, topY);
    ctx.shadowColor = CYAN; ctx.shadowBlur = 6;
    ctx.fillStyle = CYAN;
    ctx.fillText(`${this.score | 0} pts`, padX, topY + 18);

    if (this.combo >= 2) {
      ctx.shadowColor = GOLD; ctx.shadowBlur = 10;
      ctx.fillStyle = GOLD;
      ctx.font = 'bold 14px Consolas, monospace';
      const txt = `x${this.combo}  (×${this.comboMul.toFixed(1)})`;
      ctx.fillText(txt, padX, topY + 36);
      ctx.font = 'bold 13px Consolas, monospace';
    }

    // --- Top-right: MP + HP bars (compact) -------------------------------
    const helpReserved = 42;
    const barW = 120;
    const barH = 6;
    const rightX = w - padX - barW - helpReserved;

    const mpRatio = this.maxMana > 0 ? Math.max(0, Math.min(1, this.mana / this.maxMana)) : 0;
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(95, 168, 255, 0.18)';
    ctx.fillRect(rightX, topY + 4, barW, barH);
    ctx.fillStyle = mpRatio > 0.20 ? MANA_BLUE : MANA_LOW;
    ctx.fillRect(rightX, topY + 4, barW * mpRatio, barH);
    ctx.shadowColor = MANA_BLUE; ctx.shadowBlur = 6;
    ctx.fillStyle = HOT;
    ctx.textAlign = 'right';
    ctx.fillText(`MP ${Math.round(this.mana)}/${this.maxMana}`,
      rightX + barW, topY + 14);

    const hpRatio = this.maxCoreHp > 0 ? Math.max(0, Math.min(1, this.coreHp / this.maxCoreHp)) : 0;
    const hpY = topY + 30;
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(125, 255, 166, 0.16)';
    ctx.fillRect(rightX, hpY + 4, barW, barH);
    ctx.fillStyle = hpRatio > 0.30 ? HP_GREEN : HP_LOW;
    ctx.fillRect(rightX, hpY + 4, barW * hpRatio, barH);
    ctx.shadowColor = HP_GREEN; ctx.shadowBlur = 6;
    ctx.fillStyle = HOT;
    ctx.fillText(`HP ${this.coreHp}/${this.maxCoreHp}`, rightX + barW, hpY + 14);

    // --- Active effects ---------------------------------------------------
    let effY = hpY + 30;
    if (this.shieldRemaining > 0) {
      ctx.shadowColor = CYAN; ctx.shadowBlur = 6;
      ctx.fillStyle = HOT;
      ctx.fillText(`SHIELD ${this.shieldRemaining.toFixed(1)}s`, rightX + barW, effY);
      effY += 16;
    }
    if (this.slowRemaining > 0) {
      ctx.shadowColor = SLOW_TINT; ctx.shadowBlur = 8;
      ctx.fillStyle = SLOW_TINT;
      ctx.fillText(`SLOW   ${this.slowRemaining.toFixed(1)}s`, rightX + barW, effY);
    }
    ctx.restore();

    // Help button (delegated to overlay so it can hit-test consistently)
    if (helpOverlay) helpOverlay.drawHelpButton(ctx, w, _h);
  }
}
