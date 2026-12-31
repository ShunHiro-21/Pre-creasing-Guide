// ReferenceFinder Modules
// (C++ source: github.com/MuTsunTsai/reference-finder, src/core)

// ReferenceFinder:
//   Start from what is already on the paper (rank 0: edges, corners, existing creases and their crossings).
//   Apply every Huzita-Hatori axiom to every combination of those to get every line that is ONE fold away (rank 1),
//   then intersect lines to get new points. Repeat: rank r = lines built from references whose ranks add up to r - 1.
//   Each line/point is stored once (duplicates are removed with a key), and the lowest-rank way of making it wins,
//   because lower ranks are built first. Finally, search the database for the target line.
//
// Differences from Robert Lang's and MuTsuTai's implementations:
//   * Exact search instead of cloest match. The original's FindBestLines() returns the closest line in the database, which is not always the one that can be folded to. 
//     RF.findLine() checks every axiom "backwards" to find a way to fold the target exactly.
//   * Rank 0 is the existing creases and points, not the paper edges. The original's rank 0 is the paper edges, which are not useful for folding.
//   * Rank 3 should be enough for thirds, fifths and sevenths. The original's rank 5 is unnecessary for most crease patterns.


// Module Imports
import {M} from "./math.js";
import {G, AX, AXIOM_PRIORITY} from "./axioms.js";
// G is the geometric functions (line intersection, reflection, etc.) from axioms.js
// Axiom priority is the order lines are built in (first one to make a line keeps it).

// Tolerance value
const EPSILON = 10**-8;

// Key is the grid size for Hashing. Coordinates are rounded to the nearest multiple of KEY, so two items that are closer than KEY are treated as the same. 
// The original's KEY = 10**-6, which is too coarse for some crease patterns.
const KEY = 10**-7;

// The original ReferenceFinder.cpp has a function to rotate a vector 90° counterclockwise. It is used in Axioms 4, 5, 6 and 7. 
// rot90 exists here because M.perp() rotates clockwise, so rot90 is needed to rotate and keep the sign convention consistent with the original.
const rot90 = ([x, y]) => [-y, x];

export const RF = {

// Reference Finder settings. These are the same as the original's, except for maxRank.
SETTINGS: {
    // To turn on or off referenceFinder for missing pre-creases
    enabled: true,
    // Deepest reference to build. Rank = folds needed to make it. Rank 3 is enough for
    // thirds, fifths and sevenths. Each rank costs more than the last, because combinations grows exponentially.
    // Orignal's max rank was 5 which is overkill in my opinion.
    maxRank: 3,
    // Stop adding to the database after this many lines / points (memory and time limit).
    maxLines: 20000,
    maxMarks: 20000,
    // Maximum constructions tried per axiom per rank. Stops Axiom 5/6 from blowing up exponentially.
    maxAttempts: 400000,
    // Points where lines cross at less than 20° are imprecise to fold to, so they are not kept (sin 20° = 0.342)
    minAngleSine: 0.342,
    // Folds that create a skinny flap/small triangle are treated as inaccurate, so they are not used as auxiliary creases
    minAspectRatio: 0.1,
    // How close (in [0,1] paper units) a found line must be to the target to count as the same line
    tolerance: 10**-7,
    // Axioms 5, 6, 7 compare every point against every line in the final step. Only the lowest-rank
    // this-many points and lines are used for that, so the check stays fast.
    finalScanLimit: 1500,
    // Length of Pinch Marks drawn in the display guide. Can adjust to preference and comprehensibility.
    pinchLength: 3,
    // Axiom order: the order lines are built in (first one to make a line keeps it) and the tie-breaker.
    // null means AXIOM_PRIORITY from axioms.js. Leave an axiom out to never use it.
    axioms: null,
    // Extra cost per fold, by axiom, counted in "folds" (port of sAxiomWeights).
    // e.g. 6: 2 means an Axiom 6 fold counts as 3 ordinary folds when comparing solutions.
    axiomWeights: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0.5, 6: 2, 7: 0.5},
},


