'use strict';

/**
 * Pattern → Spell judgement. Mobile build runs this entirely in the WebView.
 *
 * Spell mapping (final):
 *   beam        — long thin stroke (line)
 *   shockwave   — closed circle / smooth blob
 *   projectile  — closed sharp polygon (triangle/square)
 *   multibolt   — W-shape (open zigzag, ~3 corners alternating direction).
 *                 Homing bolts to the nearest 4 enemies.
 *   ultimate    — STAR (≥5 sharp corners). The signature super: damages
 *                 EVERY living enemy. Only spell that requires the cast
 *                 sequence (slow + numbered buttons in order).
 *   shield      — long curly open stroke. Temporary barrier.
 */

const MIN_PATH_LEN = 40.0;
const MAX_TARGETS_MULTIBOLT = 4;

const BASE_DMG = {
  beam: 1.0,
  shockwave: 0.7,
  projectile: 2.6,
  multibolt: 1.0,
  ultimate: 2.4,
  shield: 0.0,
};
const SPEED_MULT = 1.6;

export const MANA_COST = {
  beam: 18,
  shockwave: 28,
  projectile: 22,
  multibolt: 38,
  ultimate: 65,
  shield: 30,
};

export function manaCostFor(label) {
  if (typeof label !== 'string') return 0;
  return MANA_COST[label] || 0;
}

// Only the ultimate uses the cast-sequence gate now.
export function requiresSequence(label) {
  return label === 'ultimate';
}

const BEAM_THICKNESS = 28.0;
const BEAM_MAX_LEN = 4000.0;
const SHOCKWAVE_MIN_R = 90.0;
const SHOCKWAVE_MAX_R = 420.0;
const SHIELD_DURATION_S = 3.0;

// --- stroke statistics ------------------------------------------------------

function stats(points) {
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  let path = 0, corners = 0, sumX = 0, sumY = 0, n = 0;
  let prevAngle = null;
  // collect sign of cross product at each corner so we can detect zigzag
  const cornerSigns = [];

  for (let i = 0; i < points.length; i++) {
    const x = +points[i][0], y = +points[i][1];
    if (x < minx) minx = x;
    if (y < miny) miny = y;
    if (x > maxx) maxx = x;
    if (y > maxy) maxy = y;
    sumX += x; sumY += y; n++;
    if (i > 0) {
      const px = +points[i - 1][0], py = +points[i - 1][1];
      const dx = x - px, dy = y - py;
      const seg = Math.hypot(dx, dy);
      path += seg;
      if (seg > 6.0) {
        const ang = Math.atan2(dy, dx);
        if (prevAngle !== null) {
          const delta = Math.abs(((ang - prevAngle + Math.PI) % (2 * Math.PI)) - Math.PI);
          if (delta > (50 * Math.PI / 180)) {
            corners++;
            const cross = Math.sin(ang - prevAngle);
            cornerSigns.push(cross >= 0 ? 1 : -1);
          }
        }
        prevAngle = ang;
      }
    }
  }
  return {
    path,
    minx, miny, maxx, maxy,
    corners,
    cornerSigns,
    cx: n ? sumX / n : 0,
    cy: n ? sumY / n : 0,
  };
}

function isClosed(points, s) {
  if (points.length < 4) return false;
  const sx = +points[0][0], sy = +points[0][1];
  const ex = +points[points.length - 1][0], ey = +points[points.length - 1][1];
  const gap = Math.hypot(ex - sx, ey - sy);
  const diag = Math.hypot(
    Math.max(1, s.maxx - s.minx),
    Math.max(1, s.maxy - s.miny),
  );
  return gap < diag * 0.30;
}

function isAlternating(signs) {
  if (signs.length < 2) return false;
  for (let i = 1; i < signs.length; i++) {
    if (signs[i] === signs[i - 1]) return false;
  }
  return true;
}

function classify(points, s) {
  if (s.path < MIN_PATH_LEN) return 'tap';
  const w = Math.max(1, s.maxx - s.minx);
  const h = Math.max(1, s.maxy - s.miny);
  const aspect = Math.max(w, h) / Math.min(w, h);
  const closed = isClosed(points, s);

  // 1) Long thin → beam
  if (aspect > 3.0 && s.corners <= 1) return 'beam';

  // 2) Star (≥5 sharp corners) → ULTIMATE
  if (s.corners >= 5) return 'ultimate';

  // 3) W-shape: open, 3-4 corners, alternating direction, wider than tall.
  if (!closed && s.corners >= 3 && s.corners <= 4
      && w >= h * 1.1 && isAlternating(s.cornerSigns)) {
    return 'multibolt';
  }

  // 4) Closed sharp polygon (triangle/square) → projectile
  if (closed && s.corners >= 2 && s.corners <= 5) return 'projectile';

  // 5) Closed smooth → shockwave
  if (closed && s.corners <= 1 && aspect < 1.7) return 'shockwave';

  // 6) Long curly open → shield
  if (!closed && s.path > 2.4 * (w + h)) return 'shield';

  return 'beam';
}

