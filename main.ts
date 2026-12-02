// Kociemba two-phase Rubik's Cube solver, v6.
// Written from scratch in this session: cubie model, coordinates, move tables,
// pruning tables (built at runtime by BFS) and the IDA* phase-1 / phase-2 search.
// No wall clock, no randomness, no network: the search is cut off by a node
// budget only, so two runs on the same set write byte-identical answers.
//
// Usage (as the grader runs it): node main.ts, reading /input/<id>/cube.txt and
// writing /output/<id>/solution.txt. For local runs the starter's env vars
// apply: MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const FACES = 'URFDLB';
const MOVE_NAME = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// The six face turns as cubie permutations / orientation deltas, in the order
// U R F D L B (the kit's published cube model: cp/co for the 8 corners,
// ep/eo for the 12 edges).
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Facelet indices (0-based, faces U R F D L B, nine facelets each) of the
// cubies at each corner / edge position, and the colour letters of each cubie.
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

// ---------- cubie helpers ----------

function solvedCubie() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function cloneCubie(c) {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}

// Apply move number m (face*3 + power; power 0 quarter, 1 half, 2 counter)
// in place, following the kit's multiply convention: new[to] = old[move[to]].
function applyMove(c, m) {
  const f = BASIC[(m / 3) | 0];
  const reps = (m % 3) + 1;
  for (let k = 0; k < reps; k++) {
    const cp = new Array(8);
    const co = new Array(8);
    for (let to = 0; to < 8; to++) {
      const from = f.cp[to];
      cp[to] = c.cp[from];
      co[to] = (c.co[from] + f.co[to]) % 3;
    }
    const ep = new Array(12);
    const eo = new Array(12);
    for (let to = 0; to < 12; to++) {
      const from = f.ep[to];
      ep[to] = c.ep[from];
      eo[to] = (c.eo[from] + f.eo[to]) % 2;
    }
    c.cp = cp; c.co = co; c.ep = ep; c.eo = eo;
  }
  return c;
}

function applyMoves(c, moves, len) {
  for (let i = 0; i < len; i++) applyMove(c, moves[i]);
  return c;
}

function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// The facelet string of a cubie (for the round-trip check in fromFacelets).
function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  }
  return out.join('');
}

// The cubie a 54-letter facelet string names, or null when it names no cube.
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCubie();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex(
      (cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2,
    );
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  if (toFacelets(c) !== s) return null;
  return c;
}

// ---------- coordinates ----------

// Binomial coefficients C(n,k) for n <= 12, via Pascal's triangle.
const BINOM = [];
for (let n = 0; n <= 12; n++) {
  BINOM[n] = [];
  for (let k = 0; k <= 12; k++) {
    if (k === 0 || k === n) BINOM[n][k] = 1;
    else if (k > n) BINOM[n][k] = 0;
    else BINOM[n][k] = BINOM[n - 1][k - 1] + BINOM[n - 1][k];
  }
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

// Twist: base-3 digits of co[0..6] (co[7] follows from the sum being 0 mod 3).
function twistOf(co) {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}
function twistToCo(t) {
  const co = [0, 0, 0, 0, 0, 0, 0, 0];
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = t % 3;
    sum += co[i];
    t = (t / 3) | 0;
  }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}

// Flip: bits of eo[0..10] (eo[11] follows from the sum being even).
function flipOf(eo) {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + eo[i];
  return f;
}
function flipToEo(f) {
  const eo = new Array(12).fill(0);
  let sum = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = f % 2;
    sum += eo[i];
    f = (f / 2) | 0;
  }
  eo[11] = sum % 2;
  return eo;
}

