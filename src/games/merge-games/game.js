/**
 * Merge Games - Game Logic
 */

import { initStorage, getSettings, updateSettings, getGameStats, updateGameStats } from '../../shared/storage.js';
import { awardLevelComplete } from '../../shared/meta.js';
import { initAccessibility, announce, isReducedMotionEnabled } from '../../shared/accessibility.js';
import { haptic } from '../../shared/haptics.js';
import { playSound, setSoundEnabled, resumeAudio } from '../../shared/audio.js';
import { recordLevel } from '../../shared/adaptive.js';
import { createHintSession, getHintTokens } from '../../shared/hints.js';
import { createInitialState, applyMerge } from './state.js';
import { createRenderer } from './renderer.js';
import { createInput } from './input.js';
import { createRetryOverlay, ResultType } from '../../shared/retry.js';
import { quickShare, generateShareText } from '../../shared/share.js';
import { getGameDailySeed, getGameDailyNumericSeed, completeDailyChallenge, isGameDailyCompleted } from '../../shared/daily.js';
import { generateLevel } from './generator.js';
import { setupPuzzleVisibilityHandler } from '../../shared/lifecycle.js';
import { set as storageSet, get as storageGet } from '../../shared/storage.js';
import { createLevelNav } from '../../shared/level-nav.js';

const GAME_ID = 'merge-games';
const LEVELS_URL = './levels.json';
const STATE_KEY = `mg:${GAME_ID}:progress`;

class MergeGame {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.levelDisplay = document.getElementById('level-display');
    this.movesDisplay = document.getElementById('moves-display');
    this.goalDisplay = document.getElementById('goal-display');
    this.levelProgress = document.getElementById('level-progress');
    this.taskText = document.getElementById('task-text');
    this.btnRestart = document.getElementById('btn-restart');
    this.btnPrev = document.getElementById('btn-prev');
    this.btnNext = document.getElementById('btn-next');
    this.btnSettings = document.getElementById('btn-settings');
    this.winOverlay = document.getElementById('win-overlay');
    this.settingsOverlay = document.getElementById('settings-overlay');

    this.levels = [];
    this.currentLevelIndex = 0;

    // Daily challenge mode (reachable via ?daily=true)
    this.isDailyMode = false;
    this.dailySeed = null;
    this.state = null;
    this.renderer = null;
    this.input = null;
    this.hintSession = null;

    // Shared win/loss retry overlay (created per level)
    this.retryOverlay = null;
    this.lastStars = 0;