// PAPER HELPERS
// Builds helper functions for a rectangular paper.
// Input: box -> [[xmin, ymin], [xmax, ymax]]
// port of Paper::Paper()
paper: ([lo, hi]) => {
    // checks whether point p is inside the paper/rectangle. Epsilon is used to avoid floating point errors when a point is very close to the edge.
    const encloses = ([x, y]) =>
        x > lo[0] - EPSILON && x < hi[0] + EPSILON &&
        y > lo[1] - EPSILON && y < hi[1] + EPSILON;

    // edges holds the sides of the paper as lines {u,d} for clipping. The order is: left, right, bottom, top.
    const edges = [
        {u: [1, 0], d: lo[0]}, {u: [1, 0], d: hi[0]},
        {u: [0, 1], d: lo[1]}, {u: [0, 1], d: hi[1]},
    ];

    // Clips finds the part of line L that lies on the paper: [a, b], or null if L misses the paper.
    // intersect L with all four edges and keep the intersections that are inside the paper.
    // let t = M.perp(L.u) be the direction along L.
    // Project each intersections onto t and keep the smallest and largest. Those are the two ends of the chord.
    // return null if there are no intersections (the line misses the paper) or if the two ends are the same (the line just touches the paper).
    const clip = (L) => {
        const pts = edges.map(e => G.intersect(L, e)).filter(p => p && encloses(p));
        if (pts.length === 0) return null;
        const t = M.perp(L.u); // direction along L
        let a = pts[0], b = pts[0], ta = M.dot(a, t), tb = ta;
        for (const p of pts) {
            const s = M.dot(p, t);
            if (s < ta) { ta = s; a = p; }
            if (s > tb) { tb = s; b = p; }
        }
        return [a, b];
    };

    return {lo, hi, encloses, clip, minSide: Math.min(hi[0] - lo[0], hi[1] - lo[1])};
},

// Width/height ratio (always <= 1) of the box around some points. Port of XYRect::GetAspectRatio.
aspect: (pts) => {
    const [lo, hi] = M.bounding_box(pts);
    const w = hi[0] - lo[0], h = hi[1] - lo[1];
    if (w < EPSILON && h < EPSILON) return 0;
    return Math.min(w, h) / Math.max(w, h);
},

// badFold decides whether L is a poor auxiliary crease.
// Clip L to the paper. If it misses the paper, or touches it at a single point, it is a bad fold.
// Build the perpendicular bisector of that chord. The line through the chord's midpoint with normal n (the direction along L)
// is perpendicular to L.
// Clip that bisector. Its two ends b[0] and b[1] are roughly the farthest paper on each side of the fold.
// For each side, from the triangle (chord end, chord end, far point), compute the aspect ratio. If either side is too skinny, it is a bad fold.
// True if folding along L is a poor auxiliary crease: it misses the inside of the paper,
// or one side of it is a skinny flap. 
// Port of Paper::InteriorOverlaps + Paper::MakesSkinnyFlap.
badFold: (paper, L, minAspect) => {
    const c = paper.clip(L);
    if (!c || M.dist(c[0], c[1]) < EPSILON) return true;
    const [p1, p2] = c;

    // Perpendicular bisector of the fold on the paper: reaches the furthest paper on each side
    const n = M.perp(L.u);
    const b = paper.clip({u: n, d: M.dot(M.div(M.add(p1, p2), 2), n)});
    if (!b) return true;
    return RF.aspect([p1, p2, b[0]]) < minAspect || RF.aspect([p1, p2, b[1]]) < minAspect;
},


// Database keys: one entry per line / point (port of RefLine::FinishConstructor and RefContainer)
// Each coordinate is snapped to the 1e-7 grid. The result is a string key that is unique for each line/point, so duplicates can be removed.
markKey: ([x, y]) => `${Math.round(x / KEY)},${Math.round(y / KEY)}`,

// {u, d} and {-u, -d} are the same line. 
// To give a unique key, make u point "up" (y > 0) or "right" (y = 0, x > 0). Then round to the 1e-7 grid and return a string.
lineKey: (L) => {
    let [x, y] = L.u, d = L.d;
    if (x < -1e-9 || (x <= 1e-9 && y < 0)) { x = -x; y = -y; d = -d; }
    return `${Math.round(x / KEY)},${Math.round(y / KEY)},${Math.round(d / KEY)}`;
},

// lookupMark getts the entry by key, then checks the real distance against the tolerance. 
// This is needed because the key rounds to a grid, so two points that are close but not equal have the same key.
lookupMark: (db, p) => {
    const m = db.markMap.get(RF.markKey(p));
    return (m && M.close(m.p, p, db.S.tolerance)) ? m : null;
},
// lookupLine only retrieves the entry by key with no distance/tolerance check.
lookupLine: (db, L) => db.lineMap.get(RF.lineKey(L)) ?? null,

// Ports of the RefLine_* constructors.
// Inputs are database entries: marks have .p, lines have .l
// Each entry has 3 fields. sig is the signature of the inputs (m = mark, l = line). 
// sym is true if the inputs can be swapped/are interchangeable. Axioms 1,2 and 3 are symmetric so each unordered pair is generated only once.
// (only try each pair once). 
// make() returns an array of the resulting fold lines. P is the paper helper obejct.

