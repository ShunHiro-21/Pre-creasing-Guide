// Huzita-Hattori Axioms Module
// Supporting Module Imports
import {M} from "./math.js"

// Tolerance value to compare floating point numbers. Coords in FOLD files are approximate float values.
const EPSILON = 10**-8;

// Axiom priority, easiest first.
// AX.find() tries axioms in this order and returns the first one that works.
// Reorder entries to change the priority, or remove entries to forbid an axiom entirely.
//   e.g. [1, 2, 3, 4] means Axioms 5, 6 and 7 are never used.
// Axiom 6 is last because it is the hardest fold to perform by hand.
export const AXIOM_PRIORITY = [1, 2, 3, 4, 5, 7, 6];

// Lower rank = easier axiom. Used by PRECREASE.buildCreasePattern to compare steps.
// Example: with [1, 2, 3, 4, 5, 7, 6], rank(7) = 5 and rank(6) = 6, so Axiom 7 is preferred over Axiom 6.
export const rank = (axiom) => AXIOM_PRIORITY.indexOf(axiom);

// Geometry Module

export const G = {

// Builds a line passing through points a and b
// input will be points [x,y]
line: (a,b) => {
    const direction = M.sub(a,b); // Give the direction vector pointing from b to a
    const u = M.unit(M.perp(direction)); // Rotate direction by 90 degrees so its perpendicular and scales the normal to unit length
    const d = M.dot(u,a); // Since a lies on the line, u · a must equal d.
    return G.standardise({u,d});
    // Example: a = [0, 0.5], b = [1, 0.5]
    // direction = [1, 0], perp = [0, -1], u = [0, -1], d = -0.5
    // G.standard will flip it to u = [0, 1], d = 0.5   (the line y = 0.5).
    // This is to make sure identical lines are easily identified.
},

// Takes in any line as the input. {u,d}
// Output will the line in standardised form.
// because lines have two valid way of representation:
//   {u, d} and {-u, -d} describe the same set of points,
//   because flipping the normal also flips the sign of d.
//   e.g. {u: [0, 1], d: 0.5} and {u: [0, -1], d: -0.5} are both the line y = 0.5.
//   Without standardising, G.same() would think these are different lines.

standardise: ({u,d}) => {
// If u's x component is not 0, make it +ve if it is -ve
// if u's x component is 0 [horizontal line], make u's y component +ve if it is -ve
// else flip both x and y components of u and d.

    const flip = (Math.abs(u[0]) > EPSILON) // Is x component outside of tolerance, meaning it is nonzero
        ? u[0] < 0 // Case A: if x component more than zero, flip if -ve.
        : u[1] < 0 // Case B:L x component is treated as 0. If y component is -ve flip to +ve.

    if (flip) {
        return {u: M.mul(u,-1), d: -d};
    } else {
        return {u,d};
    }
    // u = -0.6,-0.8 d = -0.5
    // condition: |-0.6| is more than EPSILON, so Case A.
    // Case A: -0.6 < 0. flip is true.
    //M.mul([-0.6, -0.8], -1) = [0.6, 0.8]
    // d:-(-0.5) = 0.5
},

// Checks whether point p lines on Line L
// Input: L = {u,d}, p = [x,y]
// Output: true if on line within tolerance EPSILON, false if otherwise
onLine: (L,p) => {
    // Since u has length 1, (u · p - d) is the distance from p to the line:
    //   if > 0 -> p is on the side u points towards
    //   if < 0 -> p is on the other side
    //   if = 0 -> p is on the line

    const distance = M.dot(L.u,p) - L.d;
    return Math.abs(distance) < EPSILON;

    // for example: L = y = 0.5 = {u: [0, 1], d: 0.5}, p = [0.3, 0.5]
    // u · p - d = (0*0.3 + 1*0.5) - 0.5 = 0. Therefore p is on the line
},

// Checks whether point p (already known to be on the segment's line) lies between a and b.
// t = 0 at a, t = 1 at b. Outside [0, 1] means p is on the line's extension, not the segment itself.
onSegment: (p, [a, b]) => {
    const ab = M.sub(b, a);
    const t = M.dot(M.sub(p, a), ab) / M.dot(ab, ab);
    return t > -EPSILON && t < 1 + EPSILON;
},

// Checks whether two lines are the same
// Input: L1 and L2, line {u,d}
// OutputL true if they are the same line within tolerance EPSILON, false if not.
// Same if u and d matches.
// Lines must go through G.standardise if not they will most likely fail this.
same: (L1,L2) => {
    const sameU = M.close(L1.u, L2.u, EPSILON);
    const sameD = Math.abs(L1.d - L2.d) < EPSILON;
    return sameU && sameD;
},

// Checks whether two lines meet at a right angle
// Input: same as the input for G.same
// Output: true if perpendicular, false if otherwise.
// Perpendicular when normals are perpendicular, which means perpendicular if dot product is 0.
perpendicular: (L1,L2) => {
    return Math.abs(M.dot(L1.u,L2.u)) < EPSILON;
},

// Input: Line = {u,d} and P = [x,y]
// Output: point [x,y] which is the mirror of P when folded across line L.
reflect: (L,p) => {
    // s =  distance of P from the line. Move point by 2s to get the mirrored point.
    const s = M.dot(L.u,p) - L.d; // distance of p from L
    return M.sub(p,M.mul(L.u, 2*s)); // move p by 2s.
},

// Return the intersection point of two lines
// Input: L1 and L2, L = {u,d}
// Output: point [x,y] if intersect, undefined if parallel lines
intersect: (L1,L2)=> {
// let each lines be a linear equation:
// L1: ax + by = d1, L1.u = [a,b]
// L2: cx + ey = d2, L2.u = [c,e]
// derive the determinant = ae - bc. If det = 0, means lines are parallel.
// else, x = (d1*e - b*d2)/det & y = (a*d2 -c*d1)/det
    const [a,b] = L1.u;
    const [c,e] = L2.u;
    const det = a*e - b*c;

    if (Math.abs(det) < EPSILON) {
        return undefined;
    } else {
        const x = (L1.d*e - b*L2.d) / det;
        const y = (a*L2.d - c* L1.d) / det;
        return [x,y];
    };
},

// Return two different points that lie on line L.
// Used by Axiom 3 to check whether folding along T maps Line L1 onto L2. Since we can't reflect an infinite line, we reflect two points and
// check whether both land on L2. If they both land on L2, we can determine that L1 maps onto L2.
// Input: L = {u,d}
// Output: [p,q] two separate points on L.
twoP: (L) => {
    const p = M.mul(L.u, L.d);
    const q = M.add(p, M.perp(L.u));
    return [p,q];
},
};

