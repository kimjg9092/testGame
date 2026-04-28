"""Enemy entity — minimal data + per-tick movement.

Pure data model. No rendering, no IO. Coordinates are in renderer pixel space
(the renderer reports its canvas size on start_game; for Phase 1 we use a
fixed virtual size and trust the renderer to map). Movement is simple linear
travel toward the screen center.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

from utils.logger import get_logger

LOG = get_logger(__name__)


@dataclass
class Enemy:
    id: int
    x: float
    y: float
    r: float = 14.0
    hp: float = 1.0
    speed: float = 60.0  # pixels / second
    shape: int = 6       # polygon sides for the renderer (3=triangle, 6=hex…)
    alive: bool = True

    def step(self, dt: float, target_x: float, target_y: float) -> None:
        """Move toward (target_x, target_y) by speed * dt pixels."""
        if not self.alive:
            return
        if not (math.isfinite(dt) and math.isfinite(target_x) and math.isfinite(target_y)):
            LOG.warning(
                "[enemy.py] [step] non-finite arg ignored. dt=%r tx=%r ty=%r",
                dt, target_x, target_y,
            )
            return
        dx = target_x - self.x
        dy = target_y - self.y
        dist = math.hypot(dx, dy)
        if dist <= 1e-6:
            return
        travel = self.speed * dt
        if travel >= dist:
            self.x = target_x
            self.y = target_y
        else:
            self.x += (dx / dist) * travel
            self.y += (dy / dist) * travel

    def damage(self, amount: float) -> float:
        """Apply damage and return the actual amount applied."""
        if not math.isfinite(amount) or amount <= 0:
            return 0.0
        applied = min(self.hp, amount)
        self.hp -= applied
        if self.hp <= 0:
            self.hp = 0.0
            self.alive = False
        return applied

    def to_wire(self) -> dict:
        """Serialize for the renderer state frame."""
        return {
            "id": self.id,
            "x": round(self.x, 2),
            "y": round(self.y, 2),
            "r": self.r,
            "shape": self.shape,
        }
