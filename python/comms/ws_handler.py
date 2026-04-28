"""WebSocket handler — owns the game loop and per-client dispatch.

Phase 1.5 keeps a single shared GameState (no rooms). Multi-room sharding
is the seam to split when we move to a cloud server.

Spell flow (mana + cast-sequence):

    draw_pattern  →  judge → if no mana: spell_failed(no_mana)
                          → else: pending_cast stored, enemies slowed,
                                  skill_sequence broadcast (numbered buttons +
                                  time limit). The renderer disables drawing
                                  while a sequence is active and asks the
                                  player to press the buttons in order.

    sequence_complete → if id matches & order matches & not expired:
                          spend mana → re-judge with current enemies →
                          spell_cast broadcast (apply hits, shield, etc.)
                        else: spell_failed(reason)

Timeouts of pending casts are swept by the tick loop so a client that
disconnects mid-sequence doesn't leave the slow effect dangling.
"""

from __future__ import annotations

import asyncio
import json
import math
import time
from dataclasses import dataclass, field
from typing import Any

import websockets

from comms.schemas import (
    SchemaError,
    validate_dimensions,
    validate_draw_pattern,
    validate_envelope,
    validate_sequence_complete,
)
from core import GameState, judge_pattern, mana_cost_for, requires_sequence
from utils.logger import get_logger

LOG = get_logger(__name__)

TICK_HZ = 30
TICK_DT = 1.0 / TICK_HZ
STATE_BROADCAST_HZ = 20
STATE_BROADCAST_DT = 1.0 / STATE_BROADCAST_HZ

# Cast-sequence tuning
SEQUENCE_LENGTH = 4
SEQUENCE_TIME_LIMIT_S = 4.0
# Slow lasts a hair longer than the input window so the very last press
# doesn't see a sudden speed-up frame.
SLOW_TAIL_S = 0.4

# Button placement (radius from caster, in pixels)
BUTTON_RADIUS_MIN = 140.0
BUTTON_RADIUS_MAX = 240.0
BUTTON_EDGE_MARGIN = 60.0
BUTTON_MIN_ANGULAR_GAP = 0.55  # radians


@dataclass
class _PendingCast:
    pattern_id: str
    label: str
    payload: dict[str, Any]
    expected: list[int]
    deadline: float
    mana_cost: float


def _generate_buttons(state: GameState, n: int) -> list[dict[str, Any]]:
    """Place `n` numbered buttons around the caster at random angles.

    Returns a list of {id, x, y} dicts. The expected press order is the
    button id sequence 1..n (rendered as visible labels).
    """
    if n <= 0:
        return []
    cx, cy = state.cx, state.cy
    rng = state._rng
    used: list[float] = []
    buttons: list[dict[str, Any]] = []
    for i in range(n):
        chosen = rng.uniform(0.0, 2.0 * math.pi)
        for _ in range(40):
            cand = rng.uniform(0.0, 2.0 * math.pi)
            ok = True
            for a in used:
                delta = abs(((cand - a + math.pi) % (2.0 * math.pi)) - math.pi)
                if delta < BUTTON_MIN_ANGULAR_GAP:
                    ok = False
                    break
            if ok:
                chosen = cand
                break
        used.append(chosen)
        radius = rng.uniform(BUTTON_RADIUS_MIN, BUTTON_RADIUS_MAX)
        bx = cx + math.cos(chosen) * radius
        by = cy + math.sin(chosen) * radius
        bx = max(BUTTON_EDGE_MARGIN, min(state.width - BUTTON_EDGE_MARGIN, bx))
        by = max(BUTTON_EDGE_MARGIN, min(state.height - BUTTON_EDGE_MARGIN, by))
        buttons.append({"id": i + 1, "x": round(bx, 1), "y": round(by, 1)})
    return buttons


