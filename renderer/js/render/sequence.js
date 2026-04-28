'use strict';

/**
 * Cast-sequence overlay.
 *
 * The backend slows enemies and asks the player to press numbered buttons
 * in order within a time limit. Success → backend casts the spell.
 * Wrong button or timeout → backend reports spell_failed.
 *
 * Wire contract (from backend):
 *   {
 *     type: 'skill_sequence',
 *     id: '<pattern_id>',
 *     label: 'beam' | 'shockwave' | ...,
 *     buttons: [{id:int, x:float, y:float}, ...],
 *     expected_order: [int, int, ...],
 *     time_limit_ms: int,
 *     mana_cost: float,
 *   }
 *
 * Reply (when complete or wrong-button):
 *   { action: 'sequence_complete', id: '<pattern_id>', order: [int, ...] }
 */

const CYAN = '#6cf0ff';
const MAGENTA = '#ff3a8c';
const HOT = '#ffffff';
const RED = '#ff5577';
const GREEN = '#7dffa6';
const BTN_R = 34;

export class SequenceUI {
  constructor(canvas, onComplete) {
    if (!(canvas instanceof HTMLCanvasElement)) {
      throw new TypeError('[sequence.js] [constructor] canvas must be HTMLCanvasElement.');
    }
    this.canvas = canvas;
    this.onComplete = typeof onComplete === 'function' ? onComplete : () => {};
    this.active = false;
    this.id = null;
    this.label = '';
    this.manaCost = 0;
    this.buttons = [];      // [{id,x,y,hit:bool}]
    this.expected = [];
    this.pressedIdx = 0;
    this.deadline = 0;
    this.timeLimitMs = 0;
    this._onPointerDown = this._onPointerDown.bind(this);
    // capture-phase so we run before the gesture tracker on the same element.
    canvas.addEventListener('pointerdown', this._onPointerDown, true);
  }

  isActive() { return this.active; }

  start(msg) {
    if (msg == null || typeof msg !== 'object') return;
    if (!Array.isArray(msg.buttons) || !Array.isArray(msg.expected_order)) {
      console.warn('[sequence.js] [start] missing buttons/expected_order.');
      return;
    }
    const sanitized = [];
    for (const b of msg.buttons) {
      if (b == null || !Number.isFinite(b.x) || !Number.isFinite(b.y)) continue;
      const id = b.id | 0;
      if (id <= 0) continue;
      sanitized.push({ id, x: b.x, y: b.y, hit: false });
    }
    if (sanitized.length === 0) {
      console.warn('[sequence.js] [start] no usable buttons in payload.');
      return;
    }
    this.active = true;
    this.id = String(msg.id || '');
    this.label = String(msg.label || '');
    this.manaCost = Number.isFinite(msg.mana_cost) ? msg.mana_cost : 0;
    this.buttons = sanitized;
    this.expected = msg.expected_order.map(v => v | 0);
    this.pressedIdx = 0;
    this.timeLimitMs = Math.max(500, Number(msg.time_limit_ms) || 4000);
    this.deadline = performance.now() + this.timeLimitMs;
  }

  cancel() {
    this.active = false;
    this.id = null;
    this.label = '';
    this.buttons = [];
    this.expected = [];
    this.pressedIdx = 0;
    this.deadline = 0;
  }

  update(_dt) {
    if (!this.active) return;
    if (performance.now() >= this.deadline) {
      // Time ran out — emit whatever was pressed; backend will mark timeout.
      const id = this.id;
      const order = this.buttons.filter(b => b.hit).map(b => b.id);
      this.cancel();
      this.onComplete({ id, order });
    }
  }

