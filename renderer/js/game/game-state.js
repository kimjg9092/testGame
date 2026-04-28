'use strict';

import { Enemy } from './enemy.js';
import { levelForScore } from './level.js';

const SPAWN_INTERVAL_S = 1.2;
const MAX_ENEMIES = 24;
const CORE_RADIUS = 36;

export const MAX_MANA = 100;
export const MANA_REGEN_PER_S = 7;
export const SLOW_FACTOR = 0.25;

export class GameState {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.enemies = [];
    this.score = 0;
    this.gauge = 0;
    this.mana = MAX_MANA;
    this.shieldUntil = 0;          // monotonic time (performance.now ms)
    this.slowUntil = 0;
    this.coreHp = 1;
    this.maxCoreHp = 1;
    this.level = 1;
    this.atkMul = 1.0;
    this.gameOver = false;

    this._lastSpawn = performance.now();
    this._nextId = 1;
    this._applyLevel(levelForScore(0), { resetHp: true });
  }

  get cx() { return this.width / 2; }
  get cy() { return this.height / 2; }
  get shielded() { return performance.now() < this.shieldUntil; }
  get slowed() { return performance.now() < this.slowUntil; }
  get shieldRemaining() { return Math.max(0, (this.shieldUntil - performance.now()) / 1000); }
  get slowRemaining() { return Math.max(0, (this.slowUntil - performance.now()) / 1000); }

  setSize(w, h) {
    if (Number.isFinite(w) && Number.isFinite(h) && w >= 240 && h >= 320) {
      this.width = w; this.height = h;
    }
  }

  reset() {
    this.enemies.length = 0;
    this.score = 0;
    this.gauge = 0;
    this.mana = MAX_MANA;
    this.shieldUntil = 0;
    this.slowUntil = 0;
    this.gameOver = false;
    this._lastSpawn = performance.now();
    this._nextId = 1;
    this._applyLevel(levelForScore(0), { resetHp: true });
  }

  hasMana(cost) { return Number.isFinite(cost) && cost >= 0 && this.mana + 1e-6 >= cost; }
  trySpendMana(cost) {
    if (!this.hasMana(cost)) return false;
    this.mana = Math.max(0, this.mana - cost);
    return true;
  }

  activateShield(durationS) {
    if (Number.isFinite(durationS) && durationS > 0) {
      this.shieldUntil = Math.max(this.shieldUntil, performance.now() + durationS * 1000);
    }
  }
  applySlow(durationS) {
    if (Number.isFinite(durationS) && durationS > 0) {
      this.slowUntil = Math.max(this.slowUntil, performance.now() + durationS * 1000);
    }
  }
  clearSlow() { this.slowUntil = 0; }

  tick(dt) {
    if (this.gameOver) return;
    if (!Number.isFinite(dt) || dt <= 0) return;

    const now = performance.now();

    if (this.mana < MAX_MANA) {
      this.mana = Math.min(MAX_MANA, this.mana + MANA_REGEN_PER_S * dt);
    }

    if ((now - this._lastSpawn) >= SPAWN_INTERVAL_S * 1000
        && this.enemies.length < MAX_ENEMIES) {
      this._spawnOne();
      this._lastSpawn = now;
    }

    const shielded = this.shielded;
    const movementDt = dt * (this.slowed ? SLOW_FACTOR : 1.0);
    for (const e of this.enemies) {
      e.step(movementDt, this.cx, this.cy);
      if (e.alive && Math.hypot(e.x - this.cx, e.y - this.cy) <= CORE_RADIUS) {
        e.alive = false;
        if (shielded) {
          this.score += 50;
          this.gauge = Math.min(1, this.gauge + 0.04);
        } else {
          this.coreHp -= 1;
          if (this.coreHp <= 0) {
            this.coreHp = 0;
            this.gameOver = true;
          }
        }
      }
    }

    // prune dead enemies in place
    let w = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      if (this.enemies[i].alive) this.enemies[w++] = this.enemies[i];
    }
    this.enemies.length = w;
  }

  _spawnOne() {
    const edge = Math.floor(Math.random() * 4);
    let x, y;
    if (edge === 0) { x = Math.random() * this.width; y = -20; }
    else if (edge === 1) { x = this.width + 20; y = Math.random() * this.height; }
    else if (edge === 2) { x = Math.random() * this.width; y = this.height + 20; }
    else { x = -20; y = Math.random() * this.height; }
    const sizes = [12, 14, 18];
    const hps = [1, 1, 2];
    const shapes = [3, 4, 6];
    this.enemies.push(new Enemy({
      id: this._nextId++,
      x, y,
      r: sizes[Math.floor(Math.random() * sizes.length)],
      hp: hps[Math.floor(Math.random() * hps.length)],
      speed: 50 + Math.random() * 40,
      shape: shapes[Math.floor(Math.random() * shapes.length)],
    }));
  }

  applyHits(hits) {
    if (this.gameOver) return 0;
    let total = 0;
    const byId = new Map();
    for (const e of this.enemies) byId.set(e.id, e);
    for (const h of hits) {
      const e = byId.get(h.id);
      if (e == null) continue;
      const applied = e.damage(h.dmg);
      total += applied;
      if (!e.alive) {
        this.score += 100;
        this.gauge = Math.min(1, this.gauge + 0.08);
      }
    }
    if (total > 0) this._maybeLevelUp();
    return Math.round(total);
  }

  _maybeLevelUp() {
    const next = levelForScore(this.score);
    if (next.level === this.level) return;
    this._applyLevel(next, { resetHp: false });
  }

  _applyLevel(row, { resetHp }) {
    const prevMaxHp = this.maxCoreHp;
    this.level = row.level;
    this.atkMul = row.atkMul;
    this.maxCoreHp = row.coreHp;
    if (resetHp) {
      this.coreHp = row.coreHp;
    } else {
      // Heal by the gain in max HP so a level-up is meaningful but not full heal.
      const gained = Math.max(0, row.coreHp - prevMaxHp);
      this.coreHp = Math.min(row.coreHp, this.coreHp + gained);
    }
  }
}