class Hub:
    def __init__(self) -> None:
        self.state = GameState()
        self.clients: set[Any] = set()
        self.pending_cast: _PendingCast | None = None
        self._tick_task: asyncio.Task | None = None
        self._lock = asyncio.Lock()

    async def add(self, ws: Any) -> None:
        async with self._lock:
            self.clients.add(ws)
            if self._tick_task is None or self._tick_task.done():
                self._tick_task = asyncio.create_task(self._loop())
                LOG.info("[ws_handler.py] [Hub.add] tick loop started.")

    async def remove(self, ws: Any) -> None:
        async with self._lock:
            self.clients.discard(ws)
            if not self.clients and self._tick_task is not None:
                self._tick_task.cancel()
                self._tick_task = None
                LOG.info("[ws_handler.py] [Hub.remove] no clients — tick loop stopped.")

    async def broadcast(self, obj: dict[str, Any]) -> None:
        if not self.clients:
            return
        try:
            payload = json.dumps(obj, separators=(",", ":"))
        except (TypeError, ValueError) as err:
            LOG.error(
                "[ws_handler.py] [Hub.broadcast] serialize failed: %s. payload=%r",
                err, obj,
            )
            return
        dead: list[Any] = []
        for ws in self.clients:
            try:
                await ws.send(payload)
            except websockets.ConnectionClosed:
                dead.append(ws)
            except Exception as err:  # noqa: BLE001
                LOG.error("[ws_handler.py] [Hub.broadcast] send failed: %s", err)
                dead.append(ws)
        for ws in dead:
            self.clients.discard(ws)

    async def _loop(self) -> None:
        last_tick = time.monotonic()
        last_broadcast = 0.0
        try:
            while self.clients:
                now = time.monotonic()
                dt = now - last_tick
                last_tick = now
                self.state.tick(dt)

                # Sweep an expired pending cast (e.g. client dropped mid-input).
                if self.pending_cast is not None and now > self.pending_cast.deadline:
                    expired_label = self.pending_cast.label
                    self.pending_cast = None
                    await self.broadcast({
                        "type": "spell_failed",
                        "reason": "timeout",
                        "label": expired_label,
                    })

                if (now - last_broadcast) >= STATE_BROADCAST_DT:
                    last_broadcast = now
                    await self.broadcast(self.state.to_wire())
                    if self.state.game_over:
                        await self.broadcast({"type": "game_over", "score": self.state.score})
                        self.state.reset()
                        self.pending_cast = None

                await asyncio.sleep(TICK_DT)
        except asyncio.CancelledError:
            raise
        except Exception as err:  # noqa: BLE001
            LOG.exception("[ws_handler.py] [Hub._loop] crashed: %s", err)


HUB = Hub()


async def _safe_send(ws: Any, obj: dict[str, Any]) -> None:
    if not isinstance(obj, dict):
        LOG.error(
            "[ws_handler.py] [_safe_send] payload must be dict, got %s.",
            type(obj).__name__,
        )
        return
    try:
        await ws.send(json.dumps(obj, separators=(",", ":")))
    except websockets.ConnectionClosed:
        LOG.info("[ws_handler.py] [_safe_send] socket closed before send.")
    except (TypeError, ValueError) as err:
        LOG.error(
            "[ws_handler.py] [_safe_send] serialize failed: %s. payload=%r",
            err, obj,
        )