// Folding Axioms
export const AX = {
    // merge collinear edges into lines to cover multiple edges per pre-crease.
    // for now all fold types are treated the same. so doesnt matter whether its Mountain, Valley, etc. [Check with prof if this approach is okay]
    // Input: Fold -> parsed .fold
    //        vertices -> vertices from CREASER.render
    //        EA -> edge assignments
    // Output:
    //   {
    //     line:     {u, d}  -> the infinite line these edges lie on
    //     boundary: boolean -> true if these are paper edges ("B")
    //     edges:    [i, ...]-> indices of every CP edge lying on this line
    //     length:   number  -> total length of those edges
    //   }

groupLines: (fold, vertices, EA) => {
    const groups = [];

    // edges_vertices = [[v1,v2], ....], i is for indexing
    fold.edges_vertices.forEach(([a,b],i) => {
        const line = G.line(vertices[a],vertices[b]);
        const boundary = EA[i] === "B";

        // Group edges by the infinite line they lie on: one group = one pre-crease line.
        // Reuse the group for this line if one exists (same boundary type), otherwise start a new one.
        // boundary is true or false depending on whether EA[i] is B or other line types
        let g = groups.find(g => g.boundary === boundary && G.same(g.line, line));

        // None found: start a new group for this line
        if (!g) {
            g = {line, boundary, edges: [], segs: [], length: 0};
            groups.push(g);
        }

        // Add this edge to the group
        g.edges.push(i);
        g.segs.push([vertices[a],vertices[b]]);
        g.length += M.dist(vertices[a], vertices[b]);
    });

    return groups;
},

// True if point p (already on the crease's line) lies on one of its real CP segments
onCrease: (p, segs) => segs.some(s => G.onSegment(p, s)),

// The full edge-to-edge chord of line L across a rectangular paper.
// When you pre-crease by folding, the crease runs right across the paper,
// so this is the part of L that physically CAN exist on the paper.
// Input:  L   -> line {u, d}
//         box -> [[xmin, ymin], [xmax, ymax]] paper bounds
// Output: [a, b] end points of the chord on the paper edges
chord: (L, [lo, hi]) => {
    const edges = [
        {u: [1, 0], d: lo[0]}, {u: [1, 0], d: hi[0]},  // left, right
        {u: [0, 1], d: lo[1]}, {u: [0, 1], d: hi[1]},  // top, bottom
    ];
    const inBox = ([x, y]) =>
        x > lo[0] - EPSILON && x < hi[0] + EPSILON &&
        y > lo[1] - EPSILON && y < hi[1] + EPSILON;

    const pts = edges.map(e => G.intersect(L, e)).filter(p => p && inBox(p));

    // Keep the two points furthest apart (a line through a corner hits two edges at the same point)
    let best = [pts[0], pts[1] ?? pts[0]];
    let dmax = -1;
    for (const a of pts) for (const b of pts) {
        const d = M.dist(a, b);
        if (d > dmax) { dmax = d; best = [a, b]; }
    }
    return best;
},

// The part of a crease that must be extended past its CP segments to reach point p.
// Output: [a, p] from the nearest real segment end point a to p,
//         or null if p already lies on a real segment (nothing to extend)
extension: (p, crease) => {
    if (AX.onCrease(p, crease.segs)) return null;
    let a = null, dmin = Infinity;
    for (const end of crease.segs.flat()) {
        const d = M.dist(end, p);
        if (d < dmin) { dmin = d; a = end; }
    }
    return [a, p];
},

// Record a creased line and the new points it creates.
// known.box (paper bounds) must be set before the first call.
//
// Each crossing with an earlier crease is classified:
//   real -> on the actual CP segments of BOTH lines. Visible without extra creasing.
//   auxiliary  -> only on the full chords. Visible only if one or both creases are
//                 extended to the crossing (crease all the way, or pinch near the point).
//                 p.aux = true and p.ext lists the extension segments the folder needs.
//
// Output: {crease, added, upgraded} -> what changed, so precrease.js knows which
//         cached AX.find results may now be different (see AX.affects)
addLine: (known, g, inPaper) => {
    g.chord = AX.chord(g.line, known.box);
    g.pts = new Set(); // every known point on this crease, used by AX.affects
    const added = [], upgraded = [];

    for (const k of known.creases) {
        const p = G.intersect(k.line, g.line);
        if (p === undefined) continue;// parallel
        if (!inPaper(p)) continue;// off the paper

        const real = AX.onCrease(p, k.segs) && AX.onCrease(p, g.segs);
        const onChords = AX.onCrease(p, [k.chord]) && AX.onCrease(p, [g.chord]);
        if (!real && !onChords) continue;// cannot exist on the paper at all

        // Already known: upgrade to real if this crossing is a real one
        const q = AX.findPoint(known, p);
        if (q) {
            if (real && q.aux) { q.aux = false; q.ext = []; upgraded.push(q); }
            k.pts.add(q);
            g.pts.add(q);
            continue;
        }

        p.aux = !real;
        p.ext = real ? [] : [AX.extension(p, k), AX.extension(p, g)].filter(s => s);
        AX.storePoint(known, p);
        k.pts.add(p);
        g.pts.add(p);
        added.push(p);
    }

    known.creases.push(g);
    known.lines.push(g.line);
    return {crease: g, added, upgraded};
},

// ---------------------------------------------------------------------------------------------
// Point lookup by grid cell (a hash map) instead of scanning every point.
// With thousands of points, scanning the whole list for every check was the main cost.
// ---------------------------------------------------------------------------------------------

// Grid cell size for known.cells. Two points within EPSILON are always in the same or
// a neighbouring cell, so checking the 3 x 3 block of cells around a spot finds them.
CELL: 10**-7,

// One number per cell (faster to look up than text). Fine for any paper coordinate below 10^7 cells.
cellKey: (i, j) => i * 100000000 + j,

// Add a new point to known.points and to the lookup grids
storePoint: (known, p) => {
    known.cells ??= new Map();  // fine grid, for exact matches (EPSILON)
    known.coarse ??= new Map(); // coarse grid, for the looser checks in AX.affects
    p.idx = known.points.length;
    known.points.push(p);
    for (const [map, size] of [[known.cells, AX.CELL], [known.coarse, AX.COARSE]]) {
        const key = AX.cellKey(Math.round(p[0] / size), Math.round(p[1] / size));
        let list = map.get(key);
        if (!list) map.set(key, list = []);
        list.push(p);
    }
},

// Calls visit(q) for each stored point q in the cells that could hold a point within radius of spot r.
// The default radius (one cell) checks the 3 x 3 block of cells around r.
// Stops early and returns true if visit returns true.
forNear: (map, size, r, visit, radius = size) => {
    if (!map) return false;
    const i0 = Math.round((r[0] - radius) / size), i1 = Math.round((r[0] + radius) / size);
    const j0 = Math.round((r[1] - radius) / size), j1 = Math.round((r[1] + radius) / size);
    for (let i = i0; i <= i1; i++) {
        for (let j = j0; j <= j1; j++) {
            const list = map.get(AX.cellKey(i, j));
            if (!list) continue;
            for (const q of list) if (visit(q)) return true;
        }
    }
    return false;
},

// True if any stored point is in the 3 x 3 block of cells around spot r
anyNear: (map, size, r) => AX.forNear(map, size, r, () => true),

// The known point within EPSILON of p, or undefined.
// If several qualify, the earliest one stored wins (same as known.points.find).
findPoint: (known, p) => {
    let best;
    AX.forNear(known.cells, AX.CELL, p, (q) => {
        if (M.close(p, q, EPSILON) && (!best || q.idx < best.idx)) best = q;
    }, EPSILON);
    return best;
},

// Every known point on line L (within EPSILON), found without scanning all points.
// Every known point is a crossing of two creases, so it sits where L crosses one of them:
// look in the grid there. Creases nearly parallel to L are checked point by point instead.
// Output: a Set of points (unordered)
pointsOnLine: (known, L) => {
    const found = new Set();
    for (const k of known.creases) {
        const sin = Math.abs(k.line.u[0]*L.u[1] - k.line.u[1]*L.u[0]);
        if (sin < 0.1) {
            // Parallel and apart: none of this crease's points can be on L
            if (sin < 10**-9 && Math.abs(k.line.d - L.d*M.dot(k.line.u, L.u)) > 10**-6) continue;
            for (const q of k.pts) if (G.onLine(L, q)) found.add(q);
            continue;
        }
        // A point on both lines (each within EPSILON) is within 2*EPSILON/sin < 3e-7 of the crossing
        const x = G.intersect(k.line, L);
        AX.forNear(known.coarse, AX.COARSE, x, (q) => { if (G.onLine(L, q)) found.add(q); }, 3*10**-7);
    }
    return found;
},

// ---------------------------------------------------------------------------------------------
// Which cached results does a new crease make out of date?
// ---------------------------------------------------------------------------------------------

// Grid cell size for known.coarse
COARSE: 10**-6,

// True if adding a crease (delta, from AX.addLine) could change the result of AX.find for target T.
// result -> the cached AX.find result for T (or null). Only axioms ranked at or above the one it used
//           can change it. Assumes AX.find was called with the default AXIOM_PRIORITY.
// Landmarks only ever get added, so a result can only change if a NEW landmark takes part in one
// of the seven checks. Every way that can happen is tested below, with looser tolerances than
// the checks themselves, so a result that might change is never missed. (Saying "changed" when it
// didn't only costs one extra AX.find.)
//
// New landmarks: the new crease's line c, and the points D that were added or upgraded to real.
// All of D lie on c.
affects: (T, delta, known, result) => {
    const LOOSE = 10**-6;
    const c = delta.crease.line;
    const dist = (L, p) => Math.abs(M.dot(L.u, p) - L.d);

    // Worked out once per crease, shared by every target
    if (!delta.D) {
        delta.D = delta.added.concat(delta.upgraded);
        delta.Dcells = new Map();
        for (const p of delta.D) {
            const key = AX.cellKey(Math.round(p[0] / AX.COARSE), Math.round(p[1] / AX.COARSE));
            let list = delta.Dcells.get(key);
            if (!list) delta.Dcells.set(key, list = []);
            list.push(p);
        }
    }
    const D = delta.D;

    // AX.find stops at the first axiom (in priority order) that works. So a cached result can only
    // change through that axiom or one ranked above it; axioms ranked below it are never tried.
    // No result yet (null): every axiom matters.
    const relevant = new Set(result ? AXIOM_PRIORITY.slice(0, result.rank + 1) : AXIOM_PRIORITY);
    const uses = (...axioms) => axioms.some(a => relevant.has(a));

    // A new or upgraded point lies on T (Axioms 1, 4 and 5 use points on T)
    if (uses(1, 4, 5) && D.some(p => dist(T, p) < LOOSE)) return true;

    // The new line is perpendicular to T (Axioms 4 and 7)
    if (uses(4, 7) && Math.abs(M.dot(c.u, T.u)) < LOOSE) return true;

    // A new point's mirror image across T is a known point (Axiom 2, either direction)
    if (uses(2)) {
        for (const p of D) {
            if (AX.anyNear(known.coarse, AX.COARSE, G.reflect(T, p))) return true;
        }
    }

    // The rest only matters for Axiom 3 (mirror lines) and Axioms 5, 6, 7 (landings)
    const mirrorLines = uses(3), landings = uses(5, 6, 7);
    if (!mirrorLines && !landings) return false;

    // m = mirror image of the new line across T.
    // A point lands on the new line exactly when it lies on m.
    const m = G.line(...G.twoP(c).map(p => G.reflect(T, p)));
    const sameLine = (A, B) =>
        (M.close(A.u, B.u, LOOSE) && Math.abs(A.d - B.d) < LOOSE) ||
        (M.close(A.u, M.mul(B.u, -1), LOOSE) && Math.abs(A.d + B.d) < LOOSE);

    for (const k of known.creases) {
        const l = k.line;
        if (l === c) continue;

        // The new line and an old line are mirror images across T (Axiom 3)
        if (mirrorLines && sameLine(l, m)) return true;
        if (!landings) continue;

        const sin = Math.abs(l.u[0]*m.u[1] - l.u[1]*m.u[0]);
        if (sin < 10**-9) continue; // parallel to m and not the same line: nothing on m lands on l

        if (sin < 0.1) {
            // Nearly parallel: the crossing below is too imprecise, so check point by point
            if (D.some(p => dist(l, G.reflect(T, p)) < LOOSE)) return true;
            for (const q of k.pts) if (dist(m, q) < LOOSE) return true;
            continue;
        }

        // x = where m crosses l
        const x = G.intersect(m, l);
        // A new point lands on the old line l (Axioms 5, 6, 7): it would sit at the mirror image of x
        const y = G.reflect(T, x);
        if (AX.anyNear(delta.Dcells, AX.COARSE, y)) return true;
        // An old point on l lands on the new line (Axioms 5, 6, 7): it would sit at x
        if (AX.anyNear(known.coarse, AX.COARSE, x)) return true;
    }
    return false;
},

// Shared data that every axiom check needs, computed once per target line T.
// Input:  T       -> the target crease line {u, d}
//         P       -> array of known points
//         L       -> array of known lines
//         inPaper -> function([x,y]) returning true if the point is on the paper
//         creases -> optional known.creases, used to check that perpendicular
//                    reference lines actually cross T on the paper
//         known   -> optional, the whole known object: enables the fast Axiom 2 lookup
// Output: ctx object passed into each function in AX.CHECKS
context: (T, P, L, inPaper = () => true, creases = null, known = null) => {
    // Real points first, so the checks below pick them over auxiliary ones when both work
    const realFirst = (a, b) => (a.aux ? 1 : 0) - (b.aux ? 1 : 0);

    // Fast paths need the lookup grids, which exist when P is known.points (see AX.storePoint).
    // Without them, everything falls back to scanning P. Both give exactly the same answers.
    const fast = !!(known && known.points === P && known.cells);

    // Known points lying on the target line, real first, otherwise in stored order
    const on = fast
        ? [...AX.pointsOnLine(known, T)].sort((a, b) => realFirst(a, b) || a.idx - b.idx)
        : P.filter(p => G.onLine(T, p)).sort(realFirst);

    // Everything below is only worked out when a check first asks for it, then remembered.
    // Axiom 1 only needs "on", so when it succeeds the expensive parts are skipped entirely.
    const memo = {};
    const lazy = (name, make) => () => (name in memo) ? memo[name] : (memo[name] = make());

    // Known points lying off the target line (these get moved when folding along T)
    const off = lazy("off", () => P.filter(p => !G.onLine(T, p)).sort(realFirst));

    // Calls visit(p) for each off-line point, in the same order as off (real first, then stored order),
    // without building the sorted list. Stops early if visit returns true.
    const eachOff = (visit) => {
        for (const wantAux of [false, true]) {
            for (const p of P) {
                if (!!p.aux !== wantAux || G.onLine(T, p)) continue;
                if (visit(p)) return;
            }
        }
    };

    // Known lines other than T itself (T cannot be its own reference)
    const others = lazy("others", () => L.filter(l => !G.same(l, T)));

    // For every off-line point, work out:
    //   r -> where it lands when the paper is folded along T
    //   lands -> which known lines that landing spot lies on
    //
    // A landing only counts if:
    //   1. r is on the paper, so the folder can actually see it.
    //   2. the line is NOT perpendicular to T. Folding along T maps any line
    //      perpendicular to T onto itself, so a point already on such a line
    //      always "lands" on it. That is a false match, not a real fold.
    //      e.g. T: x + y = 5/12, l: x - y = 0.5, p = (1, 0.5) on l
    //           -> r = (-0.08, -0.58), still on l, but off the paper and meaningless.
    //
    // Testing every point against every line was the slowest part on big patterns.
    // Instead, lines are grouped by direction, and each group is sorted by d. For a landing spot r,
    // only lines whose d is close to u . r can contain it, which a binary search finds.
    // Every candidate is then tested with exactly G.onLine, so the answer doesn't change.
    const landsOf = lazy("landsOf", () => {
        const Ls = others().filter(l => !G.perpendicular(T, l));
        const groups = new Map();
        Ls.forEach((l, i) => {
            const key = `${Math.round(l.u[0] * 10**6)},${Math.round(l.u[1] * 10**6)}`;
            let g = groups.get(key);
            if (!g) groups.set(key, g = {u: l.u, items: []});
            g.items.push({d: l.d, i});
        });
        const list = [...groups.values()];
        for (const g of list) g.items.sort((a, b) => a.d - b.d);
        // Lines in a group differ in direction by < 2e-6, so u . r differs by < 1e-5 for r on the paper
        const SLACK = 10**-5;
        return (r) => {
            const hits = [];
            for (const {u, items} of list) {
                const s = u[0]*r[0] + u[1]*r[1];
                // first item with d >= s - SLACK
                let lo = 0, hi = items.length;
                while (lo < hi) {
                    const mid = (lo + hi) >> 1;
                    if (items[mid].d < s - SLACK) lo = mid + 1; else hi = mid;
                }
                for (let k = lo; k < items.length && items[k].d <= s + SLACK; k++) {
                    if (G.onLine(Ls[items[k].i], r)) hits.push(items[k].i);
                }
            }
            hits.sort((a, b) => a - b); // same order as others
            return hits.map(i => Ls[i]);
        };
    });

    // Full list for every off-line point (kept for completeness; the checks use landers and eachOff)
    const R = lazy("R", () => off().map(p => {
        const r = G.reflect(T, p);
        return {p, r, lands: inPaper(r) ? landsOf()(r) : []};
    }));

    // Known lines perpendicular to T. Axioms 4 and 7 require these.
    // To fold "perpendicular to l" by hand, the folder lays l onto itself, so l must
    // cross T somewhere on the paper (on its full chord). Otherwise no part of l
    // moves with the flap and there is nothing to line up.
    //   e.g. T: x - y = -0.75, l: x + y = 0.5 cross at (-0.125, 0.625), off the paper -> rejected.
    const creaseOf = (l) => creases?.find(c => c.line === l);
    const perps = lazy("perps", () => others().filter(l => {
        if (!G.perpendicular(T, l)) return false;
        const c = creaseOf(l);
        if (!c) return true; // no crease info passed in: fall back to the line-only check
        const x = G.intersect(T, l);
        return inPaper(x) && AX.onCrease(x, [c.chord]);
    }));

    // Off-line points whose reflection lands on at least one known line, in off order.
    // Axioms 5, 6 and 7 require these.
    const landers = lazy("landers", () => {
        const out = [];
        const find = landsOf();
        eachOff((p) => {
            const r = G.reflect(T, p);
            if (!inPaper(r)) return;
            const lands = find(r);
            if (lands.length > 0) out.push({p, r, lands});
        });
        return out;
    });

    // Axiom 2 lookup: the known point at spot r, or undefined. Gives the same answer as
    // off.find(q => q !== p && M.close(q, r, EPSILON)), but looks in the grid instead of scanning.
    // off is sorted real-first (and otherwise in stored order), so the same tie-break is used.
    const match = fast
        ? (p, r) => {
            let best;
            AX.forNear(known.cells, AX.CELL, r, (q) => {
                if (q === p || !M.close(q, r, EPSILON) || G.onLine(T, q)) return;
                if (!best || (q.aux ? 1 : 0) - (best.aux ? 1 : 0) < 0 ||
                    ((!!q.aux === !!best.aux) && q.idx < best.idx)) best = q;
            }, EPSILON);
            return best;
        }
        : (p, r) => off().find(q => q !== p && M.close(q, r, EPSILON));

    return {
        T, on, creaseOf, match, eachOff,
        get off() { return off(); },
        get others() { return others(); },
        get R() { return R(); },
        get perps() { return perps(); },
        get landers() { return landers(); },
    };
},

// One check per axiom.
// Input:  ctx from AX.context
// Output: {points, lines} -> the references this axiom uses, if T can be folded with it
//         null            -> this axiom cannot produce T
CHECKS: {
    // Axiom 1: fold a line through two points
    // T is valid if at least two known points lie on it.
    1: ({on}) => {
        if (on.length >= 2) {
            return {points: [on[0], on[1]], lines: []};
        }
        return null;
    },

    // Axiom 2: fold point p onto point q
    // T is valid if reflecting some known point p across T lands exactly on another known point q.
    // (T is then the perpendicular bisector of p and q.)
    2: ({T, eachOff, match}) => {
        let out = null;
        eachOff((p) => {
            const q = match(p, G.reflect(T, p));
            if (q) {
                out = {points: [p, q], lines: []};
                return true; // stop: first match in off order, as before
            }
        });
        return out;
    },

    // Axiom 3: fold line l1 onto line l2
    // T is valid if reflecting some known line l1 across T gives another known line l2.
    // (T is then an angle bisector of l1 and l2, or the midline if they are parallel.)
    // A line is reflected by reflecting two of its points and checking both land on l2.
    3: ({T, others}) => {
        for (const l1 of others) {
            const [a, b] = G.twoP(l1).map(p => G.reflect(T, p));
            // l2 !== l1 excludes the case where T is perpendicular to l1 (l1 maps onto itself)
            const l2 = others.find(l2 => l2 !== l1 && G.onLine(l2, a) && G.onLine(l2, b));
            if (l2) {
                return {points: [], lines: [l1, l2]};
            }
        }
        return null;
    },

    // Axiom 4: fold through point p, perpendicular to line l
    // T is valid if it is perpendicular to some known line AND passes through a known point.
    // mark: where T crosses l, since that part of l must be visible to line it up with itself.
    4: ({T, on, perps}) => {
        if (perps.length > 0 && on.length > 0) {
            const l = perps[0];
            return {
                points: [on[0]],
                lines: [l],
                marks: [{p: G.intersect(T, l), line: l}],
            };
        }
        return null;
    },

    // Axiom 5: fold through point p1, placing point p2 onto line l
    // T is valid if a known point lies on T, AND some other known point reflects onto a known line.
    // mark: where p2 lands on l.
    5: ({on, landers}) => {
        if (on.length > 0 && landers.length > 0) {
            const x = landers[0];
            return {
                points: [on[0], x.p],
                lines: [x.lands[0]],
                marks: [{p: x.r, line: x.lands[0]}],
            };
        }
        return null;
    },

    // Axiom 6: place p1 onto l1 AND p2 onto l2 at the same time
    // T is valid if two different known points each reflect onto two different known lines.
    // marks: where p1 lands on l1 and p2 lands on l2.
    6: ({landers}) => {
        for (let i = 0; i < landers.length; i++) {
            for (let j = i + 1; j < landers.length; j++) {
                const l1 = landers[i].lands[0];
                const l2 = landers[j].lands.find(l => l !== l1);
                if (l2) {
                    return {
                        points: [landers[i].p, landers[j].p],
                        lines: [l1, l2],
                        marks: [{p: landers[i].r, line: l1}, {p: landers[j].r, line: l2}],
                    };
                }
            }
        }
        return null;
    },

    // Axiom 7: place point p onto line l1, folding perpendicular to line l2
    // T is valid if T is perpendicular to a known line l2,
    // AND some known point reflects onto a different known line l1.
    // l1 is never perpendicular to T (filtered out in AX.context), so l1 always
    // crosses the path p slides along, which makes the fold physically real.
    // l2 always crosses T on the paper when creases are passed in (also checked in AX.context).
    // marks: where p lands on l1, and where T crosses l2.
    7: ({T, perps, landers}) => {
        for (const l2 of perps) {
            const x = landers.find(x => x.lands.some(l => l !== l2));
            if (x) {
                const l1 = x.lands.find(l => l !== l2);
                return {
                    points: [x.p],
                    lines: [l1, l2],
                    marks: [{p: x.r, line: l1}, {p: G.intersect(T, l2), line: l2}],
                };
            }
        }
        return null;
    },
},

// Work out which crease extensions a step needs before the folder can see its references.
// Input:  res      -> result of an AX.CHECKS function
//         creaseOf -> function(line) returning the known crease for that line
// Output: array of [a, b] segments: parts of earlier creases that must be extended
//         (creased through to the edge, or pinched near the reference point)
extensionsFor: (res, creaseOf) => {
    const ext = [];
    // Reference points that only exist where extended creases cross
    for (const p of res.points) {
        if (p.aux) ext.push(...p.ext);
    }
    // Places on reference lines the folder must see (landings, perpendicular crossings)
    for (const {p, line} of res.marks ?? []) {
        const c = creaseOf(line);
        if (!c || !p) continue;
        const s = AX.extension(p, c);
        if (s) ext.push(s);
    }
    // Drop duplicates (same segment needed by two references)
    return ext.filter((s, i) =>
        ext.findIndex(t => M.close(s[0], t[0], EPSILON) && M.close(s[1], t[1], EPSILON)) === i);
},

// Check whether line can be folded using existing landmarks.
// Axioms are tried in the order given by priority (AXIOM_PRIORITY by default),
// so the easiest axiom that works is always the one returned.
// Input:  T       -> the target crease line {u, d}
//         P       -> array of known points
//         L       -> array of known lines
//         options -> optional {priority, inPaper, creases}
//            priority -> custom axiom order, e.g. [1, 2, 3]
//            inPaper  -> function([x,y]) rejecting landing points off the paper
//            creases  -> known.creases, enables extension tracking and the
//                        "l2 must cross T on the paper" check for Axioms 4 and 7
//            known    -> the whole known object, enables the fast Axiom 2 lookup
// Output: {axiom, rank, points, lines, ext, aux} -> which axiom works, how easy it is,
//            the references it uses, and the crease extensions it needs
//            (aux = true if any extension is needed)
//         or null -> no allowed axiom can produce line T yet
find: (T, P, L, options = {}) => {
    // Accept the older call styles too, so a stale call site can't crash the render:
    //   AX.find(T, P, L, [1, 2, 3])  -> array is the priority
    //   AX.find(T, P, L, inPaper)    -> function is inPaper
    if (Array.isArray(options)) options = {priority: options};
    else if (typeof options === "function") options = {inPaper: options};
    const {priority = AXIOM_PRIORITY, inPaper = () => true, creases = null, known = null} = options ?? {};

    const ctx = AX.context(T, P, L, inPaper, creases, known);

    for (const axiom of priority) {
        const check = AX.CHECKS[axiom];
        if (!check) continue; // ignore unknown axiom numbers in the priority list

        const res = check(ctx);
        if (res) {
            const ext = AX.extensionsFor(res, ctx.creaseOf);
            return {axiom, rank: rank(axiom), ...res, ext, aux: ext.length > 0};
        }
    }

    // No axiom able to solve
    // T cannot be located from the current landmarks. It may become reachable
    // after other lines are creased, or it may need auxiliary reference creases.
    return null;
},

};