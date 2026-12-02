// Nonogram solver v1 — written from scratch for make.fun nonogram-solver-01-run-20261202.
// Architecture: exact line solver (forward/backward DP over clue-block states) +
// incremental propagation to a fixed point + backtracking search branching on whole
// line placements of the most constrained line. Fully deterministic: no wall clock,
// no randomness, fixed work budget counted in search nodes.
// Usage (grader): node /bot/main.ts  (reads /input/<id>/puzzle.txt, writes /output/<id>/solution.txt)
// Local: MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNK = 0, FILLED = 1, EMPTY = 2;

// ---------------------------------------------------------------------------
// Line tables: states (b, r) = b blocks completed, currently inside block b
// with run length r (r = 0 means between blocks). One extra virtual empty cell
// is appended at the end so a block may finish exactly at the last cell.
// ---------------------------------------------------------------------------
function buildLineTables(clues) {
  const k = clues.length;
  const offset = new Array(k + 1);
  let S = 0;
  for (let b = 0; b < k; b++) { offset[b] = S; S += clues[b] + 1; }
  offset[k] = S; S += 1; // state (k, 0): all blocks placed
  const emptyT = new Int32Array(S).fill(-1);
  const filledT = new Int32Array(S).fill(-1);
  for (let b = 0; b < k; b++) {
    const base = offset[b];
    const len = clues[b];
    emptyT[base] = base;          // (b,0) --empty--> (b,0)
    filledT[base] = base + 1;     // (b,0) --filled--> (b,1)
    for (let r = 1; r < len; r++) filledT[base + r] = base + r + 1;
    emptyT[base + len] = offset[b + 1]; // (b,len) --empty--> (b+1,0)
  }
  emptyT[offset[k]] = offset[k];  // (k,0) --empty--> (k,0)
  return { S, offset, emptyT, filledT, endState: offset[k], k, clues };
}

// Solve one line against its known cells.
// known: Int8Array(n) of UNK/FILLED/EMPTY (only the first n entries are read).
// F/B: scratch Uint8Arrays of at least (n+2)*S.
// forcedOut: Int8Array(n) receiving forced values (UNK where not forced).
// countCap: if > 0, also count consistent placements, capped at countCap.
// Returns placement count (0 when not counted), or -1 on contradiction.
function solveLine(t, n, known, F, B, forcedOut, countCap) {
  const { S, emptyT, filledT, endState } = t;
  const stride = S;
  const total = (n + 2) * stride;
  F.fill(0, 0, total);
  B.fill(0, 0, total);
  F[0] = 1;
  for (let i = 0; i <= n; i++) {
    const base = i * stride, nbase = (i + 1) * stride;
    const canFill = i < n && known[i] !== EMPTY;
    const canEmpty = i === n || known[i] !== FILLED;
    for (let s = 0; s < S; s++) {
      if (!F[base + s]) continue;
      if (canEmpty) { const e = emptyT[s]; if (e >= 0) F[nbase + e] = 1; }
      if (canFill) { const f = filledT[s]; if (f >= 0) F[nbase + f] = 1; }
    }
  }
  if (!F[(n + 1) * stride + endState]) return -1;
  B[(n + 1) * stride + endState] = 1;
  for (let i = n; i >= 0; i--) {
    const base = i * stride, nbase = (i + 1) * stride;
    const canFill = i < n && known[i] !== EMPTY;
    const canEmpty = i === n || known[i] !== FILLED;
    for (let s = 0; s < S; s++) {
      let ok = 0;
      if (canEmpty) { const e = emptyT[s]; if (e >= 0 && B[nbase + e]) ok = 1; }
      if (!ok && canFill) { const f = filledT[s]; if (f >= 0 && B[nbase + f]) ok = 1; }
      B[base + s] = ok;
    }
  }
  let placements = 0;
  if (countCap > 0) {
    const C = new Float64Array(total);
    C[0] = 1;
    for (let i = 0; i <= n; i++) {
      const base = i * stride, nbase = (i + 1) * stride;
      const canFill = i < n && known[i] !== EMPTY;
      const canEmpty = i === n || known[i] !== FILLED;
      for (let s = 0; s < S; s++) {
        const c = C[base + s];
        if (!c) continue;
        if (canEmpty) { const e = emptyT[s]; if (e >= 0) C[nbase + e] = Math.min(countCap, C[nbase + e] + c); }
        if (canFill) { const f = filledT[s]; if (f >= 0) C[nbase + f] = Math.min(countCap, C[nbase + f] + c); }
      }
    }
    placements = C[(n + 1) * stride + endState];
  }
  for (let i = 0; i < n; i++) {
    const base = i * stride, nbase = (i + 1) * stride;
    let canFill = false, canEmpty = false;
    if (known[i] !== EMPTY) {
      for (let s = 0; s < S; s++) {
        if (!F[base + s]) continue;
        const f = filledT[s];
        if (f >= 0 && B[nbase + f]) { canFill = true; break; }
      }
    }
    if (known[i] !== FILLED) {
      for (let s = 0; s < S; s++) {
        if (!F[base + s]) continue;
        const e = emptyT[s];
        if (e >= 0 && B[nbase + e]) { canEmpty = true; break; }
      }
    }
    if (!canFill && !canEmpty) return -1;
    forcedOut[i] = canFill && !canEmpty ? FILLED : !canFill && canEmpty ? EMPTY : UNK;
  }
  return placements;
}

