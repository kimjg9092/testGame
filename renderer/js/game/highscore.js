'use strict';

/**
 * Local high-score table backed by localStorage.
 * Top 10 entries kept, sorted by score desc.
 */

const KEY = 'innerGate.highscores.v1';
const MAX_ENTRIES = 10;
const NAME_MAX = 12;

function safeParse(raw) {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v : [];
  } catch (_) {
    return [];
  }
}

export function loadScores() {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw == null) return [];
    return safeParse(raw)
      .filter(e => e && Number.isFinite(e.score))
      .slice(0, MAX_ENTRIES);
  } catch (_) {
    return [];
  }
}

export function saveScore({ name, score, level }) {
  const entry = {
    name: String(name || 'PLAYER').slice(0, NAME_MAX).toUpperCase(),
    score: score | 0,
    level: level | 0,
    when: Date.now(),
  };
  const all = loadScores();
  all.push(entry);
  all.sort((a, b) => (b.score | 0) - (a.score | 0));
  const trimmed = all.slice(0, MAX_ENTRIES);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(trimmed));
  } catch (err) {
    console.warn('[highscore.js] [saveScore] write failed:', err);
  }
  // Return entry's rank (1-based), or 0 if it didn't make the cut.
  const rank = trimmed.indexOf(entry) + 1;
  return { entry, rank, scores: trimmed };
}

export function clearScores() {
  try { window.localStorage.removeItem(KEY); } catch (_) {}
}
