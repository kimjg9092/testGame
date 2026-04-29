'use strict';

/**
 * Enemy entity with kind-based behavior.
 *
 * Kinds:
 *   'standard'  — hex, baseline HP / speed / score (100)
 *   'fast'      — triangle, 1 HP, fast, score 100
 *   'tank'      — square, 3 HP, slow, score 200
 *   'mana_orb'  — small filled circle, 1 HP, slow drift. NO contact damage
 *                 (vanishes on reaching the core), gives +25 MP on kill,
 *                 score 50.
 */

export const ENEMY_KINDS = {
  standard: { r: 14, hp: 1, speed: 70,  shape: 6, score: 100, dmg: 1, manaReward: 0,  color: '#ff5a8a' },
  fast:     { r: 11, hp: 1, speed: 150, shape: 3, score: 100, dmg: 1, manaReward: 0,  color: '#ffaa44' },
  tank:     { r: 20, hp: 3, speed: 38,  shape: 4, score: 200, dmg: 1, manaReward: 0,  color: '#cc3344' },
  mana_orb: { r: 10, hp: 1, speed: 32,  shape: 0, score: 50,  dmg: 0, manaReward: 25, color: '#5fa8ff' },
};

export class Enemy {
  constructor({ id, x, y, kind = 'standard' }) {
    const proto = ENEMY_KINDS[kind] || ENEMY_KINDS.standard;
    this.id = id | 0;
    this.x = +x;
    this.y = +y;
    this.kind = kind in ENEMY_KINDS ? kind : 'standard';
    this.r = proto.r;
    this.hp = proto.hp;
    this.maxHp = proto.hp;
    this.speed = proto.speed;
    this.shape = proto.shape;
    this.color = proto.color;
    this.scoreReward = proto.score;
    this.contactDmg = proto.dmg;
    this.manaReward = proto.manaReward;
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
