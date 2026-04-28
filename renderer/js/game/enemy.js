'use strict';

/**
 * Enemy entity. Pure data + per-tick movement toward the caster (cx,cy).
 * Coordinates are in canvas pixel space.
 */

export class Enemy {
  constructor({ id, x, y, r, hp, speed, shape }) {
    this.id = id | 0;
    this.x = +x;
    this.y = +y;
    this.r = Number.isFinite(r) ? r : 14;
    this.hp = Number.isFinite(hp) && hp > 0 ? hp : 1;
    this.maxHp = this.hp;
    this.speed = Number.isFinite(speed) ? speed : 60;
    this.shape = (shape | 0) || 6;
    this.alive = true;
  }

  step(dt, tx, ty) {
    if (!this.alive) return;
    if (!Number.isFinite(dt) || !Number.isFinite(tx) || !Number.isFinite(ty)) return;
    const dx = tx - this.x;
    const dy = ty - this.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-6) return;
    const travel = this.speed * dt;
    if (travel >= dist) { this.x = tx; this.y = ty; }
    else { this.x += (dx / dist) * travel; this.y += (dy / dist) * travel; }
  }

  damage(amount) {
    if (!Number.isFinite(amount) || amount <= 0) return 0;
    const applied = Math.min(this.hp, amount);
    this.hp -= applied;
    if (this.hp <= 0) { this.hp = 0; this.alive = false; }
    return applied;
  }
}
