'use strict';

/**
 * Tiny floating text — damage numbers, mana drops, level-up flashes.
 * Lifetime ~0.9s, drifts upward, fades out.
 */

class FloatingText {
  constructor(x, y, text, { color = '#ffffff', size = 14, vy = -42, life = 0.9 } = {}) {
    this.x = +x; this.y = +y;
    this.text = String(text);
    this.color = color;
    this.size = size;
    this.vy = vy;
    this.life = life;
    this.maxLife = life;
  }
  update(dt) {
    this.y += this.vy * dt;
    this.life -= dt;
  }
  isDead() { return this.life <= 0; }
  draw(ctx) {
    if (this.life <= 0) return;
    const alpha = Math.max(0, Math.min(1, this.life / this.maxLife * 1.4));
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `bold ${this.size}px Consolas, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = this.color;
    ctx.shadowBlur = 8;
    ctx.fillStyle = this.color;
    ctx.fillText(this.text, this.x, this.y);
    ctx.restore();
  }
}

export class FloatingTextField {
  constructor() { this.items = []; }
  push(x, y, text, opts) { this.items.push(new FloatingText(x, y, text, opts)); }
  damage(x, y, dmg) {
    if (!Number.isFinite(dmg) || dmg <= 0) return;
    this.push(x, y - 8, dmg < 1 ? dmg.toFixed(1) : String(Math.round(dmg)),
      { color: '#ffffff', size: 14 });
  }
  mana(x, y, gained) {
    if (!Number.isFinite(gained) || gained <= 0) return;
    this.push(x, y, `+${Math.round(gained)} MP`, { color: '#5fa8ff', size: 13, vy: -52 });
  }
  combo(x, y, n) {
    if (n < 2) return;
    this.push(x, y - 28, `x${n}`, { color: '#ffd166', size: 16, vy: -48 });
  }
  levelUp(x, y, level) {
    this.push(x, y - 24, `LV ${level}!`, { color: '#ffd166', size: 22, vy: -30, life: 1.4 });
  }
  update(dt) {
    for (const t of this.items) t.update(dt);
    if (this.items.length) this.items = this.items.filter(t => !t.isDead());
  }
  draw(ctx) { for (const t of this.items) t.draw(ctx); }
}