// 
AXIOMS: {
    // Axiom 1: fold through p1 and p2 (RefLine_C2P_C2P)
    // if the point coincides, return an empty array (no fold). Otherwise, return G.line(a.p, b.p).
    1: {sig: ["m", "m"], sym: true, make: (P, a, b) => {
        if (M.dist(a.p, b.p) < EPSILON) return [];
        return [G.line(a.p, b.p)];
    }},

    // Axiom 2: bring p1 onto p2 (RefLine_P2P). The fold is the perpendicular bisector between 2 points.
    // its normal is the direction from a to b: u = unit(b.p - a.p). 
    // The distance from the origin is the dot product of the midpoint with u d = dot((a.p + b.p)/2, u). If the points coincide, return an empty array (no fold).
    2: {sig: ["m", "m"], sym: true, make: (P, a, b) => {
        if (M.dist(a.p, b.p) < EPSILON) return [];
        const u = M.unit(M.sub(b.p, a.p));
        return [{u, d: M.dot(M.div(M.add(a.p, b.p), 2), u)}];
    }},

    // Axiom 3: bring line l1 onto line l2 (RefLine_L2L). Two angle bisectors, or one midline if parallel.
    // let cross = u1 x u2, the 2D cross product which is the sine of the angle between them.
    3: {sig: ["l", "l"], sym: true, make: (P, A, B) => {
        // Parallel case (cross is approximately 0).
        // dot = u1 dot u2 is +1 if the normals point the same way and -1 if opposite.
        // d2*dot expreses B's offset in A's direction.
        // If d1 = d2*dot, the lines are the same and there is no fold. Otherwise, return the midline between them {u1, d = (d1 + d2*dot)/2}.
        const {u: u1, d: d1} = A.l, {u: u2, d: d2} = B.l;
        const cross = u1[0]*u2[1] - u1[1]*u2[0];
        if (Math.abs(cross) < EPSILON) {
            const dot = M.dot(u1, u2);
            if (Math.abs(d1 - d2*dot) < EPSILON) return []; // same line
            return [{u: u1, d: (d1 + d2*dot) / 2}];
        }
        // Crossing Case: both angle bisectors passes through the intersection X of the two lines.
        // Their normals u1 + u2 and u1 - u2 are the two angle bisectors are normalized. Adding or subraction unit normals
        // bisects the angle between them. The distance from the origin is the dot product of X with the normal.
        const X = G.intersect(A.l, B.l);
        const out = [];
        for (const v of [M.add(u1, u2), M.sub(u1, u2)]) {
            const u = M.unit(v);
            out.push({u, d: M.dot(X, u)});
        }
        return out;
    }},

    // Axiom 4: fold through p, perpendicular to line l (RefLine_L2L_C2P)
    // The fold must be perpendicular to l, so its normal lies along l's directio: u = rot90(u1).
    // Foot is the projection of p onto l: p + u1*(d1-p dot u1).
    // The fold crosses l at foot, which must be on the paper otherwise you physically cannot fold it.
    // The fold passes through p, so d = u dot p.
    4: {sig: ["l", "m"], make: (P, A, p) => {
        const {u: u1, d: d1} = A.l;
        const u = rot90(u1);
        // Where the fold crosses l must be on the paper, so l can be laid onto itself
        const foot = M.add(p.p, M.mul(u1, d1 - M.dot(p.p, u1)));
        if (!P.encloses(foot)) return [];
        return [{u, d: M.dot(p.p, u)}];
    }},

    // Axiom 5: bring p1 onto line l, folding through p2 (RefLine_P2L_C2P). 0, 1 or 2 solutions.
    // Geometrically, the fold pivots on p2, so p1 is always the same distance away from p2.
    // This means that p1's image lines on a circle of radius |p2 - p1| centered at p2. The image must also lie on l,
    // so the intersection of that circle and l gives the image of p1. The fold is the perpendicular bisector between p1 and its image.
    5: {sig: ["m", "l", "m"], make: (P, a, A, b) => {
        // If either point already lines on the line l, the fold is degenerate and there is no fold. Return an empty array.
        if (a === b) return [];
        const {u: u1, d: d1} = A.l, p1 = a.p, p2 = b.p;
        // Already on the line: nothing to fold
        if (G.onLine(A.l, p1) || G.onLine(A.l, p2)) return [];

        // k = d1 - p2 dot u1 is the signed distance from p2 to l. p2 + u1 dot k is the foot of p2 on l.
        // By Pythagoras, the circle meets l at a distance s = sqrt(|p2 - p1|^2 - k^2) on either side of the foot measured along rot90(u1).
        // If b2 < 0, the circle misses l and there is no fold.
        // If s < Epsilon which is approximately 0, the circle just touches l which is the tangent case and there is only one fold.
        // Otherwise, there are two folds the + and - loops. 
        // For each image img, it must be on the paper and be different from 1. The fold is perpendicular bosector of p1 and img: normal unit(p1 - img).
        // That bisector automatically passes through p2, because p2 is equidistant from p1 and img. So d = u dot p2.
        const k = d1 - M.dot(p2, u1);
        const b2 = M.distsq(p1, p2) - k*k;
        if (b2 < 0) return [];
        const s = Math.sqrt(b2);
        const out = [];
        for (const sign of (s < EPSILON ? [1] : [1, -1])) {
            const img = M.add(M.add(p2, M.mul(u1, k)), M.mul(rot90(u1), sign*s)); // where p1 lands
            if (!P.encloses(img)) continue;
            if (M.dist(img, p1) < EPSILON) continue;
            const u = M.unit(M.sub(img, p1));
            out.push({u, d: M.dot(p2, u)});
        }
        return out;
    }},

    // Axiom 6: bring p1 onto l1 AND p2 onto l2 (RefLine_P2L_P2L). Solving a cubic: up to 3 solutions.
    // Parametrse where p1 lands on l1 as img1 = d1 dot u1 + r dot u1p, where d1 dot u1 is the point on l1 nearest the origin and u1p is the direction
    // along l1.
    // The fold is then the perpendicular bisector of p1 and img1.
    // The condition p2 reflected across that fold lies on l2 becomes after expanding, a cubic equation in r. The constants c1 - c7 are the same
    // as Robert Lang's and MuTsuTai's. The roots are solved with Cardano's method, and each root gives a fold line.
    6: {sig: ["m", "l", "m", "l"], make: (P, a, A, b, B) => {
        if (a === b || A === B) return [];
        const p1 = a.p, p2 = b.p;
        const {u: u1, d: d1} = A.l, {u: u2, d: d2} = B.l;
        if (G.onLine(A.l, p1) || G.onLine(B.l, p2)) return [];

        // Where p1 lands on l1 is written as d1*u1 + r*u1p. Requiring p2 to land on l2 gives
        // a cubic in r. Coefficients are exactly the original's.
        const u1p = rot90(u1);
        const v1 = M.sub(M.add(p1, M.mul(u1, d1)), M.mul(p2, 2));
        const v2 = M.sub(M.mul(u1, d1), p1);
        const c1 = M.dot(p2, u2) - d2;
        const c2 = 2*M.dot(v2, u1p);
        const c3 = M.dot(v2, v2);
        const c4 = M.dot(M.add(v1, v2), u1p);
        const c5 = M.dot(v1, v2);
        const c6 = M.dot(u1p, u2);
        const c7 = M.dot(v2, u2);
        const roots = RF.solveCubic(c6, c1 + c4*c6 + c7, c1*c2 + c5*c6 + c4*c7, c1*c3 + c5*c7);

        const out = [];
        for (const r of roots) {
            const img1 = M.add(M.mul(u1, d1), M.mul(u1p, r)); // where p1 lands
            if (M.dist(img1, p1) < EPSILON) continue;
            const u = M.unit(M.sub(img1, p1));
            const L = {u, d: M.dot(u, M.div(M.add(img1, p1), 2))};
            const img2 = G.reflect(L, p2);                   // where p2 lands
            if (!P.encloses(img1) || !P.encloses(img2)) continue;
            out.push(L);
        }
        return out;
    }},

    // Axiom 7: bring p onto l1, folding perpendicular to l2 (RefLine_L2L_P2L)
    // The fold is perpendicular to l2, so its normal is along l2's direction: u = rot90(B.l.u). d is the only unknown.
    // Reflecting p across {u,d} gives p' = p + 2*(d - p dot u)*u. 
    // Requiring p' dot u1 = d1 gives p dot u1 + 2(d - p dot u) dot uf1 = d1, where uf1 = u dot u1.
    // Solving for d gives the formula const L = {u, d: (d1 + 2*M.dot(p.p, u)*uf1 - M.dot(p.p, u1)) / (2*uf1)};
    // if uf1 is approximately 0, p slides parallel to l1 and can never reach it so no solution.
    // The fold must cross l2 on th epaper and p's image must be on the paper.
    7: {sig: ["l", "m", "l"], make: (P, A, p, B) => {
        const {u: u1, d: d1} = A.l;
        const u = rot90(B.l.u);
        const uf1 = M.dot(u, u1);
        if (Math.abs(uf1) < EPSILON) return []; // p would slide parallel to l1 and never reach it
        if (G.onLine(A.l, p.p)) return [];
        const L = {u, d: (d1 + 2*M.dot(p.p, u)*uf1 - M.dot(p.p, u1)) / (2*uf1)};
        // The fold must cross l2 on the paper, and p must land on the paper
        const x = G.intersect(L, B.l);
        if (!x || !P.encloses(x)) return [];
        if (!P.encloses(G.reflect(L, p.p))) return [];
        return [L];
    }},
},

