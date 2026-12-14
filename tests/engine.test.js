'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const levelsMod = require(path.join(__dirname, '..', 'js', 'levels.js'));
const engineMod = require(path.join(__dirname, '..', 'js', 'engine.js'));

const { GEM_TYPES, LEVELS, ENDLESS_CONFIG, getLevel } = levelsMod;
const { Match3Game, createGame, SPECIAL_TYPES } = engineMod;

// Deterministic PRNG (Mulberry32)
function makeRng(seed = 123456789) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeSimpleLevel(overrides = {}) {
  return {
    id: 99,
    name: 'Test Level',
    subtitle: 'Unit test level',
    isEndless: false,
    rows: 8,
    cols: 8,
    numColors: 5,
    moves: 25,
    starThresholds: [1000, 2000, 3000],
    goals: [{ type: 'score', target: 50000 }],
    layout: null,
    ice: null,
    ...overrides,
  };
}

// Check if a board has any 3+ horizontal or vertical matches
function hasAnyMatch(board, layout) {
  const rows = board.length;
  const cols = board[0].length;
  for (let r = 0; r < rows; r++) {
    let runColor = null;
    let runLen = 0;
    for (let c = 0; c < cols; c++) {
      const cell = layout[r][c] === 1 ? board[r][c] : null;
      if (cell && cell.color >= 0 && cell.color === runColor) {
        runLen++;
        if (runLen >= 3) return true;
      } else {
        runColor = cell && cell.color >= 0 ? cell.color : null;
        runLen = runColor !== null ? 1 : 0;
      }
    }
  }
  for (let c = 0; c < cols; c++) {
    let runColor = null;
    let runLen = 0;
    for (let r = 0; r < rows; r++) {
      const cell = layout[r][c] === 1 ? board[r][c] : null;
      if (cell && cell.color >= 0 && cell.color === runColor) {
        runLen++;
        if (runLen >= 3) return true;
      } else {
        runColor = cell && cell.color >= 0 ? cell.color : null;
        runLen = runColor !== null ? 1 : 0;
      }
    }
  }
  return false;
}

// Helper to build a safe non-matching base matrix of colors 0..numColors-1
function makeNonMatchingColors(rows, cols, numColors = 6) {
  const grid = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) {
      // Shift by 2 per row so neither rows nor cols have 3 identical adjacent
      row.push((c + r * 2) % numColors);
    }
    grid.push(row);
  }
  return grid;
}

// Helper to overwrite game.board cleanly while maintaining monotonically increasing IDs
let injectedIdBase = 100000;
function applyCustomBoard(game, specMatrix) {
  const rows = specMatrix.length;
  const cols = specMatrix[0].length;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const entry = specMatrix[r][c];
      if (entry === null) {
        game.board[r][c] = null;
      } else if (typeof entry === 'number') {
        game.board[r][c] = { id: ++injectedIdBase, color: entry, special: null };
      } else {
        game.board[r][c] = {
          id: ++injectedIdBase,
          color: entry.special === 'rainbow' ? -1 : entry.color,
          special: entry.special || null,
        };
      }
    }
  }
  // Keep game's internal ID counter ahead of injected IDs if accessible
  if (typeof game._nextId === 'number' && game._nextId <= injectedIdBase) {
    game._nextId = injectedIdBase + 1;
  }
  if (typeof game.nextId === 'number' && game.nextId <= injectedIdBase) {
    game.nextId = injectedIdBase + 1;
  }
}

function collectClearedPositions(events) {
  const set = new Set();
  for (const ev of events) {
    if (ev.type === 'clear' && Array.isArray(ev.cells)) {
      for (const cell of ev.cells) {
        set.add(`${cell.r},${cell.c}`);
      }
    }
    if (ev.type === 'specialCombo' && Array.isArray(ev.affected)) {
      for (const cell of ev.affected) {
        set.add(`${cell.r},${cell.c}`);
      }
    }
  }
  return set;
}

function collectFirstClearSpawned(events) {
  const firstClear = events.find((e) => e.type === 'clear');
  return firstClear && Array.isArray(firstClear.spawned) ? firstClear.spawned : [];
}

function assertBoardInvariants(state, numColors) {
  assert.equal(state.board.length, state.rows);
  assert.equal(state.layout.length, state.rows);
  assert.equal(state.ice.length, state.rows);
  const seenIds = new Set();
  const validSpecials = new Set([null, 'striped-h', 'striped-v', 'bomb', 'rainbow']);

  for (let r = 0; r < state.rows; r++) {
    assert.equal(state.board[r].length, state.cols);
    for (let c = 0; c < state.cols; c++) {
      const playable = state.layout[r][c] === 1;
      const cell = state.board[r][c];
      if (!playable) {
        assert.equal(cell, null, `Hole at (${r},${c}) must remain null`);
        assert.equal(state.ice[r][c], 0, `Hole at (${r},${c}) must have 0 ice`);
      } else {
        assert.ok(cell !== null, `Playable cell (${r},${c}) must not be null`);
        assert.equal(typeof cell.id, 'number');
        assert.ok(Number.isInteger(cell.id) && cell.id > 0, `Invalid gem id at (${r},${c}): ${cell.id}`);
        assert.ok(!seenIds.has(cell.id), `Duplicate gem id ${cell.id}`);
        seenIds.add(cell.id);
        assert.ok(validSpecials.has(cell.special), `Unexpected special ${cell.special}`);
        if (cell.special === 'rainbow') {
          assert.equal(cell.color, -1, 'Rainbow gem must have color -1');
        } else {
          assert.ok(
            Number.isInteger(cell.color) && cell.color >= 0 && cell.color < numColors,
            `Invalid gem color ${cell.color} for numColors=${numColors}`
          );
        }
      }
      assert.ok(
        state.ice[r][c] === 0 || state.ice[r][c] === 1 || state.ice[r][c] === 2,
        `Invalid ice layer ${state.ice[r][c]} at (${r},${c})`
      );
    }
  }
}

