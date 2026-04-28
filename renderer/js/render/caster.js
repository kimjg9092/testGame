'use strict';

/**
 * Cyber-magic-circle caster.
 *
 * Concentric, counter-rotating layers:
 *   - Outer gauge ring + tick marks (24 ticks)
 *   - Mid runic ring (12 dashes)
 *   - Inner hexagon (rotating)
 *   - Inner triangle (counter-rotating)
 *   - Center "eye" core
 *
 * Reactive state:
 *   - castFlash:  brief outward pulse on every spell cast
 *   - shieldRem:  outer barrier ring while > 0 (ticks down per frame)
 *   - dangerPulse: heartbeat-style flicker when an enemy is close
 */

const CYAN = '#6cf0ff';
const MAGENTA = '#ff3a8c';
const HOT = '#ffffff';
const DANGER = '#ff5577';

export class Caster {
  constructor() {
    this.t = 0;
    this.castFlash = 0;
    this.shieldRem = 0;
    this.gauge = 0;
    this.danger = 0;
  }

  update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.t += dt;
    this.castFlash = Math.max(0, this.castFlash - dt * 2.5);
    this.shieldRem = Math.max(0, this.shieldRem - dt);
  }

  setGauge(g) {
    if (Number.isFinite(g)) this.gauge = Math.max(0, Math.min(1, g));
  }

  setShieldRemaining(s) {
    if (Number.isFinite(s) && s >= 0) this.shieldRem = s;
  }

  setDanger(level) {
    if (Number.isFinite(level)) this.danger = Math.max(0, Math.min(1, level));
  }

  triggerCast() {
    this.castFlash = 1;
  }

  draw(ctx, cx, cy) {
    if (ctx == null || !Number.isFinite(cx) || !Number.isFinite(cy)) return;
    const t = this.t;

    ctx.save();

    // ---- Outer ring ------------------------------------------------------
    const R_OUT = 70;
    ctx.strokeStyle = CYAN;
    ctx.shadowColor = CYAN;
    ctx.shadowBlur = 14;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, R_OUT, 0, Math.PI * 2);
    ctx.stroke();

    // gauge fill
    if (this.gauge > 0) {
      ctx.strokeStyle = MAGENTA;
      ctx.shadowColor = MAGENTA;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(cx, cy, R_OUT, -Math.PI / 2, -Math.PI / 2 + this.gauge * Math.PI * 2);
      ctx.stroke();
    }

    // outer tick marks
    const TICKS = 24;
    const tickRot = t * 0.20;
    ctx.strokeStyle = CYAN;
    ctx.shadowColor = CYAN;
    ctx.shadowBlur = 6;
    ctx.lineWidth = 1;
    for (let i = 0; i < TICKS; i++) {
      const a = tickRot + (i / TICKS) * Math.PI * 2;
      const r1 = R_OUT + 5;
      const r2 = R_OUT + 11 + (i % 4 === 0 ? 5 : 0);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      ctx.stroke();
    }

    // ---- Mid ring (counter-rotating runes) -------------------------------
    const R_MID = 48;
    ctx.strokeStyle = CYAN;
    ctx.shadowBlur = 8;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, R_MID, 0, Math.PI * 2);
    ctx.stroke();

    const RUNES = 12;
    const runeRot = -t * 0.55;
    ctx.lineWidth = 2.2;
    for (let i = 0; i < RUNES; i++) {
      const a0 = runeRot + (i / RUNES) * Math.PI * 2;
      const a1 = a0 + 0.07;
      ctx.beginPath();
      ctx.arc(cx, cy, R_MID, a0, a1);
      ctx.stroke();
    }

    // ---- Inner hexagon ---------------------------------------------------
    const R_HEX = 26;
    const hexRot = t * 0.65;
    ctx.strokeStyle = HOT;
    ctx.shadowColor = CYAN;
    ctx.shadowBlur = 12;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i <= 6; i++) {
      const a = hexRot + (i / 6) * Math.PI * 2;
      const px = cx + Math.cos(a) * R_HEX;
      const py = cy + Math.sin(a) * R_HEX;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // ---- Inner triangle (counter) ---------------------------------------
    const R_TRI = 12;
    const triRot = -t * 0.95;
    ctx.beginPath();
    for (let i = 0; i <= 3; i++) {
      const a = triRot + (i / 3) * Math.PI * 2 - Math.PI / 2;
      const px = cx + Math.cos(a) * R_TRI;
      const py = cy + Math.sin(a) * R_TRI;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // ---- Center eye -----------------------------------------------------
    ctx.fillStyle = HOT;
    ctx.shadowColor = CYAN;
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.arc(cx, cy, 3.4, 0, Math.PI * 2);
    ctx.fill();

    // ---- Cast flash (outer pulse) ---------------------------------------
    if (this.castFlash > 0) {
      const f = this.castFlash;
      ctx.globalAlpha = f;
      ctx.strokeStyle = HOT;
      ctx.shadowColor = HOT;
      ctx.shadowBlur = 26;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, R_OUT + (1 - f) * 36, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // ---- Shield ring ----------------------------------------------------
    if (this.shieldRem > 0) {
      const pulse = 0.55 + 0.45 * Math.sin(t * 7);
      const fade = Math.min(1, this.shieldRem);
      ctx.globalAlpha = fade * pulse;
      ctx.strokeStyle = MAGENTA;
      ctx.shadowColor = MAGENTA;
      ctx.shadowBlur = 22;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(cx, cy, R_OUT + 28, 0, Math.PI * 2);
      ctx.stroke();
      // inner shield arcs (4 segments rotating)
      ctx.globalAlpha = fade;
      ctx.lineWidth = 2;
      const segRot = t * 1.4;
      for (let i = 0; i < 4; i++) {
        const a0 = segRot + (i / 4) * Math.PI * 2;
        const a1 = a0 + Math.PI / 6;
        ctx.beginPath();
        ctx.arc(cx, cy, R_OUT + 36, a0, a1);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // ---- Danger flicker -------------------------------------------------
    if (this.danger > 0) {
      const blink = 0.5 + 0.5 * Math.sin(t * 10);
      ctx.globalAlpha = this.danger * blink * 0.7;
      ctx.strokeStyle = DANGER;
      ctx.shadowColor = DANGER;
      ctx.shadowBlur = 18;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, R_OUT + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }
}