// Real roots of a*x^3 + b*x^2 + c*x + d = 0 (falls back to quadratic / linear when a / b are ~0).
// Replaces the hand-written Cardano code in RefLine_P2L_P2L. One Newton step tidies each root.
solveCubic: (a, b, c, d) => {
    let roots;
    if (Math.abs(a) > 1e-12) {
        // Depressed cubic t^3 + p t + q = 0 with x = t - A/3
        const A = b/a, B = c/a, C = d/a;
        const p = B - A*A/3;
        const q = 2*A*A*A/27 - A*B/3 + C;
        const disc = q*q/4 + p*p*p/27;
        if (Math.abs(disc) < 1e-14) {
            const s = Math.cbrt(-q/2);
            roots = Math.abs(s) < 1e-14 ? [0] : [2*s, -s];
        } else if (disc > 0) {
            const r = Math.sqrt(disc);
            roots = [Math.cbrt(-q/2 + r) + Math.cbrt(-q/2 - r)];
        } else {
            const m = 2*Math.sqrt(-p/3);
            const phi = Math.acos(Math.max(-1, Math.min(1, (3*q)/(p*m))));
            roots = [0, 1, 2].map(k => m*Math.cos(phi/3 - 2*Math.PI*k/3));
        }
        roots = roots.map(t => t - A/3);
    } else if (Math.abs(b) > 1e-12) {
        const disc = c*c - 4*b*d;
        if (disc < -1e-14) return [];
        const s = Math.sqrt(Math.max(disc, 0));
        roots = s < 1e-12 ? [-c/(2*b)] : [(-c + s)/(2*b), (-c - s)/(2*b)];
    } else if (Math.abs(c) > 1e-12) {
        roots = [-d/c];
    } else {
        return [];
    }
    // One Newton step to reduce floating point error
    return roots.map(x => {
        const f = ((a*x + b)*x + c)*x + d;
        const df = (3*a*x + 2*b)*x + c;
        return Math.abs(df) > 1e-12 ? x - f/df : x;
    });
},


