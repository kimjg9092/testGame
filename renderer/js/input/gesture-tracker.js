'use strict';

/**
 * Captures mouse/touch drag as a point time-series and emits a normalized
 * draw_pattern envelope when the gesture ends. Renderer side only — does NOT
 * judge the pattern. Judgement happens in python/core/pattern_judge.py.
 *
 * Emitted payload (shared contract with python/comms/schemas.py):
 *   {
 *     "action": "draw_pattern",
 *     "id": "<uuid>",
 *     "t_start": <ms>,
 *     "t_end":   <ms>,
 *     "speed":   <0..1 normalized average>,
 *     "points":  [[x, y, t_offset_ms], ...]
 *   }
 */

const MIN_POINTS = 4;
const MAX_POINTS = 512;
const MIN_DURATION_MS = 30;
const MAX_DURATION_MS = 5000;
// A press shorter than this AND with displacement under TAP_MAX_MOVE_PX
// becomes a TAP (basic single-target shot, no mana). Anything longer or
// further is treated as a stroke.
const TAP_MAX_DURATION_MS = 220;
const TAP_MAX_MOVE_PX = 14;
// Speed normalization cap — pixels/ms above this is clamped to 1.0.
const SPEED_CAP_PX_PER_MS = 3.0;

function uuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    try { return crypto.randomUUID(); } catch (_) { /* fall through */ }
  }
  return 'g_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export class GestureTracker {
  constructor(canvas, handlers = {}) {
    if (!(canvas instanceof HTMLCanvasElement)) {
      throw new TypeError(
        '[gesture-tracker.js] [constructor] canvas must be HTMLCanvasElement.',
      );
    }
    if (handlers != null && typeof handlers !== 'object') {
      throw new TypeError(
        '[gesture-tracker.js] [constructor] handlers must be object or omitted.',
      );
    }
    this.canvas = canvas;
    this.handlers = handlers || {};
    this.enabled = true;
    this.active = false;
    this.points = [];
    this.tStart = 0;

    this._onDown = this._onDown.bind(this);
    this._onMove = this._onMove.bind(this);
    this._onUp = this._onUp.bind(this);
    this._onCancel = this._onCancel.bind(this);
  }

  attach() {
    const c = this.canvas;
    c.addEventListener('pointerdown', this._onDown);
    c.addEventListener('pointermove', this._onMove);
    c.addEventListener('pointerup', this._onUp);
    c.addEventListener('pointercancel', this._onCancel);
    c.addEventListener('pointerleave', this._onCancel);
  }

  detach() {
    const c = this.canvas;
    c.removeEventListener('pointerdown', this._onDown);
    c.removeEventListener('pointermove', this._onMove);
    c.removeEventListener('pointerup', this._onUp);
    c.removeEventListener('pointercancel', this._onCancel);
    c.removeEventListener('pointerleave', this._onCancel);
  }

  setEnabled(v) {
    const next = !!v;
    if (this.enabled === next) return;
    this.enabled = next;
    if (!this.enabled && this.active) {
      this._onCancel();
    }
  }

  _localXY(ev) {
    const rect = this.canvas.getBoundingClientRect();
    return [ev.clientX - rect.left, ev.clientY - rect.top];
  }

  _onDown(ev) {
    if (!this.enabled) return;
    if (typeof ev.button === 'number' && ev.button !== 0) return;
    try {
      this.canvas.setPointerCapture(ev.pointerId);
    } catch (_) { /* ignore — capture is best-effort */ }
    this.active = true;
    this.tStart = performance.now();
    const [x, y] = this._localXY(ev);
    this.points = [[x, y, 0]];
    this._emit('onStart', { x, y });
  }

  _onMove(ev) {
    if (!this.active) return;
    if (this.points.length >= MAX_POINTS) return;
    const [x, y] = this._localXY(ev);
    const t = performance.now() - this.tStart;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(t)) {
      console.warn('[gesture-tracker.js] [_onMove] non-finite sample dropped.', { x, y, t });
      return;
    }
    this.points.push([x, y, t]);
    this._emit('onPoint', { x, y, t });
  }

  _onUp(ev) {
    if (!this.active) return;
    this._finish();
  }

  _onCancel() {
    if (!this.active) return;
    this.active = false;
    this.points = [];
    this._emit('onCancel');
  }

  _finish() {
    this.active = false;
    const tEnd = performance.now();
    const duration = tEnd - this.tStart;
    const pts = this.points;
    this.points = [];

    // Tap: short press, little movement → single basic shot.
    if (pts.length > 0) {
      const sx = pts[0][0], sy = pts[0][1];
      const ex = pts[pts.length - 1][0], ey = pts[pts.length - 1][1];
      const moved = Math.hypot(ex - sx, ey - sy);
      if (duration <= TAP_MAX_DURATION_MS && moved <= TAP_MAX_MOVE_PX) {
        this._emit('onTap', { x: ex, y: ey });
        return;
      }
    }

    if (pts.length < MIN_POINTS || duration < MIN_DURATION_MS) {
      this._emit('onCancel', { reason: 'too_short' });
      return;
    }
    if (duration > MAX_DURATION_MS) {
      this._emit('onCancel', { reason: 'too_long' });
      return;
    }

    const speed = computeNormalizedSpeed(pts, duration);
    const payload = {
      action: 'draw_pattern',
      id: uuid(),
      t_start: this.tStart,
      t_end: tEnd,
      speed,
      points: pts,
    };
    this._emit('onPattern', payload);
  }

  _emit(name, ...args) {
    const fn = this.handlers[name];
    if (typeof fn !== 'function') return;
    try {
      fn(...args);
    } catch (err) {
      console.error(`[gesture-tracker.js] [_emit] handler '${name}' threw:`, {
        cause: err && err.message ? err.message : err,
      });
    }
  }
}

function computeNormalizedSpeed(pts, durationMs) {
  if (!Array.isArray(pts) || pts.length < 2 || !(durationMs > 0)) return 0;
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[i - 1][0];
    const dy = pts[i][1] - pts[i - 1][1];
    total += Math.hypot(dx, dy);
  }
  const pxPerMs = total / durationMs;
  if (!Number.isFinite(pxPerMs) || pxPerMs <= 0) return 0;
  return Math.max(0, Math.min(1, pxPerMs / SPEED_CAP_PX_PER_MS));
}