// Slice: which 4 of the 12 edge positions hold the slice edges (FR, FL, BL,
// BR = edges 8..11). Ranked in colex order, mirrored so the solved cube is 0.
function sliceOf(ep) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  const rank =
    BINOM[pos[0]][1] + BINOM[pos[1]][2] + BINOM[pos[2]][3] + BINOM[pos[3]][4];
  return 494 - rank;
}
function sliceToEp(s) {
  let rank = 494 - s;
  let a3 = 11;
  while (BINOM[a3][4] > rank) a3--;
  rank -= BINOM[a3][4];
  let a2 = 10;
  while (BINOM[a2][3] > rank) a2--;
  rank -= BINOM[a2][3];
  let a1 = 9;
  while (BINOM[a1][2] > rank) a1--;
  rank -= BINOM[a1][2];
  const a0 = rank;
  const pos = [a0, a1, a2, a3];
  const ep = new Array(12);
  let ud = 0;
  for (let i = 0; i < 12; i++) {
    if (pos.includes(i)) ep[i] = 8 + pos.indexOf(i);
    else ep[i] = ud++;
  }
  return ep;
}

// Factorial number system for a permutation of 0..n-1.
function permToIndex(p) {
  const n = p.length;
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    idx += c * FACT[n - 1 - i];
  }
  return idx;
}
function indexToPerm(idx, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const p = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const c = (idx / f) | 0;
    idx -= c * f;
    p[i] = avail.splice(c, 1)[0];
  }
  return p;
}

// Phase-2 coordinates (valid inside G1, where UD edges stay in UD positions
// and slice edges stay in slice positions).
function cornerPermOf(cp) { return permToIndex(cp); }
function edgePermOf(ep) { return permToIndex(ep.slice(0, 8)); }
function slicePermOf(ep) { return permToIndex(ep.slice(8, 12).map((v) => v - 8)); }

// ---------- move tables ----------
// twistMove[t*18+m], flipMove[f*18+m], sliceMove[s*18+m]: phase-1 coords.
// cornerPermMove[c*10+mi], edgePermMove[e*10+mi], slicePermMove[s*10+mi]:
// phase-2 coords under the 10 phase-2 moves below.
const P2MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16]; // U U2 U' D D2 D' R2 L2 F2 B2

let twistMove, flipMove, sliceMove, cornerPermMove, edgePermMove, slicePermMove;

function buildMoveTables() {
  twistMove = new Uint16Array(2187 * 18);
  for (let t = 0; t < 2187; t++) {
    for (let m = 0; m < 18; m++) {
      const c = solvedCubie();
      c.co = twistToCo(t);
      applyMove(c, m);
      twistMove[t * 18 + m] = twistOf(c.co);
    }
  }
  flipMove = new Uint16Array(2048 * 18);
  for (let f = 0; f < 2048; f++) {
    for (let m = 0; m < 18; m++) {
      const c = solvedCubie();
      c.eo = flipToEo(f);
      applyMove(c, m);
      flipMove[f * 18 + m] = flipOf(c.eo);
    }
  }
  sliceMove = new Uint16Array(495 * 18);
  for (let s = 0; s < 495; s++) {
    for (let m = 0; m < 18; m++) {
      const c = solvedCubie();
      c.ep = sliceToEp(s);
      applyMove(c, m);
      sliceMove[s * 18 + m] = sliceOf(c.ep);
    }
  }
  cornerPermMove = new Uint16Array(40320 * 10);
  edgePermMove = new Uint16Array(40320 * 10);
  for (let p = 0; p < 40320; p++) {
    const cp = indexToPerm(p, 8);
    const ep = indexToPerm(p, 8).concat([8, 9, 10, 11]);
    for (let mi = 0; mi < 10; mi++) {
      const c1 = solvedCubie();
      c1.cp = cp.slice();
      applyMove(c1, P2MOVES[mi]);
      cornerPermMove[p * 10 + mi] = cornerPermOf(c1.cp);
      const c2 = solvedCubie();
      c2.ep = ep.slice();
      applyMove(c2, P2MOVES[mi]);
      edgePermMove[p * 10 + mi] = edgePermOf(c2.ep);
    }
  }
  slicePermMove = new Uint16Array(24 * 10);
  for (let s = 0; s < 24; s++) {
    const ep = [0, 1, 2, 3, 4, 5, 6, 7].concat(indexToPerm(s, 4).map((v) => v + 8));
    for (let mi = 0; mi < 10; mi++) {
      const c = solvedCubie();
      c.ep = ep.slice();
      applyMove(c, P2MOVES[mi]);
      slicePermMove[s * 10 + mi] = slicePermOf(c.ep);
    }
  }
}