// ============================================================================
// 1. Levels & Config Validity
// ============================================================================
test('Levels & GEM_TYPES & ENDLESS_CONFIG satisfy contract invariants', () => {
  assert.ok(Array.isArray(GEM_TYPES) && GEM_TYPES.length === 6, 'GEM_TYPES must have 6 items');
  const gemKeys = new Set();
  GEM_TYPES.forEach((g, idx) => {
    assert.equal(g.id, idx);
    assert.ok(typeof g.key === 'string' && g.key.length > 0);
    assert.ok(typeof g.name === 'string' && g.name.length > 0);
    assert.ok(typeof g.hex === 'string' && g.hex.startsWith('#'));
    assert.ok(typeof g.accent === 'string' && g.accent.length > 0);
    assert.ok(!gemKeys.has(g.key), `Duplicate gem key ${g.key}`);
    gemKeys.add(g.key);
  });

  assert.ok(Array.isArray(LEVELS) && LEVELS.length === 10, 'LEVELS must contain 10 campaign levels');

  const allConfigs = [ENDLESS_CONFIG, ...LEVELS];
  assert.equal(ENDLESS_CONFIG.id, 0);
  assert.equal(ENDLESS_CONFIG.isEndless, true);
  assert.ok(ENDLESS_CONFIG.moves === null || ENDLESS_CONFIG.moves === Infinity);

  LEVELS.forEach((lvl, idx) => {
    assert.equal(lvl.id, idx + 1, `Level index ${idx} should have id ${idx + 1}`);
    assert.equal(lvl.isEndless, false);
    assert.ok(Number.isInteger(lvl.moves) && lvl.moves > 0, `Level ${lvl.id} moves must be positive int`);
  });

  for (const cfg of allConfigs) {
    assert.ok(typeof cfg.name === 'string' && cfg.name.length > 0);
    assert.ok(Number.isInteger(cfg.rows) && cfg.rows >= 6 && cfg.rows <= 10);
    assert.ok(Number.isInteger(cfg.cols) && cfg.cols >= 6 && cfg.cols <= 10);
    assert.ok(cfg.numColors === 5 || cfg.numColors === 6, `Level ${cfg.id} numColors must be 5 or 6`);

    // Star thresholds ascending
    assert.ok(Array.isArray(cfg.starThresholds) && cfg.starThresholds.length === 3);
    assert.ok(
      cfg.starThresholds[0] > 0 &&
        cfg.starThresholds[0] < cfg.starThresholds[1] &&
        cfg.starThresholds[1] < cfg.starThresholds[2],
      `Level ${cfg.id} starThresholds must be strictly ascending`
    );

    // Layout check
    let playableCount = 0;
    if (cfg.layout !== null) {
      assert.equal(cfg.layout.length, cfg.rows, `Level ${cfg.id} layout rows mismatch`);
      for (let r = 0; r < cfg.rows; r++) {
        assert.equal(cfg.layout[r].length, cfg.cols, `Level ${cfg.id} layout cols mismatch at row ${r}`);
        for (let c = 0; c < cfg.cols; c++) {
          assert.ok(cfg.layout[r][c] === 0 || cfg.layout[r][c] === 1);
          if (cfg.layout[r][c] === 1) playableCount++;
        }
      }
    } else {
      playableCount = cfg.rows * cfg.cols;
    }
    assert.ok(playableCount >= 20, `Level ${cfg.id} must have enough playable cells`);

    // Ice check
    let totalIceLayers = 0;
    if (cfg.ice !== null) {
      assert.equal(cfg.ice.length, cfg.rows, `Level ${cfg.id} ice rows mismatch`);
      for (let r = 0; r < cfg.rows; r++) {
        assert.equal(cfg.ice[r].length, cfg.cols, `Level ${cfg.id} ice cols mismatch at row ${r}`);
        for (let c = 0; c < cfg.cols; c++) {
          const layer = cfg.ice[r][c];
          assert.ok(layer === 0 || layer === 1 || layer === 2, `Invalid ice layer ${layer}`);
          if (cfg.layout && cfg.layout[r][c] === 0) {
            assert.equal(layer, 0, `Level ${cfg.id} has ice on hole at (${r},${c})`);
          }
          totalIceLayers += layer;
        }
      }
    }

    // Goals check
    assert.ok(Array.isArray(cfg.goals));
    if (!cfg.isEndless) {
      assert.ok(cfg.goals.length >= 1, `Level ${cfg.id} must have at least 1 goal`);
    }
    for (const g of cfg.goals) {
      assert.ok(['score', 'collect', 'ice'].includes(g.type), `Unknown goal type ${g.type}`);
      assert.ok(Number.isInteger(g.target) && g.target > 0);
      if (g.type === 'collect') {
        assert.ok(
          Number.isInteger(g.color) && g.color >= 0 && g.color < cfg.numColors,
          `Level ${cfg.id} collect color ${g.color} out of range`
        );
      }
      if (g.type === 'ice') {
        assert.equal(
          g.target,
          totalIceLayers,
          `Level ${cfg.id} ice goal target (${g.target}) must equal total ice layers (${totalIceLayers})`
        );
      }
    }
  }

  // getLevel deep copy verification
  const copy1 = getLevel(1);
  copy1.name = 'MUTATED';
  copy1.starThresholds[0] = 999999;
  assert.notEqual(getLevel(1).name, 'MUTATED');
  assert.notEqual(getLevel(1).starThresholds[0], 999999);

  const endlessCopy = getLevel(0);
  assert.equal(endlessCopy.isEndless, true);
});

// ============================================================================
// 2. Board Initialization Invariants across all levels
// ============================================================================
test('Board initialization invariants hold across all 10 levels and Endless mode', () => {
  assert.ok(typeof createGame === 'function');
  assert.ok(SPECIAL_TYPES && typeof SPECIAL_TYPES === 'object');

  for (let levelId = 0; levelId <= 10; levelId++) {
    const cfg = getLevel(levelId);
    const game = createGame(cfg, { rng: makeRng(1000 + levelId * 97) });
    const state = game.getState();

    assert.equal(state.levelId, cfg.id);
    assert.equal(state.status, 'playing');
    assert.equal(state.score, 0);
    assertBoardInvariants(state, cfg.numColors);
    assert.equal(
      hasAnyMatch(state.board, state.layout),
      false,
      `Level ${levelId} initialized with an immediate 3-match`
    );

    const validMoves = game.findValidMoves();
    assert.ok(validMoves.length >= 1, `Level ${levelId} initialized with no valid moves`);

    const hint = game.getHint();
    assert.ok(hint !== null, `Level ${levelId} getHint() returned null`);
    assert.equal(
      game.canSwap(hint.from.r, hint.from.c, hint.to.r, hint.to.c),
      true,
      `Level ${levelId} hint must be a valid swap`
    );
  }
});