// Building the database (port of ReferenceFinder::BuildAndExportDatabase / MakeAllMarksAndLinesOfRank)

// Build every line and point reachable from the current state within maxRank folds.
// Input:  known   -> {creases, points, box} from precrease.js (rank 0 references)
//         options -> overrides for RF.SETTINGS, plus:
//            pause    -> async function called regularly; return false to cancel the build
//            progress -> function(text) to report progress
// Output: database object, or null if cancelled
build: async (known, options = {}) => {
    // S is the settings with overrides from options applied.
    // pause and progress are callbacks for the UI so it doesn't freeze while the database is built. They are called every few thousand constructions.
    // db holds eerything:
        // lines and marks: all entries
        // lineRanks[r] and markrRanks[r]: grouped by rank.
        // lineMap and markMap: lookup by key.
    const S = {...RF.SETTINGS, ...options};
    const pause = options.pause ?? (async () => true);
    const progress = options.progress ?? (() => {});
    const P = RF.paper(known.box);
    const db = {S, paper: P, lines: [], marks: [], lineRanks: [], markRanks: [], lineMap: new Map(), markMap: new Map()};
    for (let r = 0; r <= S.maxRank; r++) { db.lineRanks.push([]); db.markRanks.push([]); }

    // Store a reference if nothing is stored at its key yet (the first one stored has the lowest rank)
    // addLine and addMark: if the key already exists, the new entry is dropped. Since lower ranks and higher-priority axioms run first, the existing
    // entry is always the preferred one. Otherwise, the entry gets an id, its index is in the list.
    const addLine = (ref) => {
        const key = RF.lineKey(ref.l);
        if (db.lineMap.has(key)) return false;
        db.lineMap.set(key, ref);
        ref.id = db.lines.length;
        db.lines.push(ref);
        db.lineRanks[ref.rank].push(ref);
        return true;
    };
    const addMark = (ref) => {
        const key = RF.markKey(ref.p);
        if (db.markMap.has(key)) return false;
        db.markMap.set(key, ref);
        ref.id = db.marks.length;
        db.marks.push(ref);
        db.markRanks[ref.rank].push(ref);
        return true;
    };
    
    // Rank 0 seeding to keep a link back to the original obj.
    // Rank 0: everything already on the paper. src keeps the original object, so the guide
    // can link back to it (crease extensions, auxiliary points).
    for (const c of known.creases) {
        addLine({type: "line", l: c.line, rank: 0, score: 0, seed: true, src: c, from: []});
    }
    for (const p of known.points) {
        addMark({type: "mark", p: [p[0], p[1]], rank: 0, score: 0, seed: true, src: p, from: []});
    }

    // if disabled will just return rank 0 database without building anything
    if (!S.enabled) return db;

    // Pause every few thousand constructions so the page stays responsive
    let ticks = 0;
    // tick: (++ticks & 4095) !== 0 is true on 4095 out of every 4096 calls, so it only actually awaits pause() every 4096 constructions.
    // If pause returns false, the build is cancelled and returns null
    const tick = async () => ((++ticks & 4095) !== 0) || (await pause()) !== false;

    // Axiom order, keeping only axioms that exist in RF. axioms.
    const order = (S.axioms ?? AXIOM_PRIORITY).filter(a => RF.AXIOMS[a]);

    // Fair shares of the line/point limits. Without them, Axiom 5 at rank 1 alone can fill the whole
    // database on a busy crease pattern, and the other axioms and higher ranks get nothing.
    // Each rank gets an equal share of what is left; within a rank each axiom gets an equal share of
    // what is left, so a share an axiom doesn't use passes on to the axioms after it.
    for (let rank = 1; rank <= S.maxRank; rank++) {
        const ranksLeft = S.maxRank - rank + 1;
        const lineEnd = db.lines.length + (S.maxLines - db.lines.length) / ranksLeft;
        const markEnd = db.marks.length + (S.maxMarks - db.marks.length) / ranksLeft;

        // Lines of this rank: references whose ranks add up to rank - 1, for each axiom in priority order.
        // The order matters: if two axioms make the same line, the first one keeps the key.
        for (const [k, axiom] of order.entries()) {
            const ax = RF.AXIOMS[axiom];
            const axiomEnd = db.lines.length + (lineEnd - db.lines.length) / (order.length - k);
            let attempts = 0;
            for (const inputs of RF.combos(db, ax.sig, rank - 1, ax.sym)) {
                if (!(await tick())) return null;
                if (++attempts > S.maxAttempts || db.lines.length >= axiomEnd) break;

                for (let L of ax.make(P, ...inputs)) {
                    L = G.standardise(L);
                    if (RF.badFold(P, L, S.minAspectRatio)) continue;
                    // 1 means every fold costs 1 fold. S.axiomWeights is the extra penalty folds for the axioms.
                    // Axiom 6 has a weight of 2, so its true fold cost is 3 because 2 + 1.
                    const score = 1 + (S.axiomWeights[axiom] ?? 0) + inputs.reduce((t, r) => t + r.score, 0);
                    addLine({type: "line", l: L, rank, axiom, score, from: [...inputs]});
                }
            }
            progress(`ReferenceFinder rank ${rank}: ${db.lines.length} lines, ${db.marks.length} points`);
        }

        // Points of this rank: crossings of two lines whose ranks add up to rank (port of RefMark_Intersection).
        // Crossings with already-creased lines (i = 0) come first: they are the most useful.
        marks: for (let i = 0; i <= rank / 2; i++) {
            const j = rank - i;
            const As = db.lineRanks[i], Bs = db.lineRanks[j];
            for (let a = 0; a < As.length; a++) {
                const A = As[a];
                // Same rank: each pair once
                for (let b = (i === j ? a + 1 : 0); b < Bs.length; b++) {
                    const B = Bs[b];
                    if (!(await tick())) return null;
                    if (db.marks.length >= markEnd) break marks;

                    // Shallow crossings are imprecise reference points
                    const sin = Math.abs(A.l.u[0]*B.l.u[1] - A.l.u[1]*B.l.u[0]);
                    if (sin < S.minAngleSine) continue;
                    const p = G.intersect(A.l, B.l);
                    if (!p || !P.encloses(p)) continue;
                    addMark({type: "mark", p, rank, score: A.score + B.score, from: [A, B]});
                }
            }
        }
        progress(`ReferenceFinder rank ${rank}: ${db.lines.length} lines, ${db.marks.length} points`);
    }
    return db;
},