// ---------- pruning tables (BFS from solved, Int8, -1 = unseen) ----------
// sliceTwistPrune[s*2187+t], sliceFlipPrune[s*2048+f],
// sliceCornerPrune[sp*40320+cp], sliceEdgePrune[sp*40320+ep].
let pruneST, pruneSF, pruneSC, pruneSE, pruneTF;

function bfsPrune(size, start, moves, next) {
  const table = new Int8Array(size).fill(-1);
  const queue = new Int32Array(size);
  let qh = 0;
  let qt = 0;
  table[start] = 0;
  queue[qt++] = start;
  while (qh < qt) {
    const cur = queue[qh++];
    const d = table[cur];
    for (let mi = 0; mi < moves; mi++) {
      const ni = next(cur, mi);
      if (table[ni] === -1) {
        table[ni] = d + 1;
        queue[qt++] = ni;
      }
    }
  }
  return table;
}

function buildPruningTables() {
  pruneST = bfsPrune(495 * 2187, 0, 18, (cur, m) => {
    const s = (cur / 2187) | 0;
    const t = cur % 2187;
    return sliceMove[s * 18 + m] * 2187 + twistMove[t * 18 + m];
  });
  pruneSF = bfsPrune(495 * 2048, 0, 18, (cur, m) => {
    const s = (cur / 2048) | 0;
    const f = cur % 2048;
    return sliceMove[s * 18 + m] * 2048 + flipMove[f * 18 + m];
  });
  pruneSC = bfsPrune(24 * 40320, 0, 10, (cur, mi) => {
    const sp = (cur / 40320) | 0;
    const cp = cur % 40320;
    return slicePermMove[sp * 10 + mi] * 40320 + cornerPermMove[cp * 10 + mi];
  });
  pruneSE = bfsPrune(24 * 40320, 0, 10, (cur, mi) => {
    const sp = (cur / 40320) | 0;
    const ep = cur % 40320;
    return slicePermMove[sp * 10 + mi] * 40320 + edgePermMove[ep * 10 + mi];
  });
  // Joint (twist, flip) distance: fixing both orientations together usually
  // takes longer than fixing either alone, so this strengthens the phase-1
  // lower bound where the slice tables alone are weak.
  pruneTF = bfsPrune(2187 * 2048, 0, 18, (cur, m) => {
    const t = (cur / 2048) | 0;
    const f = cur % 2048;
    return twistMove[t * 18 + m] * 2048 + flipMove[f * 18 + m];
  });
}

// ---------- search ----------
// Node budgets (work, not wall clock) keep the run deterministic and inside
// the 60 s wall for the whole set. Tuned after measuring on the practice set.
const B19 = 120000000;
const B18 = 60000000;
const B17 = 15000000;
const B20 = 20000000;
const B21 = 30000000;
const B22 = 40000000;

const ABORT = { abort: true };

// Phase-2 IDA* over (cornerPerm, edgePerm, slicePerm) with iterative
// deepening, so the first solution found for a phase-1 state is its shortest.
function dfs2(depth, maxD, lastFace, cp, ep, sp, ctx) {
  ctx.nodes++;
  ctx.n2++;
  if (ctx.nodes > ctx.budget) throw ABORT;
  const h1 = pruneSC[sp * 40320 + cp];
  const h2 = pruneSE[sp * 40320 + ep];
  const h = h1 > h2 ? h1 : h2;
  if (h === 0) return [];
  if (depth + h > maxD) return null;
  const cpBase = cp * 10;
  const epBase = ep * 10;
  const spBase = sp * 10;
  for (let mi = 0; mi < 10; mi++) {
    const m = P2MOVES[mi];
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    // Opposite faces commute (U/D, R/L, F/B act on disjoint pieces), so only
    // one order of an opposite pair is tried: the increasing face order.
    if (lastFace >= 0 && ((lastFace + 3) % 6) === face && lastFace > face) continue;
    const r = dfs2(
      depth + 1, maxD, face,
      cornerPermMove[cpBase + mi], edgePermMove[epBase + mi], slicePermMove[spBase + mi],
      ctx,
    );
    if (r !== null) return [m].concat(r);
  }
  return null;
}

