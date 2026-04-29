'use strict';

/**
 * Help overlay — spell guide with stroke previews. Toggled by the ? button
 * drawn by Scene HUD; first launch auto-opens (localStorage flag).
 *
 * Architecture mirrors GameOverScreen / SequenceUI: capture-phase pointerdown
 * on the canvas so the gesture tracker can't start a stroke under us.
 */

const CYAN = '#6cf0ff';
const HOT = '#ffffff';
const GOLD = '#ffd166';
const DIM = 'rgba(108, 240, 255, 0.55)';
const BG = 'rgba(2, 2, 14, 0.86)';

const SEEN_KEY = 'innerGate.helpSeen.v1';

// One row per spell. drawPreview(ctx, cx, cy, size) renders inside a square.
const ENTRIES = [
  {
    name: 'TAP',  cost: '0 MP',   color: CYAN,
    desc: '몹을 짧게 탭 → 1발 미사일 (마나 안 듦)',
    drawPreview: (ctx, cx, cy) => {
      ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx, cy, 12, 0, Math.PI * 2); ctx.stroke();
    },
  },
  {
    name: 'BEAM', cost: '18 MP',  color: CYAN,
    desc: '직선 그리기 → 직선 관통 광선',
    drawPreview: (ctx, cx, cy, s) => {
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.4, cy);
      ctx.lineTo(cx + s * 0.4, cy);
      ctx.stroke();
    },
  },
  {
    name: 'SHOCKWAVE', cost: '28 MP', color: CYAN,
    desc: '원 그리기 → 카스터 중심 원형 폭발',
    drawPreview: (ctx, cx, cy, s) => {
      ctx.beginPath(); ctx.arc(cx, cy, s * 0.32, 0, Math.PI * 2); ctx.stroke();
    },
  },
  {
    name: 'PROJECTILE', cost: '22 MP', color: GOLD,
    desc: '삼각형 → 첫 적에게 단발 고화력',
    drawPreview: (ctx, cx, cy, s) => {
      const r = s * 0.32;
      ctx.beginPath();
      for (let i = 0; i <= 3; i++) {
        const a = -Math.PI / 2 + i * (Math.PI * 2 / 3);
        const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    },
  },
  {
    name: 'MULTIBOLT (W)', cost: '38 MP', color: '#ff7df0',
    desc: 'W 모양 → 가까운 적 4명 자동 추적',
    drawPreview: (ctx, cx, cy, s) => {
      const w = s * 0.42, h = s * 0.26;
      ctx.beginPath();
      ctx.moveTo(cx - w, cy - h);
      ctx.lineTo(cx - w * 0.3, cy + h);
      ctx.lineTo(cx, cy - h);
      ctx.lineTo(cx + w * 0.3, cy + h);
      ctx.lineTo(cx + w, cy - h);
      ctx.stroke();
    },
  },
  {
    name: 'ULTIMATE (★)', cost: '65 MP', color: GOLD,
    desc: '별 → 모든 적 일괄 공격. 그 후 4개 버튼을 순서대로 눌러야 발동!',
    drawPreview: (ctx, cx, cy, s) => {
      const outer = s * 0.36, inner = outer * 0.45;
      ctx.beginPath();
      for (let i = 0; i <= 10; i++) {
        const r = (i % 2 === 0) ? outer : inner;
        const a = -Math.PI / 2 + i * (Math.PI / 5);
        const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath(); ctx.stroke();
    },
  },
  {
    name: 'SHIELD',  cost: '30 MP', color: '#b27dff',
    desc: '길게 휘감는 곡선 → 3초 보호막',
    drawPreview: (ctx, cx, cy, s) => {
      ctx.beginPath();
      const turns = 2.4, steps = 60, rmax = s * 0.34;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const a = t * turns * Math.PI * 2;
        const r = rmax * t;
        const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    },
  },
];

const ENEMY_ROWS = [
  { name: '일반', color: '#ff5a8a', text: 'HP 1, 점수 100, 코어에 닿으면 -1 HP' },
  { name: '빠른', color: '#ffaa44', text: 'HP 1, 빠름. 점수 100' },
  { name: '탱커', color: '#cc3344', text: 'HP 3, 느림, 점수 200' },
  { name: '마나', color: '#5fa8ff', text: '잡으면 +25 MP, 코어 닿아도 안 깎임' },
];

export class HelpOverlay {
  constructor(canvas) {
    if (!(canvas instanceof HTMLCanvasElement)) {
      throw new TypeError('[help.js] [constructor] canvas required');
    }
    this.canvas = canvas;
    this.active = false;
    this._closeBtn = { x: 0, y: 0, w: 0, h: 0 };
    this._helpBtn = { x: 0, y: 0, w: 0, h: 0 };
    this._onPointerDown = this._onPointerDown.bind(this);
    canvas.addEventListener('pointerdown', this._onPointerDown, true);
  }

  isActive() { return this.active; }

  show() { this.active = true; }
  hide() { this.active = false; }
  toggle() { this.active = !this.active; }

  static seenBefore() {
    try { return window.localStorage.getItem(SEEN_KEY) === '1'; }
    catch (_) { return false; }
  }
  static markSeen() {
    try { window.localStorage.setItem(SEEN_KEY, '1'); } catch (_) {}
  }

  /** Hit-test the always-visible help button (drawn by drawHelpButton). */
  hitHelpButton(x, y) {
    const b = this._helpBtn;
    return b.w > 0 && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
  }

  _onPointerDown(ev) {
    const rect = this.canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;

    // Always: the ? button toggles help open/closed.
    if (this.hitHelpButton(x, y)) {
      if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
      else ev.stopPropagation();
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      HelpOverlay.markSeen();
      this.toggle();
      return;
    }

    if (!this.active) return;

    // Close button or anywhere else when overlay is open dismisses it.
    if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
    else ev.stopPropagation();
    if (typeof ev.preventDefault === 'function') ev.preventDefault();

    const c = this._closeBtn;
    if (c.w > 0 && x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) {
      this.hide();
      return;
    }
    // Tap outside any interactive element also closes (mobile-friendly).
    this.hide();
  }

  /** Draw the small ? button. Called from Scene.drawHUD. */
  drawHelpButton(ctx, w, _h) {
    const size = 30;
    const pad = 12;
    const x = w - size - pad;
    const y = 56; // align with HUD top row
    this._helpBtn = { x, y, w: size, h: size };
    ctx.save();
    ctx.shadowColor = CYAN; ctx.shadowBlur = 10;
    ctx.strokeStyle = this.active ? GOLD : CYAN;
    ctx.lineWidth = 1.6;
    ctx.fillStyle = 'rgba(108, 240, 255, 0.10)';
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 6;
    ctx.fillStyle = this.active ? GOLD : HOT;
    ctx.font = 'bold 16px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', x + size / 2, y + size / 2 + 1);
    ctx.restore();
  }

  draw(ctx, w, h) {
    if (!this.active || ctx == null) return;

    ctx.save();
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, w, h);

    // Title
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = 'bold 22px Consolas, monospace';
    ctx.shadowColor = CYAN; ctx.shadowBlur = 14;
    ctx.fillStyle = HOT;
    ctx.fillText('SPELL GUIDE', w / 2, 56);

    // Spell rows ---------------------------------------------------------
    const top = 80;
    const rowH = Math.min(64, Math.max(46, (h - top - 220) / ENTRIES.length));
    const previewSize = Math.min(48, rowH - 8);
    const leftPad = 16;

    ctx.font = 'bold 13px Consolas, monospace';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < ENTRIES.length; i++) {
      const e = ENTRIES[i];
      const cy = top + rowH * i + rowH / 2;
      const previewCx = leftPad + previewSize / 2;

      // Preview box
      ctx.strokeStyle = DIM; ctx.lineWidth = 1;
      ctx.shadowBlur = 0;
      ctx.strokeRect(leftPad, cy - previewSize / 2, previewSize, previewSize);

      ctx.shadowColor = e.color; ctx.shadowBlur = 10;
      ctx.strokeStyle = e.color; ctx.fillStyle = e.color;
      ctx.lineWidth = 1.6;
      e.drawPreview(ctx, previewCx, cy, previewSize);

      ctx.shadowBlur = 0;
      ctx.textAlign = 'left';
      ctx.fillStyle = HOT;
      ctx.fillText(e.name, leftPad + previewSize + 12, cy - 8);
      ctx.fillStyle = e.color;
      ctx.fillText(e.cost, leftPad + previewSize + 12, cy + 8);

      ctx.textAlign = 'left';
      ctx.fillStyle = CYAN;
      ctx.font = '11px Consolas, monospace';
      const descX = leftPad + previewSize + 110;
      const descMaxW = w - descX - leftPad;
      wrapText(ctx, e.desc, descX, cy - 6, descMaxW, 13);
      ctx.font = 'bold 13px Consolas, monospace';
    }

    // Enemy table --------------------------------------------------------
    const enemyTop = top + rowH * ENTRIES.length + 14;
    ctx.textAlign = 'center';
    ctx.shadowColor = CYAN; ctx.shadowBlur = 6;
    ctx.fillStyle = HOT;
    ctx.font = 'bold 14px Consolas, monospace';
    ctx.fillText('— ENEMIES —', w / 2, enemyTop);

    let ey = enemyTop + 20;
    ctx.textAlign = 'left';
    ctx.font = '12px Consolas, monospace';
    for (const r of ENEMY_ROWS) {
      ctx.fillStyle = r.color;
      ctx.shadowColor = r.color; ctx.shadowBlur = 6;
      ctx.beginPath();
      ctx.arc(leftPad + 8, ey, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = HOT;
      ctx.fillText(r.name, leftPad + 22, ey + 4);
      ctx.fillStyle = CYAN;
      ctx.fillText(r.text, leftPad + 70, ey + 4);
      ey += 18;
    }

    // Close button -------------------------------------------------------
    const btnW = Math.min(160, w * 0.5);
    const btnH = 40;
    const btnX = (w - btnW) / 2;
    const btnY = h - btnH - 28;
    this._closeBtn = { x: btnX, y: btnY, w: btnW, h: btnH };

    ctx.shadowColor = CYAN; ctx.shadowBlur = 14;
    ctx.strokeStyle = CYAN; ctx.lineWidth = 1.6;
    ctx.fillStyle = 'rgba(108, 240, 255, 0.12)';
    roundRect(ctx, btnX, btnY, btnW, btnH, 10);
    ctx.fill(); ctx.stroke();
    ctx.shadowBlur = 6;
    ctx.fillStyle = HOT;
    ctx.font = 'bold 14px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CLOSE', btnX + btnW / 2, btnY + btnH / 2 + 1);

    ctx.restore();
  }
}

function wrapText(ctx, text, x, y, maxW, lineH) {
  const words = String(text).split(/\s+/);
  let line = '';
  let cy = y;
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, cy);
      line = w;
      cy += lineH;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, cy);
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
