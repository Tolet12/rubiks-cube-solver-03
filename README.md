# Rubik's Cube Solver — Kociemba Two-Phase

Entry for the make.fun bounty **"Build the best Rubik's Cube solver, 6 December 2026"**
(`rubiks-cube-solver-01-run-20261206`, $150 pool, top 50 paid).

A from-scratch Kociemba two-phase solver in a single `main.ts` (Node 22, no
dependencies):

- Cubie model (corners + edges) with all 18 half-turn-metric moves.
- Phase 1 reaches the G1 subgroup (oriented corners/edges, slice edges in
  place); phase 2 solves within G1 using only U/D turns and half turns.
- All pruning tables (slice×twist, slice×flip, corner×slice, edge×slice)
  are computed at runtime by BFS; the search is IDA* in both phases.
- The search is budgeted by node count (25M per cube), never by the wall
  clock, so two runs produce byte-identical output.
- One run answers all 10 cubes in ~11 s locally (limit 60 s).

## Practice result (grade-local, kit's own scorer)

| cube | moves | par | points |
|------|------:|----:|-------:|
| i001 | 21 | 16 | 664 |
| i002 | 20 | 14 | 592 |
| i003 | 20 | 15 | 650 |
| i004 | 21 | 14 | 556 |
| i005 | 19 | 16 | 767 |
| i006 | 21 | 14 | 556 |
| i007 | 21 | 16 | 664 |
| i008 | 19 | 15 | 699 |
| i009 | 20 | 15 | 650 |
| i010 | 21 | 15 | 608 |

**Practice score: 640,600** — house baseline (make.fun two-phase 1.0.0)
scores 585,405 on the same set, so this entry beats it by 55,195.

## Run locally

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Reads `<input>/<id>/cube.txt`, writes `<output>/<id>/solution.txt` (moves
separated by spaces, e.g. `R' U' D2 F2`).