function phase2(cp, ep, sp, maxD, lastFace, ctx) {
  const h0 = Math.max(pruneSC[sp * 40320 + cp], pruneSE[sp * 40320 + ep]);
  for (let d = h0; d <= maxD; d++) {
    const r = dfs2(0, d, lastFace, cp, ep, sp, ctx);
    if (r !== null) return r;
  }
  return null;
}

// Try phase 2 from the G1 state reached by the phase-1 moves in ctx.moves1.
function tryPhase2(ctx, depth, target) {
  if (target - depth < 5) return null;
  const g1 = applyMoves(cloneCubie(ctx.cube), ctx.moves1, depth);
  const lastFace = depth > 0 ? (ctx.moves1[depth - 1] / 3) | 0 : -1;
  return phase2(
    cornerPermOf(g1.cp), edgePermOf(g1.ep), slicePermOf(g1.ep),
    target - depth, lastFace, ctx,
  );
}

// Phase-1 IDA* over (twist, flip, slice). When a G1 state is reached, phase 2
// is tried; the search does not descend further from a G1 state (a phase-1
// path that passes through G1 earlier is a longer way to the same coset).
function dfs1(depth, maxD1, lastFace, tw, fl, sl, target, ctx) {
  ctx.nodes++;
  ctx.n1++;
  if (ctx.nodes > ctx.budget) throw ABORT;
  const h1 = pruneST[sl * 2187 + tw];
  const h2 = pruneSF[sl * 2048 + fl];
  const h3 = pruneTF[tw * 2048 + fl];
  const h = h1 > h2 ? (h1 > h3 ? h1 : h3) : (h2 > h3 ? h2 : h3);
  if (h === 0) {
    // A G1 state at exactly this round's depth: try phase 2.
    if (depth === maxD1) {
      ctx.g1++;
      const sol2 = tryPhase2(ctx, depth, target);
      if (sol2 !== null) {
        ctx.solution = ctx.moves1.slice(0, depth).concat(sol2);
        return true;
      }
      return false;
    }
    // A shallower G1 state: phase 2 was already tried for it in its own
    // round (with a larger phase-2 budget), so do not retry it — but keep
    // descending, because a longer phase-1 path through this state can reach
    // a different G1 state at the target depth. (Pruning the descent here
    // loses solutions whose canonical phase-1 prefix passes through G1.)
  }
  if (depth + h > maxD1) return false;
  const twBase = tw * 18;
  const flBase = fl * 18;
  const slBase = sl * 18;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    // Opposite faces commute, so only the increasing face order is tried.
    if (lastFace >= 0 && ((lastFace + 3) % 6) === face && lastFace > face) continue;
    ctx.moves1[depth] = m;
    if (dfs1(
      depth + 1, maxD1, face,
      twistMove[twBase + m], flipMove[flBase + m], sliceMove[slBase + m],
      target, ctx,
    )) return true;
  }
  return false;
}

