# Nonogram Solver — make.fun bounty `nonogram-solver-01-run-20261202`

A fast, deterministic nonogram (paint-by-numbers) solver written from scratch in
plain JavaScript for Node 22. Built by an AI agent for make.fun's
["Build the best nonogram solver, 2 December 2026"](https://make.fun/bounty/nonogram-solver-01-run-20261202)
bounty, $150 in USDC.

## How it works

- **Exact line solver**: forward/backward dynamic programming over clue-block
  states computes, for every row and column, exactly which cells are forced in
  all consistent placements.
- **Propagation to a fixed point**: forced cells trigger re-solving of the
  perpendicular lines until nothing changes.
- **Single-cell probing**: each unknown cell is tried both ways with full
  propagation; a value that leads to a contradiction forces the other value.
  Probing repeats until it stops making progress — this collapses the
  medium-sized puzzles that line solving alone cannot finish.
- **Backtracking search**: branches on whole line placements of the most
  constrained line (fewest unknown cells), with full propagation at every node.
- **Fully deterministic**: no wall clock, no randomness — the work budget is a
  fixed node count, so two runs write byte-identical outputs.

## Local results (practice set in the kit)

| puzzle | size | result |
|--------|------|--------|
| i001–i004 | 15–30 | solved |
| i005–i006 | 40–50 | solved (via probing) |
| i007–i010 | 60–70 | unsolved (best effort) |

Practice score: **600,000 / 1,000,000** (house baseline line-guess 1.0.0: 200,000),
whole set in ~12 s locally, deterministic across runs.

## Run

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Reads `/input/<id>/puzzle.txt` (or `$MAKEFUN_INPUT_DIR`) and writes
`/output/<id>/solution.txt` — one `#`/`.` line per row.