async def _on_draw_pattern(ws: Any, msg: dict[str, Any]) -> None:
    try:
        payload = validate_draw_pattern(msg)
    except SchemaError as err:
        LOG.error("[ws_handler.py] [_on_draw_pattern] %s", err)
        await _safe_send(ws, {
            "type": "spell_failed", "reason": "invalid_pattern", "label": "invalid",
        })
        return

    origin = (HUB.state.cx, HUB.state.cy)

    # Preview-judge so we can pick the right mana cost and reject taps early.
    # We do NOT apply hits here — that happens after the player completes the
    # cast sequence (the world keeps moving, just slowed).
    try:
        preview = judge_pattern(payload, HUB.state.enemies, origin)
    except Exception as err:  # noqa: BLE001
        LOG.exception("[ws_handler.py] [_on_draw_pattern] judge crashed: %s", err)
        await _safe_send(ws, {
            "type": "spell_failed", "reason": "error", "label": "error",
        })
        return

    label = preview.get("label", "invalid")
    if preview.get("spell") is None or label in ("tap", "invalid", "error"):
        await _safe_send(ws, {
            "type": "spell_failed", "reason": "invalid_pattern", "label": label,
        })
        return

    cost = mana_cost_for(label)
    if not HUB.state.has_mana(cost):
        await _safe_send(ws, {
            "type": "spell_failed",
            "reason": "no_mana",
            "label": label,
            "mana": round(HUB.state.mana, 1),
            "cost": cost,
        })
        return

    # Single-target / directional spells skip the sequence: pay mana, fire.
    if not requires_sequence(label):
        if not HUB.state.try_spend_mana(cost):
            await _safe_send(ws, {
                "type": "spell_failed", "reason": "no_mana", "label": label,
                "mana": round(HUB.state.mana, 1), "cost": cost,
            })
            return
        applied = HUB.state.apply_pattern_hits(
            (h["id"], h["dmg"]) for h in preview["hits"]
        )
        if preview.get("spell") == "shield":
            duration = float(preview.get("geometry", {}).get("duration", 3.0))
            HUB.state.activate_shield(duration)
        await HUB.broadcast({
            "type": "spell_cast",
            "spell": preview["spell"],
            "label": preview["label"],
            "origin": [origin[0], origin[1]],
            "geometry": preview["geometry"],
            "hits": preview["hits"],
            "total_dmg": applied,
            "mana_cost": cost,
        })
        return

    if HUB.pending_cast is not None and HUB.pending_cast.deadline > time.monotonic():
        await _safe_send(ws, {
            "type": "spell_failed", "reason": "busy", "label": label,
        })
        return

    buttons = _generate_buttons(HUB.state, SEQUENCE_LENGTH)
    expected = [int(b["id"]) for b in buttons]
    deadline = time.monotonic() + SEQUENCE_TIME_LIMIT_S

    HUB.pending_cast = _PendingCast(
        pattern_id=payload["id"],
        label=label,
        payload=payload,
        expected=expected,
        deadline=deadline,
        mana_cost=cost,
    )
    HUB.state.apply_slow(SEQUENCE_TIME_LIMIT_S + SLOW_TAIL_S)

    await HUB.broadcast({
        "type": "skill_sequence",
        "id": payload["id"],
        "label": label,
        "spell": label,
        "origin": [origin[0], origin[1]],
        "buttons": buttons,
        "expected_order": expected,
        "time_limit_ms": int(SEQUENCE_TIME_LIMIT_S * 1000),
        "mana_cost": cost,
    })


async def _on_sequence_complete(ws: Any, msg: dict[str, Any]) -> None:
    try:
        payload = validate_sequence_complete(msg)
    except SchemaError as err:
        LOG.error("[ws_handler.py] [_on_sequence_complete] %s", err)
        await _safe_send(ws, {"type": "spell_failed", "reason": "invalid_sequence"})
        return

    pending = HUB.pending_cast
    if pending is None or pending.pattern_id != payload["id"]:
        await _safe_send(ws, {"type": "spell_failed", "reason": "no_pending"})
        return

    # Whatever the outcome below, this pending cast is consumed.
    HUB.pending_cast = None
    label = pending.label

    if time.monotonic() > pending.deadline:
        await HUB.broadcast({"type": "spell_failed", "reason": "timeout", "label": label})
        return

    if payload["order"] != pending.expected:
        await HUB.broadcast({"type": "spell_failed", "reason": "wrong_order", "label": label})
        return

    if not HUB.state.try_spend_mana(pending.mana_cost):
        await HUB.broadcast({
            "type": "spell_failed", "reason": "no_mana", "label": label,
            "mana": round(HUB.state.mana, 1), "cost": pending.mana_cost,
        })
        return

    origin = (HUB.state.cx, HUB.state.cy)
    try:
        result = judge_pattern(pending.payload, HUB.state.enemies, origin)
    except Exception as err:  # noqa: BLE001
        LOG.exception("[ws_handler.py] [_on_sequence_complete] judge crashed: %s", err)
        await HUB.broadcast({"type": "spell_failed", "reason": "error", "label": label})
        return

    applied = HUB.state.apply_pattern_hits(
        (h["id"], h["dmg"]) for h in result["hits"]
    )
    if result.get("spell") == "shield":
        duration = float(result.get("geometry", {}).get("duration", 3.0))
        HUB.state.activate_shield(duration)

    # Sequence cleared — drop the slow effect early so the world resumes.
    HUB.state.clear_slow()

    await HUB.broadcast({
        "type": "spell_cast",
        "spell": result["spell"],
        "label": result["label"],
        "origin": [origin[0], origin[1]],
        "geometry": result["geometry"],
        "hits": result["hits"],
        "total_dmg": applied,
        "mana_cost": pending.mana_cost,
    })