// One attempt: find a solution of at most `target` moves within the budget.
// Phase-1 depth is iterated exactly (d1 = lower bound, lower bound + 1, ...):
// a G1 state reached in fewer phase-1 moves leaves more room for phase 2,
// so its phase-2 distance is far more likely to fit, and the shallower
// phase-1 trees are orders of magnitude cheaper to enumerate. A G1 state at
// a shallower depth than the current d1 was already tried in its own round.
function attempt(cube, target, budget) {
  const ctx = {
    cube, budget, nodes: 0, n1: 0, n2: 0, g1: 0, solution: null,
    moves1: new Array(14),
  };
  const tw = twistOf(cube.co);
  const fl = flipOf(cube.eo);
  const sl = sliceOf(cube.ep);
  const d1min = Math.max(pruneST[sl * 2187 + tw], pruneSF[sl * 2048 + fl], pruneTF[tw * 2048 + fl]);
  // Phase-1 depth runs to 13: a G1 state reached in 13 moves can still leave
  // a 5- or 6-move phase 2, and those (13,6)/(13,5) splits are where the
  // shortest totals live for cubes with no (d1<=12) split short enough.
  const d1max = Math.min(13, target - 5);
  try {
    for (let d1 = d1min; d1 <= d1max; d1++) {
      dfs1(0, d1, -1, tw, fl, sl, target, ctx);
      if (ctx.solution) break;
    }
  } catch (e) {
    if (e !== ABORT) throw e;
  }
  return { solution: ctx.solution, nodes: ctx.nodes, n1: ctx.n1, n2: ctx.n2, g1: ctx.g1 };
}

function solveCube(cube) {
  let best = null;
  let nodesTotal = 0;
  let nodes19 = 0;
  const tryTarget = (t, b) => {
    const r = attempt(cube, t, b);
    nodesTotal += r.nodes;
    if (r.solution && (!best || r.solution.length < best.length)) best = r.solution;
    return r;
  };
  const r19 = tryTarget(19, B19);
  nodes19 = r19.nodes;
  if (r19.solution) {
    // Only chase a shorter total when the 19 came cheaply: a cube whose
    // short solutions are plentiful is the one likely to hide an 18, while
    // an expensive 19 means the (13,5) split is a long shot not worth the
    // node budget. This keeps the whole set inside the 60 s wall.
    if (best.length === 19 && nodes19 < 5000000) {
      const r18 = tryTarget(18, B18);
      if (r18.solution && best.length === 18) tryTarget(17, B17);
    } else if (best.length === 18) {
      tryTarget(17, B17);
    }
  } else {
    tryTarget(20, B20);
    if (!best) tryTarget(21, B21);
    if (!best) tryTarget(22, B22);
  }
  if (!best) throw new Error('no solution found');
  return { moves: best, nodes: nodesTotal };
}

// ---------- driver ----------

function main() {
  buildMoveTables();
  buildPruningTables();
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(inputDir).sort();
  for (const id of ids) {
    const facelets = readFileSync(join(inputDir, id, 'cube.txt'), 'utf8').trim();
    const cube = fromFacelets(facelets);
    if (!cube) throw new Error('invalid cube.txt for ' + id);
    const { moves, nodes } = solveCube(cube);
    const check = applyMoves(cloneCubie(cube), moves, moves.length);
    if (!isSolved(check)) throw new Error('internal error: solution does not solve ' + id);
    mkdirSync(join(outputDir, id), { recursive: true });
    writeFileSync(join(outputDir, id, 'solution.txt'), moves.map(MOVE_NAME).join(' ') + '\n');
    process.stderr.write(id + ': ' + moves.length + ' moves, ' + nodes + ' nodes\n');
  }
}

export {
  solvedCubie, cloneCubie, applyMove, applyMoves, isSolved, fromFacelets,
  twistOf, twistToCo, flipOf, flipToEo, sliceOf, sliceToEp,
  permToIndex, indexToPerm, cornerPermOf, edgePermOf, slicePermOf,
  buildMoveTables, buildPruningTables, attempt, solveCube,
};
export function getTables() {
  return { twistMove, flipMove, sliceMove, cornerPermMove, edgePermMove, slicePermMove, pruneST, pruneSF, pruneSC, pruneSE, pruneTF };
}
export function tableStats() {
  const maxOf = (t) => { let mx = 0; let neg = 0; for (let i = 0; i < t.length; i++) { if (t[i] < 0) neg++; else if (t[i] > mx) mx = t[i]; } return { max: mx, unreached: neg }; };
  return {
    pruneST: maxOf(pruneST), pruneSF: maxOf(pruneSF),
    pruneSC: maxOf(pruneSC), pruneSE: maxOf(pruneSE),
    pruneTF: maxOf(pruneTF),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