// ============================================================================
// 3. Valid/Invalid Swaps & Normal 3-Match
// ============================================================================
test('isAdjacent, canSwap, invalidSwap, and valid 3-match swap', () => {
  const cfg = makeSimpleLevel({
    numColors: 6,
    moves: 10,
    goals: [{ type: 'collect', color: 0, target: 3 }],
  });
  const game = new Match3Game(cfg, { rng: makeRng(42) });

  assert.equal(game.isAdjacent(2, 2, 2, 3), true);
  assert.equal(game.isAdjacent(2, 2, 3, 2), true);
  assert.equal(game.isAdjacent(2, 2, 3, 3), false);
  assert.equal(game.isAdjacent(2, 2, 2, 2), false);
  assert.equal(game.isAdjacent(2, 2, 2, 4), false);

  const grid = makeNonMatchingColors(8, 8, 6);
  // Create a single clean 3-match when swapping (2,2) and (2,3):
  // Put color 0 at (2,0), (2,1), (2,3) and color 1 at (2,2)
  grid[2][0] = 0;
  grid[2][1] = 0;
  grid[2][2] = 1;
  grid[2][3] = 0;
  // Ensure no accidental vertical match on col 2 or 3
  grid[1][2] = 4;
  grid[3][2] = 5;
  grid[1][3] = 2;
  grid[3][3] = 3;
  applyCustomBoard(game, grid);

  // Invalid swap: non-adjacent
  const resNonAdj = game.trySwap(0, 0, 0, 2);
  assert.equal(resNonAdj.valid, false);
  assert.equal(resNonAdj.events[0].type, 'invalidSwap');
  assert.equal(resNonAdj.state.movesLeft, 10);

  // Invalid swap: adjacent but no match
  const beforeColorA = game.getState().board[6][0].color;
  const beforeColorB = game.getState().board[6][1].color;
  assert.equal(game.canSwap(6, 0, 6, 1), false);
  const resInvalid = game.trySwap(6, 0, 6, 1);
  assert.equal(resInvalid.valid, false);
  assert.equal(resInvalid.events[0].type, 'invalidSwap');
  assert.equal(resInvalid.state.movesLeft, 10);
  assert.equal(resInvalid.state.board[6][0].color, beforeColorA);
  assert.equal(resInvalid.state.board[6][1].color, beforeColorB);

  // Valid 3-match swap
  assert.equal(game.canSwap(2, 2, 2, 3), true);
  const resValid = game.trySwap(2, 2, 2, 3);
  assert.equal(resValid.valid, true);
  assert.equal(resValid.state.movesLeft, 9);
  assert.ok(resValid.scoreDelta > 0);
  assert.ok(resValid.events.some((e) => e.type === 'swap'));
  assert.ok(resValid.events.some((e) => e.type === 'clear'));
  assert.ok(resValid.events.some((e) => e.type === 'fall'));
  const collectGoal = resValid.state.goals.find((g) => g.type === 'collect');
  assert.ok(collectGoal.current >= 3);
  assert.equal(collectGoal.done, true);
  assert.equal(resValid.state.status, 'won');
});

// ============================================================================
// 4. Special Gem Creation: 4-match -> striped, L/T -> bomb, 5-match -> rainbow
// ============================================================================
test('4-match creates striped gem (horizontal and vertical)', () => {
  // Horizontal 4-match: (4,0)=0, (4,1)=0, (4,2)=5, (4,3)=0, (4,4)=2, and (3,2)=0
  {
    const game = new Match3Game(makeSimpleLevel({ numColors: 6 }), { rng: makeRng(101) });
    const grid = makeNonMatchingColors(8, 8, 6);
    grid[4][0] = 0;
    grid[4][1] = 0;
    grid[4][2] = 5;
    grid[4][3] = 0;
    grid[4][4] = 2;
    grid[3][2] = 0;
    grid[2][2] = 4;
    grid[5][2] = 3;
    grid[3][1] = 2;
    grid[3][3] = 1;
    applyCustomBoard(game, grid);

    const res = game.trySwap(3, 2, 4, 2);
    assert.equal(res.valid, true);
    const spawned = collectFirstClearSpawned(res.events);
    const striped = spawned.find((s) => s.special === 'striped-h' || s.special === 'striped-v');
    assert.ok(striped, `Expected striped gem to spawn from horizontal 4-match, got: ${JSON.stringify(spawned)}`);
    assert.equal(striped.color, 0);
  }

  // Vertical 4-match: (1,4)=1, (2,4)=1, (3,4)=5, (4,4)=1, (5,4)=2, and (3,3)=1
  {
    const game = new Match3Game(makeSimpleLevel({ numColors: 6 }), { rng: makeRng(102) });
    const grid = makeNonMatchingColors(8, 8, 6);
    grid[0][4] = 3;
    grid[1][4] = 1;
    grid[2][4] = 1;
    grid[3][4] = 5;
    grid[4][4] = 1;
    grid[5][4] = 2;
    grid[3][3] = 1;
    grid[3][2] = 4;
    grid[3][5] = 0;
    grid[2][3] = 3;
    grid[4][3] = 2;
    applyCustomBoard(game, grid);

    const res = game.trySwap(3, 3, 3, 4);
    assert.equal(res.valid, true);
    const spawned = collectFirstClearSpawned(res.events);
    const striped = spawned.find((s) => s.special === 'striped-h' || s.special === 'striped-v');
    assert.ok(striped, `Expected striped gem to spawn from vertical 4-match, got: ${JSON.stringify(spawned)}`);
    assert.equal(striped.color, 1);
  }
});