  _onPointerDown(ev) {
    if (!this.active) return;
    if (typeof ev.button === 'number' && ev.button !== 0) return;

    const rect = this.canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;

    let hitBtn = null;
    let bestD = Infinity;
    for (const b of this.buttons) {
      if (b.hit) continue;
      const d = Math.hypot(b.x - x, b.y - y);
      if (d <= BTN_R + 4 && d < bestD) {
        bestD = d;
        hitBtn = b;
      }
    }

    // Always swallow clicks while the sequence is active so the gesture
    // tracker can't interpret them as a new pattern stroke. Use the
    // immediate variant: same-element bubble-phase listeners would still
    // fire after stopPropagation alone.
    if (typeof ev.stopImmediatePropagation === 'function') {
      ev.stopImmediatePropagation();
    } else {
      ev.stopPropagation();
    }
    if (typeof ev.preventDefault === 'function') ev.preventDefault();

    if (hitBtn == null) return;

    const expectedId = this.expected[this.pressedIdx];
    if (hitBtn.id !== expectedId) {
      const id = this.id;
      const order = this.buttons
        .filter(b => b.hit)
        .map(b => b.id)
        .concat(hitBtn.id);
      this.cancel();
      this.onComplete({ id, order });
      return;
    }

    hitBtn.hit = true;
    this.pressedIdx += 1;
    if (this.pressedIdx >= this.expected.length) {
      const id = this.id;
      const order = this.expected.slice();
      this.cancel();
      this.onComplete({ id, order });
    }
  }

  draw(ctx) {
    if (!this.active || ctx == null) return;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const remain = Math.max(0, this.deadline - performance.now());
    const ratio = this.timeLimitMs > 0 ? remain / this.timeLimitMs : 0;

    ctx.save();

    // Dim overlay so buttons read clearly.
    ctx.fillStyle = 'rgba(0, 0, 12, 0.30)';
    ctx.fillRect(0, 0, w, h);

    // Header: spell label + remaining time + cost.
    ctx.font = 'bold 18px Consolas, monospace';
    ctx.shadowColor = CYAN;
    ctx.shadowBlur = 10;
    ctx.fillStyle = HOT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const header = `CAST  ${this.label.toUpperCase()}   ${(remain / 1000).toFixed(2)}s   ${(this.manaCost | 0)} MP`;
    ctx.fillText(header, w / 2, 36);

    // Time bar.
    const barW = 360;
    const barH = 6;
    const barX = (w - barW) / 2;
    const barY = 50;
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(108, 240, 255, 0.20)';
    ctx.fillRect(barX, barY, barW, barH);
    ctx.fillStyle = ratio > 0.30 ? CYAN : RED;
    ctx.fillRect(barX, barY, barW * ratio, barH);

    // Buttons.
    const now = performance.now();
    for (const b of this.buttons) {
      const isNext = !b.hit && b.id === this.expected[this.pressedIdx];
      const pulse = isNext ? (0.55 + 0.45 * Math.sin(now * 0.012)) : 0.45;

      // Outer ring
      ctx.lineWidth = isNext ? 3.2 : 1.8;
      ctx.shadowBlur = isNext ? 26 : 14;
      ctx.shadowColor = b.hit ? GREEN : (isNext ? MAGENTA : CYAN);
      ctx.strokeStyle = b.hit ? GREEN : (isNext ? MAGENTA : 'rgba(108, 240, 255, 0.55)');
      ctx.globalAlpha = b.hit ? 0.55 : pulse;
      ctx.beginPath();
      ctx.arc(b.x, b.y, BTN_R, 0, Math.PI * 2);
      ctx.stroke();

      // Inner soft fill
      ctx.globalAlpha = b.hit ? 0.22 : 0.14;
      ctx.fillStyle = b.hit ? GREEN : (isNext ? MAGENTA : CYAN);
      ctx.beginPath();
      ctx.arc(b.x, b.y, BTN_R - 5, 0, Math.PI * 2);
      ctx.fill();

      // Number label
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 8;
      ctx.shadowColor = HOT;
      ctx.fillStyle = HOT;
      ctx.font = 'bold 22px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(b.id), b.x, b.y + 1);
    }

    ctx.restore();
  }
}