// Combos is a recusive generator that assigns ranks to the inputs one at a time so they add up to total.
// for each input except the last, it tries every rank r from 0 to whatever rank is left, and every entry of that rank.
// the last input takes on the remaining rank.
// the pair (x,y) is kept only if rank(y) > rank(x)m or the ranks are equal and id(y) > id(x). Each unordred pair therefore appears exactly once
*combos(db, sig, total, sym = false) {
    const lists = (t, r) => (t === "m" ? db.markRanks : db.lineRanks)[r] ?? [];
    const cur = new Array(sig.length);
    function* rec(i, left) {
        if (i === sig.length - 1) {
            for (const ref of lists(sig[i], left)) {
                if (sym && i === 1 && ref.rank === cur[0].rank && ref.id <= cur[0].id) continue;
                if (sym && i === 1 && ref.rank < cur[0].rank) continue;
                cur[i] = ref;
                yield cur;
            }
            return;
        }
        for (let r = 0; r <= left; r++) {
            for (const ref of lists(sig[i], r)) {
                cur[i] = ref;
                yield* rec(i + 1, left - r);
            }
        }
    }
    yield* rec(0, total);
},

// ---------------------------------------------------------------------------------------------
// Searching (replaces ReferenceFinder::FindBestLines for exact targets)
// ---------------------------------------------------------------------------------------------