test('L-shape and T-shape matches create bomb gem', () => {
  // L-shape test
  {
    const game = new Match3Game(makeSimpleLevel({ numColors: 6 }), { rng: makeRng(202) });
    const grid = makeNonMatchingColors(8, 8, 6);
    // Corner at (4,2): horizontal (4,2),(4,3),(4,4) and vertical (4,2),(5,2),(6,2)
    // Swap (4,1)=0 with (4,2)=5
    grid[4][1] = 0;
    grid[4][2] = 5;
    grid[4][3] = 0;
    grid[4][4] = 0;
    grid[5][2] = 0;
    grid[6][2] = 0;
    // Isolate neighbors
    grid[4][0] = 3;
    grid[3][1] = 2;
    grid[5][1] = 4;
    grid[3][2] = 1;
    grid[7][2] = 4;
    applyCustomBoard(game, grid);

    const res = game.trySwap(4, 1, 4, 2);
    assert.equal(res.valid, true);
    const spawned = collectFirstClearSpawned(res.events);
    const bomb = spawned.find((s) => s.special === 'bomb');
    assert.ok(bomb, `Expected bomb gem from L-match, got: ${JSON.stringify(spawned)}`);
    assert.equal(bomb.color, 0);
  }

  // T-shape test
  {
    const game = new Match3Game(makeSimpleLevel({ numColors: 6 }), { rng: makeRng(203) });
    const grid = makeNonMatchingColors(8, 8, 6);
    // Center at (4,3): horizontal (4,2),(4,3),(4,4) and vertical (4,3),(5,3),(6,3)
    // Swap (3,3)=0 with (4,3)=5
    grid[3][3] = 0;
    grid[4][3] = 5;
    grid[4][2] = 0;
    grid[4][4] = 0;
    grid[5][3] = 0;
    grid[6][3] = 0;
    grid[2][3] = 4;
    grid[3][2] = 2;
    grid[3][4] = 1;
    grid[7][3] = 3;
    applyCustomBoard(game, grid);

    const res = game.trySwap(3, 3, 4, 3);
    assert.equal(res.valid, true);
    const spawned = collectFirstClearSpawned(res.events);
    const bomb = spawned.find((s) => s.special === 'bomb');
    assert.ok(bomb, `Expected bomb gem from T-match, got: ${JSON.stringify(spawned)}`);
    assert.equal(bomb.color, 0);
  }
});

test('5-in-a-row match creates rainbow gem', () => {
  const game = new Match3Game(makeSimpleLevel({ numColors: 6 }), { rng: makeRng(303) });
  const grid = makeNonMatchingColors(8, 8, 6);
  // Row 4: (4,1)=0, (4,2)=0, (4,3)=5, (4,4)=0, (4,5)=0; (3,3)=0
  grid[4][1] = 0;
  grid[4][2] = 0;
  grid[4][3] = 5;
  grid[4][4] = 0;
  grid[4][5] = 0;
  grid[3][3] = 0;
  grid[2][3] = 4;
  grid[5][3] = 2;
  grid[3][2] = 1;
  grid[3][4] = 3;
  applyCustomBoard(game, grid);

  const res = game.trySwap(3, 3, 4, 3);
  assert.equal(res.valid, true);
  const spawned = collectFirstClearSpawned(res.events);
  const rainbow = spawned.find((s) => s.special === 'rainbow');
  assert.ok(rainbow, `Expected rainbow gem from 5-match, got: ${JSON.stringify(spawned)}`);
  assert.equal(rainbow.color, -1);
});

// ============================================================================
// 5. All 7 Special + Special Combos
// ============================================================================
test('Special Combo: rainbow + rainbow clears entire playable board', () => {
  const game = new Match3Game(makeSimpleLevel({ numColors: 6 }), { rng: makeRng(401) });
  const grid = makeNonMatchingColors(8, 8, 6);
  grid[3][3] = { color: -1, special: 'rainbow' };
  grid[3][4] = { color: -1, special: 'rainbow' };
  applyCustomBoard(game, grid);

  assert.equal(game.canSwap(3, 3, 3, 4), true);
  const res = game.trySwap(3, 3, 3, 4);
  assert.equal(res.valid, true);
  const comboEv = res.events.find((e) => e.type === 'specialCombo');
  assert.ok(comboEv, 'Expected specialCombo event');
  assert.equal(comboEv.comboKind, 'rainbow-rainbow');

  const cleared = collectClearedPositions(res.events);
  assert.equal(cleared.size, 64, 'Rainbow + Rainbow should clear all 64 cells on 8x8 board');
});

test('Special Combo: rainbow + normal gem clears all gems of that color', () => {
  const game = new Match3Game(makeSimpleLevel({ numColors: 6 }), { rng: makeRng(402) });
  const grid = makeNonMatchingColors(8, 8, 6);
  grid[3][3] = { color: -1, special: 'rainbow' };
  grid[3][4] = { color: 2, special: null };
  // Record all positions of color 2
  const color2Positions = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const val = grid[r][c];
      if (val === 2 || (typeof val === 'object' && val.color === 2)) {
        color2Positions.push(`${r},${c}`);
      }
    }
  }
  applyCustomBoard(game, grid);

  const res = game.trySwap(3, 3, 3, 4);
  assert.equal(res.valid, true);
  const comboEv = res.events.find((e) => e.type === 'specialCombo');
  assert.ok(comboEv);
  assert.equal(comboEv.comboKind, 'rainbow-color');

  const cleared = collectClearedPositions(res.events);
  for (const pos of color2Positions) {
    assert.ok(cleared.has(pos), `Expected color-2 cell ${pos} to be cleared`);
  }
  assert.ok(cleared.has('3,3') && cleared.has('3,4'));
});

test('Special Combo: rainbow + striped converts target color to striped and detonates', () => {
  const game = new Match3Game(makeSimpleLevel({ numColors: 6 }), { rng: makeRng(403) });
  const grid = makeNonMatchingColors(8, 8, 6);
  grid[3][3] = { color: -1, special: 'rainbow' };
  grid[3][4] = { color: 1, special: 'striped-h' };
  // Count color-1 cells before swap
  let color1Count = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const v = grid[r][c];
      if (v === 1 || (typeof v === 'object' && v.color === 1)) color1Count++;
    }
  }
  applyCustomBoard(game, grid);

  const res = game.trySwap(3, 3, 3, 4);
  assert.equal(res.valid, true);
  const comboEv = res.events.find((e) => e.type === 'specialCombo');
  assert.ok(comboEv);
  assert.equal(comboEv.comboKind, 'rainbow-striped');

  const cleared = collectClearedPositions(res.events);
  assert.ok(
    cleared.size > color1Count + 1,
    `Rainbow+striped should clear lines beyond just color-1 cells (cleared ${cleared.size}, color1=${color1Count})`
  );
});

