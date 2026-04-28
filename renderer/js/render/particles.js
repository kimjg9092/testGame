'use strict';

/**
 * Minimalist neon FX:
 *   - TrailRenderer: live stroke while the user draws
 *   - ParticleField: short-lived sparks (enemy hits, pattern flash)
 */

const NEON = '#6cf0ff';
const NEON_HOT = '#ffffff';

export class TrailRenderer {
  constructor() {
    this.points = [];
  }

  reset() { this.points = []; }

  push(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    this.points.push([x, y]);
    if (this.points.length > 256) this.points.shift();
  }

  draw(ctx) {
    const pts = this.points;
    if (pts.length < 2 || ctx == null) return;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowBlur = 18;
    ctx.shadowColor = NEON;
    ctx.strokeStyle = NEON;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i][0], pts[i][1]);
    }
    ctx.stroke();

    // hot core
    ctx.shadowBlur = 0;
    ctx.strokeStyle = NEON_HOT;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }
}

export class ParticleField {
  constructor(maxParticles = 512) {
    this.max = maxParticles | 0;
    this.particles = [];
  }

  burst(x, y, count = 12, color = NEON) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const n = Math.max(1, Math.min(64, count | 0));
    for (let i = 0; i < n; i++) {
      if (this.particles.length >= this.max) break;
      const a = Math.random() * Math.PI * 2;
      const v = 1 + Math.random() * 4;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        life: 1,
        decay: 0.015 + Math.random() * 0.025,
        color,
      });
    }
  }

  update() {
    const ps = this.particles;
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.96;
      p.vy *= 0.96;
      p.life -= p.decay;
      if (p.life <= 0) ps.splice(i, 1);
    }
  }

  draw(ctx) {
    if (ctx == null) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
      ctx.fillStyle = p.color;
      ctx.shadowBlur = 8;
      ctx.shadowColor = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
