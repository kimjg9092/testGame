"""Pattern → Spell judgement.

The drawn stroke is classified into one of five spells. Each spell has its
own geometric hit test originating from the *caster* (not the drawn area):

    beam        — straight line in the stroke's principal direction; pierces
                  all enemies along an infinite ray with thickness.
    shockwave   — closed circle/curve; expanding ring centered on the caster.
    projectile  — closed triangle/sharp polygon; single focused shot toward
                  the stroke's centroid; high damage to the first enemy hit.
    multibolt   — star (≥6 sharp corners); homing bolts to the N nearest
                  living enemies.
    shield      — open curl/spiral; activates a temporary barrier around the
                  caster (no direct damage, but consumes incoming enemies).

Damage scales with stroke speed (renderer normalizes 0..1).
"""

from __future__ import annotations

import math
from typing import Any, Iterable

from utils.logger import get_logger

LOG = get_logger(__name__)

MIN_PATH_LEN = 40.0          # below → 'tap', no spell
MAX_TARGETS_MULTIBOLT = 4

# Per-spell base damage (before speed multiplier)
BASE_DMG = {
    "beam": 1.0,
    "shockwave": 0.7,
    "projectile": 2.6,
    "multibolt": 1.0,
    "shield": 0.0,
}
SPEED_MULT = 1.6  # final = base * (1 + speed * SPEED_MULT)

# Per-spell mana cost. Charged on successful sequence completion only.
MANA_COST = {
    "beam": 18.0,
    "shockwave": 28.0,
    "projectile": 22.0,
    "multibolt": 38.0,
    "shield": 30.0,
}


def mana_cost_for(label: str) -> float:
    """Return the mana cost for a spell label, or 0.0 for non-spells."""
    if not isinstance(label, str):
        return 0.0
    return float(MANA_COST.get(label, 0.0))


# Spells that require the cast-sequence gate. Single-target / directional
# spells fire instantly (mana-only); only the area-of-effect spells force
# the player through the slow + ordered-button challenge.
AOE_SPELLS = frozenset({"shockwave", "multibolt"})


def requires_sequence(label: str) -> bool:
    return isinstance(label, str) and label in AOE_SPELLS

# Geometry tuning
BEAM_THICKNESS = 28.0
BEAM_MAX_LEN = 4000.0
SHOCKWAVE_MIN_R = 90.0
SHOCKWAVE_MAX_R = 420.0
SHIELD_DURATION_S = 3.0


# ---------------------------------------------------------------------------
# stroke statistics
# ---------------------------------------------------------------------------


def _stats(points: list[list[float]]) -> dict[str, float]:
    minx = miny = math.inf
    maxx = maxy = -math.inf
    path = 0.0
    corners = 0
    sum_x = sum_y = 0.0
    n = 0
    prev_angle: float | None = None
    for i, p in enumerate(points):
        x, y = float(p[0]), float(p[1])
        if x < minx: minx = x
        if y < miny: miny = y
        if x > maxx: maxx = x
        if y > maxy: maxy = y
        sum_x += x; sum_y += y; n += 1
        if i > 0:
            px, py = float(points[i - 1][0]), float(points[i - 1][1])
            dx, dy = x - px, y - py
            seg = math.hypot(dx, dy)
            path += seg
            if seg > 6.0:
                ang = math.atan2(dy, dx)
                if prev_angle is not None:
                    delta = abs(((ang - prev_angle + math.pi) % (2 * math.pi)) - math.pi)
                    if delta > math.radians(50):
                        corners += 1
                prev_angle = ang
    cx = sum_x / n if n else 0.0
    cy = sum_y / n if n else 0.0
    return {
        "path": path,
        "minx": minx, "miny": miny, "maxx": maxx, "maxy": maxy,
        "corners": float(corners),
        "cx": cx, "cy": cy,
    }


def _is_closed(points: list[list[float]], stats: dict[str, float]) -> bool:
    if len(points) < 4:
        return False
    sx, sy = float(points[0][0]), float(points[0][1])
    ex, ey = float(points[-1][0]), float(points[-1][1])
    gap = math.hypot(ex - sx, ey - sy)
    diag = math.hypot(
        max(1.0, stats["maxx"] - stats["minx"]),
        max(1.0, stats["maxy"] - stats["miny"]),
    )
    return gap < diag * 0.30


def _classify(points: list[list[float]], stats: dict[str, float]) -> str:
    path = stats["path"]
    if path < MIN_PATH_LEN:
        return "tap"
    w = max(1.0, stats["maxx"] - stats["minx"])
    h = max(1.0, stats["maxy"] - stats["miny"])
    aspect = max(w, h) / min(w, h)
    corners = int(stats["corners"])
    closed = _is_closed(points, stats)

    # 1) Long thin stroke → beam
    if aspect > 3.0 and corners <= 1:
        return "beam"

    # 2) Many sharp corners → multibolt (star)
    if corners >= 6:
        return "multibolt"

    # 3) Closed sharp polygon → projectile (triangle / square treated as pierce)
    if closed and 2 <= corners <= 5:
        return "projectile"

    # 4) Closed smooth shape → shockwave
    if closed and corners <= 1 and aspect < 1.7:
        return "shockwave"

    # 5) Long curly open stroke → shield
    if not closed and path > 2.4 * (w + h):
        return "shield"

    # default: beam (single decisive strike)
    return "beam"


# ---------------------------------------------------------------------------
# per-spell hit detection (origin = caster position)
# ---------------------------------------------------------------------------