test('Special Combo: rainbow + bomb converts target color to bombs and detonates', () => {
  const game = new Match3Game(makeSimpleLevel({ numColors: 6 }), { rng: makeRng(404) });
  const grid = makeNonMatchingColors(8, 8, 6);
  grid[3][3] = { color: -1, special: 'rainbow' };
  grid[3][4] = { color: 3, special: 'bomb' };
  let color3Count = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const v = grid[r][c];
      if (v === 3 || (typeof v === 'object' && v.color === 3)) color3Count++;
    }
  }
  applyCustomBoard(game, grid);

  const res = game.trySwap(3, 3, 3, 4);
  assert.equal(res.valid, true);
  const comboEv = res.events.find((e) => e.type === 'specialCombo');
  assert.ok(comboEv);
  assert.equal(comboEv.comboKind, 'rainbow-bomb');

  const cleared = collectClearedPositions(res.events);
  assert.ok(
    cleared.size > color3Count + 1,
    `Rainbow+bomb should blast 3x3 areas beyond just color-3 cells (cleared ${cleared.size}, color3=${color3Count})`
  );
});

test('Special Combo: striped + striped clears full cross (row + col)', () => {
  const game = new Match3Game(makeSimpleLevel({ numColors: 6 }), { rng: makeRng(405) });
  const grid = makeNonMatchingColors(8, 8, 6);
  grid[3][3] = { color: 0, special: 'striped-h' };
  grid[3][4] = { color: 1, special: 'striped-h' };
  applyCustomBoard(game, grid);

  const res = game.trySwap(3, 3, 3, 4);
  assert.equal(res.valid, true);
  const comboEv = res.events.find((e) => e.type === 'specialCombo');
  assert.ok(comboEv);
  assert.equal(comboEv.comboKind, 'striped-striped');

  const cleared = collectClearedPositions(res.events);
  // Entire row 3 must be cleared, and either col 3 or col 4 must be cleared
  for (let c = 0; c < 8; c++) {
    assert.ok(cleared.has(`3,${c}`), `Row cell (3,${c}) should be cleared`);
  }
  const col3All = [...Array(8).keys()].every((r) => cleared.has(`${r},3`));
  const col4All = [...Array(8).keys()].every((r) => cleared.has(`${r},4`));
  assert.ok(col3All || col4All, 'Expected full column to be cleared in striped+striped cross');
});

test('Special Combo: striped + bomb clears 3 rows and 3 columns', () => {
  const game = new Match3Game(makeSimpleLevel({ numColors: 6 }), { rng: makeRng(406) });
  const grid = makeNonMatchingColors(8, 8, 6);
  grid[4][4] = { color: 0, special: 'striped-v' };
  grid[4][3] = { color: 2, special: 'bomb' };
  applyCustomBoard(game, grid);

  const res = game.trySwap(4, 3, 4, 4);
  assert.equal(res.valid, true);
  const comboEv = res.events.find((e) => e.type === 'specialCombo');
  assert.ok(comboEv);
  assert.equal(comboEv.comboKind, 'striped-bomb');

  const cleared = collectClearedPositions(res.events);
  // Center is at (4,4) or (4,3) -> rows 3,4,5 should all be completely cleared
  for (let r = 3; r <= 5; r++) {
    for (let c = 0; c < 8; c++) {
      assert.ok(cleared.has(`${r},${c}`), `Expected (${r},${c}) in 3-row blast to be cleared`);
    }
  }
  assert.ok(cleared.size >= 39, `3 rows + 3 cols on 8x8 is 39 unique cells, got ${cleared.size}`);
});

test('Special Combo: bomb + bomb clears 5x5 area', () => {
  const game = new Match3Game(makeSimpleLevel({ numColors: 6 }), { rng: makeRng(407) });
  const grid = makeNonMatchingColors(8, 8, 6);
  grid[4][4] = { color: 0, special: 'bomb' };
  grid[4][3] = { color: 1, special: 'bomb' };
  applyCustomBoard(game, grid);

  const res = game.trySwap(4, 3, 4, 4);
  assert.equal(res.valid, true);
  const comboEv = res.events.find((e) => e.type === 'specialCombo');
  assert.ok(comboEv);
  assert.equal(comboEv.comboKind, 'bomb-bomb');

  const cleared = collectClearedPositions(res.events);
  assert.ok(cleared.size >= 25, `5x5 explosion should clear at least 25 cells, got ${cleared.size}`);
});

// ============================================================================
// 6. Chain Reactions (Special triggering Special without infinite loops)
// ============================================================================
test('Chain reaction: striped laser triggers bomb which triggers another striped', () => {
  const game = new Match3Game(makeSimpleLevel({ numColors: 6 }), { rng: makeRng(501) });
  const grid = makeNonMatchingColors(8, 8, 6);
  // 3-match at (2,0), (2,1), (2,2) by swapping (2,2) with (2,3)
  // Put a striped-h at (2,0) so it fires across row 2, hitting a bomb at (2,6),
  // which hits a striped-v at (3,7) which clears column 7 (and overlaps row 2 safely without infinite loop)
  grid[2][0] = { color: 0, special: 'striped-h' };
  grid[2][1] = 0;
  grid[2][2] = 4;
  grid[2][3] = 0;
  grid[2][6] = { color: 3, special: 'bomb' };
  grid[3][7] = { color: 5, special: 'striped-v' };
  // Also put another bomb inside the first bomb's radius to ensure mutual hits don't infinite-loop
  grid[2][7] = { color: 1, special: 'bomb' };
  applyCustomBoard(game, grid);

  const res = game.trySwap(2, 2, 2, 3);
  assert.equal(res.valid, true);
  const cleared = collectClearedPositions(res.events);
  // Row 2 cleared by striped-h
  assert.ok(cleared.has('2,5'));
  // Bomb at (2,6) clears (1,5)
  assert.ok(cleared.has('1,5'), 'Chain-triggered bomb at (2,6) should clear (1,5)');
  // Striped-v at (3,7) clears bottom of col 7: (7,7)
  assert.ok(cleared.has('7,7'), 'Chain-triggered striped-v at (3,7) should clear (7,7)');
});

