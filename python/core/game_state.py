"""Authoritative game state.

Holds enemies, score, gauge, shield, mana. Tick advances movement, spawns
enemies, regenerates mana, and resolves caster collision. A live shield
kills incoming enemies on contact instead of triggering game-over. A slow
effect (set while the player is inputting the cast-sequence) reduces
enemy travel speed so the input window is fair.
"""

from __future__ import annotations

import math
import random
import time
from dataclasses import dataclass, field
from typing import Iterable

from core.enemy import Enemy
from utils.logger import get_logger

LOG = get_logger(__name__)

DEFAULT_W = 1280
DEFAULT_H = 720
SPAWN_INTERVAL_S = 1.2
MAX_ENEMIES = 24
CORE_RADIUS = 36.0

MAX_MANA = 100.0
MANA_REGEN_PER_S = 7.0   # full bar in ~14s
SLOW_FACTOR = 0.25       # enemies travel at 25% speed while slowed


@dataclass
class GameState:
    width: int = DEFAULT_W
    height: int = DEFAULT_H
    enemies: list[Enemy] = field(default_factory=list)
    score: int = 0
    gauge: float = 0.0
    mana: float = MAX_MANA
    game_over: bool = False
    shield_until: float = 0.0
    slow_until: float = 0.0
    _last_spawn: float = field(default_factory=lambda: time.monotonic())
    _next_id: int = 1
    _rng: random.Random = field(default_factory=random.Random)

    @property
    def cx(self) -> float:
        return self.width / 2.0

    @property
    def cy(self) -> float:
        return self.height / 2.0

    def set_size(self, w: int, h: int) -> None:
        if not (isinstance(w, int) and isinstance(h, int)):
            LOG.error(
                "[game_state.py] [set_size] expected ints, got %s/%s.",
                type(w).__name__, type(h).__name__,
            )
            return
        if not (320 <= w <= 7680 and 240 <= h <= 4320):
            LOG.error(
                "[game_state.py] [set_size] dimensions out of range: %dx%d. "
                "Hint: must be 320..7680 by 240..4320.", w, h,
            )
            return
        self.width = w
        self.height = h

    @property
    def shielded(self) -> bool:
        return time.monotonic() < self.shield_until

    @property
    def slowed(self) -> bool:
        return time.monotonic() < self.slow_until

    def shield_remaining(self) -> float:
        return max(0.0, self.shield_until - time.monotonic())

    def slow_remaining(self) -> float:
        return max(0.0, self.slow_until - time.monotonic())

    def activate_shield(self, duration: float) -> None:
        if not (isinstance(duration, (int, float)) and math.isfinite(duration) and duration > 0):
            LOG.warning(
                "[game_state.py] [activate_shield] invalid duration=%r ignored.", duration,
            )
            return
        self.shield_until = time.monotonic() + float(duration)

    def apply_slow(self, duration: float) -> None:
        """Extend the slow effect to at least `duration` seconds from now."""
        if not (isinstance(duration, (int, float)) and math.isfinite(duration) and duration > 0):
            LOG.warning(
                "[game_state.py] [apply_slow] invalid duration=%r ignored. "
                "Hint: pass a positive finite number of seconds.", duration,
            )
            return
        self.slow_until = max(self.slow_until, time.monotonic() + float(duration))

    def clear_slow(self) -> None:
        self.slow_until = 0.0

    def has_mana(self, cost: float) -> bool:
        if not (isinstance(cost, (int, float)) and math.isfinite(cost) and cost >= 0):
            return False
        return self.mana + 1e-6 >= float(cost)

    def try_spend_mana(self, cost: float) -> bool:
        """Spend `cost` mana atomically. Returns False if insufficient/invalid."""
        if not (isinstance(cost, (int, float)) and math.isfinite(cost) and cost >= 0):
            LOG.warning(
                "[game_state.py] [try_spend_mana] invalid cost=%r refused.", cost,
            )
            return False
        if self.mana + 1e-6 < float(cost):
            return False
        self.mana = max(0.0, self.mana - float(cost))
        return True

    def reset(self) -> None:
        self.enemies.clear()
        self.score = 0
        self.gauge = 0.0
        self.mana = MAX_MANA
        self.game_over = False
        self.shield_until = 0.0
        self.slow_until = 0.0
        self._last_spawn = time.monotonic()
        self._next_id = 1

    def tick(self, dt: float) -> None:
        if self.game_over:
            return
        if not (math.isfinite(dt) and dt > 0):
            return

        now = time.monotonic()

        if self.mana < MAX_MANA:
            self.mana = min(MAX_MANA, self.mana + MANA_REGEN_PER_S * dt)

        if (now - self._last_spawn) >= SPAWN_INTERVAL_S and len(self.enemies) < MAX_ENEMIES:
            self._spawn_one()
            self._last_spawn = now

        shielded = self.shielded
        movement_dt = dt * (SLOW_FACTOR if self.slowed else 1.0)
        for e in self.enemies:
            e.step(movement_dt, self.cx, self.cy)
            if e.alive and math.hypot(e.x - self.cx, e.y - self.cy) <= CORE_RADIUS:
                if shielded:
                    e.alive = False
                    self.score += 50
                    self.gauge = min(1.0, self.gauge + 0.04)
                else:
                    e.alive = False
                    self.game_over = True
                    LOG.info("[game_state.py] [tick] core breached by enemy id=%d", e.id)

        self.enemies = [e for e in self.enemies if e.alive]

    def _spawn_one(self) -> None:
        edge = self._rng.randint(0, 3)
        if edge == 0:
            x = self._rng.uniform(0, self.width); y = -20.0
        elif edge == 1:
            x = self.width + 20.0; y = self._rng.uniform(0, self.height)
        elif edge == 2:
            x = self._rng.uniform(0, self.width); y = self.height + 20.0
        else:
            x = -20.0; y = self._rng.uniform(0, self.height)

        e = Enemy(
            id=self._next_id,
            x=x, y=y,
            r=self._rng.choice([12.0, 14.0, 18.0]),
            hp=self._rng.choice([1.0, 1.0, 2.0]),
            speed=self._rng.uniform(50.0, 90.0),
            shape=self._rng.choice([3, 4, 6]),
        )
        self._next_id += 1
        self.enemies.append(e)

    def apply_pattern_hits(self, hits: Iterable[tuple[int, float]]) -> int:
        if self.game_over:
            return 0
        by_id = {e.id: e for e in self.enemies}
        total = 0.0
        for eid, dmg in hits:
            e = by_id.get(eid)
            if e is None:
                continue
            applied = e.damage(dmg)
            total += applied
            if not e.alive:
                self.score += 100
                self.gauge = min(1.0, self.gauge + 0.08)
        return int(round(total))

    def to_wire(self) -> dict:
        now = time.monotonic()
        return {
            "type": "state",
            "enemies": [e.to_wire() for e in self.enemies],
            "score": self.score,
            "gauge": round(self.gauge, 3),
            "mana": round(self.mana, 1),
            "max_mana": MAX_MANA,
            "game_over": self.game_over,
            "caster": [self.cx, self.cy],
            "shield_remaining": round(max(0.0, self.shield_until - now), 2),
            "slow_remaining": round(max(0.0, self.slow_until - now), 2),
            "width": self.width,
            "height": self.height,
        }
