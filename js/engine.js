(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof window !== 'undefined') {
    window.Match3Engine = api;
  } else if (root) {
    root.Match3Engine = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SPECIAL_TYPES = {
    NONE: null,
    STRIPED_H: 'striped-h',
    STRIPED_V: 'striped-v',
    BOMB: 'bomb',
    RAINBOW: 'rainbow'
  };

  var BASE_GEM_SCORE = 60;
  var ICE_CRACK_SCORE = 80;
  var LEFTOVER_MOVE_BONUS = 150;

  var SPECIAL_SPAWN_BONUS = {
    'striped-h': 100,
    'striped-v': 100,
    'bomb': 150,
    'rainbow': 250
  };

  var SPECIAL_COMBO_BONUS = {
    'striped-striped': 250,
    'bomb-bomb': 400,
    'striped-bomb': 450,
    'rainbow-color': 300,
    'rainbow-striped': 600,
    'rainbow-bomb': 650,
    'rainbow-rainbow': 1000
  };

  function coordKey(r, c) {
    return r + ',' + c;
  }

  function cloneCell(cell) {
    if (!cell) return null;
    return {
      id: cell.id,
      color: cell.color,
      special: cell.special
    };
  }

  function isStriped(special) {
    return special === SPECIAL_TYPES.STRIPED_H || special === SPECIAL_TYPES.STRIPED_V;
  }

  function isRainbow(cell) {
    return Boolean(cell && cell.special === SPECIAL_TYPES.RAINBOW);
  }

  function Match3Game(levelConfig, options) {
    var cfg = levelConfig || {};
    var opts = options || {};

    this._rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
    this._nextId = 1;

    this.levelId = cfg.id !== undefined ? cfg.id : 1;
    this.levelName = cfg.name || ('第 ' + this.levelId + ' 关');
    this.isEndless = Boolean(cfg.isEndless);
    this.rows = cfg.rows || 8;
    this.cols = cfg.cols || 8;
    this.numColors = Math.max(3, Math.min(6, cfg.numColors || 5));
    this.movesLeft = this.isEndless ? null : (cfg.moves !== undefined && cfg.moves !== null ? cfg.moves : 20);
    this.starThresholds = Array.isArray(cfg.starThresholds) && cfg.starThresholds.length === 3
      ? cfg.starThresholds.slice()
      : [1200, 2200, 3500];

    // Layout: 1 = playable, 0 = hole/wall
    this.layout = [];
    for (var r = 0; r < this.rows; r++) {
      var lRow = [];
      for (var c = 0; c < this.cols; c++) {
        if (cfg.layout && cfg.layout[r] && cfg.layout[r][c] !== undefined) {
          lRow.push(cfg.layout[r][c] ? 1 : 0);
        } else {
          lRow.push(1);
        }
      }
      this.layout.push(lRow);
    }

    // Ice: 0, 1, or 2 (forced to 0 on holes)
    this.ice = [];
    var totalIceLayers = 0;
    for (var ir = 0; ir < this.rows; ir++) {
      var iRow = [];
      for (var ic = 0; ic < this.cols; ic++) {
        var val = 0;
        if (this.layout[ir][ic] === 1 && cfg.ice && cfg.ice[ir] && cfg.ice[ir][ic]) {
          val = Math.max(0, Math.min(2, cfg.ice[ir][ic]));
        }
        totalIceLayers += val;
        iRow.push(val);
      }
      this.ice.push(iRow);
    }

    // Goals
    this.goals = [];
    var rawGoals = Array.isArray(cfg.goals) ? cfg.goals : [];
    for (var g = 0; g < rawGoals.length; g++) {
      var rg = rawGoals[g];
      var goalObj = {
        type: rg.type,
        target: rg.type === 'ice' && (!rg.target || rg.target <= 0) ? totalIceLayers : rg.target,
        current: 0,
        done: false
      };
      if (rg.color !== undefined) {
        goalObj.color = rg.color;
      }
      if (goalObj.target <= 0) {
        goalObj.done = true;
      }
      this.goals.push(goalObj);
    }

    // Boosters
    var initBoosters = opts.initialBoosters || {};
    this.boosters = {
      hammer: initBoosters.hammer !== undefined ? initBoosters.hammer : 3,
      shuffle: initBoosters.shuffle !== undefined ? initBoosters.shuffle : 2,
      extraMoves: initBoosters.extraMoves !== undefined ? initBoosters.extraMoves : 1
    };

    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.stars = 0;
    this.status = 'playing';

    this.board = [];
    for (var br = 0; br < this.rows; br++) {
      var bRow = [];
      for (var bc = 0; bc < this.cols; bc++) {
        bRow.push(null);
      }
      this.board.push(bRow);
    }

    this._initBoard();
  }

  Match3Game.prototype._randomInt = function (max) {
    if (max <= 1) return 0;
    var val = Math.floor(this._rng() * max);
    if (val < 0) return 0;
    if (val >= max) return max - 1;
    return val;
  };

  Match3Game.prototype._randomColor = function () {
    return this._randomInt(this.numColors);
  };

  Match3Game.prototype._createGem = function (color, special) {
    return {
      id: this._nextId++,
      color: special === SPECIAL_TYPES.RAINBOW ? -1 : color,
      special: special || null
    };
  };

  Match3Game.prototype._inBounds = function (r, c) {
    return r >= 0 && r < this.rows && c >= 0 && c < this.cols;
  };

  Match3Game.prototype._isPlayable = function (r, c) {
    return this._inBounds(r, c) && this.layout[r][c] === 1;
  };

  Match3Game.prototype._cloneBoard = function () {
    var out = [];
    for (var r = 0; r < this.rows; r++) {
      var row = [];
      for (var c = 0; c < this.cols; c++) {
        row.push(cloneCell(this.board[r][c]));
      }
      out.push(row);
    }
    return out;
  };

  Match3Game.prototype._cloneGrid = function (grid) {
    var out = [];
    for (var r = 0; r < grid.length; r++) {
      out.push(grid[r].slice());
    }
    return out;
  };

  Match3Game.prototype._updateStars = function () {
    var s = 0;
    for (var i = 0; i < this.starThresholds.length; i++) {
      if (this.score >= this.starThresholds[i]) {
        s = i + 1;
      }
    }
    this.stars = s;
  };

  Match3Game.prototype.getState = function () {
    var goalsCopy = [];
    for (var i = 0; i < this.goals.length; i++) {
      var g = this.goals[i];
      var copy = {
        type: g.type,
        target: g.target,
        current: g.current,
        done: g.done
      };
      if (g.color !== undefined) {
        copy.color = g.color;
      }
      goalsCopy.push(copy);
    }

    return {
      levelId: this.levelId,
      levelName: this.levelName,
      isEndless: this.isEndless,
      rows: this.rows,
      cols: this.cols,
      board: this._cloneBoard(),
      layout: this._cloneGrid(this.layout),
      ice: this._cloneGrid(this.ice),
      score: this.score,
      movesLeft: this.movesLeft,
      combo: this.combo,
      maxCombo: this.maxCombo,
      starThresholds: this.starThresholds.slice(),
      stars: this.stars,
      goals: goalsCopy,
      boosters: {
        hammer: this.boosters.hammer,
        shuffle: this.boosters.shuffle,
        extraMoves: this.boosters.extraMoves
      },
      status: this.status
    };
  };

  Match3Game.prototype.isAdjacent = function (r1, c1, r2, c2) {
    return Math.abs(r1 - r2) + Math.abs(c1 - c2) === 1;
  };

  Match3Game.prototype._fillNoInitialMatches = function (reuseGems) {
    var pool = reuseGems ? reuseGems.slice() : null;
    for (var r = 0; r < this.rows; r++) {
      for (var c = 0; c < this.cols; c++) {
        if (this.layout[r][c] !== 1) {
          this.board[r][c] = null;
          continue;
        }
        var forbidden = {};
        if (
          c >= 2 &&
          this.board[r][c - 1] &&
          this.board[r][c - 2] &&
          this.board[r][c - 1].color >= 0 &&
          this.board[r][c - 1].color === this.board[r][c - 2].color
        ) {
          forbidden[this.board[r][c - 1].color] = true;
        }
        if (
          r >= 2 &&
          this.board[r - 1][c] &&
          this.board[r - 2][c] &&
          this.board[r - 1][c].color >= 0 &&
          this.board[r - 1][c].color === this.board[r - 2][c].color
        ) {
          forbidden[this.board[r - 1][c].color] = true;
        }

        var choices = [];
        for (var col = 0; col < this.numColors; col++) {
          if (!forbidden[col]) choices.push(col);
        }
        var chosenColor = choices.length > 0
          ? choices[this._randomInt(choices.length)]
          : this._randomColor();

        if (pool && pool.length > 0) {
          var g = pool.pop();
          if (g.special === SPECIAL_TYPES.RAINBOW) {
            g.color = -1;
          } else {
            g.color = chosenColor;
          }
          this.board[r][c] = g;
        } else {
          this.board[r][c] = this._createGem(chosenColor, null);
        }
      }
    }
  };

  Match3Game.prototype._initBoard = function () {
    for (var attempt = 0; attempt < 60; attempt++) {
      this._fillNoInitialMatches(null);
      if (this.findValidMoves().length > 0) {
        return;
      }
    }
    this._forceValidMoveOnBoard();
  };

  Match3Game.prototype._forceValidMoveOnBoard = function () {
    // Find a 2x3 or 3x2 playable patch and craft a guaranteed valid swap without creating an immediate match.
    var patterns = [
      // Horizontal: (r,c)=A, (r,c+1)=A, (r+1,c+2)=A, (r,c+2)=B (swap (r,c+2) and (r+1,c+2))
      [{ dr: 0, dc: 0 }, { dr: 0, dc: 1 }, { dr: 1, dc: 2 }, { dr: 0, dc: 2 }],
      // Vertical: (r,c)=A, (r+1,c)=A, (r+2,c+1)=A, (r+2,c)=B
      [{ dr: 0, dc: 0 }, { dr: 1, dc: 0 }, { dr: 2, dc: 1 }, { dr: 2, dc: 0 }]
    ];

    for (var r = 0; r < this.rows; r++) {
      for (var c = 0; c < this.cols; c++) {
        for (var p = 0; p < patterns.length; p++) {
          var pts = patterns[p];
          var ok = true;
          for (var k = 0; k < pts.length; k++) {
            var nr = r + pts[k].dr;
            var nc = c + pts[k].dc;
            if (!this._isPlayable(nr, nc) || !this.board[nr][nc] || this.board[nr][nc].special !== null) {
              ok = false;
              break;
            }
          }
          if (!ok) continue;

          for (var colorA = 0; colorA < this.numColors; colorA++) {
            var colorB = (colorA + 1) % this.numColors;
            var saved = [];
            for (var s = 0; s < pts.length; s++) {
              saved.push(this.board[r + pts[s].dr][c + pts[s].dc].color);
            }
            this.board[r + pts[0].dr][c + pts[0].dc].color = colorA;
            this.board[r + pts[1].dr][c + pts[1].dc].color = colorA;
            this.board[r + pts[2].dr][c + pts[2].dc].color = colorA;
            this.board[r + pts[3].dr][c + pts[3].dc].color = colorB;

            if (this._findMatchGroups().length === 0 && this.findValidMoves().length > 0) {
              return;
            }
            // Restore if it accidentally caused an immediate match
            for (var u = 0; u < pts.length; u++) {
              this.board[r + pts[u].dr][c + pts[u].dc].color = saved[u];
            }
          }
        }
      }
    }
  };

  Match3Game.prototype._getComboKind = function (gemA, gemB) {
    if (!gemA || !gemB) return null;
    var rA = isRainbow(gemA);
    var rB = isRainbow(gemB);
    if (rA && rB) return 'rainbow-rainbow';
    if (rA || rB) {
      var other = rA ? gemB : gemA;
      if (isStriped(other.special)) return 'rainbow-striped';
      if (other.special === SPECIAL_TYPES.BOMB) return 'rainbow-bomb';
      return 'rainbow-color';
    }
    if (gemA.special !== null && gemB.special !== null) {
      if (isStriped(gemA.special) && isStriped(gemB.special)) return 'striped-striped';
      if (gemA.special === SPECIAL_TYPES.BOMB && gemB.special === SPECIAL_TYPES.BOMB) return 'bomb-bomb';
      return 'striped-bomb';
    }
    return null;
  };

  Match3Game.prototype._findMatchGroups = function () {
    var runs = [];

    // Horizontal runs
    for (var r = 0; r < this.rows; r++) {
      var c = 0;
      while (c < this.cols) {
        var cell = this.layout[r][c] === 1 ? this.board[r][c] : null;
        if (!cell || cell.color < 0) {
          c++;
          continue;
        }
        var color = cell.color;
        var end = c + 1;
        while (
          end < this.cols &&
          this.layout[r][end] === 1 &&
          this.board[r][end] &&
          this.board[r][end].color === color
        ) {
          end++;
        }
        if (end - c >= 3) {
          var cells = [];
          for (var k = c; k < end; k++) {
            cells.push({ r: r, c: k });
          }
          runs.push({ orientation: 'h', color: color, cells: cells });
        }
        c = end;
      }
    }

    // Vertical runs
    for (var vc = 0; vc < this.cols; vc++) {
      var vr = 0;
      while (vr < this.rows) {
        var vCell = this.layout[vr][vc] === 1 ? this.board[vr][vc] : null;
        if (!vCell || vCell.color < 0) {
          vr++;
          continue;
        }
        var vColor = vCell.color;
        var vEnd = vr + 1;
        while (
          vEnd < this.rows &&
          this.layout[vEnd][vc] === 1 &&
          this.board[vEnd][vc] &&
          this.board[vEnd][vc].color === vColor
        ) {
          vEnd++;
        }
        if (vEnd - vr >= 3) {
          var vCells = [];
          for (var vk = vr; vk < vEnd; vk++) {
            vCells.push({ r: vk, c: vc });
          }
          runs.push({ orientation: 'v', color: vColor, cells: vCells });
        }
        vr = vEnd;
      }
    }

    if (runs.length === 0) return [];

    // Group intersecting runs of the same color via BFS
    var cellToRuns = {};
    for (var i = 0; i < runs.length; i++) {
      var run = runs[i];
      for (var j = 0; j < run.cells.length; j++) {
        var key = coordKey(run.cells[j].r, run.cells[j].c);
        if (!cellToRuns[key]) cellToRuns[key] = [];
        cellToRuns[key].push(i);
      }
    }

    var visited = [];
    var groups = [];
    for (var ri = 0; ri < runs.length; ri++) {
      if (visited[ri]) continue;
      visited[ri] = true;
      var queue = [ri];
      var groupRuns = [];
      var colorVal = runs[ri].color;

      while (queue.length > 0) {
        var curIdx = queue.shift();
        var curRun = runs[curIdx];
        groupRuns.push(curRun);
        for (var ci = 0; ci < curRun.cells.length; ci++) {
          var ck = coordKey(curRun.cells[ci].r, curRun.cells[ci].c);
          var neighbors = cellToRuns[ck];
          for (var ni = 0; ni < neighbors.length; ni++) {
            var nIdx = neighbors[ni];
            if (!visited[nIdx] && runs[nIdx].color === colorVal) {
              visited[nIdx] = true;
              queue.push(nIdx);
            }
          }
        }
      }

      var hRuns = [];
      var vRuns = [];
      var maxH = 0;
      var maxV = 0;
      var cellMap = {};
      var hCellMap = {};
      var intersections = [];
      var uniqueCells = [];

      for (var gr = 0; gr < groupRuns.length; gr++) {
        var rItem = groupRuns[gr];
        if (rItem.orientation === 'h') {
          hRuns.push(rItem);
          if (rItem.cells.length > maxH) maxH = rItem.cells.length;
        } else {
          vRuns.push(rItem);
          if (rItem.cells.length > maxV) maxV = rItem.cells.length;
        }
        for (var gc = 0; gc < rItem.cells.length; gc++) {
          var pt = rItem.cells[gc];
          var pk = coordKey(pt.r, pt.c);
          if (!cellMap[pk]) {
            cellMap[pk] = pt;
            uniqueCells.push(pt);
          }
          if (rItem.orientation === 'h') {
            hCellMap[pk] = true;
          }
        }
      }

      for (var vrIdx = 0; vrIdx < vRuns.length; vrIdx++) {
        for (var vcIdx = 0; vcIdx < vRuns[vrIdx].cells.length; vcIdx++) {
          var vpt = vRuns[vrIdx].cells[vcIdx];
          if (hCellMap[coordKey(vpt.r, vpt.c)]) {
            intersections.push(vpt);
          }
        }
      }

      var spawnSpecial = null;
      if (maxH >= 5 || maxV >= 5) {
        spawnSpecial = SPECIAL_TYPES.RAINBOW;
      } else if (hRuns.length > 0 && vRuns.length > 0) {
        spawnSpecial = SPECIAL_TYPES.BOMB;
      } else if (maxH === 4) {
        spawnSpecial = SPECIAL_TYPES.STRIPED_H;
      } else if (maxV === 4) {
        spawnSpecial = SPECIAL_TYPES.STRIPED_V;
      }

      groups.push({
        color: colorVal,
        cells: uniqueCells,
        cellMap: cellMap,
        hRuns: hRuns,
        vRuns: vRuns,
        maxH: maxH,
        maxV: maxV,
        intersections: intersections,
        spawnSpecial: spawnSpecial
      });
    }

    return groups;
  };

  Match3Game.prototype.canSwap = function (r1, c1, r2, c2) {
    if (!this.isAdjacent(r1, c1, r2, c2)) return false;
    if (!this._isPlayable(r1, c1) || !this._isPlayable(r2, c2)) return false;
    var a = this.board[r1][c1];
    var b = this.board[r2][c2];
    if (!a || !b) return false;

    if (this._getComboKind(a, b) !== null) {
      return true;
    }

    // Tentatively swap and check for matches
    this.board[r1][c1] = b;
    this.board[r2][c2] = a;
    var hasMatch = this._findMatchGroups().length > 0;
    this.board[r1][c1] = a;
    this.board[r2][c2] = b;
    return hasMatch;
  };

  Match3Game.prototype.findValidMoves = function () {
    var moves = [];
    var neededColors = {};
    for (var g = 0; g < this.goals.length; g++) {
      if (this.goals[g].type === 'collect' && !this.goals[g].done) {
        neededColors[this.goals[g].color] = true;
      }
    }

    var dirs = [
      { dr: 0, dc: 1 },
      { dr: 1, dc: 0 }
    ];

    for (var r = 0; r < this.rows; r++) {
      for (var c = 0; c < this.cols; c++) {
        if (!this._isPlayable(r, c) || !this.board[r][c]) continue;
        var a = this.board[r][c];

        for (var d = 0; d < dirs.length; d++) {
          var nr = r + dirs[d].dr;
          var nc = c + dirs[d].dc;
          if (!this._isPlayable(nr, nc) || !this.board[nr][nc]) continue;
          var b = this.board[nr][nc];

          var comboKind = this._getComboKind(a, b);
          if (comboKind) {
            var cPrio = 70;
            if (comboKind === 'rainbow-rainbow') cPrio = 100;
            else if (comboKind === 'rainbow-bomb') cPrio = 95;
            else if (comboKind === 'rainbow-striped') cPrio = 90;
            else if (comboKind === 'striped-bomb') cPrio = 85;
            else if (comboKind === 'bomb-bomb') cPrio = 80;
            else if (comboKind === 'striped-striped') cPrio = 75;
            else if (comboKind === 'rainbow-color') cPrio = 70;
            moves.push({
              from: { r: r, c: c },
              to: { r: nr, c: nc },
              priority: cPrio
            });
            continue;
          }

          // Skip swapping two identical normal colors (cannot form a new match)
          if (a.color === b.color) continue;

          this.board[r][c] = b;
          this.board[nr][nc] = a;
          var groups = this._findMatchGroups();
          this.board[r][c] = a;
          this.board[nr][nc] = b;

          if (groups.length > 0) {
            var bestPrio = 10;
            var totalCells = 0;
            var hitsIce = false;
            var hitsGoalColor = false;

            for (var gi = 0; gi < groups.length; gi++) {
              var grp = groups[gi];
              totalCells += grp.cells.length;
              if (grp.spawnSpecial === SPECIAL_TYPES.RAINBOW) bestPrio = Math.max(bestPrio, 60);
              else if (grp.spawnSpecial === SPECIAL_TYPES.BOMB) bestPrio = Math.max(bestPrio, 50);
              else if (isStriped(grp.spawnSpecial)) bestPrio = Math.max(bestPrio, 40);

              if (neededColors[grp.color]) hitsGoalColor = true;
              for (var ci = 0; ci < grp.cells.length; ci++) {
                var pt = grp.cells[ci];
                if (this.ice[pt.r][pt.c] > 0) hitsIce = true;
              }
            }

            var priority = bestPrio + Math.min(totalCells, 10) + (hitsIce ? 5 : 0) + (hitsGoalColor ? 3 : 0);
            moves.push({
              from: { r: r, c: c },
              to: { r: nr, c: nc },
              priority: priority
            });
          }
        }
      }
    }

    moves.sort(function (x, y) {
      return y.priority - x.priority;
    });
    return moves;
  };

  Match3Game.prototype.getHint = function () {
    var moves = this.findValidMoves();
    if (moves.length === 0) return null;
    return {
      from: { r: moves[0].from.r, c: moves[0].from.c },
      to: { r: moves[0].to.r, c: moves[0].to.c }
    };
  };

  Match3Game.prototype._pickRainbowTargetColor = function () {
    var counts = [];
    for (var i = 0; i < this.numColors; i++) counts.push(0);
    for (var r = 0; r < this.rows; r++) {
      for (var c = 0; c < this.cols; c++) {
        var cell = this.board[r][c];
        if (this.layout[r][c] === 1 && cell && cell.color >= 0 && cell.color < this.numColors) {
          counts[cell.color]++;
        }
      }
    }
    var bestCount = 0;
    var bestColors = [];
    for (var col = 0; col < this.numColors; col++) {
      if (counts[col] > bestCount) {
        bestCount = counts[col];
        bestColors = [col];
      } else if (counts[col] === bestCount && bestCount > 0) {
        bestColors.push(col);
      }
    }
    if (bestColors.length === 0) return this._randomColor();
    return bestColors[this._randomInt(bestColors.length)];
  };

  Match3Game.prototype._expandTriggers = function (toClear, triggerQueue, triggeredSet, beams) {
    var self = this;

    function addCell(r, c) {
      if (!self._isPlayable(r, c)) return;
      var cell = self.board[r][c];
      if (!cell) return;
      var key = coordKey(r, c);
      if (!toClear[key]) {
        toClear[key] = { r: r, c: c, cell: cell };
      }
      if (cell.special !== null && !triggeredSet[key]) {
        triggeredSet[key] = true;
        triggerQueue.push({ r: r, c: c, special: cell.special, color: cell.color });
      }
    }

    while (triggerQueue.length > 0) {
      var item = triggerQueue.shift();
      var tr = item.r;
      var tc = item.c;

      if (item.special === SPECIAL_TYPES.STRIPED_H) {
        beams.push({ kind: 'row', r: tr, c: tc });
        for (var col = 0; col < this.cols; col++) {
          addCell(tr, col);
        }
      } else if (item.special === SPECIAL_TYPES.STRIPED_V) {
        beams.push({ kind: 'col', r: tr, c: tc });
        for (var row = 0; row < this.rows; row++) {
          addCell(row, tc);
        }
      } else if (item.special === SPECIAL_TYPES.BOMB) {
        beams.push({ kind: 'bomb', r: tr, c: tc });
        for (var dr = -1; dr <= 1; dr++) {
          for (var dc = -1; dc <= 1; dc++) {
            addCell(tr + dr, tc + dc);
          }
        }
      } else if (item.special === SPECIAL_TYPES.RAINBOW) {
        var targetColor = this._pickRainbowTargetColor();
        var targets = [];
        for (var rr = 0; rr < this.rows; rr++) {
          for (var rc = 0; rc < this.cols; rc++) {
            var g = this.board[rr][rc];
            if (this.layout[rr][rc] === 1 && g && g.color === targetColor) {
              targets.push({ r: rr, c: rc });
              addCell(rr, rc);
            }
          }
        }
        beams.push({ kind: 'rainbow', r: tr, c: tc, targets: targets });
      }
    }
  };

  Match3Game.prototype._applyClearWave = function (toClear, spawnedList, beams, extraBonus, comboNum) {
    var clearedCells = [];
    var iceCracked = [];
    var collectedByColor = {};

    var keys = Object.keys(toClear);
    for (var i = 0; i < keys.length; i++) {
      var entry = toClear[keys[i]];
      var r = entry.r;
      var c = entry.c;
      var cell = entry.cell;

      clearedCells.push({
        r: r,
        c: c,
        color: cell.color,
        special: cell.special,
        id: cell.id
      });

      if (cell.color >= 0) {
        collectedByColor[cell.color] = (collectedByColor[cell.color] || 0) + 1;
      }

      if (this.ice[r][c] > 0) {
        this.ice[r][c] -= 1;
        iceCracked.push({ r: r, c: c, remaining: this.ice[r][c] });
      }

      this.board[r][c] = null;
    }

    // Place newly spawned special gems after clearing
    var spawnedEvents = [];
    for (var s = 0; s < spawnedList.length; s++) {
      var sp = spawnedList[s];
      var newGem = this._createGem(sp.color, sp.special);
      this.board[sp.r][sp.c] = newGem;
      spawnedEvents.push({
        r: sp.r,
        c: sp.c,
        color: newGem.color,
        special: newGem.special,
        id: newGem.id
      });
    }

    var multiplier = 1 + (comboNum - 1) * 0.5;
    var rawScore = clearedCells.length * BASE_GEM_SCORE + iceCracked.length * ICE_CRACK_SCORE + (extraBonus || 0);
    var scoreDelta = Math.round(rawScore * multiplier);
    this.score += scoreDelta;
    this._updateStars();

    // Update goal progress
    for (var gi = 0; gi < this.goals.length; gi++) {
      var goal = this.goals[gi];
      if (goal.type === 'score') {
        goal.current = this.score;
      } else if (goal.type === 'collect') {
        if (collectedByColor[goal.color]) {
          goal.current += collectedByColor[goal.color];
        }
      } else if (goal.type === 'ice') {
        goal.current += iceCracked.length;
      }
      goal.done = goal.current >= goal.target;
    }

    return {
      clearEvent: {
        type: 'clear',
        combo: comboNum,
        cells: clearedCells,
        spawned: spawnedEvents,
        beams: beams,
        iceCracked: iceCracked,
        scoreDelta: scoreDelta,
        totalScore: this.score
      },
      scoreDelta: scoreDelta,
      clearedCells: clearedCells
    };
  };

  Match3Game.prototype._applyGravityAndRefill = function () {
    var moves = [];
    var spawned = [];

    for (var c = 0; c < this.cols; c++) {
      var playableRows = [];
      for (var r = this.rows - 1; r >= 0; r--) {
        if (this.layout[r][c] === 1) {
          playableRows.push(r);
        }
      }
      if (playableRows.length === 0) continue;

      var existing = [];
      for (var i = 0; i < playableRows.length; i++) {
        var pr = playableRows[i];
        if (this.board[pr][c] !== null) {
          existing.push({ fromR: pr, gem: this.board[pr][c] });
          this.board[pr][c] = null;
        }
      }

      // Drop surviving gems into lowest playable slots
      for (var e = 0; e < existing.length; e++) {
        var targetR = playableRows[e];
        var item = existing[e];
        this.board[targetR][c] = item.gem;
        if (item.fromR !== targetR) {
          moves.push({
            id: item.gem.id,
            color: item.gem.color,
            special: item.gem.special,
            fromR: item.fromR,
            fromC: c,
            toR: targetR,
            toC: c
          });
        }
      }

      // Refill remaining upper slots from above the board (negative fromR)
      var emptyCount = playableRows.length - existing.length;
      for (var k = 0; k < emptyCount; k++) {
        var spawnToR = playableRows[existing.length + k];
        var fromR = -(k + 1);
        var gem = this._createGem(this._randomColor(), null);
        this.board[spawnToR][c] = gem;
        spawned.push({
          id: gem.id,
          color: gem.color,
          special: gem.special,
          fromR: fromR,
          toR: spawnToR,
          c: c
        });
      }
    }

    if (moves.length === 0 && spawned.length === 0) {
      return null;
    }

    return {
      type: 'fall',
      moves: moves,
      spawned: spawned,
      boardAfter: this._cloneBoard()
    };
  };

  Match3Game.prototype._resolveSpecialCombo = function (comboKind, from, to, comboNum, events) {
    var toClear = {};
    var triggerQueue = [];
    var triggeredSet = {};
    var beams = [];
    var self = this;

    var fromKey = coordKey(from.r, from.c);
    var toKey = coordKey(to.r, to.c);
    var gemAtFrom = this.board[from.r][from.c];
    var gemAtTo = this.board[to.r][to.c];

    // Pre-mark the two initiating gems so their combo replaces their default solo triggers
    triggeredSet[fromKey] = true;
    triggeredSet[toKey] = true;

    function addCell(r, c, allowTrigger) {
      if (!self._isPlayable(r, c)) return;
      var cell = self.board[r][c];
      if (!cell) return;
      var key = coordKey(r, c);
      if (!toClear[key]) {
        toClear[key] = { r: r, c: c, cell: cell };
      }
      if (allowTrigger !== false && cell.special !== null && !triggeredSet[key]) {
        triggeredSet[key] = true;
        triggerQueue.push({ r: r, c: c, special: cell.special, color: cell.color });
      }
    }

    addCell(from.r, from.c, false);
    addCell(to.r, to.c, false);

    if (comboKind === 'rainbow-rainbow') {
      var allTargets = [];
      for (var r = 0; r < this.rows; r++) {
        for (var c = 0; c < this.cols; c++) {
          if (this._isPlayable(r, c) && this.board[r][c]) {
            if (!(r === to.r && c === to.c)) {
              allTargets.push({ r: r, c: c });
            }
            addCell(r, c, false);
          }
        }
      }
      beams.push({ kind: 'rainbow', r: to.r, c: to.c, targets: allTargets });
    } else if (comboKind === 'rainbow-color' || comboKind === 'rainbow-striped' || comboKind === 'rainbow-bomb') {
      var rainbowPos = isRainbow(gemAtTo) ? to : from;
      var otherPos = isRainbow(gemAtTo) ? from : to;
      var otherGem = this.board[otherPos.r][otherPos.c];
      var targetColor = otherGem.color;
      var targets = [];

      for (var rr = 0; rr < this.rows; rr++) {
        for (var rc = 0; rc < this.cols; rc++) {
          var g = this.board[rr][rc];
          if (this._isPlayable(rr, rc) && g && g.color === targetColor) {
            targets.push({ r: rr, c: rc });
            var key = coordKey(rr, rc);

            if (comboKind === 'rainbow-color') {
              addCell(rr, rc, true);
            } else if (comboKind === 'rainbow-striped') {
              var stripeType = (rr === otherPos.r && rc === otherPos.c && isStriped(g.special))
                ? g.special
                : (this._rng() < 0.5 ? SPECIAL_TYPES.STRIPED_H : SPECIAL_TYPES.STRIPED_V);
              g.special = stripeType;
              toClear[key] = { r: rr, c: rc, cell: g };
              triggeredSet[key] = true;
              triggerQueue.push({ r: rr, c: rc, special: stripeType, color: g.color });
            } else if (comboKind === 'rainbow-bomb') {
              g.special = SPECIAL_TYPES.BOMB;
              toClear[key] = { r: rr, c: rc, cell: g };
              triggeredSet[key] = true;
              triggerQueue.push({ r: rr, c: rc, special: SPECIAL_TYPES.BOMB, color: g.color });
            }
          }
        }
      }
      beams.push({ kind: 'rainbow', r: rainbowPos.r, c: rainbowPos.c, targets: targets });
    } else if (comboKind === 'striped-striped') {
      beams.push({ kind: 'row', r: to.r, c: to.c });
      beams.push({ kind: 'col', r: to.r, c: to.c });
      for (var sc = 0; sc < this.cols; sc++) addCell(to.r, sc, true);
      for (var sr = 0; sr < this.rows; sr++) addCell(sr, to.c, true);
    } else if (comboKind === 'striped-bomb') {
      beams.push({ kind: 'bomb', r: to.r, c: to.c });
      for (var dr = -1; dr <= 1; dr++) {
        var rowIdx = to.r + dr;
        if (rowIdx >= 0 && rowIdx < this.rows) {
          beams.push({ kind: 'row', r: rowIdx, c: to.c });
          for (var cIdx = 0; cIdx < this.cols; cIdx++) addCell(rowIdx, cIdx, true);
        }
      }
      for (var dc = -1; dc <= 1; dc++) {
        var colIdx = to.c + dc;
        if (colIdx >= 0 && colIdx < this.cols) {
          beams.push({ kind: 'col', r: to.r, c: colIdx });
          for (var rIdx = 0; rIdx < this.rows; rIdx++) addCell(rIdx, colIdx, true);
        }
      }
    } else if (comboKind === 'bomb-bomb') {
      beams.push({ kind: 'bomb', r: to.r, c: to.c });
      for (var bdr = -2; bdr <= 2; bdr++) {
        for (var bdc = -2; bdc <= 2; bdc++) {
          addCell(to.r + bdr, to.c + bdc, true);
        }
      }
    }

    this._expandTriggers(toClear, triggerQueue, triggeredSet, beams);

    var bonus = SPECIAL_COMBO_BONUS[comboKind] || 300;
    var res = this._applyClearWave(toClear, [], beams, bonus, comboNum);

    var affected = [];
    for (var i = 0; i < res.clearedCells.length; i++) {
      var cl = res.clearedCells[i];
      affected.push({ r: cl.r, c: cl.c, color: cl.color, special: cl.special });
    }

    events.push({
      type: 'specialCombo',
      comboKind: comboKind,
      from: { r: from.r, c: from.c },
      to: { r: to.r, c: to.c },
      affected: affected,
      scoreDelta: res.scoreDelta,
      combo: comboNum
    });
    events.push(res.clearEvent);
  };

  Match3Game.prototype._chooseSpawnCoord = function (group, swapCoords) {
    if (swapCoords) {
      for (var i = 0; i < swapCoords.length; i++) {
        var sc = swapCoords[i];
        if (group.cellMap[coordKey(sc.r, sc.c)]) {
          return { r: sc.r, c: sc.c };
        }
      }
    }
    if (group.intersections.length > 0) {
      return { r: group.intersections[0].r, c: group.intersections[0].c };
    }
    // Longest run midpoint
    var longest = null;
    for (var h = 0; h < group.hRuns.length; h++) {
      if (!longest || group.hRuns[h].cells.length > longest.cells.length) {
        longest = group.hRuns[h];
      }
    }
    for (var v = 0; v < group.vRuns.length; v++) {
      if (!longest || group.vRuns[v].cells.length > longest.cells.length) {
        longest = group.vRuns[v];
      }
    }
    if (longest) {
      var mid = longest.cells[Math.floor(longest.cells.length / 2)];
      return { r: mid.r, c: mid.c };
    }
    return { r: group.cells[0].r, c: group.cells[0].c };
  };

  Match3Game.prototype._resolveMatchesWave = function (groups, swapCoords, comboNum, events) {
    var toClear = {};
    var triggerQueue = [];
    var triggeredSet = {};
    var beams = [];
    var spawnedList = [];
    var spawnBonus = 0;

    for (var i = 0; i < groups.length; i++) {
      var grp = groups[i];
      for (var j = 0; j < grp.cells.length; j++) {
        var pt = grp.cells[j];
        var cell = this.board[pt.r][pt.c];
        if (!cell) continue;
        var key = coordKey(pt.r, pt.c);
        if (!toClear[key]) {
          toClear[key] = { r: pt.r, c: pt.c, cell: cell };
        }
        if (cell.special !== null && !triggeredSet[key]) {
          triggeredSet[key] = true;
          triggerQueue.push({ r: pt.r, c: pt.c, special: cell.special, color: cell.color });
        }
      }

      if (grp.spawnSpecial) {
        var pos = this._chooseSpawnCoord(grp, swapCoords);
        spawnedList.push({
          r: pos.r,
          c: pos.c,
          color: grp.spawnSpecial === SPECIAL_TYPES.RAINBOW ? -1 : grp.color,
          special: grp.spawnSpecial
        });
        spawnBonus += SPECIAL_SPAWN_BONUS[grp.spawnSpecial] || 0;
      }
    }

    this._expandTriggers(toClear, triggerQueue, triggeredSet, beams);
    var res = this._applyClearWave(toClear, spawnedList, beams, spawnBonus, comboNum);
    events.push(res.clearEvent);
  };

  Match3Game.prototype._runCascades = function (events) {
    var safety = 0;
    while (safety < 100) {
      safety++;
      var groups = this._findMatchGroups();
      if (groups.length === 0) break;

      this.combo += 1;
      if (this.combo > this.maxCombo) {
        this.maxCombo = this.combo;
      }
      this._resolveMatchesWave(groups, null, this.combo, events);

      var fallEvent = this._applyGravityAndRefill();
      if (fallEvent) {
        events.push(fallEvent);
      }
    }
  };

  Match3Game.prototype._shuffleBoard = function (events) {
    var coords = [];
    var gems = [];
    for (var r = 0; r < this.rows; r++) {
      for (var c = 0; c < this.cols; c++) {
        if (this._isPlayable(r, c) && this.board[r][c]) {
          coords.push({ r: r, c: c });
          gems.push(this.board[r][c]);
        }
      }
    }

    var success = false;
    for (var attempt = 0; attempt < 80; attempt++) {
      // Fisher-Yates shuffle
      for (var i = gems.length - 1; i > 0; i--) {
        var j = this._randomInt(i + 1);
        var tmp = gems[i];
        gems[i] = gems[j];
        gems[j] = tmp;
      }
      for (var k = 0; k < coords.length; k++) {
        this.board[coords[k].r][coords[k].c] = gems[k];
      }
      if (this._findMatchGroups().length === 0 && this.findValidMoves().length > 0) {
        success = true;
        break;
      }
    }

    if (!success) {
      // Preserve gem instances & specials, re-roll colors cleanly
      this._fillNoInitialMatches(gems);
      if (this.findValidMoves().length === 0) {
        this._forceValidMoveOnBoard();
      }
    }

    events.push({
      type: 'shuffle',
      boardAfter: this._cloneBoard()
    });
  };

  Match3Game.prototype._checkEndAndDeadlock = function (events) {
    if (!this.isEndless) {
      var allGoalsDone = this.goals.length > 0;
      for (var i = 0; i < this.goals.length; i++) {
        if (!this.goals[i].done) {
          allGoalsDone = false;
          break;
        }
      }

      if (allGoalsDone) {
        this.status = 'won';
        if (this.movesLeft > 0) {
          var bonus = this.movesLeft * LEFTOVER_MOVE_BONUS;
          this.score += bonus;
          for (var g = 0; g < this.goals.length; g++) {
            if (this.goals[g].type === 'score') {
              this.goals[g].current = this.score;
              this.goals[g].done = this.goals[g].current >= this.goals[g].target;
            }
          }
          this._updateStars();
        }
        events.push({
          type: 'gameEnd',
          status: 'won',
          stars: this.stars,
          score: this.score
        });
        return;
      }

      if (this.movesLeft <= 0) {
        this.status = 'lost';
        events.push({
          type: 'gameEnd',
          status: 'lost',
          stars: this.stars,
          score: this.score
        });
        return;
      }
    }

    // Still playing: ensure at least 1 valid move exists
    if (this.findValidMoves().length === 0) {
      this._shuffleBoard(events);
    }
  };

  Match3Game.prototype.trySwap = function (r1, c1, r2, c2) {
    var from = { r: r1, c: c1 };
    var to = { r: r2, c: c2 };

    if (this.status !== 'playing' || !this.canSwap(r1, c1, r2, c2)) {
      return {
        valid: false,
        events: [{ type: 'invalidSwap', from: from, to: to }],
        state: this.getState()
      };
    }

    var scoreBefore = this.score;
    var events = [];

    if (!this.isEndless && this.movesLeft !== null) {
      this.movesLeft = Math.max(0, this.movesLeft - 1);
    }

    // Perform swap
    var gemA = this.board[r1][c1];
    var gemB = this.board[r2][c2];
    this.board[r1][c1] = gemB;
    this.board[r2][c2] = gemA;

    events.push({
      type: 'swap',
      from: from,
      to: to,
      boardAfter: this._cloneBoard()
    });

    this.combo = 1;
    if (this.combo > this.maxCombo) {
      this.maxCombo = this.combo;
    }

    var comboKind = this._getComboKind(gemA, gemB);
    if (comboKind) {
      this._resolveSpecialCombo(comboKind, from, to, this.combo, events);
    } else {
      var groups = this._findMatchGroups();
      this._resolveMatchesWave(groups, [to, from], this.combo, events);
    }

    var fallEvent = this._applyGravityAndRefill();
    if (fallEvent) {
      events.push(fallEvent);
    }

    this._runCascades(events);
    this._checkEndAndDeadlock(events);

    return {
      valid: true,
      scoreDelta: this.score - scoreBefore,
      maxCombo: this.combo,
      events: events,
      state: this.getState()
    };
  };

  Match3Game.prototype.useHammer = function (r, c) {
    if (
      this.status !== 'playing' ||
      this.boosters.hammer <= 0 ||
      !this._isPlayable(r, c) ||
      !this.board[r][c]
    ) {
      return {
        valid: false,
        events: [],
        state: this.getState()
      };
    }

    var scoreBefore = this.score;
    var events = [];
    this.boosters.hammer -= 1;

    events.push({
      type: 'booster',
      booster: 'hammer',
      target: { r: r, c: c }
    });

    this.combo = 1;
    if (this.combo > this.maxCombo) {
      this.maxCombo = this.combo;
    }

    var cell = this.board[r][c];
    var key = coordKey(r, c);
    var toClear = {};
    toClear[key] = { r: r, c: c, cell: cell };
    var triggerQueue = [];
    var triggeredSet = {};
    var beams = [];

    if (cell.special !== null) {
      triggeredSet[key] = true;
      triggerQueue.push({ r: r, c: c, special: cell.special, color: cell.color });
      this._expandTriggers(toClear, triggerQueue, triggeredSet, beams);
    }

    var res = this._applyClearWave(toClear, [], beams, 0, this.combo);
    events.push(res.clearEvent);

    var fallEvent = this._applyGravityAndRefill();
    if (fallEvent) {
      events.push(fallEvent);
    }

    this._runCascades(events);
    this._checkEndAndDeadlock(events);

    return {
      valid: true,
      scoreDelta: this.score - scoreBefore,
      maxCombo: this.combo,
      events: events,
      state: this.getState()
    };
  };

  Match3Game.prototype.useShuffle = function () {
    if (this.status !== 'playing' || this.boosters.shuffle <= 0) {
      return {
        valid: false,
        events: [],
        state: this.getState()
      };
    }

    var events = [];
    this.boosters.shuffle -= 1;

    events.push({
      type: 'booster',
      booster: 'shuffle'
    });

    this._shuffleBoard(events);

    return {
      valid: true,
      scoreDelta: 0,
      maxCombo: 0,
      events: events,
      state: this.getState()
    };
  };

  Match3Game.prototype.useExtraMoves = function () {
    if (
      this.isEndless ||
      this.status === 'won' ||
      this.boosters.extraMoves <= 0
    ) {
      return {
        valid: false,
        events: [],
        state: this.getState()
      };
    }

    var events = [];
    this.boosters.extraMoves -= 1;
    this.movesLeft = (this.movesLeft || 0) + 5;
    if (this.status === 'lost') {
      this.status = 'playing';
    }

    events.push({
      type: 'booster',
      booster: 'extraMoves'
    });

    if (this.findValidMoves().length === 0) {
      this._shuffleBoard(events);
    }

    return {
      valid: true,
      scoreDelta: 0,
      maxCombo: 0,
      events: events,
      state: this.getState()
    };
  };

  function createGame(levelConfig, options) {
    return new Match3Game(levelConfig, options);
  }

  return {
    SPECIAL_TYPES: SPECIAL_TYPES,
    Match3Game: Match3Game,
    createGame: createGame
  };
});