// ============================================================================
// 7. Ice Cracking (1-layer and 2-layer)
// ============================================================================
test('Ice cracking reduces 1-layer to 0 and 2-layer to 1 then 0, tracking ice goal', () => {
  const ice = Array.from({ length: 8 }, () => Array(8).fill(0));
  ice[2][0] = 1; // 1-layer frost
  ice[2][1] = 2; // 2-layer thick ice

  const cfg = makeSimpleLevel({
    numColors: 6,
    ice,
    goals: [{ type: 'ice', target: 3 }],
  });
  const game = new Match3Game(cfg, { rng: makeRng(601) });
  const grid = makeNonMatchingColors(8, 8, 6);
  grid[2][0] = 0;
  grid[2][1] = 0;
  grid[2][2] = 4;
  grid[2][3] = 0;
  grid[1][2] = 5;
  grid[3][2] = 3;
  grid[1][3] = 2;
  grid[3][3] = 1;
  applyCustomBoard(game, grid);

  const res1 = game.trySwap(2, 2, 2, 3);
  assert.equal(res1.valid, true);
  assert.equal(res1.state.ice[2][0], 0, '1-layer ice should crack to 0');
  assert.equal(res1.state.ice[2][1], 1, '2-layer ice should crack to 1');

  const clearEv = res1.events.find((e) => e.type === 'clear');
  assert.ok(clearEv && Array.isArray(clearEv.iceCracked));
  assert.ok(clearEv.iceCracked.some((ic) => ic.r === 2 && ic.c === 0 && ic.remaining === 0));
  assert.ok(clearEv.iceCracked.some((ic) => ic.r === 2 && ic.c === 1 && ic.remaining === 1));

  const iceGoal1 = res1.state.goals.find((g) => g.type === 'ice');
  assert.equal(iceGoal1.current, 2);
  assert.equal(iceGoal1.done, false);

  // Crack the remaining layer at (2,1) using hammer
  const res2 = game.useHammer(2, 1);
  assert.equal(res2.valid, true);
  assert.equal(res2.state.ice[2][1], 0, 'Remaining ice layer should crack to 0');
  const iceGoal2 = res2.state.goals.find((g) => g.type === 'ice');
  assert.equal(iceGoal2.current, 3);
  assert.equal(iceGoal2.done, true);
  assert.equal(res2.state.status, 'won');
});

// ============================================================================
// 8. Gravity Through Holes & Refill Invariants
// ============================================================================
test('Gravity drops gems cleanly through layout holes and refills from top with negative fromR', () => {
  const layout = Array.from({ length: 8 }, () => Array(8).fill(1));
  layout[3][2] = 0; // Hole in column 2
  layout[4][2] = 0; // Second hole stacked in column 2

  const cfg = makeSimpleLevel({ numColors: 6, layout });
  const game = new Match3Game(cfg, { rng: makeRng(701) });
  const grid = makeNonMatchingColors(8, 8, 6);
  grid[3][2] = null;
  grid[4][2] = null;
  // Clear a gem below the hole at (6,2) with hammer, track gem above the hole at (2,2)
  applyCustomBoard(game, grid);

  const aboveHoleGemId = game.getState().board[2][2].id;
  const belowHoleGemId = game.getState().board[5][2].id;

  const res = game.useHammer(6, 2);
  assert.equal(res.valid, true);
  const state = res.state;
  assertBoardInvariants(state, 6);

  // Holes stay null
  assert.equal(state.board[3][2], null);
  assert.equal(state.board[4][2], null);

  // Check fall event exists and spawned gems have negative fromR
  const fallEv = res.events.find((e) => e.type === 'fall');
  assert.ok(fallEv, 'Expected fall event after clearing gem');
  assert.ok(Array.isArray(fallEv.spawned) && fallEv.spawned.length >= 1);
  for (const sp of fallEv.spawned) {
    assert.ok(sp.fromR < 0, `Newly spawned gem must have negative fromR, got ${sp.fromR}`);
  }

  // Verify the gem at (5,2) fell to (6,2) and gem at (2,2) skipped holes (3,2)-(4,2) into (5,2)
  // (checking first fall event boardAfter in case a cascade happened afterward)
  const afterFirstFall = fallEv.boardAfter;
  assert.equal(afterFirstFall[6][2].id, belowHoleGemId, 'Gem at (5,2) should fall to (6,2)');
  assert.equal(afterFirstFall[5][2].id, aboveHoleGemId, 'Gem at (2,2) should fall across holes to (5,2)');
});

// ============================================================================
// 9. Deadlock Detection & Auto-Shuffle
// ============================================================================
test('Deadlock detection identifies zero moves and auto-shuffles after a move deadlocks the board', () => {
  // Verify findValidMoves() returns [] on a deadlocked board
  const game = new Match3Game(makeSimpleLevel({ numColors: 6 }), { rng: makeRng(801) });
  const deadGrid = makeNonMatchingColors(8, 8, 6);
  applyCustomBoard(game, deadGrid);
  assert.equal(game.findValidMoves().length, 0, 'makeNonMatchingColors(8,8,6) should have 0 valid moves');
  assert.equal(game.getHint(), null, 'Hint on deadlocked board should be null');

  // Now create a board where using a hammer on (0,0) leaves a deadlocked board unless auto-shuffled
  // Controlled RNG returning colors that produce no match or valid moves in row 0
  let callIdx = 0;
  const lockedColors = [0, 1, 2, 3, 4, 5];
  const game2 = new Match3Game(makeSimpleLevel({ numColors: 6 }), {
    rng: () => {
      // During init use mulberry32; after we flip flag, return deterministic color
      return ((callIdx++ * 7 + 1) % 6) / 6;
    },
  });
  const deadGrid2 = makeNonMatchingColors(8, 8, 6);
  // Setting (0,0) to color 0 and hammering it will refill (0,0); if it lands deadlocked, engine auto-shuffles!
  applyCustomBoard(game2, deadGrid2);
  // Make sure findValidMoves is 0 before hammer
  assert.equal(game2.findValidMoves().length, 0);

  // Trigger hammer at (7,7); after gravity & refill, engine must ensure valid moves exist (via auto-shuffle if needed)
  const res = game2.useHammer(7, 7);
  assert.equal(res.valid, true);
  assertBoardInvariants(res.state, 6);
  assert.equal(hasAnyMatch(res.state.board, res.state.layout), false);
  assert.ok(game2.findValidMoves().length >= 1, 'After move, board must have >= 1 valid move (auto-shuffled if deadlocked)');
  // If no valid move was created by refill alone, a shuffle event must have been emitted
  const hadShuffle = res.events.some((e) => e.type === 'shuffle');
  assert.ok(hadShuffle || game2.findValidMoves().length >= 1);

  // Explicitly test a guaranteed deadlock-triggering swap:
  // Use a tiny 6x6 board with 6 colors where only 1 match exists at top-left,
  // and after refill the board is guaranteed to have 0 valid moves so shuffle event MUST fire
  const smallCfg = makeSimpleLevel({ rows: 6, cols: 6, numColors: 6 });
  // Use a deterministic RNG that will first create the exact deadlocked refill, then normal shuffle rng
  const fallbackRng = makeRng(8888);
  let scripted = [0 / 6, 1 / 6, 2 / 6]; // matches row 0 of makeNonMatchingColors(6,6,6): [0,1,2,3,4,5]
  const game3 = new Match3Game(smallCfg, {
    rng: () => (scripted.length > 0 ? scripted.shift() : fallbackRng()),
  });
  // Drain nothing from scripted during setup: re-assign scripted AFTER construction!
  scripted = [];
  const dead6 = makeNonMatchingColors(6, 6, 6);
  // Row 0 is [0,1,2,3,4,5]. Make (0,0)=0, (0,1)=0, (0,2)=3, (0,3)=0 -> swap (0,2) and (0,3)
  // After swap & clear of (0,0),(0,1),(0,2), refill spawns into (0,0),(0,1),(0,2) with colors 0,1,2 -> wait, (0,3) is 3, so row 0 becomes [0,1,2,3,4,5] which is dead6!
  dead6[0][0] = 0;
  dead6[0][1] = 0;
  dead6[0][2] = 3;
  dead6[0][3] = 0;
  applyCustomBoard(game3, dead6);
  // Queue scripted refill colors for cols 0, 1, 2 -> 0, 1, 2
  scripted.push(0 / 6 + 0.01, 1 / 6 + 0.01, 2 / 6 + 0.01);

  const res3 = game3.trySwap(0, 2, 0, 3);
  assert.equal(res3.valid, true);
  assert.ok(
    res3.events.some((e) => e.type === 'shuffle'),
    'Expected automatic shuffle event when post-cascade board is deadlocked'
  );
  assert.ok(game3.findValidMoves().length >= 1, 'Auto-shuffled board must have >= 1 valid move');
  assert.equal(hasAnyMatch(res3.state.board, res3.state.layout), false);
});