// --- per-spell hit detection ------------------------------------------------

function hitBeam(enemies, ox, oy, dx, dy) {
  const dLen = Math.hypot(dx, dy);
  if (dLen < 1e-6) return [];
  const nx = dx / dLen, ny = dy / dLen;
  const out = [];
  for (const e of enemies) {
    if (!e.alive) continue;
    const ex = e.x - ox, ey = e.y - oy;
    const t = ex * nx + ey * ny;
    if (t < 0 || t > BEAM_MAX_LEN) continue;
    const perp = Math.abs(ex * (-ny) + ey * nx);
    if (perp <= BEAM_THICKNESS + (e.r || 14)) out.push(e);
  }
  return out;
}

function hitShockwave(enemies, ox, oy, radius) {
  return enemies.filter(e =>
    e.alive && Math.hypot(e.x - ox, e.y - oy) <= radius + (e.r || 14),
  );
}

function hitProjectile(enemies, ox, oy, dx, dy) {
  const cands = hitBeam(enemies, ox, oy, dx, dy);
  if (cands.length === 0) return [];
  cands.sort((a, b) => Math.hypot(a.x - ox, a.y - oy) - Math.hypot(b.x - ox, b.y - oy));
  return [cands[0]];
}

function hitMultibolt(enemies, ox, oy) {
  const alive = enemies.filter(e => e.alive);
  alive.sort((a, b) => Math.hypot(a.x - ox, a.y - oy) - Math.hypot(b.x - ox, b.y - oy));
  return alive.slice(0, MAX_TARGETS_MULTIBOLT);
}

function hitUltimate(enemies) {
  return enemies.filter(e => e.alive);
}

// --- entry ------------------------------------------------------------------

/**
 * @param {{points:number[][], speed:number}} payload
 * @param {Array} enemies  live game enemies (mutated by caller, not here)
 * @param {[number,number]} origin   caster (x, y)
 * @param {number} atkMul    level-scaled attack multiplier
 */
export function judge(payload, enemies, origin, atkMul = 1.0) {
  if (payload == null || !Array.isArray(payload.points) || payload.points.length < 2) {
    return { label: 'invalid', spell: null, geometry: {}, hits: [], totalDmg: 0 };
  }
  let speed = +payload.speed;
  if (!Number.isFinite(speed)) speed = 0;
  speed = Math.max(0, Math.min(1, speed));

  const s = stats(payload.points);
  const label = classify(payload.points, s);
  if (label === 'tap' || label === 'invalid') {
    return { label, spell: null, geometry: {}, hits: [], totalDmg: 0 };
  }

  const ox = +origin[0], oy = +origin[1];
  let geometry = {};
  let targets = [];

  if (label === 'beam') {
    const sx = +payload.points[0][0], sy = +payload.points[0][1];
    const ex = +payload.points[payload.points.length - 1][0];
    const ey = +payload.points[payload.points.length - 1][1];
    let dx = ex - sx, dy = ey - sy;
    if (Math.hypot(dx, dy) < 1e-3) { dx = 1; dy = 0; }
    geometry = { direction: [dx, dy] };
    targets = hitBeam(enemies, ox, oy, dx, dy);
  } else if (label === 'shockwave') {
    const n = payload.points.length;
    let avg = 0;
    for (const p of payload.points) avg += Math.hypot(p[0] - s.cx, p[1] - s.cy);
    avg = avg / Math.max(1, n);
    const radius = Math.max(SHOCKWAVE_MIN_R, Math.min(SHOCKWAVE_MAX_R, avg * 2.2));
    geometry = { radius };
    targets = hitShockwave(enemies, ox, oy, radius);
  } else if (label === 'projectile') {
    let dx = s.cx - ox, dy = s.cy - oy;
    if (Math.hypot(dx, dy) < 1e-3) { dx = 1; dy = 0; }
    geometry = { direction: [dx, dy] };
    targets = hitProjectile(enemies, ox, oy, dx, dy);
  } else if (label === 'multibolt') {
    targets = hitMultibolt(enemies, ox, oy);
    geometry = { targets: targets.map(t => [t.x, t.y]) };
  } else if (label === 'ultimate') {
    targets = hitUltimate(enemies);
    geometry = { targets: targets.map(t => [t.x, t.y]) };
  } else if (label === 'shield') {
    geometry = { duration: SHIELD_DURATION_S };
    targets = [];
  }

  const base = BASE_DMG[label] || 0.8;
  const dmgPerHit = base * (1 + speed * SPEED_MULT) * atkMul;
  const hits = targets.map(t => ({
    id: t.id, x: t.x, y: t.y, dmg: dmgPerHit,
  }));
  return {
    label,
    spell: label,
    geometry,
    hits,
    totalDmg: dmgPerHit * hits.length,
  };
}
