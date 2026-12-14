/* StarPop Match-3 - Main UI Controller & Interaction Orchestrator (js/app.js) */
(function (root) {
  'use strict';

  var PROGRESS_KEY = 'starpop_match3_progress_v1';
  var AUTO_HINT_MS = 5000;

  var GEM_SVGS = [
    // 0: Ruby heart
    '<svg viewBox="0 0 28 28" width="20" height="20"><path d="M14 24 C5 18 3 10 8.2 6.4 C11 4.5 13 6.8 14 8.4 C15 6.8 17 4.5 19.8 6.4 C25 10 23 18 14 24 Z" fill="#ff476f" stroke="#ffb3c6" stroke-width="1.5"/></svg>',
    // 1: Sapphire diamond
    '<svg viewBox="0 0 28 28" width="20" height="20"><polygon points="14,3 24,14 14,25 4,14" fill="#3b82f6" stroke="#bfdbfe" stroke-width="1.5" stroke-linejoin="round"/></svg>',
    // 2: Emerald hexagon
    '<svg viewBox="0 0 28 28" width="20" height="20"><polygon points="14,3 23.5,8.5 23.5,19.5 14,25 4.5,19.5 4.5,8.5" fill="#10b981" stroke="#a7f3d0" stroke-width="1.5" stroke-linejoin="round"/></svg>',
    // 3: Amber 5-point star
    '<svg viewBox="0 0 28 28" width="20" height="20"><polygon points="14,3 17.3,10.2 25,11 19.2,16.2 20.8,24 14,20 7.2,24 8.8,16.2 3,11 10.7,10.2" fill="#f59e0b" stroke="#fef08a" stroke-width="1.4" stroke-linejoin="round"/></svg>',
    // 4: Amethyst crescent
    '<svg viewBox="0 0 28 28" width="20" height="20"><path d="M18.5 4.5 A10 10 0 1 0 18.5 23.5 A7.5 7.5 0 1 1 18.5 4.5 Z" fill="#a855f7" stroke="#f3e8ff" stroke-width="1.4" stroke-linejoin="round"/></svg>',
    // 5: Aqua crystal droplet
    '<svg viewBox="0 0 28 28" width="20" height="20"><path d="M14 3 C19.5 10 22 14.8 20.4 19.5 C18.8 23.8 9.2 23.8 7.6 19.5 C6 14.8 8.5 10 14 3 Z" fill="#06b6d4" stroke="#cffafe" stroke-width="1.5"/></svg>'
  ];

  var ICE_SVG = '<svg viewBox="0 0 28 28" width="20" height="20"><rect x="4" y="4" width="20" height="20" rx="5" fill="rgba(125,211,252,0.55)" stroke="#e0f2fe" stroke-width="1.8"/><path d="M8 12 L13 7 M15 21 L21 15" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round"/></svg>';
  var SCORE_SVG = '<svg viewBox="0 0 28 28" width="20" height="20"><polygon points="14,3 17.2,10 24.8,10.8 19,16 20.6,23.6 14,19.7 7.4,23.6 9,16 3.2,10.8 10.8,10" fill="#fde047" stroke="#fffbeb" stroke-width="1.4" stroke-linejoin="round"/></svg>';

  function loadProgress() {
    var fallback = { levels: {}, endlessBest: 0, lastLevelId: 1 };
    try {
      if (typeof localStorage === 'undefined') return fallback;
      var raw = localStorage.getItem(PROGRESS_KEY);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return {
        levels: parsed && parsed.levels ? parsed.levels : {},
        endlessBest: Number(parsed && parsed.endlessBest) || 0,
        lastLevelId: parsed && parsed.lastLevelId != null ? Number(parsed.lastLevelId) : 1
      };
    } catch (_) {
      return fallback;
    }
  }

  function saveProgress(progress) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
      }
    } catch (_) {
      // ignore storage errors
    }
  }

  function formatNumber(n) {
    return (Number(n) || 0).toLocaleString('zh-CN');
  }

  function StarPopApp() {
    this.Levels = root.Match3Levels;
    this.Engine = root.Match3Engine;
    this.Audio = root.Match3Audio;
    this.RendererClass = root.Match3Renderer;

    this.progress = loadProgress();
    this.currentLevelConfig = null;
    this.game = null;
    this.renderer = null;

    this.selected = null;
    this.hammerMode = false;
    this.isAnimating = false;
    this.dragState = null;

    this._hintTimer = null;
    this._toastTimer = null;
    this._modalTimers = [];

    this.el = {};
    this._cacheElements();
    this._initRenderer();
    this._bindEvents();
    this._syncMuteButton();

    // Launch last played level (or level 1)
    var startId = this.progress.lastLevelId;
    if (startId !== 0 && (startId < 1 || startId > this.Levels.LEVELS.length)) {
      startId = 1;
    }
    this.loadLevel(startId);
  }

  StarPopApp.prototype._cacheElements = function () {
    var byId = function (id) { return document.getElementById(id); };
    this.el = {
      canvas: byId('game-canvas'),
      canvasHolder: byId('canvas-holder'),
      boardFrame: byId('board-frame'),
      modeBanner: byId('mode-banner'),
      btnCancelHammer: byId('btn-cancel-hammer'),

      levelBadge: byId('level-badge'),
      btnLevels: byId('btn-levels'),
      btnRestart: byId('btn-restart'),
      btnMute: byId('btn-mute'),
      muteIcon: byId('mute-icon'),
      muteLabel: byId('mute-label'),

      movesLabel: byId('moves-label'),
      movesValue: byId('moves-value'),
      maxComboValue: byId('max-combo-value'),
      scoreValue: byId('score-value'),
      bestScoreBadge: byId('best-score-badge'),

      starProgressWrap: byId('star-progress-wrap'),
      starBarFill: byId('star-bar-fill'),
      starMarkers: [byId('star-marker-1'), byId('star-marker-2'), byId('star-marker-3')],
      starThresh: [byId('star-thresh-1'), byId('star-thresh-2'), byId('star-thresh-3')],

      levelSubtitle: byId('level-subtitle'),
      goalsList: byId('goals-list'),

      btnHint: byId('btn-hint'),
      btnHammer: byId('btn-hammer'),
      btnShuffle: byId('btn-shuffle'),
      btnExtraMoves: byId('btn-extra-moves'),
      countHammer: byId('count-hammer'),
      countShuffle: byId('count-shuffle'),
      countExtraMoves: byId('count-extra-moves'),

      toast: byId('toast'),

      modalLevels: byId('modal-levels'),
      btnCloseLevels: byId('btn-close-levels'),
      totalStarsPill: byId('total-stars-pill'),
      cardEndless: byId('card-endless'),
      endlessBestScore: byId('endless-best-score'),
      levelsGrid: byId('levels-grid'),

      modalWin: byId('modal-win'),
      winLevelName: byId('win-level-name'),
      winStars: byId('win-stars'),
      winScore: byId('win-score'),
      winCombo: byId('win-combo'),
      btnNextLevel: byId('btn-next-level'),
      btnWinReplay: byId('btn-win-replay'),
      btnWinLevels: byId('btn-win-levels'),

      modalLose: byId('modal-lose'),
      loseScore: byId('lose-score'),
      loseCombo: byId('lose-combo'),
      btnLoseContinue: byId('btn-lose-continue'),
      btnLoseRetry: byId('btn-lose-retry'),
      btnLoseLevels: byId('btn-lose-levels')
    };
  };

  StarPopApp.prototype._initRenderer = function () {
    var self = this;
    this.renderer = new this.RendererClass(this.el.canvas, { audio: this.Audio });
    if (typeof ResizeObserver !== 'undefined' && this.el.canvasHolder) {
      this._resizeObserver = new ResizeObserver(function () {
        self.renderer.resize();
      });
      this._resizeObserver.observe(this.el.canvasHolder);
    }
    window.addEventListener('resize', function () {
      self.renderer.resize();
    });
  };

  StarPopApp.prototype._bindEvents = function () {
    var self = this;

    // Header actions
    this.el.btnLevels.addEventListener('click', function () {
      self._playClick();
      self.openLevelsModal();
    });
    this.el.btnRestart.addEventListener('click', function () {
      self._playClick();
      self.restartLevel();
    });
    this.el.btnMute.addEventListener('click', function () {
      self.toggleMute();
    });

    // Boosters
    this.el.btnHint.addEventListener('click', function () {
      self._playClick();
      self.showHint(true);
    });
    this.el.btnHammer.addEventListener('click', function () {
      self._playClick();
      self.toggleHammerMode();
    });
    this.el.btnCancelHammer.addEventListener('click', function () {
      self._playClick();
      self.setHammerMode(false);
    });
    this.el.btnShuffle.addEventListener('click', function () {
      self._playClick();
      self.triggerShuffle();
    });
    this.el.btnExtraMoves.addEventListener('click', function () {
      self._playClick();
      self.triggerExtraMoves();
    });

    // Levels modal
    this.el.btnCloseLevels.addEventListener('click', function () {
      self._playClick();
      self.closeAllModals();
    });
    this.el.modalLevels.addEventListener('click', function (e) {
      if (e.target === self.el.modalLevels) {
        self._playClick();
        self.closeAllModals();
      }
    });
    this.el.cardEndless.addEventListener('click', function () {
      self._playClick();
      self.closeAllModals();
      self.loadLevel(0);
    });
    this.el.cardEndless.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        self._playClick();
        self.closeAllModals();
        self.loadLevel(0);
      }
    });

    // Win modal actions
    this.el.btnNextLevel.addEventListener('click', function () {
      self._playClick();
      self.closeAllModals();
      var nextId = self.currentLevelConfig.id < self.Levels.LEVELS.length
        ? self.currentLevelConfig.id + 1
        : 0;
      self.loadLevel(nextId);
    });
    this.el.btnWinReplay.addEventListener('click', function () {
      self._playClick();
      self.closeAllModals();
      self.restartLevel();
    });
    this.el.btnWinLevels.addEventListener('click', function () {
      self._playClick();
      self.closeAllModals();
      self.openLevelsModal();
    });

    // Lose modal actions
    this.el.btnLoseContinue.addEventListener('click', function () {
      self._playClick();
      self.closeAllModals();
      self.triggerExtraMoves();
    });
    this.el.btnLoseRetry.addEventListener('click', function () {
      self._playClick();
      self.closeAllModals();
      self.restartLevel();
    });
    this.el.btnLoseLevels.addEventListener('click', function () {
      self._playClick();
      self.closeAllModals();
      self.openLevelsModal();
    });

    // Canvas pointer interactions (click, mouse drag, touch swipe)
    var canvas = this.el.canvas;
    canvas.addEventListener('pointerdown', function (e) { self._onPointerDown(e); });
    canvas.addEventListener('pointermove', function (e) { self._onPointerMove(e); });
    canvas.addEventListener('pointerup', function (e) { self._onPointerUp(e); });
    canvas.addEventListener('pointercancel', function () { self.dragState = null; });
    canvas.addEventListener('pointerleave', function () {
      self.renderer.setHover(null);
    });

    // Keyboard shortcuts
    window.addEventListener('keydown', function (e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      var key = e.key.toLowerCase();
      if (key === 'escape') {
        if (self.hammerMode) {
          self.setHammerMode(false);
        } else if (self._hasOpenModal()) {
          self.closeAllModals();
        }
        return;
      }
      if (key === 'm') {
        self.toggleMute();
        return;
      }
      if (self._hasOpenModal()) return;
      if (key === 'h') {
        self.showHint(true);
      } else if (key === 'r') {
        self.restartLevel();
      }
    });
  };

  StarPopApp.prototype._playClick = function () {
    if (this.Audio && this.Audio.playClick) this.Audio.playClick();
  };

  StarPopApp.prototype.toggleMute = function () {
    if (!this.Audio) return;
    var next = !this.Audio.isMuted();
    this.Audio.setMuted(next);
    this._syncMuteButton();
    if (!next) this._playClick();
    this.showToast(next ? '🔇 音效已静音' : '🔊 音效已开启');
  };

  StarPopApp.prototype._syncMuteButton = function () {
    var muted = this.Audio ? this.Audio.isMuted() : false;
    this.el.btnMute.setAttribute('aria-pressed', muted ? 'true' : 'false');
    this.el.muteIcon.textContent = muted ? '🔇' : '🔊';
    this.el.muteLabel.textContent = muted ? '静音' : '音效';
  };

  StarPopApp.prototype._hasOpenModal = function () {
    return (
      !this.el.modalLevels.classList.contains('hidden') ||
      !this.el.modalWin.classList.contains('hidden') ||
      !this.el.modalLose.classList.contains('hidden')
    );
  };

  StarPopApp.prototype.closeAllModals = function () {
    this._clearModalTimers();
    this.el.modalLevels.classList.add('hidden');
    this.el.modalWin.classList.add('hidden');
    this.el.modalLose.classList.add('hidden');
    this._resetAutoHintTimer();
  };

  StarPopApp.prototype._clearModalTimers = function () {
    for (var i = 0; i < this._modalTimers.length; i++) {
      clearTimeout(this._modalTimers[i]);
    }
    this._modalTimers = [];
  };

  StarPopApp.prototype.loadLevel = function (levelId) {
    this._clearModalTimers();
    this.closeAllModals();
    this.isAnimating = false;
    this.selected = null;
    this.dragState = null;
    this.setHammerMode(false);

    var cfg = this.Levels.getLevel(levelId);
    if (!cfg) cfg = this.Levels.getLevel(1);
    this.currentLevelConfig = cfg;
    this.progress.lastLevelId = cfg.id;
    saveProgress(this.progress);

    this.game = this.Engine.createGame(cfg);
    var state = this.game.getState();

    this.renderer.setSelected(null);
    this.renderer.setHint(null);
    this.renderer.setHover(null);
    this.renderer.setState(state);
    this.renderer.resize();

    this._renderHUD(state);
    this._resetAutoHintTimer();
  };

  StarPopApp.prototype.restartLevel = function () {
    if (!this.currentLevelConfig) return;
    this.loadLevel(this.currentLevelConfig.id);
    this.showToast('已重新开始本关');
  };

  StarPopApp.prototype.setHammerMode = function (active) {
    this.hammerMode = !!active;
    if (this.renderer) this.renderer.setHammerMode(this.hammerMode);
    if (this.el.btnHammer) this.el.btnHammer.classList.toggle('active', this.hammerMode);
    if (this.el.boardFrame) this.el.boardFrame.classList.toggle('hammer-active', this.hammerMode);
    if (this.el.modeBanner) this.el.modeBanner.classList.toggle('hidden', !this.hammerMode);
    if (this.hammerMode) {
      this.selected = null;
      this.renderer.setSelected(null);
      this.renderer.setHint(null);
      this._clearAutoHintTimer();
    } else {
      this._resetAutoHintTimer();
    }
  };

  StarPopApp.prototype.toggleHammerMode = function () {
    if (this.isAnimating || !this.game) return;
    var st = this.game.getState();
    if (st.status !== 'playing') return;
    if (st.boosters.hammer <= 0) {
      this.showToast('魔法锤数量已用完');
      return;
    }
    this.setHammerMode(!this.hammerMode);
  };

  StarPopApp.prototype._clearAutoHintTimer = function () {
    if (this._hintTimer) {
      clearTimeout(this._hintTimer);
      this._hintTimer = null;
    }
  };

  StarPopApp.prototype._resetAutoHintTimer = function () {
    var self = this;
    this._clearAutoHintTimer();
    if (!this.game || this.isAnimating || this.hammerMode || this._hasOpenModal()) return;
    var st = this.game.getState();
    if (st.status !== 'playing') return;
    this._hintTimer = setTimeout(function () {
      self.showHint(false);
    }, AUTO_HINT_MS);
  };

  StarPopApp.prototype.showHint = function (manual) {
    if (this.isAnimating || !this.game || this._hasOpenModal()) return;
    var st = this.game.getState();
    if (st.status !== 'playing') return;
    var hint = this.game.getHint();
    if (hint) {
      this.renderer.setHint(hint);
      if (manual) this.showToast('💡 已为你标出推荐走法');
    } else if (manual) {
      this.showToast('当前没有可消除的走法');
    }
  };

  StarPopApp.prototype.triggerShuffle = function () {
    if (this.isAnimating || !this.game) return;
    var st = this.game.getState();
    if (st.status !== 'playing') return;
    if (st.boosters.shuffle <= 0) {
      this.showToast('洗牌道具已用完');
      return;
    }
    this.setHammerMode(false);
    var res = this.game.useShuffle();
    if (res && res.valid) {
      this._handleMoveResult(res);
    }
  };

  StarPopApp.prototype.triggerExtraMoves = function () {
    if (this.isAnimating || !this.game) return;
    var st = this.game.getState();
    if (st.isEndless) return;
    if (st.boosters.extraMoves <= 0) {
      this.showToast('+5步道具已用完');
      return;
    }
    this.setHammerMode(false);
    var res = this.game.useExtraMoves();
    if (res && res.valid) {
      this._handleMoveResult(res);
    }
  };

  StarPopApp.prototype._onPointerDown = function (e) {
    if (this.isAnimating || !this.game || this._hasOpenModal()) return;
    var st = this.game.getState();
    if (st.status !== 'playing') return;

    var cell = this.renderer.getCellFromPoint(e.clientX, e.clientY);
    if (!cell) {
      this.selected = null;
      this.renderer.setSelected(null);
      return;
    }

    this._resetAutoHintTimer();

    // Hammer mode: single click smashes gem
    if (this.hammerMode) {
      var targetGem = st.board[cell.r] && st.board[cell.r][cell.c];
      if (!targetGem) return;
      this.setHammerMode(false);
      var res = this.game.useHammer(cell.r, cell.c);
      if (res && res.valid) {
        this._handleMoveResult(res);
      }
      return;
    }

    this.dragState = {
      startCell: cell,
      startX: e.clientX,
      startY: e.clientY,
      swapped: false
    };

    try {
      this.el.canvas.setPointerCapture(e.pointerId);
    } catch (_) {}
  };

  StarPopApp.prototype._onPointerMove = function (e) {
    var hoverCell = this.renderer.getCellFromPoint(e.clientX, e.clientY);
    this.renderer.setHover(hoverCell);

    if (!this.dragState || this.dragState.swapped || this.isAnimating || this.hammerMode) return;

    var dx = e.clientX - this.dragState.startX;
    var dy = e.clientY - this.dragState.startY;
    var threshold = Math.max(16, (this.renderer.cellSize || 50) * 0.34);

    if (Math.hypot(dx, dy) >= threshold) {
      var dr = 0;
      var dc = 0;
      if (Math.abs(dx) >= Math.abs(dy)) {
        dc = dx > 0 ? 1 : -1;
      } else {
        dr = dy > 0 ? 1 : -1;
      }
      var from = this.dragState.startCell;
      var to = { r: from.r + dr, c: from.c + dc };
      this.dragState.swapped = true;
      this.selected = null;
      this.renderer.setSelected(null);
      this._attemptSwap(from, to);
    }
  };

  StarPopApp.prototype._onPointerUp = function (e) {
    if (!this.dragState) return;
    var drag = this.dragState;
    this.dragState = null;

    if (drag.swapped || this.isAnimating || this.hammerMode) return;

    var cell = this.renderer.getCellFromPoint(e.clientX, e.clientY) || drag.startCell;
    if (!cell) return;

    if (!this.selected) {
      this.selected = cell;
      this.renderer.setSelected(cell);
      if (this.Audio && this.Audio.playSelect) this.Audio.playSelect();
      return;
    }

    if (this.selected.r === cell.r && this.selected.c === cell.c) {
      this.selected = null;
      this.renderer.setSelected(null);
      return;
    }

    if (this.game.isAdjacent(this.selected.r, this.selected.c, cell.r, cell.c)) {
      var from = this.selected;
      this.selected = null;
      this.renderer.setSelected(null);
      this._attemptSwap(from, cell);
    } else {
      this.selected = cell;
      this.renderer.setSelected(cell);
      if (this.Audio && this.Audio.playSelect) this.Audio.playSelect();
    }
  };

  StarPopApp.prototype._attemptSwap = function (from, to) {
    if (this.isAnimating || !this.game) return;
    var st = this.game.getState();
    if (to.r < 0 || to.r >= st.rows || to.c < 0 || to.c >= st.cols) return;
    if (st.layout && st.layout[to.r] && st.layout[to.r][to.c] === 0) return;

    var res = this.game.trySwap(from.r, from.c, to.r, to.c);
    this._handleMoveResult(res);
  };

  StarPopApp.prototype._handleMoveResult = function (result) {
    var self = this;
    if (!result) return;

    this.isAnimating = true;
    this.selected = null;
    this.renderer.setSelected(null);
    this.renderer.setHint(null);
    this._clearAutoHintTimer();

    // Update moves immediately on valid swap so responsiveness feels instant
    if (result.valid && result.state) {
      this._updateMovesDisplay(result.state);
      this._updateBoostersDisplay(result.state);
    }

    this.renderer.playEvents(result.events || [], function (ev) {
      if (ev.type === 'clear' && typeof ev.totalScore === 'number') {
        self._updateScoreAndStars(ev.totalScore, result.state.starThresholds, result.state.isEndless);
      }
    }).then(function () {
      var finalState = result.state || self.game.getState();
      self.renderer.setState(finalState);
      self._recordProgress(finalState);
      self._renderHUD(finalState);
      self.isAnimating = false;

      if (finalState.status === 'won') {
        var wt = setTimeout(function () {
          self._openWinModal(finalState);
        }, 520);
        self._modalTimers.push(wt);
      } else if (finalState.status === 'lost') {
        var lt = setTimeout(function () {
          self._openLoseModal(finalState);
        }, 380);
        self._modalTimers.push(lt);
      } else {
        self._resetAutoHintTimer();
      }
    });
  };

  StarPopApp.prototype._recordProgress = function (state) {
    if (!state) return;
    var changed = false;
    if (state.isEndless) {
      if (state.score > this.progress.endlessBest) {
        this.progress.endlessBest = state.score;
        changed = true;
      }
    } else {
      var key = String(state.levelId);
      var prev = this.progress.levels[key] || { stars: 0, bestScore: 0 };
      if (state.score > prev.bestScore) {
        prev.bestScore = state.score;
        changed = true;
      }
      if (state.status === 'won') {
        var earnedStars = Math.max(1, state.stars || 1);
        if (earnedStars > prev.stars) {
          prev.stars = earnedStars;
          changed = true;
        }
      }
      this.progress.levels[key] = prev;
    }
    if (changed) saveProgress(this.progress);
  };

  StarPopApp.prototype._renderHUD = function (state) {
    if (!state) return;
    var cfg = this.currentLevelConfig || {};

    this.el.levelBadge.textContent = state.isEndless
      ? '🌌 ' + state.levelName
      : '第 ' + state.levelId + ' 关 · ' + state.levelName;

    this.el.levelSubtitle.textContent = cfg.subtitle || (state.isEndless ? '无限畅消 · 刷新高分' : '完成目标通关');

    this._updateMovesDisplay(state);
    this.el.maxComboValue.textContent = 'x' + (state.maxCombo || 0);

    var best = state.isEndless
      ? Math.max(this.progress.endlessBest, state.score)
      : Math.max((this.progress.levels[String(state.levelId)] || {}).bestScore || 0, state.score);
    this.el.bestScoreBadge.textContent = '最高 ' + formatNumber(best);

    this._updateScoreAndStars(state.score, state.starThresholds, state.isEndless);
    this._updateGoalsDisplay(state);
    this._updateBoostersDisplay(state);
  };

  StarPopApp.prototype._updateMovesDisplay = function (state) {
    if (state.isEndless || state.movesLeft == null || !isFinite(state.movesLeft)) {
      this.el.movesLabel.textContent = '模式步数';
      this.el.movesValue.textContent = '∞';
      this.el.movesValue.classList.remove('low-moves');
    } else {
      this.el.movesLabel.textContent = '剩余步数';
      this.el.movesValue.textContent = String(state.movesLeft);
      this.el.movesValue.classList.toggle('low-moves', state.movesLeft <= 5 && state.status === 'playing');
    }
  };

  StarPopApp.prototype._updateScoreAndStars = function (score, thresholds, isEndless) {
    this.el.scoreValue.textContent = formatNumber(score);
    var t = Array.isArray(thresholds) && thresholds.length >= 3 ? thresholds : [1000, 2000, 3000];
    var maxT = Math.max(1, t[2]);
    var pct = Math.min(100, Math.max(0, (score / maxT) * 100));
    this.el.starBarFill.style.width = pct.toFixed(1) + '%';

    for (var i = 0; i < 3; i++) {
      this.el.starThresh[i].textContent = formatNumber(t[i]);
      var reached = score >= t[i];
      this.el.starMarkers[i].classList.toggle('earned', reached);
    }
    this.el.starProgressWrap.classList.toggle('endless-stars', !!isEndless);
  };

  StarPopApp.prototype._updateGoalsDisplay = function (state) {
    var list = this.el.goalsList;
    list.innerHTML = '';

    var goals = state.goals || [];
    if (goals.length === 0) {
      var chip = document.createElement('div');
      chip.className = 'goal-chip';
      chip.innerHTML =
        '<div class="goal-left"><div class="goal-icon">' + SCORE_SVG + '</div>' +
        '<span class="goal-name">无尽高分挑战</span></div>' +
        '<span class="goal-progress">' + formatNumber(state.score) + ' 分</span>';
      list.appendChild(chip);
      return;
    }

    var gemTypes = (this.Levels && this.Levels.GEM_TYPES) || [];

    for (var i = 0; i < goals.length; i++) {
      var g = goals[i];
      var iconHtml = SCORE_SVG;
      var label = '目标分数';
      if (g.type === 'ice') {
        iconHtml = ICE_SVG;
        label = '清除冰块';
      } else if (g.type === 'collect') {
        var gt = gemTypes[g.color] || { name: '宝石' };
        iconHtml = GEM_SVGS[g.color] || SCORE_SVG;
        label = '收集' + gt.name;
      }

      var cur = Math.min(g.target, g.current || 0);
      var progText = g.done ? '✓ 已完成' : (formatNumber(cur) + ' / ' + formatNumber(g.target));

      var el = document.createElement('div');
      el.className = 'goal-chip' + (g.done ? ' done' : '');
      el.innerHTML =
        '<div class="goal-left"><div class="goal-icon">' + iconHtml + '</div>' +
        '<span class="goal-name">' + label + '</span></div>' +
        '<span class="goal-progress">' + progText + '</span>';
      list.appendChild(el);
    }
  };

  StarPopApp.prototype._updateBoostersDisplay = function (state) {
    var b = state.boosters || { hammer: 0, shuffle: 0, extraMoves: 0 };
    var playing = state.status === 'playing';

    this.el.countHammer.textContent = String(b.hammer);
    this.el.countShuffle.textContent = String(b.shuffle);
    this.el.countExtraMoves.textContent = String(b.extraMoves);

    this.el.btnHint.disabled = !playing;
    this.el.btnHammer.disabled = !playing || b.hammer <= 0;
    this.el.btnShuffle.disabled = !playing || b.shuffle <= 0;
    this.el.btnExtraMoves.disabled = !playing || state.isEndless || b.extraMoves <= 0;
  };

  StarPopApp.prototype.openLevelsModal = function () {
    var self = this;
    this.setHammerMode(false);
    this._clearAutoHintTimer();

    // Calculate total stars
    var totalStars = 0;
    var levels = this.Levels.LEVELS;
    for (var i = 0; i < levels.length; i++) {
      var rec = this.progress.levels[String(levels[i].id)];
      if (rec && rec.stars) totalStars += rec.stars;
    }
    this.el.totalStarsPill.textContent = '★ ' + totalStars + ' / ' + (levels.length * 3);
    this.el.endlessBestScore.textContent = formatNumber(this.progress.endlessBest);
    this.el.cardEndless.classList.toggle('current', this.currentLevelConfig && this.currentLevelConfig.id === 0);

    // Build 10 campaign level cards
    var grid = this.el.levelsGrid;
    grid.innerHTML = '';
    for (var j = 0; j < levels.length; j++) {
      (function (lvl) {
        var rec = self.progress.levels[String(lvl.id)] || { stars: 0, bestScore: 0 };
        var isCurrent = self.currentLevelConfig && self.currentLevelConfig.id === lvl.id;
        var tile = document.createElement('button');
        tile.type = 'button';
        tile.className = 'level-tile' + (isCurrent ? ' current' : '') + (rec.stars > 0 ? ' cleared' : '');

        var starsHtml = '';
        for (var s = 1; s <= 3; s++) {
          starsHtml += '<span class="tile-star' + (s <= rec.stars ? ' filled' : '') + '">★</span>';
        }

        tile.innerHTML =
          '<span class="level-num">' + lvl.id + '</span>' +
          '<span class="level-tile-name">' + lvl.name + '</span>' +
          '<span class="level-tile-sub">' + lvl.moves + '步</span>' +
          '<div class="tile-stars">' + starsHtml + '</div>';

        tile.addEventListener('click', function () {
          self._playClick();
          self.closeAllModals();
          self.loadLevel(lvl.id);
        });
        grid.appendChild(tile);
      })(levels[j]);
    }

    this.el.modalLevels.classList.remove('hidden');
  };

  StarPopApp.prototype._openWinModal = function (state) {
    var self = this;
    this._clearModalTimers();
    this.el.winLevelName.textContent = '第 ' + state.levelId + ' 关 · ' + state.levelName;
    this.el.winScore.textContent = formatNumber(state.score);
    this.el.winCombo.textContent = 'x' + Math.max(1, state.maxCombo || 1);

    var hasNext = state.levelId < this.Levels.LEVELS.length;
    this.el.btnNextLevel.textContent = hasNext ? '下一关 →' : '挑战无尽星空 🌌';

    var starEls = this.el.winStars.querySelectorAll('.big-star');
    var earned = Math.max(1, Math.min(3, state.stars || 1));
    for (var i = 0; i < starEls.length; i++) {
      starEls[i].classList.remove('earned');
    }

    this.el.modalWin.classList.remove('hidden');

    for (var s = 0; s < earned; s++) {
      (function (idx) {
        var t = setTimeout(function () {
          if (starEls[idx]) starEls[idx].classList.add('earned');
          if (self.Audio && self.Audio.playMatch) self.Audio.playMatch(idx + 2);
        }, 200 + idx * 210);
        self._modalTimers.push(t);
      })(s);
    }
  };

  StarPopApp.prototype._openLoseModal = function (state) {
    this.el.loseScore.textContent = formatNumber(state.score);
    this.el.loseCombo.textContent = 'x' + Math.max(0, state.maxCombo || 0);
    var canContinue = !state.isEndless && state.boosters && state.boosters.extraMoves > 0;
    this.el.btnLoseContinue.classList.toggle('hidden', !canContinue);
    this.el.modalLose.classList.remove('hidden');
  };

  StarPopApp.prototype.showToast = function (msg) {
    var self = this;
    if (!this.el.toast) return;
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this.el.toast.textContent = msg;
    this.el.toast.classList.remove('hidden');
    this._toastTimer = setTimeout(function () {
      self.el.toast.classList.add('hidden');
    }, 2200);
  };

  function boot() {
    if (!root.Match3Levels || !root.Match3Engine || !root.Match3Renderer) {
      return;
    }
    root.StarPopApp = new StarPopApp();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot);
    } else {
      boot();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