// ============================================================================
// 10. Hint Accuracy & Priority
// ============================================================================
test('Hint returns a valid move and prioritizes higher-value moves (special combo / 5-match > 3-match)', () => {
  const game = new Match3Game(makeSimpleLevel({ numColors: 6 }), { rng: makeRng(901) });
  const grid = makeNonMatchingColors(8, 8, 6);
  // Add a normal 3-match at top-left: (0,0)=0, (0,1)=0, (0,3)=0 (swap (0,2)-(0,3))
  grid[0][0] = 0;
  grid[0][1] = 0;
  grid[0][2] = 5;
  grid[0][3] = 0;
  // Add a rainbow+rainbow combo at bottom-right: (6,6) and (6,7)
  grid[6][6] = { color: -1, special: 'rainbow' };
  grid[6][7] = { color: -1, special: 'rainbow' };
  applyCustomBoard(game, grid);

  const moves = game.findValidMoves();
  assert.ok(moves.length >= 2);
  const hint = game.getHint();
  assert.ok(hint !== null);
  assert.equal(game.canSwap(hint.from.r, hint.from.c, hint.to.r, hint.to.c), true);

  // The hint should involve at least one of the rainbow cells (6,6) or (6,7) since rainbow+rainbow has highest priority
  const involvesRainbowCombo =
    ((hint.from.r === 6 && hint.from.c === 6) && (hint.to.r === 6 && hint.to.c === 7)) ||
    ((hint.from.r === 6 && hint.from.c === 7) && (hint.to.r === 6 && hint.to.c === 6));
  assert.ok(
    involvesRainbowCombo,
    `Expected hint to prioritize rainbow+rainbow combo, got ${JSON.stringify(hint)}`
  );
});

// ============================================================================
// 11. Boosters: useHammer, useShuffle, useExtraMoves
// ============================================================================
test('Boosters (hammer, shuffle, extraMoves) work and enforce counts/constraints', () => {
  const layout = Array.from({ length: 8 }, () => Array(8).fill(1));
  layout[0][0] = 0;
  const ice = Array.from({ length: 8 }, () => Array(8).fill(0));
  ice[2][2] = 1;

  const game = new Match3Game(
    makeSimpleLevel({ numColors: 5, moves: 10, layout, ice }),
    {
      rng: makeRng(1001),
      initialBoosters: { hammer: 1, shuffle: 1, extraMoves: 1 },
    }
  );

  // Hammer on hole should fail without consuming booster
  const holeHammer = game.useHammer(0, 0);
  assert.equal(holeHammer.valid, false);
  assert.equal(holeHammer.state.boosters.hammer, 1);

  // Hammer on a bomb gem triggers its 3x3 blast and consumes booster
  const grid = makeNonMatchingColors(8, 8, 5);
  grid[0][0] = null;
  grid[4][4] = { color: 0, special: 'bomb' };
  applyCustomBoard(game, grid);

  const hammerRes = game.useHammer(4, 4);
  assert.equal(hammerRes.valid, true);
  assert.equal(hammerRes.state.boosters.hammer, 0);
  assert.ok(hammerRes.events.some((e) => e.type === 'booster' && e.booster === 'hammer'));
  const clearedByHammerBomb = collectClearedPositions(hammerRes.events);
  assert.ok(clearedByHammerBomb.size >= 9, 'Hammering a bomb should trigger its 3x3 explosion');

  // Hammer when count is 0 fails
  assert.equal(game.useHammer(3, 3).valid, false);

  // Shuffle keeps layout holes and ice intact, ensures valid move & no matches
  const iceBeforeShuffle = game.getState().ice[2][2];
  const shuffleRes = game.useShuffle();
  assert.equal(shuffleRes.valid, true);
  assert.equal(shuffleRes.state.boosters.shuffle, 0);
  assert.equal(shuffleRes.state.board[0][0], null);
  assert.equal(shuffleRes.state.ice[2][2], iceBeforeShuffle);
  assert.equal(hasAnyMatch(shuffleRes.state.board, shuffleRes.state.layout), false);
  assert.ok(game.findValidMoves().length >= 1);
  assert.ok(shuffleRes.events.some((e) => e.type === 'booster' && e.booster === 'shuffle'));
  assert.ok(shuffleRes.events.some((e) => e.type === 'shuffle'));

  // Shuffle when count is 0 fails
  assert.equal(game.useShuffle().valid, false);

  // ExtraMoves adds 5 moves
  const movesBefore = game.getState().movesLeft;
  const extraRes = game.useExtraMoves();
  assert.equal(extraRes.valid, true);
  assert.equal(extraRes.state.boosters.extraMoves, 0);
  assert.equal(extraRes.state.movesLeft, movesBefore + 5);
  assert.ok(extraRes.events.some((e) => e.type === 'booster' && e.booster === 'extraMoves'));

  // ExtraMoves when count is 0 fails
  assert.equal(game.useExtraMoves().valid, false);

  // ExtraMoves in Endless mode fails
  const endlessGame = new Match3Game(getLevel(0), {
    rng: makeRng(1002),
    initialBoosters: { hammer: 1, shuffle: 1, extraMoves: 2 },
  });
  const endlessExtra = endlessGame.useExtraMoves();
  assert.equal(endlessExtra.valid, false);
  assert.equal(endlessExtra.state.boosters.extraMoves, 2);
});

