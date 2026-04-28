'use strict';

/**
 * Game-over overlay with the local top-10 ranking and a tap-to-restart
 * button. The current run's row is highlighted.
 */

const CYAN = '#6cf0ff';
const HOT = '#ffffff';
const GOLD = '#ffd166';
const RED = '#ff5577';

export class GameOverScreen {
  constructor(canvas) {
    if (!(canvas instanceof HTMLCanvasElement)) {
      throw new TypeError('[gameover.js] [constructor] canvas required');
    }
    this.canvas = canvas;
    this.active = false;
    this.score = 0;
    this.level = 1;
    this.rank = 0;
    this.scores = [];
    this.onRestart = () => {};
    this._btn = { x: 0, y: 0, w: 0, h: 0 };
    this._onPointerDown = this._onPointerDown.bind(this);
    canvas.addEventListener('pointerdown', this._onPointerDown, true);
  }

  isActive() { return this.active; }

  show({ score, level, rank, scores, onRestart }) {
    this.active = true;
    this.score = score | 0;
    this.level = level | 0;
    this.rank = rank | 0;
    this.scores = Array.isArray(scores) ? scores.slice(0, 10) : [];
    this.onRestart = typeof onRestart === 'function' ? onRestart : () => {};
  }

  hide() {
    this.active = false;
    this.scores = [];
    this.onRestart = () => {};
  }

  _onPointerDown(ev) {
    if (!this.active) return;
    const rect = this.canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;
    const b = this._btn;
    if (b.w > 0 && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
      if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
      else ev.stopPropagation();
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      const cb = this.onRestart;
      this.onRestart = () => {};
      cb();
    }
    // Even if not on the button, swallow input so the gesture tracker
    // doesn't start a stroke under the overlay.
    if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
    else ev.stopPropagation();
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
  }

  draw(ctx, w, h) {
    if (!this.active || ctx == null) return;

    ctx.save();

    // Background curtain
    ctx.fillStyle = 'rgba(2, 2, 14, 0.78)';
    ctx.fillRect(0, 0, w, h);

    // Title
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = 'bold 28px Consolas, monospace';
    ctx.shadowColor = RED; ctx.shadowBlur = 18;
    ctx.fillStyle = HOT;
    ctx.fillText('CORE BREACHED', w / 2, h * 0.18);

    // Score / level summary
    ctx.font = 'bold 18px Consolas, monospace';
    ctx.shadowColor = CYAN; ctx.shadowBlur = 10;
    ctx.fillStyle = CYAN;
    ctx.fillText(`SCORE  ${this.score}`, w / 2, h * 0.18 + 36);
    ctx.fillText(`LEVEL  ${this.level}`, w / 2, h * 0.18 + 60);

    if (this.rank > 0) {
      ctx.shadowColor = GOLD;
      ctx.fillStyle = GOLD;
      ctx.fillText(`RANK #${this.rank}`, w / 2, h * 0.18 + 86);
    }

    // Ranking table
    const tableTop = h * 0.40;
    const rowH = Math.min(22, (h - tableTop - 100) / 11);
    ctx.font = '13px Consolas, monospace';
    ctx.shadowBlur = 0;
    ctx.fillStyle = CYAN;
    ctx.textAlign = 'center';
    ctx.fillText('— TOP 10 —', w / 2, tableTop - 10);

    const colX = w / 2;
    for (let i = 0; i < this.scores.length; i++) {
      const s = this.scores[i];
      const isMe = (i + 1) === this.rank
        && s.score === this.score
        && s.level === this.level;
      ctx.fillStyle = isMe ? GOLD : (i < 3 ? HOT : CYAN);
      if (isMe) { ctx.shadowColor = GOLD; ctx.shadowBlur = 10; } else { ctx.shadowBlur = 0; }
      const y = tableTop + 10 + i * rowH;
      ctx.textAlign = 'right';
      ctx.fillText(`${i + 1}.`, colX - 110, y);
      ctx.textAlign = 'left';
      ctx.fillText(`${(s.name || 'PLAYER').slice(0, 12)}`, colX - 100, y);
      ctx.textAlign = 'right';
      ctx.fillText(`L${s.level | 0}`, colX + 30, y);
      ctx.fillText(`${s.score | 0}`, colX + 110, y);
    }

    // Restart button
    const btnW = Math.min(220, w * 0.6);
    const btnH = 48;
    const btnX = (w - btnW) / 2;
    const btnY = h - btnH - 60;
    this._btn = { x: btnX, y: btnY, w: btnW, h: btnH };

    ctx.shadowColor = CYAN; ctx.shadowBlur = 18;
    ctx.strokeStyle = CYAN;
    ctx.lineWidth = 2;
    ctx.fillStyle = 'rgba(108, 240, 255, 0.12)';
    roundRect(ctx, btnX, btnY, btnW, btnH, 12);
    ctx.fill();
    ctx.stroke();

    ctx.shadowBlur = 8;
    ctx.fillStyle = HOT;
    ctx.font = 'bold 16px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TAP TO RESTART', w / 2, btnY + btnH / 2 + 1);

    ctx.restore();
  }
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}