// Enumerate consistent placements of a line (as arrays of FILLED/EMPTY),
// capped at limit. Deterministic order: filled tried before empty at each cell.
function enumPlacements(t, n, known, F, B, limit) {
  const { S, emptyT, filledT, endState } = t;
  const stride = S;
  const total = (n + 2) * stride;
  F.fill(0, 0, total);
  B.fill(0, 0, total);
  F[0] = 1;
  for (let i = 0; i <= n; i++) {
    const base = i * stride, nbase = (i + 1) * stride;
    const canFill = i < n && known[i] !== EMPTY;
    const canEmpty = i === n || known[i] !== FILLED;
    for (let s = 0; s < S; s++) {
      if (!F[base + s]) continue;
      if (canEmpty) { const e = emptyT[s]; if (e >= 0) F[nbase + e] = 1; }
      if (canFill) { const f = filledT[s]; if (f >= 0) F[nbase + f] = 1; }
    }
  }
  if (!F[(n + 1) * stride + endState]) return [];
  B[(n + 1) * stride + endState] = 1;
  for (let i = n; i >= 0; i--) {
    const base = i * stride, nbase = (i + 1) * stride;
    const canFill = i < n && known[i] !== EMPTY;
    const canEmpty = i === n || known[i] !== FILLED;
    for (let s = 0; s < S; s++) {
      let ok = 0;
      if (canEmpty) { const e = emptyT[s]; if (e >= 0 && B[nbase + e]) ok = 1; }
      if (!ok && canFill) { const f = filledT[s]; if (f >= 0 && B[nbase + f]) ok = 1; }
      B[base + s] = ok;
    }
  }
  const out = [];
  const cells = new Int8Array(n);
  const stack = [{ i: 0, s: 0, tried: 0 }];
  while (stack.length > 0 && out.length < limit) {
    const top = stack[stack.length - 1];
    if (top.i === n + 1) {
      if (top.s === endState) out.push(Int8Array.from(cells));
      stack.pop();
      continue;
    }
    const i = top.i, s = top.s;
    const canFill = i < n && known[i] !== EMPTY;
    const canEmpty = i === n || known[i] !== FILLED;
    let advanced = false;
    while (top.tried < 2) {
      const wantFill = top.tried === 0;
      top.tried++;
      if (wantFill && canFill) {
        const f = filledT[s];
        if (f >= 0 && B[(i + 1) * stride + f]) {
          if (i < n) cells[i] = FILLED;
          stack.push({ i: i + 1, s: f, tried: 0 });
          advanced = true;
          break;
        }
      } else if (!wantFill && canEmpty) {
        const e = emptyT[s];
        if (e >= 0 && B[(i + 1) * stride + e]) {
          if (i < n) cells[i] = EMPTY;
          stack.push({ i: i + 1, s: e, tried: 0 });
          advanced = true;
          break;
        }
      }
    }
    if (!advanced) stack.pop();
  }
  return out;
}