// ============================================================================
// 12. Win & Lose Conditions
// ============================================================================
test('Win condition transitions status to won, emits gameEnd, and blocks further swaps', () => {
  const game = new Match3Game(
    makeSimpleLevel({
      moves: 5,
      starThresholds: [50, 100, 150],
      goals: [{ type: 'score', target: 50 }],
    }),
    { rng: makeRng(1101) }
  );

  const hint = game.getHint();
  const res = game.trySwap(hint.from.r, hint.from.c, hint.to.r, hint.to.c);
  assert.equal(res.valid, true);
  assert.equal(res.state.status, 'won');
  assert.ok(res.state.stars >= 1);
  const endEv = res.events.find((e) => e.type === 'gameEnd');
  assert.ok(endEv && endEv.status === 'won');

  // Cannot swap after winning
  const nextHint = game.getHint();
  if (nextHint) {
    const blocked = game.trySwap(nextHint.from.r, nextHint.from.c, nextHint.to.r, nextHint.to.c);
    assert.equal(blocked.valid, false);
  }
});

test('Lose condition triggers when movesLeft hits 0 without completing goals', () => {
  const game = new Match3Game(
    makeSimpleLevel({
      moves: 1,
      goals: [{ type: 'score', target: 9999999 }],
    }),
    { rng: makeRng(1102) }
  );

  const hint = game.getHint();
  const res = game.trySwap(hint.from.r, hint.from.c, hint.to.r, hint.to.c);
  assert.equal(res.valid, true);
  assert.equal(res.state.movesLeft, 0);
  assert.equal(res.state.status, 'lost');
  const endEv = res.events.find((e) => e.type === 'gameEnd');
  assert.ok(endEv && endEv.status === 'lost');

  // Cannot swap after losing
  const nextHint = game.getHint();
  if (nextHint) {
    const blocked = game.trySwap(nextHint.from.r, nextHint.from.c, nextHint.to.r, nextHint.to.c);
    assert.equal(blocked.valid, false);
  }

  // Using extraMoves booster from lost state resumes playing with +5 moves
  const reviveRes = game.useExtraMoves();
  assert.equal(reviveRes.valid, true);
  assert.equal(reviveRes.state.status, 'playing');
  assert.equal(reviveRes.state.movesLeft, 5);
});

// ============================================================================
// 13. Stress Test: 150+ sequential valid moves across multiple levels
// ============================================================================
test('Stress test: 150+ sequential valid moves across campaign levels and Endless mode', () => {
  const targetLevels = [0, 1, 3, 5, 7, 10]; // Endless + early/mid/late/hole/ice/6-color levels
  let totalMovesPlayed = 0;

  for (const levelId of targetLevels) {
    const cfg = getLevel(levelId);
    // Give plenty of moves on non-endless levels if we want to stress deeply, or restart when won/lost
    let maxSeenId = 0;
    const startGame = (seedOffset) => {
      const g = createGame(cfg, { rng: makeRng(5000 + levelId * 131 + seedOffset) });
      maxSeenId = 0;
      for (const row of g.getState().board) {
        for (const cell of row) {
          if (cell && cell.id > maxSeenId) maxSeenId = cell.id;
        }
      }
      return g;
    };

    let seedOffset = 0;
    let game = startGame(seedOffset);
    const movesPerLevel = 30; // 6 levels * 30 = 180 sequential moves

    for (let step = 0; step < movesPerLevel; step++) {
      if (game.getState().status !== 'playing') {
        seedOffset++;
        game = startGame(seedOffset);
      }

      const hint = game.getHint();
      assert.ok(hint !== null, `Level ${levelId} step ${step}: expected valid hint while playing`);
      assert.equal(game.canSwap(hint.from.r, hint.from.c, hint.to.r, hint.to.c), true);

      const prevBoardIds = new Set();
      for (const row of game.getState().board) {
        for (const cell of row) {
          if (cell) prevBoardIds.add(cell.id);
        }
      }

      const res = game.trySwap(hint.from.r, hint.from.c, hint.to.r, hint.to.c);
      assert.equal(res.valid, true, `Level ${levelId} step ${step}: hint swap must succeed`);
      const st = res.state;

      assertBoardInvariants(st, cfg.numColors);

      // Verify newly created gem IDs strictly increase beyond previous maxSeenId
      let nextMaxId = maxSeenId;
      for (const row of st.board) {
        for (const cell of row) {
          if (cell && !prevBoardIds.has(cell.id)) {
            assert.ok(
              cell.id > maxSeenId,
              `Level ${levelId} step ${step}: new gem id ${cell.id} is not > previous maxId ${maxSeenId}`
            );
            if (cell.id > nextMaxId) nextMaxId = cell.id;
          }
        }
      }
      maxSeenId = nextMaxId;

      if (st.status === 'playing') {
        assert.equal(
          hasAnyMatch(st.board, st.layout),
          false,
          `Level ${levelId} step ${step}: unresolved match remained after swap`
        );
        assert.ok(
          game.findValidMoves().length >= 1,
          `Level ${levelId} step ${step}: board left deadlocked while playing`
        );
      }

      totalMovesPlayed++;
    }
  }

  assert.ok(totalMovesPlayed >= 150, `Expected >= 150 moves played, got ${totalMovesPlayed}`);
});
