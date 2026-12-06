// Rubik's Cube solver — Kociemba two-phase, written from scratch for
// rubiks-cube-solver-01-run-20261206 (make.fun, @rohman1).
// Cubie model + 18 half-turn-metric moves; all pruning tables are computed
// at runtime by BFS; IDA* search in two phases, budgeted by node count
// (never by wall clock, so two runs are byte-identical).
// Node 22: `node /bot/main.ts`. Reads /input/<id>/cube.txt (or
// MAKEFUN_INPUT_DIR), writes /output/<id>/solution.txt.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- moves
// Six clockwise quarter turns (U R F D L B), cubie permutations and
// orientation deltas. Corners URF UFL ULB UBR DFR DLF DBL DRB;
// edges UR UF UL UB DR DF DL DB FR FL BL BR.
const CP6 = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const CO6 = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const EP6 = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const EO6 = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

// The 18 moves: index = face*3 + power (0 quarter, 1 half, 2 counter).
// moveCp[m][i] = old position of the cubie now at position i.
const MCP = [], MCO = [], MEP = [], MEO = [];
for (let f = 0; f < 6; f++) {
  for (let p = 0; p < 3; p++) {
    let cp = [0, 1, 2, 3, 4, 5, 6, 7], co = [0, 0, 0, 0, 0, 0, 0, 0];
    let ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let k = 0; k <= p; k++) {
      const ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
      for (let i = 0; i < 8; i++) { ncp[i] = cp[CP6[f][i]]; nco[i] = (co[CP6[f][i]] + CO6[f][i]) % 3; }
      for (let i = 0; i < 12; i++) { nep[i] = ep[EP6[f][i]]; neo[i] = (eo[EP6[f][i]] + EO6[f][i]) % 2; }
      cp = ncp; co = nco; ep = nep; eo = neo;
    }
    MCP.push(cp); MCO.push(co); MEP.push(ep); MEO.push(eo);
  }
}
const FACE_LETTER = 'URFDLB';
const POWER_SUFFIX = ['', '2', "'"];
function moveName(m) { return FACE_LETTER[(m / 3) | 0] + POWER_SUFFIX[m % 3]; }

// Apply a move list to a cubie state, returning a fresh state.
function applyMoves(cp, co, ep, eo, moves) {
  cp = cp.slice(); co = co.slice(); ep = ep.slice(); eo = eo.slice();
  for (const m of moves) {
    const ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
    for (let i = 0; i < 8; i++) { ncp[i] = cp[MCP[m][i]]; nco[i] = (co[MCP[m][i]] + MCO[m][i]) % 3; }
    for (let i = 0; i < 12; i++) { nep[i] = ep[MEP[m][i]]; neo[i] = (eo[MEP[m][i]] + MEO[m][i]) % 2; }
    cp = ncp; co = nco; ep = nep; eo = neo;
  }
  return { cp, co, ep, eo };
}

// ------------------------------------------------------- facelet -> cubie
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function faceletsToCubie(s) {
  const f = s.trim().split('');
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    // Corner orientation is the index of the facelet holding the U/D
    // colour (the kit's fromFacelets convention): the cubie is then the
    // one whose colours read (U/D, next, next) from that facelet on.
    const cols = [f[CORNER_FACELET[i][0]], f[CORNER_FACELET[i][1]], f[CORNER_FACELET[i][2]]];
    let ori = 0;
    while (ori < 3 && cols[ori] !== 'U' && cols[ori] !== 'D') ori++;
    const c0 = cols[ori], c1 = cols[(ori + 1) % 3], c2 = cols[(ori + 2) % 3];
    for (let j = 0; j < 8; j++) {
      const cc = CORNER_COLOR[j];
      if (c0 === cc[0] && c1 === cc[1] && c2 === cc[2]) { cp[i] = j; co[i] = ori; break; }
    }
  }
  for (let i = 0; i < 12; i++) {
    const a = f[EDGE_FACELET[i][0]], b = f[EDGE_FACELET[i][1]];
    for (let j = 0; j < 12; j++) {
      const ec = EDGE_COLOR[j];
      if (a === ec[0] && b === ec[1]) { ep[i] = j; eo[i] = 0; break; }
      if (a === ec[1] && b === ec[0]) { ep[i] = j; eo[i] = 1; break; }
    }
  }
  return { cp, co, ep, eo };
}