// ---------------------------------------------------------------------------
// Puzzle solver
// ---------------------------------------------------------------------------
class Puzzle {
  constructor(width, height, rowClues, colClues) {
    this.W = width; this.H = height;
    this.rowTables = rowClues.map(buildLineTables);
    this.colTables = colClues.map(buildLineTables);
    this.maxS = 0; this.maxN = Math.max(width, height);
    for (const t of [...this.rowTables, ...this.colTables]) this.maxS = Math.max(this.maxS, t.S);
    const sz = (this.maxN + 2) * this.maxS;
    this.F = new Uint8Array(sz);
    this.B = new Uint8Array(sz);
    this.buf = new Int8Array(this.maxN);
    this.forced = new Int8Array(this.maxN);
    this.nodes = 0;
    this.lineSolves = 0;
    this.budget = 0;
    this.branchMode = 'unknowns'; // or 'placements' (experiment)
  }

  rowKnown(grid, y) {
    const off = y * this.W;
    for (let x = 0; x < this.W; x++) this.buf[x] = grid[off + x];
  }
  colKnown(grid, x) {
    for (let y = 0; y < this.H; y++) this.buf[y] = grid[y * this.W + x];
  }

  // Propagate line constraints to a fixed point, starting from the given
  // seed lines (ids 0..H-1 rows, H..H+W-1 cols). grid is mutated.
  // Returns false on contradiction. Seeds default to all lines.
  propagate(grid, seeds) {
    const { W, H } = this;
    const inQ = new Uint8Array(H + W);
    const queue = [];
    const seedList = seeds === undefined ? null : seeds;
    if (seedList === null) {
      for (let i = 0; i < H + W; i++) { queue.push(i); inQ[i] = 1; }
    } else {
      for (const id of seedList) if (!inQ[id]) { queue.push(id); inQ[id] = 1; }
    }
    let head = 0;
    while (head < queue.length) {
      const id = queue[head++];
      inQ[id] = 0;
      let n, t;
      if (id < H) { this.rowKnown(grid, id); n = W; t = this.rowTables[id]; }
      else { this.colKnown(grid, id - H); n = H; t = this.colTables[id - H]; }
      this.lineSolves++;
      const r = solveLine(t, n, this.buf, this.F, this.B, this.forced, 0);
      if (r < 0) return false;
      if (id < H) {
        const off = id * W;
        for (let x = 0; x < W; x++) {
          if (this.forced[x] !== UNK && grid[off + x] === UNK) {
            grid[off + x] = this.forced[x];
            const cid = H + x;
            if (!inQ[cid]) { queue.push(cid); inQ[cid] = 1; }
          }
        }
      } else {
        const x = id - H;
        for (let y = 0; y < H; y++) {
          if (this.forced[y] !== UNK && grid[y * W + x] === UNK) {
            grid[y * W + x] = this.forced[y];
            if (!inQ[y]) { queue.push(y); inQ[y] = 1; }
          }
        }
      }
    }
    return true;
  }

