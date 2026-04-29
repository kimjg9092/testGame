'use strict';

import { Enemy, ENEMY_KINDS } from './enemy.js';
import { levelForScore } from './level.js';

const SPAWN_INTERVAL_BASE_S = 1.2;
const SPAWN_INTERVAL_MIN_S = 0.40;
const SPAWN_PER_LEVEL_REDUCTION = 0.08;
const MAX_ENEMIES_BASE = 18;
const MAX_ENEMIES_PER_LEVEL = 2;
const MAX_ENEMIES_CAP = 40;
const CORE_RADIUS = 36;

export const MAX_MANA = 100;
export const MANA_REGEN_PER_S = 10;     // bumped from 7 — taps stay free, spells used more often
export const SLOW_FACTOR = 0.25;

const COMBO_WINDOW_MS = 2000;
const COMBO_MAX = 20;
const COMBO_SCORE_PER_STEP = 0.10;     // +10% score per combo step
const COMBO_SCORE_CAP_MUL = 3.0;

const TAP_RANGE_PX = 36;
const TAP_BASE_DMG = 1.0;
const TAP_COOLDOWN_MS = 150;

// Spawn weight tables. Mana orbs are common early so the player can build
// up a mana pool; tanks/fast units appear more as level scales.
function spawnWeights(level) {
  const lv = Math.max(1, level | 0);
  return {
    standard: 60,
    fast:     10 + Math.min(20, lv * 2),
    tank:      8 + Math.min(20, lv * 2),
    mana_orb: Math.max(8, 18 - lv),
  };
}

function pickKindByWeight(rng, weights) {
  let total = 0;
  for (const k in weights) total += weights[k];
  let pick = rng() * total;
  for (const k in weights) {
    pick -= weights[k];
    if (pick <= 0) return k;
  }
  return 'standard';
}

export class GameState {
  constructor(width, height, opts = {}) {
    this.width = width;
    this.height = height;
    this.enemies = [];
    this.score = 0;
    this.gauge = 0;
    this.mana = MAX_MANA;
    this.shieldUntil = 0;
    this.slowUntil = 0;
    this.coreHp = 1;
    this.maxCoreHp = 1;
    this.level = 1;
    this.atkMul = 1.0;
    this.gameOver = false;

    this.combo = 0;
    this.lastKillAt = 0;

    this._tapCooldownUntil = 0;
    this._lastSpawn = performance.now();
    this._nextId = 1;
    this._rng = typeof opts.rng === 'function' ? opts.rng : Math.random;

    // Optional callbacks for UI feedback (floating text, FX). Caller wires.
    this.onKill = typeof opts.onKill === 'function' ? opts.onKill : () => {};
    this.onHit = typeof opts.onHit === 'function' ? opts.onHit : () => {};
    this.onMana = typeof opts.onMana === 'function' ? opts.onMana : () => {};
    this.onLevelUp = typeof opts.onLevelUp === 'function' ? opts.onLevelUp : () => {};

    this._applyLevel(levelForScore(0), { resetHp: true });
  }

  get cx() { return this.width / 2; }
  get cy() { return this.height / 2; }
  get shielded() { return performance.now() < this.shieldUntil; }
  get slowed() { return performance.now() < this.slowUntil; }
  get shieldRemaining() { return Math.max(0, (this.shieldUntil - performance.now()) / 1000); }
  get slowRemaining() { return Math.max(0, (this.slowUntil - performance.now()) / 1000); }
  get comboMultiplier() {
    if (this.combo <= 1) return 1;
    return Math.min(COMBO_SCORE_CAP_MUL, 1 + (this.combo - 1) * COMBO_SCORE_PER_STEP);
  }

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
    this.combo = 0;
    this.lastKillAt = 0;
    this._tapCooldownUntil = 0;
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
  giveMana(amount) {
    if (!Number.isFinite(amount) || amount <= 0) return 0;
    const before = this.mana;
    this.mana = Math.min(MAX_MANA, this.mana + amount);
    return this.mana - before;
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

  _spawnIntervalS() {
    return Math.max(
      SPAWN_INTERVAL_MIN_S,
      SPAWN_INTERVAL_BASE_S - this.level * SPAWN_PER_LEVEL_REDUCTION,
    );
  }
  _maxEnemies() {
    return Math.min(MAX_ENEMIES_CAP, MAX_ENEMIES_BASE + this.level * MAX_ENEMIES_PER_LEVEL);
  }

  tick(dt) {
    if (this.gameOver) return;
    if (!Number.isFinite(dt) || dt <= 0) return;

    const now = performance.now();

    if (this.mana < MAX_MANA) {
      this.mana = Math.min(MAX_MANA, this.mana + MANA_REGEN_PER_S * dt);
    }

    if ((now - this._lastSpawn) >= this._spawnIntervalS() * 1000
        && this.enemies.length < this._maxEnemies()) {
      this._spawnOne();
      this._lastSpawn = now;
    }

    // Decay combo if too long since last kill.
    if (this.combo > 0 && (now - this.lastKillAt) > COMBO_WINDOW_MS) {
      this.combo = 0;
    }

    const shielded = this.shielded;
    const movementDt = dt * (this.slowed ? SLOW_FACTOR : 1.0);
    for (const e of this.enemies) {
      e.step(movementDt, this.cx, this.cy);
      if (e.alive && Math.hypot(e.x - this.cx, e.y - this.cy) <= CORE_RADIUS) {
        e.alive = false;
        if (e.contactDmg <= 0) {
          // Mana orb reaches core: silently disappears, no damage.
          continue;
        }
        if (shielded) {
          this._addScore(50);
          this.gauge = Math.min(1, this.gauge + 0.04);
        } else {
          this.coreHp -= e.contactDmg;
          if (this.coreHp <= 0) {
            this.coreHp = 0;
            this.gameOver = true;
          }
        }
      }
    }

    // prune dead in place
    let w = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      if (this.enemies[i].alive) this.enemies[w++] = this.enemies[i];
    }
    this.enemies.length = w;
  }