// Find the cheapest way to fold target line T from the database.
// Each axiom is checked "backwards": e.g. for Axiom 2, reflect every point across T and look up
// whether another stored point is there.
// rank  = 1 (the fold of T) + the ranks of the references used (as in the original).
// score = the same, plus the axiom weights. The lowest score wins.
// Output: {type: "line", l: T, axiom, from, rank} (a database-style entry, so RF.sequence can use it)
//         or null if T can't be made within the database.
findLine: (db, T) => {
    if (!db || !db.S.enabled) return null;  
    const {S, paper: P} = db;
    const tol = S.tolerance;
    const order = S.axioms ?? AXIOM_PRIORITY;
    const on = (L, p) => Math.abs(M.dot(L.u, p) - L.d) < tol;
    const sameLine = (A, B) => RF.lineKey(A) === RF.lineKey(B);

    // score = folds needed (plus axiom weights). Lower is better; ties go to the easier final axiom.
    let best = null;
    const offer = (axiom, from) => {
        if (!order.includes(axiom)) return;
        const score = 1 + (S.axiomWeights[axiom] ?? 0) + from.reduce((t, r) => t + r.score, 0);
        if (!best || score < best.score - 1e-9 ||
            (Math.abs(score - best.score) < 1e-9 && order.indexOf(axiom) < order.indexOf(best.axiom))) {
            best = {type: "line", l: T, axiom, from, score,
                    rank: 1 + from.reduce((t, r) => t + r.rank, 0)};
        }
    };

    // T is already creased: nothing to find
    if (RF.lookupLine(db, T)?.seed) return null;

    const byScore = (a, b) => a.score - b.score;
    // Points on T, cheapest first
    const onT = db.marks.filter(m => on(T, m.p)).sort(byScore);
    // Lines perpendicular to T that cross it on the paper (Axioms 4 and 7)
    const perps = db.lines.filter(A => {
        if (Math.abs(M.dot(A.l.u, T.u)) > tol) return false;
        const x = G.intersect(T, A.l);
        return x && P.encloses(x);
    }).sort(byScore);

    // Axiom 1: two points on T
    if (onT.length >= 2) offer(1, [onT[0], onT[1]]);

    // Axiom 2: a point whose mirror image across T is another point
    for (const m of db.marks) {
        if (on(T, m.p)) continue;
        const r = G.reflect(T, m.p);
        if (!P.encloses(r)) continue;
        const q = RF.lookupMark(db, r);
        if (q && q !== m) offer(2, [m, q]);
    }

    // Axiom 3: a line whose mirror image across T is another line
    for (const A of db.lines) {
        if (sameLine(A.l, T)) continue;
        const [a, b] = G.twoP(A.l).map(p => G.reflect(T, p));
        if (M.dist(a, b) < EPSILON) continue;
        const B = RF.lookupLine(db, G.line(a, b));
        if (B && B !== A) offer(3, [A, B]);
    }

    // Axiom 4: through a point on T, perpendicular to a line
    if (perps.length > 0 && onT.length > 0) offer(4, [perps[0], onT[0]]);

    // "Landers": point m off T whose mirror image lands on line A (Axioms 5, 6, 7).
    // Lines perpendicular to T are skipped: their points always land on themselves (not a real alignment).
    const Ms = db.marks.slice(0, S.finalScanLimit);
    const Ls = db.lines.filter(A => Math.abs(M.dot(A.l.u, T.u)) > tol && !sameLine(A.l, T)).slice(0, S.finalScanLimit);
    const landers = [];
    for (const m of Ms) {
        if (on(T, m.p)) continue;
        const r = G.reflect(T, m.p);
        if (!P.encloses(r)) continue;
        for (const A of Ls) {
            if (on(A.l, r) && !on(A.l, m.p)) landers.push({m, A, cost: m.score + A.score});
        }
    }
    landers.sort((x, y) => x.cost - y.cost);

    // Axiom 5: a lander, folding through a point on T (that point must not be on the lander's line)
    for (const x of landers) {
        const pivot = onT.find(q => q !== x.m && !on(x.A.l, q.p));
        if (pivot) offer(5, [x.m, x.A, pivot]);
    }

    // Axiom 6: two landers with different points and different lines
    const top = landers.slice(0, 60);
    for (let i = 0; i < top.length; i++) {
        for (let j = i + 1; j < top.length; j++) {
            const x = top[i], y = top[j];
            if (x.m !== y.m && x.A !== y.A) offer(6, [x.m, x.A, y.m, y.A]);
        }
    }

    // Axiom 7: a lander, folding perpendicular to another line
    for (const B of perps.slice(0, 20)) {
        const x = landers.find(x => x.A !== B);
        if (x) offer(7, [x.A, x.m, B]);
    }

    return best;
},