async def _handle_message(ws: Any, raw: Any) -> None:
    if not isinstance(raw, str):
        LOG.warning(
            "[ws_handler.py] [_handle_message] non-string frame ignored. "
            "Hint: renderer should send TEXT frames only."
        )
        return
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as err:
        LOG.error(
            "[ws_handler.py] [_handle_message] JSON decode failed at col %d: %s. raw=%r",
            err.colno, err.msg, raw[:200],
        )
        return

    try:
        msg = validate_envelope(parsed)
    except SchemaError as err:
        LOG.error("[ws_handler.py] [_handle_message] schema rejected: %s", err)
        return

    action = msg["action"]

    if action == "ping":
        await _safe_send(ws, {"type": "pong", "t": msg.get("t")})

    elif action == "start_game":
        if "width" in msg and "height" in msg:
            try:
                dims = validate_dimensions(msg)
                HUB.state.set_size(dims["width"], dims["height"])
            except SchemaError as err:
                LOG.error("[ws_handler.py] [start_game] %s", err)
        HUB.state.reset()
        HUB.pending_cast = None
        await HUB.broadcast(HUB.state.to_wire())

    elif action == "resize":
        try:
            dims = validate_dimensions(msg)
        except SchemaError as err:
            LOG.error("[ws_handler.py] [resize] %s", err)
            return
        HUB.state.set_size(dims["width"], dims["height"])

    elif action == "draw_pattern":
        await _on_draw_pattern(ws, msg)

    elif action == "sequence_complete":
        await _on_sequence_complete(ws, msg)

    else:
        LOG.warning(
            "[ws_handler.py] [_handle_message] unknown action %r. "
            "Hint: register a branch in _handle_message and a schema entry.",
            action,
        )


async def _connection(ws: Any) -> None:
    peer = getattr(ws, "remote_address", "?")
    LOG.info("[ws_handler.py] [_connection] client connected: %s", peer)
    await HUB.add(ws)
    try:
        async for raw in ws:
            await _handle_message(ws, raw)
    except websockets.ConnectionClosed:
        LOG.info("[ws_handler.py] [_connection] client closed: %s", peer)
    except Exception as err:  # noqa: BLE001
        LOG.exception(
            "[ws_handler.py] [_connection] unexpected error: %s. peer=%s",
            err, peer,
        )
    finally:
        await HUB.remove(ws)


async def serve_forever(host: str, port: int) -> None:
    if not isinstance(host, str) or not host:
        raise ValueError(
            f"[ws_handler.py] [serve_forever] invalid host: {host!r}. "
            "Hint: pass a non-empty string like '127.0.0.1'."
        )
    if not isinstance(port, int) or not (1 <= port <= 65535):
        raise ValueError(
            f"[ws_handler.py] [serve_forever] invalid port: {port}. "
            "Hint: must be 1..65535."
        )

    LOG.info("[ws_handler.py] [serve_forever] listening on ws://%s:%d", host, port)
    async with websockets.serve(_connection, host, port):
        await asyncio.Future()