    this.handleResize = this.handleResize.bind(this);
  }

  async init() {
    await initStorage();
    initAccessibility();

    // Gate synthesized SFX on the persisted sound setting
    setSoundEnabled(getSettings().soundEnabled);
    const res = await fetch(LEVELS_URL);
    this.levels = await res.json();

    this.renderer = createRenderer(this.canvas);
    this.renderer.setReducedMotion(isReducedMotionEnabled());
    this.input = createInput({
      canvas: this.canvas,
      renderer: this.renderer,
      getState: () => this.state,
      onMerge: (r1, c1, r2, c2) => this.handleMerge(r1, c1, r2, c2)
    });
    this.input.init();

    const stats = getGameStats(GAME_ID);
    this.currentLevelIndex = Math.min(stats.lastLevel || 0, this.levels.length - 1);

    // Daily challenge mode (?daily=true) — build today's seeded level.
    const urlParams = new URLSearchParams(window.location.search);
    this.isDailyMode = urlParams.get('daily') === 'true';
    if (this.isDailyMode) {
      this.dailySeed = getGameDailySeed(GAME_ID);
      this.generateDailyLevel();
    }

    window.addEventListener('resize', this.handleResize);
    this.setupButtons();

    // Level-select strip (must exist before startLevel so the board sizes
    // around it)
    this.initLevelNav();

    this.startLevel(this.currentLevelIndex);

    // Setup visibility handler for state persistence on backgrounding
    setupPuzzleVisibilityHandler({
      onSave: () => this.saveGameState()
    });

    // Check for persisted state and restore it
    this.restoreGameState();
  }

  /**
   * Build today's daily-challenge level from the seeded generator and make it
   * the only level (currentLevelIndex reset to 0).
   */
  generateDailyLevel() {
    const level = generateLevel(this.dailySeed);
    if (level) {
      this.levels = [level];
      this.currentLevelIndex = 0;
    } else {
      // Generator produced nothing solvable for today's seed; fall back to a
      // deterministic bundled level so the daily is identical for everyone.
      const idx = getGameDailyNumericSeed(GAME_ID) % this.levels.length;
      this.levels = [this.levels[idx]];
      this.currentLevelIndex = 0;
    }
  }

  /**
   * Build the bottom level-select strip (shared/level-nav.js).
   *
   * The strip is appended to the game column and placed in normal flow (not
   * the default fixed overlay) so it sits below the prev/next row and never
   * covers existing controls.
   */
  initLevelNav() {
    const container = document.querySelector('.game-container') || document.body;
    this.levelNav = createLevelNav({
      container,
      gameId: GAME_ID,
      totalLevels: this.levels.length,
      hasDaily: true,
      dailyCompleted: isGameDailyCompleted(GAME_ID),
      onLevelSelect: (index, restart) => {
        if (restart) {
          this.restartLevel();
        } else {
          this.startLevel(index);
          this.levelNav.setCurrentLevel(index);
        }
      },
      onDailySelect: () => {
        window.location.search = '?daily=true';
      },
    });
    this.levelNav.strip.style.position = 'relative';
    this.levelNav.strip.style.flexShrink = '0';
    window.dispatchEvent(new Event('resize'));
  }

  setupButtons() {
    this.btnRestart.addEventListener('click', () => this.restartLevel());
    this.btnPrev.addEventListener('click', () => this.prevLevel());
    this.btnNext.addEventListener('click', () => this.nextLevel());
    this.btnSettings.addEventListener('click', () => this.showSettings());
    const hintBtn = document.getElementById('btn-hint');
    if (hintBtn) hintBtn.addEventListener('click', () => {
      if (this.hintSession) this.hintSession.showHint();
      this.updateHintButton();
    });
    document.getElementById('btn-replay').addEventListener('click', () => {
      this.winOverlay.classList.remove('active');
      this.winOverlay.setAttribute('aria-hidden', 'true');
      this.restartLevel();
    });
    document.getElementById('btn-next-level').addEventListener('click', () => {
      this.winOverlay.classList.remove('active');
      this.winOverlay.setAttribute('aria-hidden', 'true');
      this.nextLevel();
    });
    document.getElementById('btn-close-settings').addEventListener('click', () => {
      this.settingsOverlay.classList.remove('active');
      this.settingsOverlay.setAttribute('aria-hidden', 'true');
    });
    document.getElementById('setting-sound').addEventListener('change', e => {
      updateSettings({ soundEnabled: e.target.checked });
      setSoundEnabled(e.target.checked);
    });
    document.getElementById('setting-motion').addEventListener('change', e => {
      updateSettings({ reducedMotion: e.target.checked });
      this.renderer.setReducedMotion(e.target.checked);
    });
  }

  startLevel(index) {
    if (index < 0 || index >= this.levels.length) return;
    this.levelStartTime = Date.now();
    if (index !== this.currentLevelIndex) this.levelRetries = 0;
    this.currentLevelIndex = index;
    const level = this.levels[index];
    this.state = createInitialState(level);

    // Reset hint session
    if (this.hintSession) { this.hintSession.destroy(); }
    if (this.renderer) this.renderer.setHintCells(null, null, null, null);
    this.hintSession = createHintSession({
      gameId: GAME_ID,
      level,
      getState: () => this.state,
      onHighlight: ({ move }) => {
        if (this.renderer) this.renderer.setHintCells(move.r1, move.c1, move.r2, move.c2);
        this.render();
      },
      onShowMove: ({ move }) => {
        if (this.renderer) this.renderer.setHintCells(move.r1, move.c1, move.r2, move.c2);
        this.render();
      },
      onAutoPlay: ({ move }) => {
        if (this.renderer) this.renderer.setHintCells(null, null, null, null);
        this.handleMerge(move.r1, move.c1, move.r2, move.c2);
      },
      onTokensEmpty: () => { this.updateHintButton(); },
    });
    this.updateHintButton();
    this.initRetryOverlay(index);

    this.handleResize();
    this.updateUI();
    this.render();
    announce(`Level ${index + 1}. Merge tiles to reach Tier ${level.task.targetTier}.`);
  }

  /**
   * (Re)create the shared win/loss retry overlay for the given level.
   * A fresh instance per level scopes the persisted failure count to
   * gameId:levelIndex.
   */
  initRetryOverlay(index) {
    if (this.retryOverlay) this.retryOverlay.destroy();
    this.retryOverlay = createRetryOverlay({
      container: document.body,
      gameId: GAME_ID,
      levelIndex: index,
      onRetry: () => this.restartLevel(),
      onNext: () => this.nextLevel(),
      onSkip: () => this.nextLevel(),
      onHint: () => {
        this.restartLevel();
        if (this.hintSession) this.hintSession.showHint();
        this.updateHintButton?.();
      },
      onShare: (stats) => {
        quickShare({
          title: 'Merge Games',
          text: generateShareText({
            gameName: 'Merge Games',
            moves: stats.moves,
            stars: stats.stars,
          }),
          url: window.location.href,
        });
      },
    });
  }

  updateHintButton() {
    const btn = document.getElementById('btn-hint');
    if (!btn) return;
    const tokens = getHintTokens();
    btn.textContent = `Hint (${tokens})`;
    btn.disabled = tokens <= 0;
  }

  restartLevel() {
    this.levelRetries = (this.levelRetries || 0) + 1;
    if (this.hintSession) this.hintSession.reset();
    this.startLevel(this.currentLevelIndex);
  }
  prevLevel() { if (this.currentLevelIndex > 0) this.startLevel(this.currentLevelIndex - 1); }
  nextLevel() { if (this.currentLevelIndex < this.levels.length - 1) this.startLevel(this.currentLevelIndex + 1); }

  handleMerge(r1, c1, r2, c2) {
    if (!this.state || this.state.status !== 'playing') return;
    const next = applyMerge(this.state, r1, c1, r2, c2);
    if (next === this.state) return; // invalid
    // Clear hint after any move
    if (this.renderer) this.renderer.setHintCells(null, null, null, null);
    const newTier = next.grid[r2][c2];
    this.state = next;
    this.updateUI();
    // Spawn burst first so the loop captures it on the same render frame
    if (this.renderer && this.renderer.spawnMergeBurst) {
      this.renderer.spawnMergeBurst(r2, c2, newTier);
    }
    this.render();
    haptic('merge');
    // Merge SFX (gated by the shared soundEnabled setting)
    resumeAudio();
    playSound('collect');
    if (this.state.status === 'won') {
      haptic('win');
      setTimeout(() => this.handleWin(), 250);
    }
  }

  async handleWin() {
    recordLevel(GAME_ID, { retryCount: this.levelRetries || 0, solveTime: Date.now() - (this.levelStartTime || Date.now()), hintUsage: this.hintSession?.level ?? 0 }, { won: true });
    const moves = this.state.moves;
    const level = this.levels[this.currentLevelIndex];
    const stars = moves <= 5 ? 3 : moves <= 10 ? 2 : 1;
    this.lastStars = stars;
    await updateGameStats(GAME_ID, { lastLevel: this.currentLevelIndex, played: 1, completed: 1, stars });
    await awardLevelComplete(GAME_ID, stars, { levelId: this.currentLevelIndex, moves });
    if (this.isDailyMode) completeDailyChallenge(GAME_ID);

    // Advance the level-select strip: mark this level complete, unlock + advance
    if (this.levelNav) {
      if (this.isDailyMode) {
        this.levelNav.completeDaily();
      } else {
        this.levelNav.completeLevel(this.currentLevelIndex);
      }
    }

    document.getElementById('stars-display').querySelectorAll('.star').forEach((el, i) => {
      el.classList.toggle('filled', i < stars);
    });
    document.getElementById('stats-summary').textContent = `Reached Tier ${level.task.targetTier} in ${moves} merge${moves !== 1 ? 's' : ''}!`;
    this.retryOverlay.show(ResultType.WIN, { moves, stars });
    announce(`Level complete! Reached Tier ${level.task.targetTier} in ${moves} merge${moves !== 1 ? 's' : ''}. ${stars} star${stars !== 1 ? 's' : ''}!`);
  }

  handleResize() {
    if (this.state && this.renderer) { this.renderer.resize(this.state); this.render(); }
  }

  render() {
    if (this.state && this.renderer) this.renderer.render(this.state, null);
  }

  updateUI() {
    if (!this.state) return;
    const level = this.levels[this.currentLevelIndex];
    this.levelDisplay.textContent = this.isDailyMode ? 'Daily' : this.currentLevelIndex + 1;
    this.movesDisplay.textContent = this.state.moves;
    this.goalDisplay.textContent = `T${level.task.targetTier}×${level.task.targetCount}`;
    this.levelProgress.textContent = this.isDailyMode
      ? 'Daily Challenge'
      : `Level ${this.currentLevelIndex + 1} / ${this.levels.length}`;
    this.taskText.textContent = `Merge tiles to reach Tier ${level.task.targetTier}` +
      (level.task.targetCount > 1 ? ` × ${level.task.targetCount}` : '');
    this.btnPrev.disabled = this.currentLevelIndex === 0;
    this.btnNext.disabled = this.currentLevelIndex >= this.levels.length - 1;
  }

  showSettings() {
    const s = getSettings();
    document.getElementById('setting-sound').checked = s.soundEnabled;
    document.getElementById('setting-motion').checked = s.reducedMotion;
    this.settingsOverlay.classList.add('active');
    this.settingsOverlay.setAttribute('aria-hidden', 'false');
  }

  /**
   * Save current game state for persistence on backgrounding
   * Persists level index, grid state, moves, and status
   */
  saveGameState() {
    try {
      if (!this.state || this.state.status === 'won') {
        // Don't persist completed games
        storageSet(STATE_KEY, null);
        return;
      }

      const gameState = {
        currentLevelIndex: this.currentLevelIndex,
        isDailyMode: this.isDailyMode,
        grid: this.state.grid.map(row => [...row]),
        moves: this.state.moves,
        width: this.state.width,
        height: this.state.height,
        status: this.state.status,
      };
      storageSet(STATE_KEY, gameState);
    } catch (e) {
      // Silently fail if storage is unavailable
    }
  }

  /**
   * Restore game state from localStorage
   * Returns true if state was restored, false otherwise
   */
  restoreGameState() {
    try {
      const saved = storageGet(STATE_KEY, null);
      if (!saved) return false;

      // Only restore if we're on the same level
      if (saved.currentLevelIndex !== this.currentLevelIndex) return false;
      if (saved.isDailyMode !== this.isDailyMode) return false;

      // Restore the game state
      this.state = {
        // The saved payload contains mutable play state. Keep the initialized
        // level goal, which applyMerge needs when checking completion.
        ...this.state,
        grid: saved.grid.map(row => [...row]),
        moves: saved.moves || 0,
        width: saved.width,
        height: saved.height,
        status: saved.status || 'playing',
      };

      // Re-render the restored state
      this.updateUI();
      this.render();

      // Clear the saved state after restoration
      storageSet(STATE_KEY, null);

      return true;
    } catch (e) {
      // Silently fail if restoration fails
      return false;
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const game = new MergeGame();
  game.init();
});

export { MergeGame };
export default MergeGame;
