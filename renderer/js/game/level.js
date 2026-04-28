'use strict';

/**
 * Level / progression. Score climbs → level up → ATK & DEF scale.
 *
 *   ATK multiplier  →  applied to spell damage
 *   coreHp          →  number of enemy hits the caster can absorb before
 *                      game-over (replaces the old 1-hit core)
 *
 * Thresholds are cumulative score required to enter that level.
 */

export const LEVEL_TABLE = [
  // {level, scoreNeeded, atkMul, coreHp}
  { level: 1, scoreNeeded: 0,     atkMul: 1.00, coreHp: 1 },
  { level: 2, scoreNeeded: 500,   atkMul: 1.15, coreHp: 2 },
  { level: 3, scoreNeeded: 1500,  atkMul: 1.30, coreHp: 3 },
  { level: 4, scoreNeeded: 3500,  atkMul: 1.50, coreHp: 4 },
  { level: 5, scoreNeeded: 7500,  atkMul: 1.75, coreHp: 5 },
  { level: 6, scoreNeeded: 13000, atkMul: 2.00, coreHp: 6 },
  { level: 7, scoreNeeded: 22000, atkMul: 2.30, coreHp: 7 },
  { level: 8, scoreNeeded: 35000, atkMul: 2.65, coreHp: 8 },
  { level: 9, scoreNeeded: 55000, atkMul: 3.00, coreHp: 9 },
  { level: 10,scoreNeeded: 85000, atkMul: 3.50, coreHp: 10 },
];

export function levelForScore(score) {
  if (!Number.isFinite(score)) return LEVEL_TABLE[0];
  let entry = LEVEL_TABLE[0];
  for (const row of LEVEL_TABLE) {
    if (score >= row.scoreNeeded) entry = row;
    else break;
  }
  return entry;
}

export function nextLevel(currentLevel) {
  const idx = LEVEL_TABLE.findIndex(r => r.level === currentLevel);
  if (idx < 0 || idx >= LEVEL_TABLE.length - 1) return null;
  return LEVEL_TABLE[idx + 1];
}
