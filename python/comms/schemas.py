"""JSON message schemas for renderer ↔ backend IPC.

Contract — every message is a JSON object with at least:
    {"action": "<snake_case>"}

Per-action validators live below and return a normalized dict (or raise
SchemaError). Strict at the boundary; downstream code can trust the shape.
"""

from __future__ import annotations

import re
from typing import Any

ACTION_RE = re.compile(r"^[a-z][a-z0-9_]{0,31}$")
UUID_RE = re.compile(r"^[A-Za-z0-9_\-]{6,64}$")
MAX_PATTERN_POINTS = 1024
MAX_SEQUENCE_LEN = 12
MAX_BUTTON_ID = 64
MIN_W, MAX_W = 320, 7680
MIN_H, MAX_H = 240, 4320


class SchemaError(ValueError):
    """Raised when an inbound message fails validation."""


def validate_envelope(msg: Any) -> dict[str, Any]:
    if msg is None:
        raise SchemaError(
            "[schemas.py] [validate_envelope] message is None. "
            "Hint: parse JSON before calling this."
        )
    if not isinstance(msg, dict):
        raise SchemaError(
            f"[schemas.py] [validate_envelope] expected dict, got {type(msg).__name__}. "
            "Hint: top-level JSON payload must be an object."
        )
    action = msg.get("action")
    if not isinstance(action, str):
        raise SchemaError(
            "[schemas.py] [validate_envelope] 'action' field missing or not a string. "
            "Hint: every message must include a snake_case action name."
        )
    if not ACTION_RE.match(action):
        raise SchemaError(
            f"[schemas.py] [validate_envelope] invalid action {action!r}. "
            "Hint: must match ^[a-z][a-z0-9_]{0,31}$."
        )
    return msg


def validate_dimensions(msg: dict[str, Any]) -> dict[str, int]:
    """Validate {width, height} fields and return them as ints."""
    w = msg.get("width")
    h = msg.get("height")
    if not isinstance(w, (int, float)) or not (MIN_W <= w <= MAX_W):
        raise SchemaError(
            f"[schemas.py] [validate_dimensions] width out of range: {w!r}. "
            f"Hint: must be {MIN_W}..{MAX_W}."
        )
    if not isinstance(h, (int, float)) or not (MIN_H <= h <= MAX_H):
        raise SchemaError(
            f"[schemas.py] [validate_dimensions] height out of range: {h!r}. "
            f"Hint: must be {MIN_H}..{MAX_H}."
        )
    return {"width": int(w), "height": int(h)}


def validate_draw_pattern(msg: dict[str, Any]) -> dict[str, Any]:
    pid = msg.get("id")
    if not isinstance(pid, str) or not UUID_RE.match(pid):
        raise SchemaError(
            f"[schemas.py] [validate_draw_pattern] invalid id {pid!r}. "
            "Hint: id must be 6..64 chars, [A-Za-z0-9_-]."
        )

    speed = msg.get("speed", 0.0)
    if not isinstance(speed, (int, float)):
        raise SchemaError(
            f"[schemas.py] [validate_draw_pattern] speed must be number, got {type(speed).__name__}."
        )
    speed_f = float(speed)
    if not (0.0 <= speed_f <= 1.0):
        raise SchemaError(
            f"[schemas.py] [validate_draw_pattern] speed out of range: {speed_f}. "
            "Hint: renderer should normalize to 0..1."
        )

    points = msg.get("points")
    if not isinstance(points, list):
        raise SchemaError("[schemas.py] [validate_draw_pattern] 'points' must be a list.")
    if not (2 <= len(points) <= MAX_PATTERN_POINTS):
        raise SchemaError(
            f"[schemas.py] [validate_draw_pattern] points length {len(points)} out of range "
            f"(2..{MAX_PATTERN_POINTS})."
        )
    for i, p in enumerate(points):
        if not (isinstance(p, list) and len(p) == 3):
            raise SchemaError(
                f"[schemas.py] [validate_draw_pattern] points[{i}] must be [x,y,t]."
            )
        for j, v in enumerate(p):
            if not isinstance(v, (int, float)):
                raise SchemaError(
                    f"[schemas.py] [validate_draw_pattern] points[{i}][{j}] must be number."
                )

    return {
        "action": "draw_pattern",
        "id": pid,
        "speed": speed_f,
        "points": points,
        "t_start": float(msg.get("t_start", 0)),
        "t_end": float(msg.get("t_end", 0)),
    }


def validate_sequence_complete(msg: dict[str, Any]) -> dict[str, Any]:
    """Validate the cast-sequence completion envelope.

    Expected shape: {action: 'sequence_complete', id: <pattern_id>,
                     order: [int, int, ...]}
    """
    pid = msg.get("id")
    if not isinstance(pid, str) or not UUID_RE.match(pid):
        raise SchemaError(
            f"[schemas.py] [validate_sequence_complete] invalid id {pid!r}. "
            "Hint: must echo the pattern id from the original draw_pattern."
        )
    order = msg.get("order")
    if not isinstance(order, list):
        raise SchemaError(
            "[schemas.py] [validate_sequence_complete] 'order' must be a list of ints."
        )
    if not (0 <= len(order) <= MAX_SEQUENCE_LEN):
        raise SchemaError(
            f"[schemas.py] [validate_sequence_complete] order length {len(order)} "
            f"out of range (0..{MAX_SEQUENCE_LEN})."
        )
    cleaned: list[int] = []
    for i, v in enumerate(order):
        if isinstance(v, bool) or not isinstance(v, int):
            raise SchemaError(
                f"[schemas.py] [validate_sequence_complete] order[{i}] must be int, "
                f"got {type(v).__name__}."
            )
        if not (1 <= v <= MAX_BUTTON_ID):
            raise SchemaError(
                f"[schemas.py] [validate_sequence_complete] order[{i}]={v} out of range "
                f"(1..{MAX_BUTTON_ID})."
            )
        cleaned.append(v)
    return {"action": "sequence_complete", "id": pid, "order": cleaned}
