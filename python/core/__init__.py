"""Core game logic — state, enemies, pattern judgement.

Stays rendering-agnostic so it can be lifted into a cloud server (FastAPI etc.)
unchanged. comms/ calls into core/, never the other way around.
"""

from core.enemy import Enemy
from core.game_state import GameState
from core.pattern_judge import judge as judge_pattern
from core.pattern_judge import mana_cost_for, requires_sequence

__all__ = [
    "Enemy", "GameState", "judge_pattern", "mana_cost_for", "requires_sequence",
]
