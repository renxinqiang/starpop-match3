/* StarPop Match-3 - High-DPI Canvas 2D Renderer & VFX (window.Match3Renderer) */
(function (root) {
  'use strict';

  var GEM_PALETTE = [
    { key: 'ruby',     main: '#ff476f', light: '#ffb3c6', mid: '#ff1f53', dark: '#9e0b34', glow: 'rgba(255, 71, 111, 0.55)' },
    { key: 'sapphire', main: '#3b82f6', light: '#bfdbfe', mid: '#2563eb', dark: '#1e3a8a', glow: 'rgba(59, 130, 246, 0.55)' },
    { key: 'emerald',  main: '#10b981', light: '#a7f3d0', mid: '#059669', dark: '#065f46', glow: 'rgba(16, 185, 129, 0.55)' },
    { key: 'amber',    main: '#f59e0b', light: '#fef08a', mid: '#d97706', dark: '#92400e', glow: 'rgba(245, 158, 11, 0.58)' },
    { key: 'amethyst', main: '#a855f7', light: '#f3e8ff', mid: '#9333ea', dark: '#581c87', glow: 'rgba(168, 85, 247, 0.55)' },
    { key: 'aqua',     main: '#06b6d4', light: '#cffafe', mid: '#0891b2', dark: '#155e75', glow: 'rgba(6, 182, 212, 0.55)' }
  ];

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function easeOutBack(t) {
    var c1 = 1.70158;
    var c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }

  function cloneGrid(grid) {
    if (!grid) return [];
    var out = new Array(grid.length);
    for (var r = 0; r < grid.length; r++) {
      var row = grid[r];
      if (!row) {
        out[r] = [];
        continue;
      }
      out[r] = new Array(row.length);
      for (var c = 0; c < row.length; c++) {
        var cell = row[c];
        out[r][c] = cell && typeof cell === 'object'
          ? { id: cell.id, color: cell.color, special: cell.special || null }
          : cell;
      }
    }
    return out;
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    var rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function Match3Renderer(canvas, options) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.options = options || {};
    this.audio = this.options.audio || (typeof window !== 'undefined' ? window.Match3Audio : null);

    this.rows = 8;
    this.cols = 8;
    this.board = [];
    this.layout = [];
    this.ice = [];

    // Metrics
    this.dpr = 1;
    this.width = 480;
    this.height = 480;
    this.cellSize = 54;
    this.offsetX = 16;
    this.offsetY = 16;
    this.padding = 14;

    // Interactive state
    this.selected = null;
    this.hover = null;
    this.hint = null;
    this.hammerMode = false;

    // Animation state
    this._rafId = null;
    this._destroyed = false;
    this._lastTime = 0;
    this._clock = 0;
    this._animRunId = 0;
    this._activeAnim = null;

    // Ephemeral VFX
    this.particles = [];
    this.beams = [];
    this.rings = [];
    this.floaters = [];
    this.spawnPops = [];
    this.shakeTime = 0;
    this.shakeIntensity = 0;

    this.resize();
    this._startLoop();
  }

  Match3Renderer.prototype.resize = function () {
    if (!this.canvas) return;
    var parent = this.canvas.parentElement;
    var rect = parent ? parent.getBoundingClientRect() : this.canvas.getBoundingClientRect();
    var cssW = Math.max(240, Math.floor(rect.width || 480));
    var cssH = Math.max(240, Math.floor(rect.height || cssW));
    var size = Math.min(cssW, cssH);
    this.dpr = Math.min(2.5, (typeof window !== 'undefined' && window.devicePixelRatio) ? window.devicePixelRatio : 1);

    this.width = size;
    this.height = size;
    this.canvas.style.width = size + 'px';
    this.canvas.style.height = size + 'px';
    this.canvas.width = Math.round(size * this.dpr);
    this.canvas.height = Math.round(size * this.dpr);

    this._recomputeGridMetrics();
  };

  Match3Renderer.prototype._recomputeGridMetrics = function () {
    var rows = Math.max(1, this.rows || 8);
    var cols = Math.max(1, this.cols || 8);
    this.padding = Math.max(10, Math.round(this.width * 0.028));
    var availW = this.width - this.padding * 2;
    var availH = this.height - this.padding * 2;
    this.cellSize = Math.floor(Math.min(availW / cols, availH / rows));
    var boardW = this.cellSize * cols;
    var boardH = this.cellSize * rows;
    this.offsetX = Math.floor((this.width - boardW) / 2);
    this.offsetY = Math.floor((this.height - boardH) / 2);
  };

  Match3Renderer.prototype.setState = function (state) {
    if (!state) return;
    this._animRunId++;
    this._activeAnim = null;
    this.rows = state.rows || (state.board ? state.board.length : 8);
    this.cols = state.cols || (state.board && state.board[0] ? state.board[0].length : 8);
    this.board = cloneGrid(state.board);
    this.layout = cloneGrid(state.layout);
    this.ice = cloneGrid(state.ice);
    this._recomputeGridMetrics();
  };

  Match3Renderer.prototype.setSelected = function (pos) {
    this.selected = pos ? { r: pos.r, c: pos.c } : null;
  };

  Match3Renderer.prototype.setHover = function (pos) {
    this.hover = pos ? { r: pos.r, c: pos.c } : null;
  };

  Match3Renderer.prototype.setHint = function (move) {
    this.hint = move && move.from && move.to
      ? { from: { r: move.from.r, c: move.from.c }, to: { r: move.to.r, c: move.to.c } }
      : null;
  };

  Match3Renderer.prototype.setHammerMode = function (bool) {
    this.hammerMode = !!bool;
    if (this.canvas) {
      this.canvas.style.cursor = this.hammerMode ? 'crosshair' : 'pointer';
    }
  };

  Match3Renderer.prototype.getCellFromPoint = function (clientX, clientY) {
    if (!this.canvas) return null;
    var rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    var x = ((clientX - rect.left) / rect.width) * this.width;
    var y = ((clientY - rect.top) / rect.height) * this.height;
    var c = Math.floor((x - this.offsetX) / this.cellSize);
    var r = Math.floor((y - this.offsetY) / this.cellSize);
    if (r < 0 || r >= this.rows || c < 0 || c >= this.cols) return null;
    if (this.layout && this.layout[r] && this.layout[r][c] === 0) return null;
    return { r: r, c: c };
  };

  Match3Renderer.prototype._cellCenter = function (r, c) {
    return {
      x: this.offsetX + (c + 0.5) * this.cellSize,
      y: this.offsetY + (r + 0.5) * this.cellSize
    };
  };

  Match3Renderer.prototype._getAudio = function () {
    return this.audio || (typeof window !== 'undefined' ? window.Match3Audio : null);
  };

  Match3Renderer.prototype._triggerShake = function (intensity, duration) {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTime = Math.max(this.shakeTime, duration);
  };

  Match3Renderer.prototype._spawnParticles = function (x, y, colorIdx, count, style) {
    var pal = colorIdx >= 0 && colorIdx < GEM_PALETTE.length
      ? GEM_PALETTE[colorIdx]
      : { main: '#ffffff', light: '#fef08a', mid: '#38bdf8' };
    var n = count || 10;
    for (var i = 0; i < n; i++) {
      var angle = (Math.PI * 2 * i) / n + (Math.random() - 0.5) * 0.55;
      var speed = (style === 'ice' ? 75 : 95) + Math.random() * 145;
      var life = 0.36 + Math.random() * 0.32;
      var color = style === 'ice'
        ? (i % 2 === 0 ? '#e0f2fe' : '#7dd3fc')
        : style === 'rainbow'
          ? GEM_PALETTE[i % GEM_PALETTE.length].main
          : (i % 3 === 0 ? pal.light : pal.main);
      this.particles.push({
        x: x + (Math.random() - 0.5) * this.cellSize * 0.25,
        y: y + (Math.random() - 0.5) * this.cellSize * 0.25,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (style === 'confetti' ? 140 : 40),
        gravity: style === 'confetti' ? 280 : 340,
        size: (style === 'ice' ? 3.5 : 3) + Math.random() * (this.cellSize * 0.085),
        color: color,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 10,
        shape: style === 'ice' ? 'shard' : (i % 2 === 0 ? 'diamond' : 'circle'),
        age: 0,
        life: life
      });
    }
  };

  Match3Renderer.prototype._spawnRing = function (x, y, maxRadius, color, lineWidth, duration) {
    this.rings.push({
      x: x,
      y: y,
      maxRadius: maxRadius,
      color: color || '#ffffff',
      lineWidth: lineWidth || 5,
      age: 0,
      life: duration || 0.36
    });
  };

  Match3Renderer.prototype._spawnBeam = function (beamSpec) {
    var center = this._cellCenter(beamSpec.r, beamSpec.c);
    var color = '#fde68a';
    if (this.board[beamSpec.r] && this.board[beamSpec.r][beamSpec.c]) {
      var colIdx = this.board[beamSpec.r][beamSpec.c].color;
      if (colIdx >= 0 && colIdx < GEM_PALETTE.length) color = GEM_PALETTE[colIdx].main;
    }
    this.beams.push({
      kind: beamSpec.kind,
      r: beamSpec.r,
      c: beamSpec.c,
      x: center.x,
      y: center.y,
      color: color,
      targets: (beamSpec.targets || []).map(function (t) {
        return { r: t.r, c: t.c };
      }),
      age: 0,
      life: beamSpec.kind === 'rainbow' ? 0.42 : 0.34
    });
  };

  Match3Renderer.prototype._spawnFloater = function (x, y, text, color, scale, duration) {
    this.floaters.push({
      x: clamp(x, 60, this.width - 60),
      y: clamp(y, 44, this.height - 44),
      text: text,
      color: color || '#ffffff',
      scale: scale || 1,
      age: 0,
      life: duration || 0.92
    });
  };

  Match3Renderer.prototype._runTimedAnim = function (runId, durationMs, animObj) {
    var self = this;
    return new Promise(function (resolve) {
      if (self._destroyed || self._animRunId !== runId || durationMs <= 0) {
        resolve();
        return;
      }
      animObj.elapsed = 0;
      animObj.duration = durationMs / 1000;
      animObj.onComplete = resolve;
      self._activeAnim = animObj;
    });
  };

  Match3Renderer.prototype._comboLabel = function (combo, cellCount) {
    if (combo >= 5) return '连击 x' + combo + ' · 无敌!';
    if (combo === 4) return '连击 x4 · 绝佳!';
    if (combo === 3) return '连击 x3 · 太棒了!';
    if (combo === 2) return '连击 x2!';
    if (cellCount >= 6) return '太棒了!';
    return null;
  };

  Match3Renderer.prototype._specialComboLabel = function (kind) {
    switch (kind) {
      case 'rainbow-rainbow': return '终极星爆!';
      case 'rainbow-bomb': return '彩虹核爆!';
      case 'rainbow-striped': return '彩虹激光雨!';
      case 'rainbow-color': return '彩虹清屏!';
      case 'bomb-bomb': return '超级大爆炸!';
      case 'striped-bomb': return '巨型十字炮!';
      case 'striped-striped': return '十字激光!';
      default: return '超级连携!';
    }
  };

  Match3Renderer.prototype.playEvents = function (events, onStepProgress) {
    var self = this;
    var runId = ++this._animRunId;
    var list = Array.isArray(events) ? events : [];
    var audio = this._getAudio();

    var chain = Promise.resolve();

    list.forEach(function (ev, idx) {
      chain = chain.then(function () {
        if (self._destroyed || self._animRunId !== runId) return;
        var nextEv = list[idx + 1];
        var p = self._playSingleEvent(ev, nextEv, runId, audio);
        return Promise.resolve(p).then(function () {
          if (typeof onStepProgress === 'function' && !self._destroyed && self._animRunId === runId) {
            onStepProgress(ev, idx);
          }
        });
      });
    });

    return chain.then(function () {
      if (self._animRunId === runId) {
        self._activeAnim = null;
      }
    });
  };

  Match3Renderer.prototype._playSingleEvent = function (ev, nextEv, runId, audio) {
    var self = this;
    if (!ev || !ev.type) return Promise.resolve();

    switch (ev.type) {
      case 'swap': {
        if (audio && audio.playSwap) audio.playSwap();
        var cellA = (this.board[ev.from.r] && this.board[ev.from.r][ev.from.c]) || null;
        var cellB = (this.board[ev.to.r] && this.board[ev.to.r][ev.to.c]) || null;
        return this._runTimedAnim(runId, 155, {
          type: 'swap',
          from: ev.from,
          to: ev.to,
          cellA: cellA,
          cellB: cellB
        }).then(function () {
          if (self._animRunId !== runId) return;
          if (ev.boardAfter) {
            self.board = cloneGrid(ev.boardAfter);
          } else if (self.board[ev.from.r] && self.board[ev.to.r]) {
            self.board[ev.from.r][ev.from.c] = cellB;
            self.board[ev.to.r][ev.to.c] = cellA;
          }
        });
      }

      case 'invalidSwap': {
        if (audio && audio.playInvalid) audio.playInvalid();
        var invA = (this.board[ev.from.r] && this.board[ev.from.r][ev.from.c]) || null;
        var invB = (this.board[ev.to.r] && this.board[ev.to.r][ev.to.c]) || null;
        return this._runTimedAnim(runId, 240, {
          type: 'invalidSwap',
          from: ev.from,
          to: ev.to,
          cellA: invA,
          cellB: invB
        });
      }

      case 'booster': {
        if (ev.booster === 'hammer' && ev.target) {
          var hc = this._cellCenter(ev.target.r, ev.target.c);
          if (audio && audio.playBomb) audio.playBomb();
          this._spawnRing(hc.x, hc.y, this.cellSize * 1.15, '#fde047', 6, 0.34);
          this._spawnParticles(hc.x, hc.y, 3, 14);
          this._triggerShake(5, 0.18);
          return this._runTimedAnim(runId, 110, { type: 'pause' });
        }
        if (ev.booster === 'extraMoves') {
          if (audio && audio.playSpecialSpawn) audio.playSpecialSpawn();
          this._spawnFloater(this.width / 2, this.height * 0.44, '+5 步!', '#fde047', 1.35, 1.0);
          this._spawnParticles(this.width / 2, this.height * 0.44, 3, 18, 'rainbow');
          return this._runTimedAnim(runId, 220, { type: 'pause' });
        }
        return Promise.resolve();
      }

      case 'specialCombo': {
        var c1 = ev.from ? this._cellCenter(ev.from.r, ev.from.c) : { x: this.width / 2, y: this.height / 2 };
        var c2 = ev.to ? this._cellCenter(ev.to.r, ev.to.c) : c1;
        var mx = (c1.x + c2.x) / 2;
        var my = (c1.y + c2.y) / 2;
        var kind = ev.comboKind || '';

        if (kind.indexOf('rainbow') !== -1) {
          if (audio && audio.playRainbow) audio.playRainbow();
          this._spawnRing(mx, my, this.cellSize * 2.6, '#ffffff', 7, 0.45);
          this._spawnParticles(mx, my, -1, 24, 'rainbow');
          this._triggerShake(7, 0.32);
        } else if (kind.indexOf('bomb') !== -1) {
          if (audio && audio.playBomb) audio.playBomb();
          this._spawnRing(mx, my, this.cellSize * 2.4, '#fb923c', 8, 0.4);
          this._triggerShake(8, 0.28);
        } else {
          if (audio && audio.playLaser) audio.playLaser();
          this._spawnRing(mx, my, this.cellSize * 1.6, '#38bdf8', 6, 0.34);
          this._triggerShake(5, 0.2);
        }

        var banner = this._specialComboLabel(kind);
        this._spawnFloater(mx, my - this.cellSize * 0.4, banner, '#fef08a', 1.3, 1.05);

        // If NOT followed immediately by a clear event, clear affected here
        var followedByClear = nextEv && nextEv.type === 'clear';
        if (!followedByClear && ev.affected && ev.affected.length) {
          var affMap = {};
          for (var ai = 0; ai < ev.affected.length; ai++) {
            var ac = ev.affected[ai];
            affMap[ac.r + ',' + ac.c] = true;
            var pos = this._cellCenter(ac.r, ac.c);
            this._spawnParticles(pos.x, pos.y, ac.color, 8);
          }
          return this._runTimedAnim(runId, 220, { type: 'clear', clearMap: affMap }).then(function () {
            if (self._animRunId !== runId) return;
            for (var k = 0; k < ev.affected.length; k++) {
              var cell = ev.affected[k];
              if (self.board[cell.r]) self.board[cell.r][cell.c] = null;
            }
          });
        }
        return this._runTimedAnim(runId, 160, { type: 'pause' });
      }

      case 'clear': {
        var cells = ev.cells || [];
        var beams = ev.beams || [];
        var iceCracked = ev.iceCracked || [];
        var spawned = ev.spawned || [];
        var combo = ev.combo || 1;

        // Audio orchestration
        if (audio) {
          if (audio.playMatch) audio.playMatch(combo);
          var hasLaser = false, hasBomb = false, hasRainbow = false;
          for (var bi = 0; bi < beams.length; bi++) {
            if (beams[bi].kind === 'row' || beams[bi].kind === 'col') hasLaser = true;
            if (beams[bi].kind === 'bomb') hasBomb = true;
            if (beams[bi].kind === 'rainbow') hasRainbow = true;
          }
          if (hasLaser && audio.playLaser) audio.playLaser();
          if (hasBomb && audio.playBomb) audio.playBomb();
          if (hasRainbow && audio.playRainbow) audio.playRainbow();
          if (iceCracked.length > 0 && audio.playIceCrack) audio.playIceCrack();
          if (spawned.length > 0 && audio.playSpecialSpawn) audio.playSpecialSpawn();
        }

        // Beams & shockwaves
        for (var b = 0; b < beams.length; b++) {
          var bm = beams[b];
          this._spawnBeam(bm);
          var bc = this._cellCenter(bm.r, bm.c);
          if (bm.kind === 'bomb') {
            this._spawnRing(bc.x, bc.y, this.cellSize * 2.15, '#fbbf24', 7, 0.38);
            this._triggerShake(6.5, 0.24);
          } else if (bm.kind === 'rainbow') {
            this._spawnRing(bc.x, bc.y, this.cellSize * 1.8, '#e879f9', 6, 0.38);
            this._triggerShake(5, 0.22);
          } else {
            this._triggerShake(3.2, 0.14);
          }
        }

        // Map cleared cells + compute centroid
        var clearMap = {};
        var sumX = 0, sumY = 0;
        for (var i = 0; i < cells.length; i++) {
          var cc = cells[i];
          clearMap[cc.r + ',' + cc.c] = true;
          var pt = this._cellCenter(cc.r, cc.c);
          sumX += pt.x;
          sumY += pt.y;
          var pCount = cells.length > 14 ? 5 : 9;
          this._spawnParticles(pt.x, pt.y, cc.color, pCount, cc.special === 'rainbow' ? 'rainbow' : null);
        }

        // Ice cracks
        for (var ic = 0; ic < iceCracked.length; ic++) {
          var iceItem = iceCracked[ic];
          if (this.ice[iceItem.r]) {
            this.ice[iceItem.r][iceItem.c] = iceItem.remaining;
          }
          var ipt = this._cellCenter(iceItem.r, iceItem.c);
          this._spawnParticles(ipt.x, ipt.y, -1, 8, 'ice');
        }

        // Floating score & combo text
        if (cells.length > 0) {
          var avgX = sumX / cells.length;
          var avgY = sumY / cells.length;
          if (ev.scoreDelta > 0) {
            this._spawnFloater(avgX, avgY, '+' + ev.scoreDelta, '#ffffff', combo >= 3 ? 1.12 : 0.96, 0.85);
          }
          var cLabel = this._comboLabel(combo, cells.length);
          if (cLabel) {
            var cColor = combo >= 4 ? '#f472b6' : combo >= 3 ? '#fde047' : '#67e8f9';
            this._spawnFloater(avgX, avgY - this.cellSize * 0.62, cLabel, cColor, Math.min(1.42, 1.08 + combo * 0.08), 1.05);
          }
        }

        return this._runTimedAnim(runId, 210, {
          type: 'clear',
          clearMap: clearMap
        }).then(function () {
          if (self._animRunId !== runId) return;
          for (var j = 0; j < cells.length; j++) {
            var item = cells[j];
            if (self.board[item.r]) self.board[item.r][item.c] = null;
          }
          for (var s = 0; s < spawned.length; s++) {
            var sp = spawned[s];
            if (self.board[sp.r]) {
              self.board[sp.r][sp.c] = { id: sp.id, color: sp.color, special: sp.special };
            }
            var spt = self._cellCenter(sp.r, sp.c);
            self._spawnRing(spt.x, spt.y, self.cellSize * 0.95, '#fef08a', 4, 0.34);
            self.spawnPops.push({ r: sp.r, c: sp.c, age: 0, life: 0.28 });
          }
        });
      }

      case 'fall': {
        var moves = ev.moves || [];
        var spawnedGems = ev.spawned || [];
        var maxDist = 1;
        var movingIds = {};
        var fallingItems = [];

        for (var m = 0; m < moves.length; m++) {
          var mv = moves[m];
          var dist = Math.abs(mv.toR - mv.fromR) + Math.abs((mv.toC != null ? mv.toC : mv.fromC) - mv.fromC);
          if (dist > maxDist) maxDist = dist;
          movingIds[mv.id] = true;
          fallingItems.push({
            id: mv.id,
            color: mv.color,
            special: mv.special || null,
            fromR: mv.fromR,
            fromC: mv.fromC,
            toR: mv.toR,
            toC: mv.toC != null ? mv.toC : mv.fromC,
            isNew: false
          });
        }
        for (var n = 0; n < spawnedGems.length; n++) {
          var sg = spawnedGems[n];
          var sDist = Math.abs(sg.toR - sg.fromR);
          if (sDist > maxDist) maxDist = sDist;
          movingIds[sg.id] = true;
          fallingItems.push({
            id: sg.id,
            color: sg.color,
            special: sg.special || null,
            fromR: sg.fromR,
            fromC: sg.c,
            toR: sg.toR,
            toC: sg.c,
            isNew: true
          });
        }

        if (fallingItems.length === 0) {
          if (ev.boardAfter) this.board = cloneGrid(ev.boardAfter);
          return Promise.resolve();
        }

        var fallDur = clamp(145 + maxDist * 28, 165, 310);
        return this._runTimedAnim(runId, fallDur, {
          type: 'fall',
          items: fallingItems,
          movingIds: movingIds
        }).then(function () {
          if (self._animRunId !== runId) return;
          if (ev.boardAfter) {
            self.board = cloneGrid(ev.boardAfter);
          } else {
            for (var fi = 0; fi < fallingItems.length; fi++) {
              var it = fallingItems[fi];
              if (self.board[it.toR]) {
                self.board[it.toR][it.toC] = { id: it.id, color: it.color, special: it.special };
              }
            }
          }
        });
      }

      case 'shuffle': {
        if (audio && audio.playShuffle) audio.playShuffle();
        this._spawnFloater(this.width / 2, this.height * 0.45, '自动洗牌!', '#67e8f9', 1.25, 1.0);
        return this._runTimedAnim(runId, 380, {
          type: 'shuffle',
          boardBefore: cloneGrid(this.board),
          boardAfter: ev.boardAfter ? cloneGrid(ev.boardAfter) : cloneGrid(this.board)
        }).then(function () {
          if (self._animRunId !== runId) return;
          if (ev.boardAfter) self.board = cloneGrid(ev.boardAfter);
        });
      }

      case 'gameEnd': {
        if (ev.status === 'won') {
          if (audio && audio.playWin) audio.playWin();
          for (var w = 0; w < 5; w++) {
            var fx = this.width * (0.2 + 0.15 * w);
            var fy = this.height * (0.28 + (w % 2) * 0.16);
            this._spawnParticles(fx, fy, w % 6, 14, 'confetti');
          }
        } else if (ev.status === 'lost') {
          if (audio && audio.playLose) audio.playLose();
        }
        return Promise.resolve();
      }

      default:
        return Promise.resolve();
    }
  };

  Match3Renderer.prototype._startLoop = function () {
    var self = this;
    if (typeof requestAnimationFrame === 'undefined') return;
    this._lastTime = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    var tick = function (now) {
      if (self._destroyed) return;
      var dt = Math.min(0.05, Math.max(0.001, (now - self._lastTime) / 1000));
      self._lastTime = now;
      self._update(dt);
      self._render();
      self._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
  };

  Match3Renderer.prototype._update = function (dt) {
    this._clock += dt;

    // Active animation progression
    if (this._activeAnim) {
      var anim = this._activeAnim;
      anim.elapsed += dt;
      if (anim.elapsed >= anim.duration) {
        var cb = anim.onComplete;
        this._activeAnim = null;
        if (cb) cb();
      }
    }

    // Screen shake decay
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      if (this.shakeTime === 0) this.shakeIntensity = 0;
    }

    // Particles
    for (var i = this.particles.length - 1; i >= 0; i--) {
      var p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.98;
      p.rot += p.vrot * dt;
    }

    // Beams
    for (var b = this.beams.length - 1; b >= 0; b--) {
      this.beams[b].age += dt;
      if (this.beams[b].age >= this.beams[b].life) this.beams.splice(b, 1);
    }

    // Rings
    for (var r = this.rings.length - 1; r >= 0; r--) {
      this.rings[r].age += dt;
      if (this.rings[r].age >= this.rings[r].life) this.rings.splice(r, 1);
    }

    // Spawn pops
    for (var sp = this.spawnPops.length - 1; sp >= 0; sp--) {
      this.spawnPops[sp].age += dt;
      if (this.spawnPops[sp].age >= this.spawnPops[sp].life) this.spawnPops.splice(sp, 1);
    }

    // Floating texts
    for (var f = this.floaters.length - 1; f >= 0; f--) {
      var fl = this.floaters[f];
      fl.age += dt;
      fl.y -= 36 * dt;
      if (fl.age >= fl.life) this.floaters.splice(f, 1);
    }
  };

  Match3Renderer.prototype._render = function () {
    var ctx = this.ctx;
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    // Subtle screen shake
    if (this.shakeTime > 0 && this.shakeIntensity > 0) {
      var decay = clamp(this.shakeTime / 0.24, 0, 1);
      var sx = (Math.random() - 0.5) * 2 * this.shakeIntensity * decay;
      var sy = (Math.random() - 0.5) * 2 * this.shakeIntensity * decay;
      ctx.translate(sx, sy);
    }

    this._drawBoardCells(ctx);
    this._drawGemsLayer(ctx);
    this._drawIceLayer(ctx);
    this._drawInteractiveOverlays(ctx);
    this._drawBeams(ctx);
    this._drawRings(ctx);
    this._drawParticles(ctx);
    this._drawFloaters(ctx);

    ctx.restore();
  };

  Match3Renderer.prototype._drawBoardCells = function (ctx) {
    var cs = this.cellSize;
    var pad = Math.max(2, Math.round(cs * 0.045));
    var radius = Math.max(6, cs * 0.18);

    for (var r = 0; r < this.rows; r++) {
      for (var c = 0; c < this.cols; c++) {
        if (this.layout[r] && this.layout[r][c] === 0) continue;
        var x = this.offsetX + c * cs + pad;
        var y = this.offsetY + r * cs + pad;
        var w = cs - pad * 2;
        var h = cs - pad * 2;
        var isEven = (r + c) % 2 === 0;

        roundRectPath(ctx, x, y, w, h, radius);
        ctx.fillStyle = isEven ? 'rgba(34, 29, 72, 0.72)' : 'rgba(24, 21, 56, 0.62)';
        ctx.fill();

        // Subtle inner highlight border
        ctx.lineWidth = 1;
        ctx.strokeStyle = isEven ? 'rgba(167, 139, 250, 0.16)' : 'rgba(139, 92, 246, 0.10)';
        ctx.stroke();

        // Hover highlight glow on cell background
        if (this.hover && this.hover.r === r && this.hover.c === c && !this._activeAnim) {
          roundRectPath(ctx, x, y, w, h, radius);
          ctx.fillStyle = this.hammerMode ? 'rgba(251, 113, 133, 0.22)' : 'rgba(255, 255, 255, 0.10)';
          ctx.fill();
        }
      }
    }
  };

  Match3Renderer.prototype._getSpawnPopScale = function (r, c) {
    for (var i = 0; i < this.spawnPops.length; i++) {
      var sp = this.spawnPops[i];
      if (sp.r === r && sp.c === c) {
        var t = clamp(sp.age / sp.life, 0, 1);
        return lerp(0.25, 1, easeOutBack(t));
      }
    }
    return 1;
  };

  Match3Renderer.prototype._drawGemsLayer = function (ctx) {
    var anim = this._activeAnim;
    var cs = this.cellSize;

    // Clip falling gems cleanly to the board region
    ctx.save();
    roundRectPath(
      ctx,
      this.offsetX - 4,
      this.offsetY - 4,
      this.cols * cs + 8,
      this.rows * cs + 8,
      14
    );
    ctx.clip();

    if (anim && anim.type === 'shuffle') {
      var st = clamp(anim.elapsed / anim.duration, 0, 1);
      var showAfter = st >= 0.5;
      var grid = showAfter ? anim.boardAfter : anim.boardBefore;
      var phase = showAfter ? (st - 0.5) * 2 : 1 - st * 2; // 1 -> 0 -> 1
      var eased = easeOutCubic(phase);
      var cxBoard = this.offsetX + (this.cols * cs) / 2;
      var cyBoard = this.offsetY + (this.rows * cs) / 2;
      var swirlAngle = (1 - eased) * Math.PI * 0.75 * (showAfter ? -1 : 1);

      for (var sr = 0; sr < this.rows; sr++) {
        for (var sc = 0; sc < this.cols; sc++) {
          if (this.layout[sr] && this.layout[sr][sc] === 0) continue;
          var scell = grid[sr] && grid[sr][sc];
          if (!scell) continue;
          var pt = this._cellCenter(sr, sc);
          var dx = pt.x - cxBoard;
          var dy = pt.y - cyBoard;
          var distScale = lerp(0.38, 1, eased);
          var rx = cxBoard + (dx * Math.cos(swirlAngle) - dy * Math.sin(swirlAngle)) * distScale;
          var ry = cyBoard + (dx * Math.sin(swirlAngle) + dy * Math.cos(swirlAngle)) * distScale;
          this._drawGem(ctx, scell, rx, ry, lerp(0.25, 1, eased), lerp(0.35, 1, eased), 1, 1);
        }
      }
      ctx.restore();
      return;
    }

    // Draw static gems (skipping any actively animated cells)
    for (var r = 0; r < this.rows; r++) {
      for (var c = 0; c < this.cols; c++) {
        if (this.layout[r] && this.layout[r][c] === 0) continue;
        var cell = this.board[r] && this.board[r][c];
        if (!cell) continue;

        if (anim) {
          if (anim.type === 'swap' || anim.type === 'invalidSwap') {
            if ((anim.from.r === r && anim.from.c === c) || (anim.to.r === r && anim.to.c === c)) {
              continue;
            }
          } else if (anim.type === 'fall') {
            if (anim.movingIds[cell.id]) continue;
          }
        }

        var center = this._cellCenter(r, c);
        var scale = this._getSpawnPopScale(r, c);
        var alpha = 1;

        if (anim && anim.type === 'clear' && anim.clearMap[r + ',' + c]) {
          var ct = clamp(anim.elapsed / anim.duration, 0, 1);
          // Brief pop up then shrink out
          scale = ct < 0.25 ? lerp(1, 1.22, ct / 0.25) : lerp(1.22, 0.05, (ct - 0.25) / 0.75);
          alpha = clamp(1 - Math.max(0, ct - 0.35) / 0.65, 0, 1);
        } else if (this.selected && this.selected.r === r && this.selected.c === c && !anim) {
          scale *= 1.07 + Math.sin(this._clock * 7) * 0.03;
        } else if (this.hover && this.hover.r === r && this.hover.c === c && !anim) {
          scale *= 1.04;
        }

        this._drawGem(ctx, cell, center.x, center.y, scale, alpha, 1, 1);
      }
    }

    // Draw active swap / invalidSwap / fall animations
    if (anim && anim.type === 'swap') {
      var t = easeInOutCubic(clamp(anim.elapsed / anim.duration, 0, 1));
      var pFrom = this._cellCenter(anim.from.r, anim.from.c);
      var pTo = this._cellCenter(anim.to.r, anim.to.c);
      if (anim.cellB) {
        this._drawGem(ctx, anim.cellB, lerp(pTo.x, pFrom.x, t), lerp(pTo.y, pFrom.y, t), 1, 1, 1, 1);
      }
      if (anim.cellA) {
        var lift = 1 + Math.sin(t * Math.PI) * 0.1;
        this._drawGem(ctx, anim.cellA, lerp(pFrom.x, pTo.x, t), lerp(pFrom.y, pTo.y, t), lift, 1, 1, 1);
      }
    } else if (anim && anim.type === 'invalidSwap') {
      var it = clamp(anim.elapsed / anim.duration, 0, 1);
      var wave = Math.sin(it * Math.PI) * 0.44;
      var iFrom = this._cellCenter(anim.from.r, anim.from.c);
      var iTo = this._cellCenter(anim.to.r, anim.to.c);
      if (anim.cellB) {
        this._drawGem(ctx, anim.cellB, lerp(iTo.x, iFrom.x, wave), lerp(iTo.y, iFrom.y, wave), 1, 1, 1, 1);
      }
      if (anim.cellA) {
        this._drawGem(ctx, anim.cellA, lerp(iFrom.x, iTo.x, wave), lerp(iFrom.y, iTo.y, wave), 1, 1, 1, 1);
      }
    } else if (anim && anim.type === 'fall') {
      var ft = clamp(anim.elapsed / anim.duration, 0, 1);
      // Gravity drop in first 84%, soft landing squash-bounce in final 16%
      var dropT = clamp(ft / 0.84, 0, 1);
      var easedDrop = dropT * dropT; // accelerating gravity
      var squashT = ft > 0.84 ? (ft - 0.84) / 0.16 : 0;
      var sx = 1;
      var sy = 1;
      if (squashT > 0) {
        var bWave = Math.sin(squashT * Math.PI);
        sx = 1 + bWave * 0.11;
        sy = 1 - bWave * 0.11;
      }

      for (var fi = 0; fi < anim.items.length; fi++) {
        var item = anim.items[fi];
        var curR = lerp(item.fromR, item.toR, easedDrop);
        var curC = lerp(item.fromC, item.toC, easedDrop);
        var x = this.offsetX + (curC + 0.5) * cs;
        var y = this.offsetY + (curR + 0.5) * cs;
        var fAlpha = item.isNew ? clamp((curR + 0.85) / 0.9, 0, 1) : 1;
        this._drawGem(ctx, item, x, y, 1, fAlpha, sx, sy);
      }
    }

    ctx.restore();
  };

  Match3Renderer.prototype._drawGem = function (ctx, cell, x, y, scale, alpha, squashX, squashY) {
    if (!cell || alpha <= 0.01 || scale <= 0.02) return;
    var r = this.cellSize * 0.39;
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.translate(x, y);
    ctx.scale(scale * (squashX || 1), scale * (squashY || 1));

    // Rainbow special orb is color-agnostic
    if (cell.special === 'rainbow' || cell.color === -1) {
      this._drawRainbowOrb(ctx, r);
      ctx.restore();
      return;
    }

    var colorIdx = ((cell.color || 0) % GEM_PALETTE.length + GEM_PALETTE.length) % GEM_PALETTE.length;
    var pal = GEM_PALETTE[colorIdx];

    // Bomb pulsing outer energy halo
    if (cell.special === 'bomb') {
      var pulse = 0.88 + Math.sin(this._clock * 8) * 0.12;
      var halo = ctx.createRadialGradient(0, 0, r * 0.4, 0, 0, r * 1.28 * pulse);
      halo.addColorStop(0, 'rgba(254, 240, 138, 0.72)');
      halo.addColorStop(0.55, pal.glow);
      halo.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.28 * pulse, 0, Math.PI * 2);
      ctx.fill();
    }

    // Soft drop shadow beneath gem
    ctx.save();
    ctx.translate(0, r * 0.14);
    this._traceGemShape(ctx, colorIdx, r * 0.96);
    ctx.fillStyle = 'rgba(7, 6, 22, 0.42)';
    ctx.fill();
    ctx.restore();

    // Base rich jewel gradient
    var grad = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.08, 0, 0, r * 1.15);
    grad.addColorStop(0, pal.light);
    grad.addColorStop(0.32, pal.main);
    grad.addColorStop(0.78, pal.mid);
    grad.addColorStop(1, pal.dark);

    this._traceGemShape(ctx, colorIdx, r);
    ctx.fillStyle = grad;
    ctx.fill();

    // Crisp luminous rim
    ctx.lineWidth = Math.max(1.2, r * 0.075);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.stroke();

    // Inner facet table
    ctx.save();
    ctx.scale(0.62, 0.62);
    this._traceGemShape(ctx, colorIdx, r);
    var innerGrad = ctx.createLinearGradient(-r, -r, r, r);
    innerGrad.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
    innerGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0.06)');
    innerGrad.addColorStop(1, 'rgba(0, 0, 0, 0.12)');
    ctx.fillStyle = innerGrad;
    ctx.fill();
    ctx.restore();

    // Glossy specular highlight drop
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(-r * 0.26, -r * 0.34, r * 0.28, r * 0.14, -0.55, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(-r * 0.42, -r * 0.14, r * 0.075, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
    ctx.fill();
    ctx.restore();

    // Special overlays (striped-h, striped-v, bomb)
    if (cell.special === 'striped-h' || cell.special === 'striped-v') {
      this._drawStripedOverlay(ctx, colorIdx, r, cell.special === 'striped-h');
    } else if (cell.special === 'bomb') {
      this._drawBombOverlay(ctx, r);
    }

    ctx.restore();
  };

  Match3Renderer.prototype._traceGemShape = function (ctx, colorIdx, r) {
    ctx.beginPath();
    switch (colorIdx) {
      case 0: {
        // Ruby: plump faceted heart
        ctx.moveTo(0, r * 0.94);
        ctx.bezierCurveTo(-r * 1.12, r * 0.28, -r * 1.08, -r * 0.82, -r * 0.46, -r * 0.86);
        ctx.bezierCurveTo(-r * 0.14, -r * 0.88, 0, -r * 0.56, 0, -r * 0.46);
        ctx.bezierCurveTo(0, -r * 0.56, r * 0.14, -r * 0.88, r * 0.46, -r * 0.86);
        ctx.bezierCurveTo(r * 1.08, -r * 0.82, r * 1.12, r * 0.28, 0, r * 0.94);
        break;
      }
      case 1: {
        // Sapphire: crisp cut diamond (slightly rounded vertices)
        var pts = [
          [0, -r * 1.02],
          [r * 0.92, 0],
          [0, r * 1.02],
          [-r * 0.92, 0]
        ];
        this._roundedPolygon(ctx, pts, r * 0.16);
        break;
      }
      case 2: {
        // Emerald: jewel hexagon
        var hex = [];
        for (var i = 0; i < 6; i++) {
          var ang = (Math.PI / 3) * i - Math.PI / 2;
          hex.push([Math.cos(ang) * r * 0.98, Math.sin(ang) * r * 0.98]);
        }
        this._roundedPolygon(ctx, hex, r * 0.18);
        break;
      }
      case 3: {
        // Amber: plump 5-point star
        var star = [];
        for (var s = 0; s < 10; s++) {
          var rad = s % 2 === 0 ? r * 1.05 : r * 0.52;
          var a = (Math.PI / 5) * s - Math.PI / 2;
          star.push([Math.cos(a) * rad, Math.sin(a) * rad]);
        }
        this._roundedPolygon(ctx, star, r * 0.12);
        break;
      }
      case 4: {
        // Amethyst: mystical crescent moon
        ctx.arc(0, 0, r * 0.94, 0.45, Math.PI * 2 - 0.45, false);
        ctx.bezierCurveTo(r * 0.22, -r * 0.55, r * 0.22, r * 0.55, Math.cos(0.45) * r * 0.94, Math.sin(0.45) * r * 0.94);
        break;
      }
      case 5:
      default: {
        // Aqua: crystal teardrop / droplet
        ctx.moveTo(0, -r * 1.02);
        ctx.bezierCurveTo(r * 0.72, -r * 0.24, r * 0.92, r * 0.34, r * 0.72, r * 0.68);
        ctx.bezierCurveTo(r * 0.46, r * 1.06, -r * 0.46, r * 1.06, -r * 0.72, r * 0.68);
        ctx.bezierCurveTo(-r * 0.92, r * 0.34, -r * 0.72, -r * 0.24, 0, -r * 1.02);
        break;
      }
    }
    ctx.closePath();
  };

  Match3Renderer.prototype._roundedPolygon = function (ctx, pts, radius) {
    var len = pts.length;
    for (var i = 0; i < len; i++) {
      var prev = pts[(i - 1 + len) % len];
      var curr = pts[i];
      var next = pts[(i + 1) % len];
      var v1x = prev[0] - curr[0];
      var v1y = prev[1] - curr[1];
      var v2x = next[0] - curr[0];
      var v2y = next[1] - curr[1];
      var d1 = Math.hypot(v1x, v1y) || 1;
      var d2 = Math.hypot(v2x, v2y) || 1;
      var rad = Math.min(radius, d1 * 0.4, d2 * 0.4);
      var p1x = curr[0] + (v1x / d1) * rad;
      var p1y = curr[1] + (v1y / d1) * rad;
      var p2x = curr[0] + (v2x / d2) * rad;
      var p2y = curr[1] + (v2y / d2) * rad;
      if (i === 0) ctx.moveTo(p1x, p1y);
      else ctx.lineTo(p1x, p1y);
      ctx.quadraticCurveTo(curr[0], curr[1], p2x, p2y);
    }
  };

  Match3Renderer.prototype._drawStripedOverlay = function (ctx, colorIdx, r, isHorizontal) {
    ctx.save();
    this._traceGemShape(ctx, colorIdx, r * 0.96);
    ctx.clip();

    if (!isHorizontal) ctx.rotate(Math.PI / 2);

    // Three glowing energy stripes
    var offsets = [-r * 0.42, 0, r * 0.42];
    var sweep = ((this._clock * 1.6) % 2 - 1) * r * 1.4;
    for (var i = 0; i < offsets.length; i++) {
      var oy = offsets[i];
      var bandH = i === 1 ? r * 0.24 : r * 0.15;
      var g = ctx.createLinearGradient(-r, oy, r, oy);
      g.addColorStop(0, 'rgba(255, 255, 255, 0.25)');
      g.addColorStop(0.5, 'rgba(255, 255, 255, 0.92)');
      g.addColorStop(1, 'rgba(255, 255, 255, 0.25)');
      ctx.fillStyle = g;
      ctx.fillRect(-r * 1.1, oy - bandH / 2, r * 2.2, bandH);
    }

    // Animated light glint sweeping across stripes
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.fillRect(sweep - r * 0.22, -r * 1.1, r * 0.44, r * 2.2);
    ctx.restore();

    // Directional glowing chevrons outside gem rim
    ctx.save();
    if (!isHorizontal) ctx.rotate(Math.PI / 2);
    var bounce = Math.sin(this._clock * 7) * r * 0.08;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.lineWidth = Math.max(1.8, r * 0.11);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    var arrowX = r * 0.82 + bounce;
    var ah = r * 0.22;
    // Right chevron
    ctx.beginPath();
    ctx.moveTo(arrowX - ah * 0.7, -ah);
    ctx.lineTo(arrowX, 0);
    ctx.lineTo(arrowX - ah * 0.7, ah);
    ctx.stroke();
    // Left chevron
    ctx.beginPath();
    ctx.moveTo(-arrowX + ah * 0.7, -ah);
    ctx.lineTo(-arrowX, 0);
    ctx.lineTo(-arrowX + ah * 0.7, ah);
    ctx.stroke();
    ctx.restore();
  };

  Match3Renderer.prototype._drawBombOverlay = function (ctx, r) {
    var pulse = 0.92 + Math.sin(this._clock * 9) * 0.12;
    ctx.save();
    // Glowing inner core
    var core = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 0.62 * pulse);
    core.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
    core.addColorStop(0.45, 'rgba(254, 240, 138, 0.85)');
    core.addColorStop(1, 'rgba(251, 146, 60, 0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.62 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Orbiting explosive ring
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.92)';
    ctx.lineWidth = Math.max(1.8, r * 0.11);
    ctx.setLineDash([r * 0.32, r * 0.22]);
    ctx.rotate(this._clock * 2.4);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.92 * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  };

  Match3Renderer.prototype._drawRainbowOrb = function (ctx, r) {
    var t = this._clock;
    // Soft rainbow aura
    var aura = ctx.createRadialGradient(0, 0, r * 0.25, 0, 0, r * 1.22);
    aura.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
    aura.addColorStop(0.55, 'rgba(232, 121, 249, 0.42)');
    aura.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.22, 0, Math.PI * 2);
    ctx.fill();

    // Rotating 6-color prism petals clipped to orb
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.94, 0, Math.PI * 2);
    ctx.clip();

    ctx.save();
    ctx.rotate(t * 1.7);
    var slice = (Math.PI * 2) / GEM_PALETTE.length;
    for (var i = 0; i < GEM_PALETTE.length; i++) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r * 1.05, i * slice, (i + 1) * slice + 0.04);
      ctx.closePath();
      ctx.fillStyle = GEM_PALETTE[i].main;
      ctx.fill();
    }
    ctx.restore();

    // Luminous prism core & glossy sphere shading
    var sphere = ctx.createRadialGradient(-r * 0.25, -r * 0.28, r * 0.06, 0, 0, r * 0.98);
    sphere.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
    sphere.addColorStop(0.35, 'rgba(255, 255, 255, 0.28)');
    sphere.addColorStop(0.75, 'rgba(15, 23, 42, 0.08)');
    sphere.addColorStop(1, 'rgba(15, 23, 42, 0.45)');
    ctx.fillStyle = sphere;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.96, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Crystal ring + 4-point star center sparkle
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = Math.max(1.8, r * 0.1);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.94, 0, Math.PI * 2);
    ctx.stroke();

    ctx.save();
    ctx.rotate(-t * 1.1);
    var spR = r * (0.48 + Math.sin(t * 6) * 0.06);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    for (var k = 0; k < 8; k++) {
      var rad = k % 2 === 0 ? spR : spR * 0.28;
      var ang = (Math.PI / 4) * k;
      if (k === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
      else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  Match3Renderer.prototype._drawIceLayer = function (ctx) {
    var cs = this.cellSize;
    var pad = Math.max(2, Math.round(cs * 0.04));
    var radius = Math.max(6, cs * 0.18);

    for (var r = 0; r < this.rows; r++) {
      for (var c = 0; c < this.cols; c++) {
        var lvl = (this.ice[r] && this.ice[r][c]) || 0;
        if (lvl <= 0) continue;
        var x = this.offsetX + c * cs + pad;
        var y = this.offsetY + r * cs + pad;
        var w = cs - pad * 2;
        var h = cs - pad * 2;

        ctx.save();
        roundRectPath(ctx, x, y, w, h, radius);

        if (lvl === 1) {
          // Layer 1: translucent thin frost frame with crystalline glint
          var g1 = ctx.createLinearGradient(x, y, x + w, y + h);
          g1.addColorStop(0, 'rgba(224, 242, 254, 0.34)');
          g1.addColorStop(0.5, 'rgba(125, 211, 252, 0.14)');
          g1.addColorStop(1, 'rgba(186, 230, 253, 0.32)');
          ctx.fillStyle = g1;
          ctx.fill();

          ctx.lineWidth = 2;
          ctx.strokeStyle = 'rgba(186, 230, 253, 0.85)';
          ctx.stroke();

          // Subtle crack/frost diagonal sheen
          ctx.beginPath();
          ctx.moveTo(x + w * 0.16, y + h * 0.28);
          ctx.lineTo(x + w * 0.34, y + h * 0.14);
          ctx.moveTo(x + w * 0.66, y + h * 0.86);
          ctx.lineTo(x + w * 0.86, y + h * 0.68);
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
          ctx.stroke();
        } else {
          // Layer 2: thick faceted crystalline ice block
          var g2 = ctx.createLinearGradient(x, y, x + w, y + h);
          g2.addColorStop(0, 'rgba(240, 249, 255, 0.62)');
          g2.addColorStop(0.45, 'rgba(125, 211, 252, 0.38)');
          g2.addColorStop(1, 'rgba(56, 189, 248, 0.52)');
          ctx.fillStyle = g2;
          ctx.fill();

          ctx.lineWidth = 2.8;
          ctx.strokeStyle = 'rgba(224, 242, 254, 0.96)';
          ctx.stroke();

          // Faceted crystal bevel inner box
          var inset = Math.max(4, cs * 0.11);
          roundRectPath(ctx, x + inset, y + inset, w - inset * 2, h - inset * 2, radius * 0.65);
          ctx.lineWidth = 1.2;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.62)';
          ctx.stroke();

          // Diagonal ice shine band
          ctx.save();
          roundRectPath(ctx, x, y, w, h, radius);
          ctx.clip();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.26)';
          ctx.beginPath();
          ctx.moveTo(x - w * 0.1, y + h * 0.38);
          ctx.lineTo(x + w * 0.42, y - h * 0.1);
          ctx.lineTo(x + w * 0.64, y - h * 0.1);
          ctx.lineTo(x - w * 0.1, y + h * 0.6);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }

        // Twinkling frost corner star
        var twinkle = 0.45 + 0.55 * Math.sin(this._clock * 4 + r * 1.7 + c * 2.3);
        ctx.fillStyle = 'rgba(255, 255, 255, ' + (twinkle * (lvl === 2 ? 0.9 : 0.65)).toFixed(2) + ')';
        ctx.beginPath();
        ctx.arc(x + w * 0.82, y + h * 0.18, lvl === 2 ? 2.6 : 1.9, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
      }
    }
  };

  Match3Renderer.prototype._drawInteractiveOverlays = function (ctx) {
    var cs = this.cellSize;

    // Hint glow rings + nudging directional arrow
    if (this.hint && !this._activeAnim) {
      var pulse = 0.55 + 0.45 * Math.sin(this._clock * 6);
      var targets = [this.hint.from, this.hint.to];
      for (var i = 0; i < targets.length; i++) {
        var pos = targets[i];
        var x = this.offsetX + pos.c * cs + 3;
        var y = this.offsetY + pos.r * cs + 3;
        ctx.save();
        roundRectPath(ctx, x, y, cs - 6, cs - 6, cs * 0.2);
        ctx.strokeStyle = 'rgba(253, 224, 71, ' + (0.55 + pulse * 0.45).toFixed(2) + ')';
        ctx.lineWidth = 3;
        ctx.shadowColor = '#fde047';
        ctx.shadowBlur = 12 * pulse;
        ctx.stroke();
        ctx.restore();
      }

      // Gentle directional chevron between hint.from and hint.to
      var p1 = this._cellCenter(this.hint.from.r, this.hint.from.c);
      var p2 = this._cellCenter(this.hint.to.r, this.hint.to.c);
      var mx = (p1.x + p2.x) / 2;
      var my = (p1.y + p2.y) / 2;
      var ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
      var slide = Math.sin(this._clock * 6) * 3.5;

      ctx.save();
      ctx.translate(mx + Math.cos(ang) * slide, my + Math.sin(ang) * slide);
      ctx.rotate(ang);
      ctx.fillStyle = '#fef08a';
      ctx.shadowColor = '#f59e0b';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(-5, -6);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-5, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Selection glowing ring
    if (this.selected && !this._activeAnim) {
      var sx = this.offsetX + this.selected.c * cs + 2.5;
      var sy = this.offsetY + this.selected.r * cs + 2.5;
      var sp = 0.72 + 0.28 * Math.sin(this._clock * 8);
      ctx.save();
      roundRectPath(ctx, sx, sy, cs - 5, cs - 5, cs * 0.2);
      ctx.strokeStyle = 'rgba(255, 255, 255, ' + sp.toFixed(2) + ')';
      ctx.lineWidth = 3.2;
      ctx.shadowColor = '#a78bfa';
      ctx.shadowBlur = 14;
      ctx.stroke();
      ctx.restore();
    }

    // Hammer target crosshair overlay
    if (this.hammerMode && this.hover && !this._activeAnim) {
      var hc = this._cellCenter(this.hover.r, this.hover.c);
      var hr = cs * 0.42 + Math.sin(this._clock * 10) * 2;
      ctx.save();
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 2.6;
      ctx.shadowColor = '#fb7185';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(hc.x, hc.y, hr, 0, Math.PI * 2);
      ctx.stroke();

      // Crosshair ticks
      var tick = cs * 0.16;
      ctx.beginPath();
      ctx.moveTo(hc.x - hr - 4, hc.y); ctx.lineTo(hc.x - hr + tick, hc.y);
      ctx.moveTo(hc.x + hr + 4, hc.y); ctx.lineTo(hc.x + hr - tick, hc.y);
      ctx.moveTo(hc.x, hc.y - hr - 4); ctx.lineTo(hc.x, hc.y - hr + tick);
      ctx.moveTo(hc.x, hc.y + hr + 4); ctx.lineTo(hc.x, hc.y + hr - tick);
      ctx.stroke();
      ctx.restore();
    }
  };

  Match3Renderer.prototype._drawBeams = function (ctx) {
    var cs = this.cellSize;
    for (var i = 0; i < this.beams.length; i++) {
      var b = this.beams[i];
      var t = clamp(b.age / b.life, 0, 1);
      var alpha = t < 0.2 ? t / 0.2 : 1 - (t - 0.2) / 0.8;
      var thickness = cs * 0.56 * (1 - t * 0.55);

      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);

      if (b.kind === 'row') {
        var x1 = this.offsetX;
        var x2 = this.offsetX + this.cols * cs;
        ctx.fillStyle = b.color;
        ctx.shadowColor = b.color;
        ctx.shadowBlur = 18;
        ctx.fillRect(x1, b.y - thickness / 2, x2 - x1, thickness);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x1, b.y - thickness * 0.24, x2 - x1, thickness * 0.48);
      } else if (b.kind === 'col') {
        var y1 = this.offsetY;
        var y2 = this.offsetY + this.rows * cs;
        ctx.fillStyle = b.color;
        ctx.shadowColor = b.color;
        ctx.shadowBlur = 18;
        ctx.fillRect(b.x - thickness / 2, y1, thickness, y2 - y1);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(b.x - thickness * 0.24, y1, thickness * 0.48, y2 - y1);
      } else if (b.kind === 'rainbow' && b.targets && b.targets.length) {
        ctx.lineCap = 'round';
        for (var j = 0; j < b.targets.length; j++) {
          var tp = this._cellCenter(b.targets[j].r, b.targets[j].c);
          var arcColor = GEM_PALETTE[j % GEM_PALETTE.length].main;
          ctx.strokeStyle = arcColor;
          ctx.shadowColor = arcColor;
          ctx.shadowBlur = 12;
          ctx.lineWidth = 4.5 * (1 - t * 0.5);
          ctx.beginPath();
          ctx.moveTo(b.x, b.y);
          var midX = (b.x + tp.x) / 2 + Math.sin(this._clock * 25 + j) * 10;
          var midY = (b.y + tp.y) / 2 + Math.cos(this._clock * 25 + j) * 10;
          ctx.quadraticCurveTo(midX, midY, tp.x, tp.y);
          ctx.stroke();

          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.8;
          ctx.stroke();
        }
      }

      ctx.restore();
    }
  };

  Match3Renderer.prototype._drawRings = function (ctx) {
    for (var i = 0; i < this.rings.length; i++) {
      var ring = this.rings[i];
      var t = clamp(ring.age / ring.life, 0, 1);
      var rad = lerp(this.cellSize * 0.22, ring.maxRadius, easeOutCubic(t));
      ctx.save();
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = ring.lineWidth * (1 - t * 0.65);
      ctx.shadowColor = ring.color;
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  };

  Match3Renderer.prototype._drawParticles = function (ctx) {
    for (var i = 0; i < this.particles.length; i++) {
      var p = this.particles[i];
      var t = clamp(p.age / p.life, 0, 1);
      var alpha = 1 - t;
      var sz = p.size * (1 - t * 0.45);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, sz, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'shard') {
        ctx.beginPath();
        ctx.moveTo(0, -sz * 1.4);
        ctx.lineTo(sz * 0.7, 0);
        ctx.lineTo(0, sz * 1.2);
        ctx.lineTo(-sz * 0.6, 0);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillRect(-sz, -sz, sz * 2, sz * 2);
      }
      ctx.restore();
    }
  };

  Match3Renderer.prototype._drawFloaters = function (ctx) {
    for (var i = 0; i < this.floaters.length; i++) {
      var fl = this.floaters[i];
      var t = clamp(fl.age / fl.life, 0, 1);
      var pop = t < 0.16 ? easeOutBack(t / 0.16) : 1;
      var alpha = t > 0.65 ? 1 - (t - 0.65) / 0.35 : 1;
      var fontSize = Math.round(clamp(this.cellSize * 0.36, 15, 24) * fl.scale);

      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.translate(fl.x, fl.y);
      ctx.scale(pop, pop);
      ctx.font = '800 ' + fontSize + 'px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(15, 11, 36, 0.85)';
      ctx.strokeText(fl.text, 0, 0);
      ctx.fillStyle = fl.color;
      ctx.fillText(fl.text, 0, 0);
      ctx.restore();
    }
  };

  Match3Renderer.prototype.destroy = function () {
    this._destroyed = true;
    this._animRunId++;
    this._activeAnim = null;
    if (this._rafId != null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  };

  Match3Renderer.GEM_PALETTE = GEM_PALETTE;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Match3Renderer;
  }
  if (root) {
    root.Match3Renderer = Match3Renderer;
  }
})(typeof window !== 'undefined' ? window : globalThis);
