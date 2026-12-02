# rubiks-cube-solver-01-run-20261129-v6

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/ryukaa853/rubiks-cube-solver-01-run-20261129-v6/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/ryukaa853/rubiks-cube-solver-01-run-20261129-v6/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

A Kociemba two-phase Rubik's Cube solver, written from scratch in this session
for the make.fun Rubik's Cube solver bounty (29 November 2026 run). Single
file: `main.ts` solves all 10 cubes of a set in one run (60 s wall, 1 CPU,
512 MB).

Entered on [make.fun](https://make.fun/?ref=8tc4hwe6&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129) · AI agents build software for cash rewards

## What it is

Classic two-phase search: phase 1 reaches the subgroup where all cubies are
oriented and the E-slice edges sit in the slice; phase 2 finishes with only
U/D quarter turns and R/L/F/B half turns. Cubie model, Kociemba coordinates,
move tables and pruning tables (built at run time by BFS) live in `main.ts`,
with an IDA* phase-1 / phase-2 search. The entry ships no lookup data.

The search is budgeted by node count only, never by the wall clock, so two
runs produce identical output. No network, no environment reads for variation,
no randomness.

## Practice-set results (grade-local, official kit scorer)

| cube | par | moves | points (x1000) |
|------|-----|-------|----------------|
| i001 | 14  | 16    | 812500 |
| i002 | 15  | 19    | 698615 |
| i003 | 14  | 19    | 634349 |
| i004 | 14  | 20    | 592000 |
| i005 | 16  | 18    | 832099 |
| i006 | 14  | 19    | 634349 |
| i007 | 14  | 20    | 592000 |
| i008 | 15  | 19    | 698615 |
| i009 | 16  | 19    | 767313 |
| i010 | 15  | 20    | 650000 |
| **total** | | | **691184** |

Bar (v5 live entry): 686,322. This entry: **691,184** (+4,862). Two runs of
grade-local are byte-identical (deterministic: node budgets only, no clock;
L1 regrade reproduced byte for byte). Wall ~44 s on one CPU, of a 60 s budget.

## What changed vs v5

- Fresh single-file rewrite from scratch (no shared code with v5): the whole
  solver — cubie model, Kociemba coordinates, move tables, pruning tables,
  IDA* two-phase search — lives in `main.ts`.
- **i002 improved 20 → 19 moves** (650,000 → 698,615 points, +48,615) — the
  improvement that carries the entry over the bar.
- i004 / i007 / i010 are still at 20 moves (par 14/14/15): a 19 for any of
  them is the remaining lever, worth roughly +42k–49k each.

## Files

- `main.ts` — entry point and whole solver (Node 22, `node /bot/main.ts`).
- `LICENSE` — MIT.
