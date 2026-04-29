'use strict';

/**
 * Spell visual effects.
 *
 * Each spell maps to a short-lived effect that originates from the caster
 * (or wraps it). The authoritative hit list is supplied by the backend; this
 * module only renders the visuals matching the cast.
 */

const CYAN = '#6cf0ff';
const MAGENTA = '#ff3a8c';
const HOT = '#ffffff';
const GOLD = '#ffd166';

class Effect {
  constructor() {
    this.life = 1;
    this.dead = false;
  }
  update(_dt) {}
  draw(_ctx) {}
}

class BeamEffect extends Effect {
  constructor(ox, oy, dx, dy) {
    super();
    this.ox = ox; this.oy = oy;
    const len = Math.hypot(dx, dy) || 1;
    this.dx = dx / len; this.dy = dy / len;
    this.maxLen = 2400;
    this.decay = 2.6;  // ~0.4s
  }
  update(dt) {
    this.life -= dt * this.decay;
    if (this.life <= 0) this.dead = true;
  }
  draw(ctx) {
    const a = Math.max(0, this.life);
    const ex = this.ox + this.dx * this.maxLen;
    const ey = this.oy + this.dy * this.maxLen;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.globalAlpha = a;
    ctx.shadowColor = CYAN;
    ctx.shadowBlur = 28;
    ctx.strokeStyle = CYAN;
    ctx.lineWidth = 10 * (0.4 + 0.6 * a);
    ctx.beginPath();
    ctx.moveTo(this.ox, this.oy);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.shadowBlur = 12;
    ctx.strokeStyle = HOT;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.restore();
  }
}

class ShockwaveEffect extends Effect {
  constructor(ox, oy, maxR) {
    super();
    this.ox = ox; this.oy = oy;
    this.r = 14;
    this.maxR = Math.max(40, maxR);
    this.expandSpeed = (this.maxR - this.r) / 0.35;  // reach maxR in ~0.35s
    this.decay = 1.7;
  }
  update(dt) {
    this.r = Math.min(this.maxR, this.r + this.expandSpeed * dt);
    this.life -= dt * this.decay;
    if (this.life <= 0) this.dead = true;
  }
  draw(ctx) {
    const a = Math.max(0, this.life);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = a;
    ctx.shadowColor = CYAN;
    ctx.shadowBlur = 24;
    ctx.strokeStyle = CYAN;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(this.ox, this.oy, this.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.shadowBlur = 6;
    ctx.strokeStyle = HOT;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(this.ox, this.oy, this.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

class ProjectileEffect extends Effect {
  constructor(ox, oy, tx, ty, color = MAGENTA) {
    super();
    this.ox = ox; this.oy = oy;
    this.tx = tx; this.ty = ty;
    this.t = 0;
    this.dur = 0.16;
    this.color = color;
  }
  update(dt) {
    this.t += dt;
    if (this.t >= this.dur) this.dead = true;
  }
  draw(ctx) {
    const k = Math.min(1, this.t / this.dur);
    const x = this.ox + (this.tx - this.ox) * k;
    const y = this.oy + (this.ty - this.oy) * k;
    const trailK = Math.max(0, k - 0.35);
    const tx2 = this.ox + (this.tx - this.ox) * trailK;
    const ty2 = this.oy + (this.ty - this.oy) * trailK;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.shadowColor = this.color;
    ctx.shadowBlur = 20;
    ctx.strokeStyle = this.color;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(tx2, ty2);
    ctx.lineTo(x, y);
    ctx.stroke();
    ctx.fillStyle = HOT;
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

export class SpellFX {
  constructor(particles) {
    this.effects = [];
    this.particles = particles;
  }

  cast(spell, ox, oy, geometry, hits) {
    if (!Number.isFinite(ox) || !Number.isFinite(oy)) return;
    const g = geometry || {};

    if (spell === 'beam') {
      const dir = Array.isArray(g.direction) ? g.direction : [1, 0];
      this.effects.push(new BeamEffect(ox, oy, dir[0], dir[1]));
    } else if (spell === 'shockwave') {
      const r = Number.isFinite(g.radius) ? g.radius : 200;
      this.effects.push(new ShockwaveEffect(ox, oy, r));
    } else if (spell === 'projectile') {
      const target = (Array.isArray(hits) && hits[0])
        ? [hits[0].x, hits[0].y]
        : (Array.isArray(g.direction)
            ? [ox + g.direction[0] * 600, oy + g.direction[1] * 600]
            : [ox + 600, oy]);
      this.effects.push(new ProjectileEffect(ox, oy, target[0], target[1], GOLD));
    } else if (spell === 'multibolt') {
      const targets = (Array.isArray(hits) && hits.length)
        ? hits.map(h => [h.x, h.y])
        : (Array.isArray(g.targets) ? g.targets : []);
      for (const t of targets) {
        if (Array.isArray(t) && Number.isFinite(t[0]) && Number.isFinite(t[1])) {
          this.effects.push(new ProjectileEffect(ox, oy, t[0], t[1], MAGENTA));
        }
      }
    } else if (spell === 'ultimate') {
      // Big shockwave plus per-target bolts in a fanned-out cascade.
      this.effects.push(new ShockwaveEffect(ox, oy, 320));
      const targets = (Array.isArray(hits) && hits.length)
        ? hits.map(h => [h.x, h.y])
        : (Array.isArray(g.targets) ? g.targets : []);
      for (const t of targets) {
        if (Array.isArray(t) && Number.isFinite(t[0]) && Number.isFinite(t[1])) {
          this.effects.push(new ProjectileEffect(ox, oy, t[0], t[1], GOLD));
        }
      }
    } else if (spell === 'tap') {
      const tx = (Array.isArray(hits) && hits[0] && Number.isFinite(hits[0].x))
        ? hits[0].x : ox + 200;
      const ty = (Array.isArray(hits) && hits[0] && Number.isFinite(hits[0].y))
        ? hits[0].y : oy;
      this.effects.push(new ProjectileEffect(ox, oy, tx, ty, '#7dffa6'));
    }
    // 'shield' has no transient effect — Caster renders the persistent ring.

    // Hit-spark particles
    if (this.particles && Array.isArray(hits)) {
      for (const h of hits) {
        if (h && Number.isFinite(h.x) && Number.isFinite(h.y)) {
          this.particles.burst(h.x, h.y, 16, MAGENTA);
        }
      }
    }
  }

  update(dt) {
    for (const e of this.effects) e.update(dt);
    if (this.effects.length) {
      this.effects = this.effects.filter(e => !e.dead);
    }
  }

  draw(ctx) {
    for (const e of this.effects) e.draw(ctx);
  }
}