// ---------------------------------------------------------------------------------------------
// Turning a result into folding steps (port of RefBase::BuildAndNumberSequence / BuildDiagrams)
// ---------------------------------------------------------------------------------------------

// Every new line and point needed to make ref, in folding order (references before the folds that use them).
// Already-creased references (rank 0) are left out.
// Each auxiliary line gets .pinchFor: if its only use is to make one point, only a short pinch
// near that point is needed instead of a full crease.
sequence: (ref) => {
    const seq = [];
    const seen = new Set();
    const visit = (r) => {
        if (r.seed || seen.has(r)) return;
        seen.add(r);
        for (const f of r.from) visit(f);
        seq.push(r);
    };
    visit(ref);

    for (const r of seq) {
        if (r.type !== "line" || r === ref) continue;
        const users = seq.filter(s => s.from.includes(r));
        r.pinchFor = (users.length === 1 && users[0].type === "mark") ? users[0] : null;
    }
    // A point made by two pinches can't be seen, so one of its lines must be a full crease
    for (const m of seq) {
        if (m.type === "mark" && m.from[0].pinchFor && m.from[1].pinchFor) m.from[0].pinchFor = null;
    }
    return seq;
},

// The references a fold uses, in the same shape as AX.CHECKS results, so precrease.js can draw them.
// Output: {axiom, points: [entries], lines: [entries], marks: [{p, line: entry}]}
//   marks -> places on reference lines the folder has to see (landings, perpendicular crossings)
describe: (ref) => {
    const L = ref.l;
    const f = ref.from;
    switch (ref.axiom) {
        case 1:
        case 2: return {axiom: ref.axiom, points: [f[0], f[1]], lines: [], marks: []};
        case 3: return {axiom: 3, points: [], lines: [f[0], f[1]], marks: []};
        case 4: return {axiom: 4, points: [f[1]], lines: [f[0]],
                        marks: [{p: G.intersect(L, f[0].l), line: f[0]}]};
        case 5: return {axiom: 5, points: [f[2], f[0]], lines: [f[1]],
                        marks: [{p: G.reflect(L, f[0].p), line: f[1]}]};
        case 6: return {axiom: 6, points: [f[0], f[2]], lines: [f[1], f[3]],
                        marks: [{p: G.reflect(L, f[0].p), line: f[1]}, {p: G.reflect(L, f[2].p), line: f[3]}]};
        case 7: return {axiom: 7, points: [f[1]], lines: [f[0], f[2]],
                        marks: [{p: G.reflect(L, f[1].p), line: f[0]}, {p: G.intersect(L, f[2].l), line: f[2]}]};
    }
    return {axiom: ref.axiom, points: [], lines: [], marks: []};
},

// Number of auxiliary folds a result needs (the real count, after shared references are merged)
auxCount: (ref) => RF.sequence(ref).filter(r => r.type === "line" && r !== ref).length,

};