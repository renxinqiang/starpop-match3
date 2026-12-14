# StarPop Match-3 Module Contract

All browser scripts attach to `window.*` AND export via `module.exports` when `typeof module !== 'undefined' && module.exports` (so the game runs both via `file://` double-click AND via local HTTP server AND can be tested directly with `node --test`).

Load order in `index.html`:
1. `js/levels.js` -> `window.Match3Levels`
2. `js/engine.js` -> `window.Match3Engine`
3. `js/audio.js` -> `window.Match3Audio`
4. `js/renderer.js` -> `window.Match3Renderer`
5. `js/app.js`

---

## 1. Constants & Data Models (`window.Match3Levels` & `window.Match3Engine`)

### Gem Colors (`0..5`)
- `0`: Ruby (red, heart/octagon jewel)
- `1`: Sapphire (blue, diamond)
- `2`: Emerald (green, leaf/hexagon)
- `3`: Amber (gold/yellow, star)
- `4`: Amethyst (purple, crescent/teardrop)
- `5`: Pearl/Coral (pink/cyan, crystal drop — use distinct teal/cyan `#22d3ee` so all 6 colors are maximally distinguishable!)

Let's standardize the 6 colors:
- `0`: `ruby` (Crimson Red `#ff476f`)
- `1`: `sapphire` (Royal Blue `#3b82f6`)
- `2`: `emerald` (Vibrant Green `#10b981`)
- `3`: `amber` (Golden Yellow `#f59e0b`)
- `4`: `amethyst` (Rich Purple `#a855f7`)
- `5`: `aqua` (Bright Cyan `#06b6d4`)

### Special Types
- `null` (normal gem)
- `'striped-h'` (clears entire row)
- `'striped-v'` (clears entire column)
- `'bomb'` (clears 3x3 area around it)
- `'rainbow'` (color-agnostic special; `color: -1`, clears all gems of the color swapped with it)

### Cell Object
```js
{
  id: number,            // unique incrementing integer per gem instance (for smooth animation tracking)
  color: number,         // 0..5, or -1 for rainbow
  special: string | null // null | 'striped-h' | 'striped-v' | 'bomb' | 'rainbow'
}
```
Empty/blocked cells:
- `board[r][c]` is `Cell | null`.
- `layout[r][c]` is `1` (playable) or `0` (hole/wall, no gem can occupy).
- `ice[r][c]` is `0` (none), `1` (thin frost), or `2` (thick ice). Ice decreases by 1 whenever a gem at `(r, c)` is cleared.

---

## 2. `window.Match3Levels` (`js/levels.js`)

Exports:
- `GEM_TYPES`: array of 6 descriptors `{ id, key, name, hex, accent }`
- `LEVELS`: array of 10 level objects (id `1..10`)
- `ENDLESS_CONFIG`: config object for Endless mode (`id: 0`, `isEndless: true`)
- `getLevel(levelId)`: returns a deep copy of level config (0 for endless, 1..10 for campaign)

Level config shape:
```js
{
  id: 1,                  // 1..10, or 0 for Endless
  name: "星光启程",
  subtitle: "达到目标分数",
  isEndless: false,
  rows: 8,
  cols: 8,
  numColors: 5,           // 5 or 6
  moves: 20,              // null or Infinity for endless
  starThresholds: [1200, 2200, 3500],
  goals: [
    // Supported goal types:
    // { type: 'score', target: 1200 }
    // { type: 'collect', color: 0, target: 15 }
    // { type: 'ice', target: 12 } // auto-synced or explicit total ice count
  ],
  layout: null,           // null = full rows x cols of 1s, or 2D array of 0/1
  ice: null               // null = all 0s, or 2D array of 0/1/2
}
```

---

## 3. `window.Match3Engine` (`js/engine.js`)

Exports:
- `Match3Game` class (also export helpers `createGame(levelConfig, options)` and `SPECIAL_TYPES`)

### `new Match3Game(levelConfig, options = {})`
`options`: `{ rng?: () => number, initialBoosters?: { hammer: 3, shuffle: 2, extraMoves: 1 } }`

### Key Properties / Getters (`game.getState()`)
```js
{
  levelId: number,
  levelName: string,
  isEndless: boolean,
  rows: number,
  cols: number,
  board: (Cell | null)[][],   // deep-ish snapshot
  layout: number[][],
  ice: number[][],
  score: number,
  movesLeft: number | null,
  combo: number,
  maxCombo: number,
  starThresholds: [number, number, number],
  stars: number,              // 0..3 based on current score
  goals: [
    { type, color?, target, current, done }
  ],
  boosters: { hammer: number, shuffle: number, extraMoves: number },
  status: 'playing' | 'won' | 'lost'
}
```

