'use strict';

import { GestureTracker } from './input/gesture-tracker.js';
import { TrailRenderer, ParticleField } from './render/particles.js';
import { Scene } from './render/scene.js';
import { Caster } from './render/caster.js';
import { SpellFX } from './render/spells.js';
import { SequenceUI } from './render/sequence.js';
import { GameOverScreen } from './render/gameover.js';
import { GameState } from './game/game-state.js';
import {
  judge as judgePattern,
  manaCostFor,
  requiresSequence,
} from './game/pattern-judge.js';
import { saveScore, loadScores } from './game/highscore.js';

const SEQUENCE_LENGTH = 4;
const SEQUENCE_TIME_LIMIT_MS = 4000;
const SLOW_TAIL_S = 0.4;

const STATE = {
  canvas: null,
  ctx: null,
  game: null,
  tracker: null,
  trail: new TrailRenderer(),
  particles: new ParticleField(),
  scene: new Scene(),
  caster: new Caster(),
  spellFx: null,
  sequence: null,
  gameOverScreen: null,
  pendingCast: null,    // { id, label, payload, expected, deadline, manaCost }
  lastFrame: 0,
};

function setStatus(text) {
  const el = document.getElementById('status');
  if (el && typeof text === 'string') el.textContent = text;
}

function initCanvas() {
  const canvas = document.getElementById('game-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) {
    console.error('[main.js] [initCanvas] #game-canvas missing.');
    return false;
  }
  const ctx = canvas.getContext('2d');
  if (ctx == null) {
    console.error('[main.js] [initCanvas] 2D context unavailable.');
    return false;
  }
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const resize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (STATE.game) STATE.game.setSize(w, h);
  };
  window.addEventListener('resize', resize);
  resize();
  STATE.canvas = canvas;
  STATE.ctx = ctx;
  return true;
}

function generateButtons(game, n) {
  const cx = game.cx, cy = game.cy;
  const margin = 56;
  const rMin = Math.min(140, Math.min(game.width, game.height) * 0.28);
  const rMax = Math.min(260, Math.min(game.width, game.height) * 0.42);
  const used = [];
  const out = [];
  for (let i = 0; i < n; i++) {
    let angle = Math.random() * Math.PI * 2;
    for (let k = 0; k < 40; k++) {
      const cand = Math.random() * Math.PI * 2;
      let ok = true;
      for (const a of used) {
        const d = Math.abs(((cand - a + Math.PI) % (Math.PI * 2)) - Math.PI);
        if (d < 0.55) { ok = false; break; }
      }
      if (ok) { angle = cand; break; }
    }
    used.push(angle);
    const radius = rMin + Math.random() * (rMax - rMin);
    let bx = cx + Math.cos(angle) * radius;
    let by = cy + Math.sin(angle) * radius;
    bx = Math.max(margin, Math.min(game.width - margin, bx));
    by = Math.max(margin, Math.min(game.height - margin, by));
    out.push({ id: i + 1, x: Math.round(bx), y: Math.round(by) });
  }
  return out;
}

function castSpellNow(label, payload, manaCost, geometry, hits) {
  const game = STATE.game;
  const ox = game.cx, oy = game.cy;
  STATE.spellFx.cast(label, ox, oy, geometry, hits);
  STATE.caster.triggerCast();
  const applied = game.applyHits(hits);
  if (label === 'shield') {
    const dur = (geometry && Number.isFinite(geometry.duration)) ? geometry.duration : 3.0;
    game.activateShield(dur);
  }
  game.clearSlow();
  setStatus(hits.length
    ? `${label.toUpperCase()}  hit×${hits.length}  dmg ${applied}  -${manaCost} MP`
    : `${label.toUpperCase()}  miss  -${manaCost} MP`);
}

function onPattern(payload) {
  STATE.trail.reset();
  const game = STATE.game;
  if (game.gameOver) return;

  const origin = [game.cx, game.cy];
  const result = judgePattern(payload, game.enemies, origin, game.atkMul);
  const label = result.label;
  if (result.spell == null || label === 'tap' || label === 'invalid') {
    setStatus(`miscast (${label})`);
    return;
  }
  const cost = manaCostFor(label);
  if (!game.hasMana(cost)) {
    setStatus(`MISCAST: no_mana (${label})`);
    return;
  }

  if (!requiresSequence(label)) {
    if (!game.trySpendMana(cost)) {
      setStatus(`MISCAST: no_mana (${label})`);
      return;
    }
    castSpellNow(label, payload, cost, result.geometry, result.hits);
    return;
  }

  // Ultimate path: open the cast-sequence challenge.
  if (STATE.pendingCast && STATE.pendingCast.deadline > performance.now()) {
    setStatus(`MISCAST: busy`);
    return;
  }
  const buttons = generateButtons(game, SEQUENCE_LENGTH);
  const expected = buttons.map(b => b.id);
  const id = (payload && payload.id) || ('cast_' + Date.now().toString(36));
  STATE.pendingCast = {
    id, label, payload, expected, manaCost: cost,
    deadline: performance.now() + SEQUENCE_TIME_LIMIT_MS,
  };
  game.applySlow((SEQUENCE_TIME_LIMIT_MS / 1000) + SLOW_TAIL_S);
  if (STATE.tracker) STATE.tracker.setEnabled(false);
  STATE.sequence.start({
    id, label, spell: label,
    buttons, expected_order: expected,
    time_limit_ms: SEQUENCE_TIME_LIMIT_MS,
    mana_cost: cost,
  });
  setStatus(`ULTIMATE  -${cost} MP  press in order`);
}