  isSolved(grid) {
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNK) return false;
    return true;
  }

  // Branching line: fewest unknown cells; placement count computed only for it.
  // branchMode 'placements': among lines with few unknowns, pick the one with
  // the fewest consistent placements (capped count) — stronger but costlier.
  chooseBranch(grid) {
    const { W, H } = this;
    if (this.branchMode === 'placements') {
      let best = null;
      const consider = (isRow, idx, n) => {
        if (isRow) this.rowKnown(grid, idx); else this.colKnown(grid, idx);
        let unk = 0;
        for (let i = 0; i < n; i++) if (this.buf[i] === UNK) unk++;
        if (unk === 0 || unk > 12) return;
        const known = Int8Array.from(this.buf.subarray(0, n));
        const t = isRow ? this.rowTables[idx] : this.colTables[idx];
        this.lineSolves++;
        const r = solveLine(t, n, known, this.F, this.B, this.forced, 17);
        if (r < 0) return;
        const cand = { isRow, idx, n, unk, known, placements: r };
        if (best === null || cand.placements < best.placements ||
          (cand.placements === best.placements && cand.unk < best.unk)) best = cand;
      };
      for (let y = 0; y < H; y++) consider(true, y, W);
      for (let x = 0; x < W; x++) consider(false, x, H);
      if (best !== null) return best;
      // fall through to fewest-unknowns when no line has <= 12 unknowns
    }
    let best = null;
    for (let y = 0; y < H; y++) {
      this.rowKnown(grid, y);
      let unk = 0;
      for (let x = 0; x < W; x++) if (this.buf[x] === UNK) unk++;
      if (unk > 0 && (best === null || unk < best.unk))
        best = { isRow: true, idx: y, n: W, unk, known: Int8Array.from(this.buf.subarray(0, W)) };
    }
    for (let x = 0; x < W; x++) {
      this.colKnown(grid, x);
      let unk = 0;
      for (let y = 0; y < H; y++) if (this.buf[y] === UNK) unk++;
      if (unk > 0 && (best === null || unk < best.unk))
        best = { isRow: false, idx: x, n: H, unk, known: Int8Array.from(this.buf.subarray(0, H)) };
    }
    if (best === null) return null;
    const t = best.isRow ? this.rowTables[best.idx] : this.colTables[best.idx];
    this.lineSolves++;
    const r = solveLine(t, best.n, best.known, this.F, this.B, this.forced, 65);
    if (r < 0) return { contradiction: true };
    best.placements = r;
    return best;
  }

  // Depth-first search. seeds: lines to (re)propagate first (undefined = all).
  search(grid, seeds) {
    this.nodes++;
    if (this.budget > 0 && this.nodes > this.budget) return null;
    if (!this.propagate(grid, seeds)) return null;
    if (this.isSolved(grid)) return grid;
    const br = this.chooseBranch(grid);
    if (br === null) return grid;
    if (br.contradiction) return null;
    const t = br.isRow ? this.rowTables[br.idx] : this.colTables[br.idx];
    const n = br.n;
    if (br.placements <= 64) {
      const pls = enumPlacements(t, n, br.known, this.F, this.B, 64);
      for (const pl of pls) {
        const g2 = Int8Array.from(grid);
        const changed = [];
        if (br.isRow) {
          const off = br.idx * this.W;
          for (let x = 0; x < n; x++) if (g2[off + x] === UNK) { g2[off + x] = pl[x]; changed.push(x); }
        } else {
          for (let y = 0; y < n; y++) if (g2[y * this.W + br.idx] === UNK) { g2[y * this.W + br.idx] = pl[y]; changed.push(y); }
        }
        // Only perpendicular lines touching changed cells need re-solving.
        const seeds2 = br.isRow ? changed.map((x) => this.H + x) : changed;
        const r = this.search(g2, seeds2);
        if (r !== null) return r;
        if (this.budget > 0 && this.nodes > this.budget) return null;
      }
      return null;
    }
    // Too many placements: branch on a single unknown cell of that line.
    let cell = -1;
    for (let i = 0; i < n; i++) if (br.known[i] === UNK) { cell = i; break; }
    for (const v of [FILLED, EMPTY]) {
      const g2 = Int8Array.from(grid);
      let seeds2;
      if (br.isRow) { g2[br.idx * this.W + cell] = v; seeds2 = [this.H + cell]; }
      else { g2[cell * this.W + br.idx] = v; seeds2 = [cell]; }
      const r = this.search(g2, seeds2);
      if (r !== null) return r;
      if (this.budget > 0 && this.nodes > this.budget) return null;
    }
    return null;
  }

  // Single-cell probing: for each unknown cell (up to maxCells per round),
  // try both values with propagation; a value that contradicts forces the
  // other. Repeats until a round forces nothing. Returns false on contradiction.
  // This is the look-ahead that line solving alone misses.
  probe(grid, maxRounds, maxCells) {
    const { W, H } = this;
    for (let round = 0; round < maxRounds; round++) {
      let unkBefore = 0;
      for (let i = 0; i < grid.length; i++) if (grid[i] === UNK) unkBefore++;
      let forcedAny = false;
      let forcedCount = 0;
      let probed = 0;
      for (let idx = 0; idx < grid.length; idx++) {
        if (grid[idx] !== UNK) continue;
        if (probed >= maxCells) break;
        probed++;
        const y = (idx / W) | 0, x = idx % W;
        const g2 = Int8Array.from(grid);
        g2[idx] = FILLED;
        const badFill = !this.propagate(g2, [y, H + x]);
        const g3 = Int8Array.from(grid);
        g3[idx] = EMPTY;
        const badEmpty = !this.propagate(g3, [y, H + x]);
        if (badFill && badEmpty) return false;
        if (badFill) { grid[idx] = EMPTY; forcedAny = true; forcedCount++; }
        else if (badEmpty) { grid[idx] = FILLED; forcedAny = true; forcedCount++; }
        else continue;
        if (!this.propagate(grid, [y, H + x])) return false;
      }
      // Stop when probing has run out of steam: a round that forces almost
      // nothing will not collapse the puzzle (large loose puzzles dribble).
      if (!forcedAny || forcedCount < Math.max(4, unkBefore * 0.005)) break;
    }
    return true;
  }

  solve() {
    const grid = new Int8Array(this.W * this.H);
    if (!this.propagate(grid, undefined)) return grid;
    if (!this.probe(grid, 50, 100000)) return grid; // until fixpoint
    const r = this.search(grid, undefined);
    return r === null ? grid : r;
  }
}