### Key Methods
1. `isAdjacent(r1, c1, r2, c2): boolean`
2. `canSwap(r1, c1, r2, c2): boolean` — true if adjacent, both playable cells with gems, and either forms a match OR involves a rainbow OR two specials.
3. `trySwap(r1, c1, r2, c2): MoveResult`
   - If invalid or game not `'playing'`, returns:
     `{ valid: false, events: [{ type: 'invalidSwap', from: {r:r1,c:c1}, to: {r:r2,c:c2} }], state }`
   - If valid: decrements `movesLeft` (unless endless), resolves the swap, all cascades, special triggers, gravity, refills, deadlock auto-shuffles, and win/lose checks, returning:
     `{ valid: true, scoreDelta, maxCombo, events: [...], state }`
4. `useHammer(r, c): MoveResult` — consumes 1 hammer booster, destroys gem at `(r, c)` (triggering special if it was one, cracking ice), runs gravity/cascades, returns `{ valid, events, state }`.
5. `useShuffle(): MoveResult` — consumes 1 shuffle booster, reshuffles all normal/special gems (keeping layout & ice), ensures no immediate matches & at least 1 valid move, returns `{ valid, events, state }`.
6. `useExtraMoves(): MoveResult` — consumes 1 extraMoves booster, adds 5 moves (only if not endless), returns `{ valid, events, state }`.
7. `findValidMoves(): Array<{ from: {r,c}, to: {r,c}, priority: number }>`
8. `getHint(): { from: {r,c}, to: {r,c} } | null`
9. `getState(): StateSnapshot`

### Event Sequence Format (`events` array in `MoveResult`)
Every visual change is emitted in chronological order so `renderer.js` can animate step-by-step:
- `{ type: 'swap', from: {r,c}, to: {r,c}, boardAfter }`
- `{ type: 'invalidSwap', from: {r,c}, to: {r,c} }`
- `{ type: 'specialCombo', comboKind: 'rainbow-rainbow' | 'rainbow-color' | 'rainbow-striped' | 'rainbow-bomb' | 'striped-striped' | 'striped-bomb' | 'bomb-bomb', from: {r,c}, to: {r,c}, affected: [{r,c,color,special}], scoreDelta, combo }`
- `{ type: 'clear', combo: number, cells: [{r,c,color,special,id}], spawned: [{r,c,color,special,id}], beams: [{kind:'row'|'col'|'bomb'|'rainbow', r, c, targets?: [{r,c}]}], iceCracked: [{r,c,remaining}], scoreDelta, totalScore }`
- `{ type: 'fall', moves: [{ id, color, special, fromR, fromC, toR, toC }], spawned: [{ id, color, special, fromR, toR, c }], boardAfter }`
  (Note: `fromR` for newly spawned gems is negative, e.g. `-1, -2...`, so they drop smoothly from above the board!)
- `{ type: 'shuffle', boardAfter }`
- `{ type: 'booster', booster: 'hammer' | 'shuffle' | 'extraMoves', target?: {r,c} }`
- `{ type: 'gameEnd', status: 'won' | 'lost', stars, score }`

---

## 4. `window.Match3Audio` (`js/audio.js`)
Exports an instance or class with methods:
- `init()` / `unlock()` (called on first user gesture)
- `setMuted(bool)` / `isMuted()`
- `playSelect()`
- `playSwap()`
- `playInvalid()`
- `playMatch(combo)` (ascending musical pitch by combo!)
- `playSpecialSpawn()`
- `playLaser()` (striped clear)
- `playBomb()` (bomb explosion)
- `playRainbow()` (rainbow shimmer)
- `playIceCrack()`
- `playShuffle()`
- `playWin()`
- `playLose()`
- `playClick()`

---

## 5. `window.Match3Renderer` (`js/renderer.js`)
Exports `Match3Renderer` class:
- `new Match3Renderer(canvas, options)`
- `setState(state)` — immediately syncs static visual grid
- `playEvents(events, onStepProgress): Promise<void>` — animates the entire event sequence smoothly and resolves when finished
- `setSelected(pos | null)` — `{r, c}` or `null`
- `setHint(move | null)` — `{ from, to }` or `null`
- `setHammerMode(bool)` — cursor/highlight visual when hammer booster is active
- `getCellFromPoint(clientX, clientY): {r, c} | null`
- `resize()` — recalculates DPR and cell layout cleanly
- `destroy()` — cancels RAF loop