function onSequenceComplete({ id, order }) {
  if (STATE.tracker) STATE.tracker.setEnabled(true);
  const pending = STATE.pendingCast;
  if (!pending || pending.id !== id) {
    setStatus('MISCAST: no_pending');
    return;
  }
  STATE.pendingCast = null;
  const game = STATE.game;

  if (performance.now() > pending.deadline) {
    game.clearSlow();
    setStatus(`MISCAST: timeout (${pending.label})`);
    return;
  }
  const matches = order.length === pending.expected.length
    && order.every((v, i) => v === pending.expected[i]);
  if (!matches) {
    game.clearSlow();
    setStatus(`MISCAST: wrong_order (${pending.label})`);
    return;
  }
  if (!game.trySpendMana(pending.manaCost)) {
    game.clearSlow();
    setStatus(`MISCAST: no_mana (${pending.label})`);
    return;
  }
  const origin = [game.cx, game.cy];
  const result = judgePattern(pending.payload, game.enemies, origin, game.atkMul);
  castSpellNow(pending.label, pending.payload, pending.manaCost, result.geometry, result.hits);
}

function startRenderLoop() {
  STATE.spellFx = new SpellFX(STATE.particles);

  const tick = (now) => {
    const last = STATE.lastFrame || now;
    const dt = Math.min(0.05, (now - last) / 1000);
    STATE.lastFrame = now;

    const game = STATE.game;
    const { ctx, canvas, scene, caster, spellFx, particles, trail, sequence, gameOverScreen } = STATE;

    if (game && !game.gameOver) game.tick(dt);
    if (game && game.gameOver && !gameOverScreen.isActive()) {
      const { rank } = saveScore({ name: 'PLAYER', score: game.score, level: game.level });
      gameOverScreen.show({
        score: game.score,
        level: game.level,
        rank,
        scores: loadScores(),
        onRestart: () => {
          STATE.pendingCast = null;
          if (STATE.sequence) STATE.sequence.cancel();
          if (STATE.tracker) STATE.tracker.setEnabled(true);
          game.reset();
          gameOverScreen.hide();
          setStatus('READY');
        },
      });
      if (STATE.tracker) STATE.tracker.setEnabled(false);
    }

    if (ctx != null && canvas != null && game) {
      const w = game.width;
      const h = game.height;

      scene.setFromGame(game);
      caster.setGauge(scene.gauge);
      caster.setShieldRemaining(scene.shieldRemaining);
      caster.setDanger(scene.computeDanger());
      caster.update(dt);
      spellFx.update(dt);
      particles.update();
      if (sequence) sequence.update(dt);

      scene.drawBackground(ctx, w, h);
      scene.drawEnemies(ctx);
      caster.draw(ctx, scene.casterX, scene.casterY);
      spellFx.draw(ctx);
      particles.draw(ctx);
      trail.draw(ctx);
      if (sequence) sequence.draw(ctx);
      scene.drawHUD(ctx, w, h);
      gameOverScreen.draw(ctx, w, h);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function attachInput() {
  const tracker = new GestureTracker(STATE.canvas, {
    onStart: ({ x, y }) => {
      if (STATE.sequence && STATE.sequence.isActive()) return;
      STATE.trail.reset();
      STATE.trail.push(x, y);
    },
    onPoint: ({ x, y }) => { STATE.trail.push(x, y); },
    onCancel: () => { STATE.trail.reset(); },
    onPattern,
  });
  tracker.attach();
  STATE.tracker = tracker;

  STATE.sequence = new SequenceUI(STATE.canvas, onSequenceComplete);
  STATE.gameOverScreen = new GameOverScreen(STATE.canvas);
}

function bootstrap() {
  if (!initCanvas()) {
    setStatus('canvas init failed');
    return;
  }
  STATE.game = new GameState(window.innerWidth, window.innerHeight);
  attachInput();
  startRenderLoop();
  setStatus('READY');
}

window.addEventListener('DOMContentLoaded', bootstrap);