def _hit_beam(
    enemies: Iterable[Any], ox: float, oy: float, dx: float, dy: float,
) -> list[Any]:
    d_len = math.hypot(dx, dy)
    if d_len <= 1e-6:
        return []
    nx, ny = dx / d_len, dy / d_len
    out: list[Any] = []
    for e in enemies:
        if not getattr(e, "alive", False):
            continue
        ex, ey = e.x - ox, e.y - oy
        t = ex * nx + ey * ny
        if t < 0 or t > BEAM_MAX_LEN:
            continue
        perp = abs(ex * (-ny) + ey * nx)
        if perp <= BEAM_THICKNESS + getattr(e, "r", 14.0):
            out.append(e)
    return out


def _hit_shockwave(
    enemies: Iterable[Any], ox: float, oy: float, radius: float,
) -> list[Any]:
    return [
        e for e in enemies
        if getattr(e, "alive", False)
        and math.hypot(e.x - ox, e.y - oy) <= radius + getattr(e, "r", 14.0)
    ]


def _hit_projectile(
    enemies: Iterable[Any], ox: float, oy: float, dx: float, dy: float,
) -> list[Any]:
    candidates = _hit_beam(enemies, ox, oy, dx, dy)
    if not candidates:
        return []
    candidates.sort(key=lambda e: math.hypot(e.x - ox, e.y - oy))
    return [candidates[0]]


def _hit_multibolt(enemies: Iterable[Any], ox: float, oy: float) -> list[Any]:
    alive = [e for e in enemies if getattr(e, "alive", False)]
    alive.sort(key=lambda e: math.hypot(e.x - ox, e.y - oy))
    return alive[:MAX_TARGETS_MULTIBOLT]


# ---------------------------------------------------------------------------
# entry point
# ---------------------------------------------------------------------------


def judge(
    payload: dict[str, Any],
    enemies: list[Any],
    origin: tuple[float, float],
) -> dict[str, Any]:
    """Classify the stroke and compute spell + hits.

    Args:
        payload: validated draw_pattern envelope.
        enemies: list of Enemy (mutated state, not just snapshot).
        origin: caster (x, y).

    Returns:
        {
          "label": str,                     # spell name or 'tap'
          "spell": str | None,
          "geometry": dict,                 # spell-specific shape data
          "hits":  [{"id", "x", "y", "dmg"}],
          "total_dmg": float,
        }
    """
    if not isinstance(payload, dict):
        raise TypeError(
            "[pattern_judge.py] [judge] payload must be dict. "
            "Hint: validate envelope first."
        )
    if not (isinstance(origin, tuple) and len(origin) == 2):
        raise TypeError(
            "[pattern_judge.py] [judge] origin must be (x, y) tuple."
        )
    points = payload.get("points")
    if not isinstance(points, list) or len(points) < 2:
        return {"label": "invalid", "spell": None, "geometry": {}, "hits": [], "total_dmg": 0.0}

    speed = payload.get("speed", 0.0)
    if not isinstance(speed, (int, float)) or not math.isfinite(speed):
        speed = 0.0
    speed = max(0.0, min(1.0, float(speed)))

    s = _stats(points)
    label = _classify(points, s)
    if label in ("tap", "invalid"):
        return {"label": label, "spell": None, "geometry": {}, "hits": [], "total_dmg": 0.0}

    ox, oy = float(origin[0]), float(origin[1])

    # geometry derived from the stroke
    if label == "beam":
        # principal direction = first → last sample
        sx, sy = float(points[0][0]), float(points[0][1])
        ex, ey = float(points[-1][0]), float(points[-1][1])
        dx, dy = ex - sx, ey - sy
        if math.hypot(dx, dy) < 1e-3:
            dx, dy = 1.0, 0.0
        geometry = {"direction": [dx, dy]}
        targets = _hit_beam(enemies, ox, oy, dx, dy)

    elif label == "shockwave":
        # radius scales with the size of the drawn circle (and stroke speed)
        n = len(points)
        avg_r = sum(math.hypot(p[0] - s["cx"], p[1] - s["cy"]) for p in points) / max(1, n)
        radius = max(SHOCKWAVE_MIN_R, min(SHOCKWAVE_MAX_R, avg_r * 2.2))
        geometry = {"radius": radius}
        targets = _hit_shockwave(enemies, ox, oy, radius)

    elif label == "projectile":
        # caster → centroid of the drawn polygon
        dx, dy = s["cx"] - ox, s["cy"] - oy
        if math.hypot(dx, dy) < 1e-3:
            dx, dy = 1.0, 0.0
        geometry = {"direction": [dx, dy]}
        targets = _hit_projectile(enemies, ox, oy, dx, dy)

    elif label == "multibolt":
        targets = _hit_multibolt(enemies, ox, oy)
        geometry = {"targets": [[float(t.x), float(t.y)] for t in targets]}

    elif label == "shield":
        geometry = {"duration": SHIELD_DURATION_S}
        targets = []

    else:
        LOG.warning("[pattern_judge.py] [judge] unknown label %r — falling back.", label)
        geometry = {}
        targets = []

    base = BASE_DMG.get(label, 0.8)
    dmg_per_hit = base * (1.0 + speed * SPEED_MULT)
    hits = [
        {"id": int(t.id), "x": float(t.x), "y": float(t.y), "dmg": float(dmg_per_hit)}
        for t in targets
    ]
    total = float(dmg_per_hit) * len(hits)
    return {
        "label": label,
        "spell": label,
        "geometry": geometry,
        "hits": hits,
        "total_dmg": total,
    }