// ------------------------------------------------------------ coordinates
// twist: corner orientation, 0..2186 (co[0..6] base 3). flip: edge
// orientation, 0..2047 (eo[0..10] base 2). slice: colex rank of the 4
// positions holding slice edges (FR FL BL BR = edges 8..11), 0..494.
// cornerPerm: Lehmer code of cp, 0..40319. edgePerm: Lehmer code of the 8
// UD edges in positions 0..7, 0..40319. slicePerm: Lehmer code of the 4
// slice edges in positions 8..11, 0..23.
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const BINOM = [];
for (let n = 0; n <= 12; n++) {
  BINOM.push([1]);
  for (let k = 1; k <= 5; k++) BINOM[n][k] = (k > n) ? 0 : BINOM[n - 1][k - 1] + (BINOM[n - 1][k] || 0);
}
function binom(n, k) { if (k < 0 || k > n || n < 0) return 0; return BINOM[n][k]; }

function twistCoord(co) { let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + co[i]; return t; }
function flipCoord(eo) { let x = 0; for (let i = 0; i < 11; i++) x = x * 2 + eo[i]; return x; }
function sliceCoord(ep) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  return binom(pos[0], 1) + binom(pos[1], 2) + binom(pos[2], 3) + binom(pos[3], 4);
}
function permCoord(p, n) {
  let c = 0;
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) s++;
    c = c * (n - i) + s;
  }
  return c;
}
function twistDecode(t) {
  const co = new Array(8);
  let sum = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; sum += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
function flipDecode(x) {
  const eo = new Array(12);
  let sum = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = x & 1; sum += eo[i]; x >>= 1; }
  eo[11] = sum % 2;
  return eo;
}
function sliceDecode(r) {
  const pos = new Array(4);
  for (let k = 4; k >= 1; k--) {
    let n = k - 1;
    while (binom(n + 1, k) <= r) n++;
    pos[k - 1] = n;
    r -= binom(n, k);
  }
  return pos;
}
function permDecode(coord, n) {
  const rest = [];
  for (let i = 0; i < n; i++) rest.push(i);
  const p = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = (coord / f) | 0;
    coord %= f;
    p[i] = rest.splice(idx, 1)[0];
  }
  return p;
}

// ----------------------------------------------------------- move tables
// Phase-2 moves: U U2 U' D D2 D' R2 F2 L2 B2 (quarter turns of R/L/F/B
// would break orientation, so phase 2 only uses their halves).
const P2MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];

const TW = new Uint16Array(2187 * 18); // twist move table
const FL = new Uint16Array(2048 * 18); // flip move table
const SL = new Uint16Array(495 * 18);  // slice move table
const CM = new Uint16Array(40320 * 10); // corner-perm move table (phase 2)
const EM = new Uint16Array(40320 * 10); // UD-edge-perm move table (phase 2)
const SM = new Uint8Array(24 * 10);     // slice-perm move table (phase 2)