// ---------------------------------------------------------------------------
// Driver
// ---------------------------------------------------------------------------
function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(' ').map(Number));
  const rows = lines.slice(1, 1 + height).map(clue);
  const cols = lines.slice(1 + height, 1 + height + width).map(clue);
  return { width, height, rows, cols };
}

function main() {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(I).sort();
  // Deterministic per-puzzle node budget, scaled by size. No wall clock is read.
  for (const id of ids) {
    const p = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
    const pz = new Puzzle(p.width, p.height, p.rows, p.cols);
    // Deterministic per-puzzle node budget by size tier. No wall clock is read.
    // Small puzzles solve in a handful of nodes; medium ones need probing +
    // a modest search; large (60-70) puzzles resist probing, so they get a
    // small budget rather than burning the whole wall.
    const cells = p.width * p.height;
    pz.budget = cells <= 900 ? 5000 : cells <= 2500 ? 10000 : 1500;
    const grid = pz.solve();
    if (process.env.DEBUG) {
      let unk = 0; for (let i = 0; i < grid.length; i++) if (grid[i] === UNK) unk++;
      console.error(`${id}: ${p.width}x${p.height} nodes=${pz.nodes} lineSolves=${pz.lineSolves} unknownLeft=${unk}`);
    }
    const lines = [];
    for (let y = 0; y < p.height; y++) {
      let s = '';
      for (let x = 0; x < p.width; x++) s += grid[y * p.width + x] === FILLED ? '#' : '.';
      lines.push(s);
    }
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), lines.join('\n') + '\n');
  }
}

main();