  _spawnOne() {
    const edge = Math.floor(this._rng() * 4);
    let x, y;
    if (edge === 0) { x = this._rng() * this.width; y = -20; }
    else if (edge === 1) { x = this.width + 20; y = this._rng() * this.height; }
    else if (edge === 2) { x = this._rng() * this.width; y = this.height + 20; }
    else { x = -20; y = this._rng() * this.height; }
    const kind = pickKindByWeight(this._rng, spawnWeights(this.level));
    this.enemies.push(new Enemy({ id: this._nextId++, x, y, kind }));
  }

  /**
   * Apply spell hits. Returns {totalApplied, killed:[{x,y,kind}], hits:[{x,y,dmg,killed}]}.
   * Caller can use these to spawn FX / floating text.
   */
  applyHits(hits) {
    if (this.gameOver) return { totalApplied: 0, killed: [], hits: [] };
    let total = 0;
    const byId = new Map();
    for (const e of this.enemies) byId.set(e.id, e);
    const killed = [];
    const hitDetails = [];
    for (const h of hits) {
      const e = byId.get(h.id);
      if (e == null) continue;
      const applied = e.damage(h.dmg);
      total += applied;
      const killedNow = !e.alive;
      hitDetails.push({ x: e.x, y: e.y, dmg: applied, killed: killedNow });
      this.onHit(e.x, e.y, applied);
      if (killedNow) {
        this._registerKill(e);
        killed.push({ x: e.x, y: e.y, kind: e.kind });
      }
    }
    if (total > 0) this._maybeLevelUp();
    return { totalApplied: Math.round(total), killed, hits: hitDetails };
  }

  /**
   * Free single-target tap shot. Returns the targeted enemy (or null).
   * Respects a small cooldown to prevent spam taps.
   */
  tapShoot(x, y) {
    if (this.gameOver) return null;
    const now = performance.now();
    if (now < this._tapCooldownUntil) return null;
    this._tapCooldownUntil = now + TAP_COOLDOWN_MS;

    let target = null;
    let bestD = TAP_RANGE_PX;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - x, e.y - y) - (e.r || 12);
      if (d < bestD) { bestD = d; target = e; }
    }
    if (target == null) return null;

    const dmg = TAP_BASE_DMG * this.atkMul;
    const applied = target.damage(dmg);
    this.onHit(target.x, target.y, applied);
    if (!target.alive) this._registerKill(target);
    return target;
  }

  _registerKill(enemy) {
    const now = performance.now();
    if ((now - this.lastKillAt) <= COMBO_WINDOW_MS) {
      this.combo = Math.min(COMBO_MAX, this.combo + 1);
    } else {
      this.combo = 1;
    }
    this.lastKillAt = now;

    if (enemy.manaReward > 0) {
      const gained = this.giveMana(enemy.manaReward);
      this.onMana(enemy.x, enemy.y, gained);
    }
    this._addScore(enemy.scoreReward);
    this.gauge = Math.min(1, this.gauge + 0.06);
    this.onKill(enemy.x, enemy.y, enemy.kind, this.combo);
  }

  _addScore(base) {
    const gained = Math.round(base * this.comboMultiplier);
    this.score += gained;
    this._maybeLevelUp();
  }

  _maybeLevelUp() {
    const next = levelForScore(this.score);
    if (next.level === this.level) return;
    const prev = this.level;
    this._applyLevel(next, { resetHp: false });
    if (next.level > prev) this.onLevelUp(next.level, this.cx, this.cy);
  }

  _applyLevel(row, { resetHp }) {
    const prevMaxHp = this.maxCoreHp;
    this.level = row.level;
    this.atkMul = row.atkMul;
    this.maxCoreHp = row.coreHp;
    if (resetHp) {
      this.coreHp = row.coreHp;
    } else {
      const gained = Math.max(0, row.coreHp - prevMaxHp);
      this.coreHp = Math.min(row.coreHp, this.coreHp + gained);
    }
  }
}

export { ENEMY_KINDS };