function buildMoveTables() {
  for (let t = 0; t < 2187; t++) {
    const co = twistDecode(t);
    for (let m = 0; m < 18; m++) {
      let nt = 0;
      for (let i = 0; i < 7; i++) nt = nt * 3 + ((co[MCP[m][i]] + MCO[m][i]) % 3);
      TW[t * 18 + m] = nt;
    }
  }
  for (let x = 0; x < 2048; x++) {
    const eo = flipDecode(x);
    for (let m = 0; m < 18; m++) {
      let nx = 0;
      for (let i = 0; i < 11; i++) nx = nx * 2 + ((eo[MEP[m][i]] + MEO[m][i]) % 2);
      FL[x * 18 + m] = nx;
    }
  }
  for (let s = 0; s < 495; s++) {
    const pos = sliceDecode(s);
    const inSet = new Uint8Array(12);
    for (const p of pos) inSet[p] = 1;
    for (let m = 0; m < 18; m++) {
      const npos = [];
      for (let i = 0; i < 12; i++) if (inSet[MEP[m][i]]) npos.push(i);
      SL[s * 18 + m] = binom(npos[0], 1) + binom(npos[1], 2) + binom(npos[2], 3) + binom(npos[3], 4);
    }
  }
  for (let c = 0; c < 40320; c++) {
    const cp = permDecode(c, 8);
    for (let k = 0; k < 10; k++) {
      const m = P2MOVES[k];
      const ncp = new Array(8);
      for (let i = 0; i < 8; i++) ncp[i] = cp[MCP[m][i]];
      CM[c * 10 + k] = permCoord(ncp, 8);
    }
  }
  for (let e = 0; e < 40320; e++) {
    const ep = permDecode(e, 8);
    for (let k = 0; k < 10; k++) {
      const m = P2MOVES[k];
      const nep = new Array(8);
      for (let i = 0; i < 8; i++) nep[i] = ep[MEP[m][i]];
      EM[e * 10 + k] = permCoord(nep, 8);
    }
  }
  for (let s = 0; s < 24; s++) {
    const sp = permDecode(s, 4);
    for (let k = 0; k < 10; k++) {
      const m = P2MOVES[k];
      const nsp = new Array(4);
      for (let i = 0; i < 4; i++) nsp[i] = sp[MEP[m][8 + i] - 8];
      SM[s * 10 + k] = permCoord(nsp, 4);
    }
  }
}

// ---------------------------------------------------------- pruning BFS
// PST: (slice, twist) -> phase-1 depth. PSF: (slice, flip) -> phase-1 depth.
// PCS: (cornerPerm, slicePerm) -> phase-2 depth. PES: (edgePerm, slicePerm).
let PST, PSF, PCS, PES;

function bfs2(nA, nB, sizeA, sizeB, moveA, moveB, nMoves, startIdx) {
  const dist = new Int8Array(sizeA * sizeB).fill(-1);
  const queue = new Int32Array(sizeA * sizeB);
  let qh = 0, qt = 0;
  dist[startIdx] = 0;
  queue[qt++] = startIdx;
  while (qh < qt) {
    const idx = queue[qh++];
    const a = (idx / sizeB) | 0, b = idx % sizeB;
    const d = dist[idx];
    for (let m = 0; m < nMoves; m++) {
      const nidx = moveA[a * nMoves + m] * sizeB + moveB[b * nMoves + m];
      if (dist[nidx] < 0) { dist[nidx] = d + 1; queue[qt++] = nidx; }
    }
  }
  return dist;
}

function buildPruningTables() {
  // The solved cube has slice coordinate 494 (slice edges FR FL BL BR sit
  // at positions 8..11, the colex-maximum set), so phase-1 BFS must start
  // there, not at index 0. Phase-2 coordinates are 0 when solved.
  PST = bfs2(495, 2187, 495, 2187, SL, TW, 18, 494 * 2187);
  PSF = bfs2(495, 2048, 495, 2048, SL, FL, 18, 494 * 2048);
  PCS = bfs2(40320, 24, 40320, 24, CM, SM, 10, 0);
  PES = bfs2(40320, 24, 40320, 24, EM, SM, 10, 0);
}

function h1(tw, fl, sl) {
  const a = PST[sl * 2187 + tw], b = PSF[sl * 2048 + fl];
  return a > b ? a : b;
}
function h2(cp, ep, sp) {
  const a = PCS[cp * 24 + sp], b = PES[ep * 24 + sp];
  return a > b ? a : b;
}

// ---------------------------------------------------------------- search
// Node budgets are per cube (deterministic: never the wall clock), so one
// hard cube cannot starve the rest of the set.
let nodes = 0;            // nodes visited across all cubes this run
let cubeNodes = 0;        // nodes visited for the current cube
let cubeBudget = 25000000;
let cubeAborted = false;  // current cube's budget exhausted

function dfs1(tw, fl, sl, depth, limit, lastFace, path, onSolution) {
  if (cubeAborted) return true;
  nodes++; cubeNodes++;
  if (cubeNodes > cubeBudget) { cubeAborted = true; return true; }
  const h = h1(tw, fl, sl);
  if (depth + h > limit) return false;
  if (depth === limit) { if (h === 0) return onSolution(path); return false; }
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === lastFace) continue;
    path.push(m);
    const stop = dfs1(TW[tw * 18 + m], FL[fl * 18 + m], SL[sl * 18 + m], depth + 1, limit, f, path, onSolution);
    path.pop();
    if (stop) return true;
  }
  return false;
}

function dfs2(cp, ep, sp, depth, limit, lastFace, path) {
  if (cubeAborted) return false;
  nodes++; cubeNodes++;
  if (cubeNodes > cubeBudget) { cubeAborted = true; return false; }
  const h = h2(cp, ep, sp);
  if (depth + h > limit) return false;
  if (h === 0) return true;
  if (depth === limit) return false;
  for (let k = 0; k < 10; k++) {
    const m = P2MOVES[k];
    const f = (m / 3) | 0;
    if (f === lastFace) continue;
    path.push(m);
    if (dfs2(CM[cp * 10 + k], EM[ep * 10 + k], SM[sp * 10 + k], depth + 1, limit, f, path)) return true;
    path.pop();
    if (cubeAborted) return false;
  }
  return false;
}

function solvePhase2(cp, ep, sp, maxDepth, banFace) {
  const h0 = h2(cp, ep, sp);
  if (h0 > maxDepth) return null;
  for (let lim = h0; lim <= maxDepth; lim++) {
    const path = [];
    if (dfs2(cp, ep, sp, 0, lim, banFace, path)) return path;
    if (cubeAborted) return null;
  }
  return null;
}

const MAX_SOLUTIONS_PER_DEPTH = 10000;
// Phase-1 enumeration keeps going while it can still beat the best total;
// the per-cube node budget is what bounds the work, not a depth cap
// (deeper phase-1 states can have much shorter phase 2).
const MAX_EXTRA_PHASE1_DEPTH = 12;

function solveCube(facelets) {
  cubeNodes = 0;
  cubeAborted = false;
  const { cp, co, ep, eo } = faceletsToCubie(facelets);
  const tw0 = twistCoord(co), fl0 = flipCoord(eo), sl0 = sliceCoord(ep);
  let best = null;
  let bestLen = 99;
  const h0 = h1(tw0, fl0, sl0);
  const d1Max = Math.min(h0 + MAX_EXTRA_PHASE1_DEPTH, 99);
  for (let d1 = h0; d1 <= d1Max && d1 < bestLen && !cubeAborted; d1++) {
    let tried = 0;
    const path = [];
    dfs1(tw0, fl0, sl0, 0, d1, -1, path, (p1) => {
      if (cubeAborted) return true;
      tried++;
      if (tried > MAX_SOLUTIONS_PER_DEPTH) return true;
      const maxP2 = bestLen - p1.length - 1;
      if (maxP2 < 0) return false;
      const c = applyMoves(cp, co, ep, eo, p1);
      const cp2 = permCoord(c.cp, 8);
      const ep2 = permCoord(c.ep.slice(0, 8), 8);
      const sp2 = permCoord([c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8], 4);
      const banFace = p1.length ? (p1[p1.length - 1] / 3) | 0 : -1;
      const p2 = solvePhase2(cp2, ep2, sp2, maxP2, banFace);
      if (p2 !== null) { best = p1.concat(p2); bestLen = best.length; }
      return false;
    });
  }
  return best;
}

// ------------------------------------------------------------------ main
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
// Node budget per cube (deterministic: never the clock).
cubeBudget = Number(process.env.SOLVER_NODE_BUDGET ?? 25000000);

buildMoveTables();
buildPruningTables();

for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8');
  const sol = solveCube(facelets);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (sol === null ? '' : sol.map(moveName).join(' ')) + '\n');
}
if (process.env.SOLVER_DEBUG) console.error('nodes used: ' + nodes + ' (per-cube budget ' + cubeBudget + ')');
