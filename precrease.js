// Module for pre-creasing sequence in guide display
// Pre-creasing Algorithm Module

// Supporting Module Imports
import {SVG} from "./svg.js";
import {CLOG} from "./console.js";
import {G} from "./axioms.js";
import {AX} from "./axioms.js";
import {M} from "./math.js";
import {RF} from "./referenceFinder.js";


// Tolerance value to compare floating point numbers. Coords in FOLD files are approximate float values.
const EPSILON = 10**-8;

// How long (ms) the build may run before pausing so the browser can repaint the page.
// Lower = smoother progress updates but a slightly slower build overall.
const YIELD_MS = 30;

export const PRECREASE = {
    // Step array. Each step = {edges: [edge index], length: length of crease}
    steps: [],
    // Current step index. -1 means no steps have been done yet. 0 means first step is current. steps.length-1 means last step is current.
    current: -1,
    // Stores setInterval ID while playing. Null means not playing.
    timer: null,
    // Edge indices that no axiom could locate. Filled in by buildCreasePattern.
    unplaced: [],
    // When no crease line can be folded in one step, use ReferenceFinder to add auxiliary creases.
    useReferenceFinder: true,

    // Increases by 1 every time a new file is rendered.
    // A build whose run id no longer matches has been replaced by a newer upload and stops itself.
    runId: 0,
    // Time of the last pause, used by yieldIfDue
    lastYield: 0,

// JavaScript runs on one thread, and the browser only repaints between tasks.
// Awaiting a setTimeout ends the current task, so the browser can redraw the page
// (progress line, crease pattern) and handle clicks, then the code continues where it left off.
// Only pauses if YIELD_MS has passed since the last pause, so calling it inside tight loops is cheap.
yieldIfDue: async () => {
    if (performance.now() - PRECREASE.lastYield < YIELD_MS) return;
    await new Promise(r => setTimeout(r, 0));
    PRECREASE.lastYield = performance.now();
},

// Each non-boundary edge is one step, ordered from longest to shortest
// async: pauses regularly so the console can show progress on large files.
// Output: array of steps, or null if a newer file was loaded while building
buildCreasePattern: async (fold, Vertices, EdgeAssign, run) => {
    CLOG.log("Building pre-crease sequence with Huzita-Hattori axioms");
    CLOG.time("Building Pre-Crease");
    // Paper extent, so landmarks off the paper are ignored (assumes rectangular paper)
    const [lo, hi] = M.bounding_box(Vertices);
    const inPaper = ([x, y]) =>
        x > lo[0] - EPSILON && x < hi[0] + EPSILON &&
        y > lo[1] - EPSILON && y < hi[1] + EPSILON;

    // Merge collinear edges into lines
    const groups = AX.groupLines(fold, Vertices, EdgeAssign);

    // Starting landmarks: paper edges, whose crossings give the corners
    // box: paper bounds, used to work out each crease's full edge-to-edge chord
    const known = {lines: [], points: [], creases: [], box: [lo, hi]};

    // AX.find result for each remaining line (null = not foldable yet), kept between steps.
    // Landmarks only ever get added, so a result stays correct until a new crease could change it.
    // AX.affects decides that; only those lines are checked again. Without this, every remaining
    // line was re-checked after every step, which is very slow on large crease patterns.
    const cache = new Map();

    // Add a crease to the landmarks, and forget the cached results it may have changed
    const addLine = (g) => {
        const delta = AX.addLine(known, g, inPaper);
        cache.delete(g);
        for (const [h, r] of cache) {
            if (AX.affects(h.line, delta, known, r)) cache.delete(h);
        }
    };
    groups.filter(g => g.boundary).forEach(addLine);
    
    // Crease lines still to be placed
    let remaining = groups.filter(g => !g.boundary);
    const total = remaining.length;
    const steps = [];

    CLOG.progress(`Locating crease lines: 0 / ${total}`);
    PRECREASE.lastYield = performance.now();

    while (remaining.length > 0) {
        // Find the best line foldable right now:
        //   1. easiest axiom (rank from AXIOM_PRIORITY)
        //   2. then steps needing no crease extensions over ones that do (aux)
        //   3. then the longest line
        let best = null;
        for (const g of remaining) {
            // Pause here (not only in the outer loop): on large files a single
            // pass over remaining can itself take seconds.
            await PRECREASE.yieldIfDue();
            // A newer file was loaded during the pause: abandon this build
            if (run !== PRECREASE.runId) return null;

            // inPaper rejects reference landings that fall off the paper
            // creases lets find() track which earlier creases need extending
            // known enables the fast point lookup
            if (!cache.has(g)) {
                cache.set(g, AX.find(g.line, known.points, known.lines, {inPaper, creases: known.creases, known}));
            }
            const r = cache.get(g);
            if (!r) continue;
            if (!best || PRECREASE.better(r, g, best.r, best.g)) {
                best = {g, r};
            }
        }

        // Nothing can be folded in one step from the current landmarks.
        // Ask ReferenceFinder for auxiliary creases that make one of the remaining lines reachable.
        if (!best) {
            if (!PRECREASE.useReferenceFinder) break;
            const plan = await PRECREASE.findAuxiliary(known, remaining, run);
            if (plan === null) return null; // a newer file was loaded
            if (!plan) break;               // not even ReferenceFinder can reach them
            remaining = PRECREASE.placeAuxiliary(plan, known, remaining, steps, addLine);
            CLOG.progress(`Locating crease lines: ${total - remaining.length} / ${total}`);
            continue;
        }

        // Record the step, then add the new crease and its crossings as landmarks
        steps.push({edges: best.g.edges, length: best.g.length, axiom: best.r.axiom, refs: best.r, aux: best.r.aux});
        addLine(best.g);
        remaining = remaining.filter(g => g !== best.g);

        // Overwrites the same console line each time
        CLOG.progress(`Locating crease lines: ${total - remaining.length} / ${total} (${CLOG.elapsed("Build Pre-Crease")})`);
    }
    CLOG.endProgress();

    // Edges that never made it into a step. update() hides these, since they
    // belong to no step and would otherwise stay visible from step 0.
    PRECREASE.unplaced = remaining.flatMap(g => g.edges);

    if (remaining.length > 0) {
        CLOG.error(`${remaining.length} crease line(s) can't be located with the axioms from existing landmarks (edges ${PRECREASE.unplaced.join(", ")})`);
    }
    CLOG.timeEnd("Building Pre-Crease");
    return steps;
},


// Runs ReferenceFinder on the current state of the paper and picks the remaining crease line
// that needs the fewest auxiliary folds.
// Output: {g, result} -> the crease group and RF's solution for it
//         false       -> no remaining line can be reached within RF.SETTINGS.maxRank
//         null        -> cancelled because a newer file was loaded
findAuxiliary: async (known, remaining, run) => {
    const pause = async () => {
        await PRECREASE.yieldIfDue();
        return run === PRECREASE.runId;
    };
    CLOG.time("Calling ReferenceFinder");
    const db = await RF.build(known, {pause, progress: CLOG.progress});
    if (db === null || run !== PRECREASE.runId) return null;

    let best = null;
    for (const g of remaining) {
        if (!(await pause())) return null;
        const result = RF.findLine(db, g.line);
        if (!result) continue;
        // Fewest folds, then the easier axiom for the final fold, then the longer line
        const cand = {g, result, aux: RF.auxCount(result)};
        if (!best || cand.aux < best.aux ||
            (cand.aux === best.aux && cand.result.rank < best.result.rank) ||
            (cand.aux === best.aux && cand.result.rank === best.result.rank && g.length > best.g.length)) {
            best = cand;
        }
    }
    CLOG.timeEnd('Calling ReferenceFinder');// I put here because if RF fails and CLOG.timeEnd is after CLOG.log, the timer never ends.
    if (!best) return false;

    CLOG.log(`ReferenceFinder: edges ${best.g.edges.join(", ")} need ${best.aux} auxiliary crease(s)`);
    return best;
},

// Adds the steps of a ReferenceFinder plan: each auxiliary crease, then the crease line itself.
// Every new crease is added to known, so its crossings become landmarks for later steps.
// addLine -> function(group) that adds a crease to known (and updates the cache in buildCreasePattern)
// Output: the updated remaining array
placeAuxiliary: ({g, result}, known, remaining, steps, addLine) => {
    const tol = RF.SETTINGS.tolerance;
    // RF database entries -> objects from known (needed for crease extension tracking)
    const placedLine = new Map();
    const lineOf = (r) => r.seed ? r.src.line : (placedLine.get(r) ?? r.l);
    const pointOf = (r) => r.seed ? r.src : (known.points.find(q => M.close(q, r.p, tol)) ?? r.p);
    const creaseOf = (l) => known.creases.find(c => c.line === l);

    // Same shape as an AX.find result, so update() can draw the references
    const refsFor = (ref) => {
        const d = RF.describe(ref);
        const res = {
            points: d.points.map(pointOf),
            lines: d.lines.map(lineOf),
            marks: d.marks.map(({p, line}) => ({p, line: lineOf(line)})),
        };
        const ext = AX.extensionsFor(res, creaseOf);
        return {axiom: d.axiom, ...res, ext, aux: ext.length > 0};
    };

    // A crease line from the pattern is placed as a normal step
    const placeCrease = (ref, group) => {
        const refs = refsFor(ref);
        steps.push({edges: group.edges, length: group.length, axiom: refs.axiom, refs, aux: refs.aux});
        addLine(group);
        placedLine.set(ref, group.line);
        remaining = remaining.filter(h => h !== group);
    };

    for (const ref of RF.sequence(result)) {
        if (ref.type !== "line") continue; // points appear by themselves when their lines are added

        if (ref === result) {
            placeCrease(ref, g);
            continue;
        }

        // An auxiliary line that happens to be another crease line of the pattern is not auxiliary
        const cp = remaining.find(h => h !== g && RF.lineKey(h.line) === RF.lineKey(ref.l));
        if (cp) {
            placeCrease(ref, cp);
            continue;
        }

        // Auxiliary crease: across the whole paper, or a short pinch if it is only used to make one point
        const chord = AX.chord(ref.l, known.box);
        let seg = chord;
        if (ref.pinchFor) {
            const t = M.perp(ref.l.u);
            const c = ref.pinchFor.p;
            const h = RF.SETTINGS.pinchLength * RF.paper(known.box).minSide;
            const [s0, s1] = chord.map(p => M.dot(M.sub(p, c), t)).sort((a, b) => a - b);
            seg = [M.add(c, M.mul(t, Math.max(s0, -h))), M.add(c, M.mul(t, Math.min(s1, h)))];
        }
        const refs = refsFor(ref);
        const group = {line: ref.l, boundary: false, edges: [], segs: [seg], length: M.dist(seg[0], seg[1]), auxiliary: true};
        steps.push({edges: [], length: group.length, axiom: refs.axiom, refs, aux: refs.aux,
                    auxiliary: true, pinch: !!ref.pinchFor, seg});
        addLine(group);
        placedLine.set(ref, group.line);
    }
    return remaining;
},

// True if candidate (r, g) should be picked over the current best (br, bg)
better: (r, g, br, bg) => {
    if (r.rank !== br.rank) return r.rank < br.rank;   // easier axiom wins
    if (r.aux !== br.aux) return !r.aux;              // no extensions needed wins
    return g.length > bg.length;                       // longer line wins
},

// Renders the crease pattern in the guide display
// Values provided are pre-processed in CREASER.process() and passed to PRECREASE.render()
// async: awaits the build, which pauses regularly to let the page repaint
render: async (fold, svg, Vertices, segments, EdgeAssign, colours, widths, pad) => {
    // Stop any ongoing pre-creasing sequence
    PRECREASE.stop();
    CLOG.log("Rendering Crease Pattern...");
    console.log("PRECREASE.render() Called!");
    CLOG.time("Rendering Pre-Crease Steps [Right Display]")

    // Claim a new run id. Any build still running for an older file sees the
    // mismatch at its next pause and stops.
    const run = ++PRECREASE.runId;

    // Empty the old file's steps, so the controls and edge clicks do nothing while building
    PRECREASE.steps = [];
    PRECREASE.unplaced = [];
    PRECREASE.current = -1;

    // Set the ViewBox to be the same as foldDisplay
    svg.setAttribute("viewBox", `${-pad} ${-pad} ${SVG.SCALE + 2*pad} ${SVG.SCALE + 2*pad}`); // Set the viewBox to account for padding
    SVG.clear(svg.id); // Clear the SVG before rendering

    // Create empty group element to hold the guidelines inside svg. NOn-Boundary lines.
    // update() only interacts with lines within this group so everything stays under the border.
    const group = SVG.append("g", svg, {id: "guidelines"});
    // Draw every edge. CSS classes will be added to each edge based on the current step in PRECREASE.update()
    SVG.draw_segments(group, segments, {
        stroke: "gray",
        stroke_width: widths,
        filter: (i) => EdgeAssign[i] !== "B",
        id: true,
    });

    // Hide every crease while building. Without this, the full pattern would show
    // in the guide display during the pauses, since no step classes exist yet.
    group.querySelectorAll("line").forEach(l => l.classList.add("next"));

    const borderGroup = SVG.append("g", svg, {id:"guidelinesBorder"});
    SVG.draw_segments(borderGroup, segments, {
        stroke: colours,
        stroke_width: widths,
        filter: (i) => EdgeAssign [i]=== "B",
        // id:true is omitted since there's no need to be looking it up.
    })

    // Empty group for the current step's reference points and lines.
    // Added last so references draw on top of creases and border. Filled in by PRECREASE.update().
    SVG.append("g", svg, {id: "guideRefs"});

    // Clip region the size of the paper. Stop reference lines at the edge of the paper while reference points can overhang it.
    const [lo, hi] = M.bounding_box(Vertices).map(p => M.mul(p, SVG.SCALE));
    const defs = SVG.append("defs", svg);
    const clip = SVG.append("clipPath", defs, {id: "paperClip"});
    SVG.append("rect", clip, {x: lo[0], y: lo[1], width: hi[0] - lo[0], height: hi[1] - lo[1]});

    // Reset the step counter while building
    const counter = document.getElementById("stepCounter");
    if (counter) counter.textContent = "Step: 0 / 0";

    // Build the pre-creasing steps (pauses regularly so progress shows in the console)
    const steps = await PRECREASE.buildCreasePattern(fold, Vertices, EdgeAssign, run);

    // A newer file was loaded while building: leave its render alone
    if (steps === null || run !== PRECREASE.runId) return;

    PRECREASE.steps = steps;
    PRECREASE.current = -1;

    // Apply CSS classes to each edge based on the current step in PRECREASE.update()
    PRECREASE.update();
    const auxSteps = PRECREASE.steps.filter(s => s.auxiliary).length;
    CLOG.success(`Pre-Crease Guide: ${PRECREASE.steps.length} foldlines found` +
        (auxSteps ? ` (${auxSteps} auxiliary crease(s) from ReferenceFinder).` : "."));
    CLOG.timeEnd("Rendering Pre-Crease Steps [Right Display]");    
},

// Updates the appearance of each crease based on PRECREASE.current.
// "done" -> already creased, faded. "current" -> being creased now, green. "next" -> not creased yet, hidden.
update: () => {
    // k represents the step index in the sorted steps array.
    PRECREASE.steps.forEach((step,k) => {
        // Determine the state of each foldline based on the current index
        // steps before current are done, step equal to current is current, steps after current are next
        const state = k < PRECREASE.current ? "done" : k === PRECREASE.current ? "current" : "next";
        for (const i of step.edges){
            const element = document.getElementById(`guidelines${i}`);
            if (!element) continue; // Skip if the element is not found
            // remove all state classes and add the new state class
            element.classList.remove("done", "current", "next");
            element.classList.add(state);
        }
    });

    // Edges that are in no step: always hidden
    for (const i of PRECREASE.unplaced) {
        document.getElementById(`guidelines${i}`)?.classList.add("unplaced");
    }

    // Move the current step's lines to the end of #guidelines so they draw on top
    if (PRECREASE.current >= 0) {
        for (const i of PRECREASE.steps[PRECREASE.current].edges) {
            const element = document.getElementById(`guidelines${i}`);
            if (element) element.parentNode.appendChild(element); // Move current line to the end of #guidelines so it draws on top
        }
    }

    // Update step counter. Current is 0, so add 1 for display. If current is -1, display 0.
    const counter = document.getElementById("stepCounter");
    if (counter) counter.textContent = `Step: ${PRECREASE.current + 1} / ${PRECREASE.steps.length}`;

    // log current step. Skipped if current is -1 since no steps are done yet
    if (PRECREASE.current >= 0) {
        const step = PRECREASE.steps[PRECREASE.current];
        const auxNote = step.aux ? ` (extend ${step.refs.ext.length} earlier crease(s) to reach the references)` : "";
        const what = step.auxiliary
            ? (step.pinch ? "auxiliary pinch mark" : "auxiliary crease (not in the crease pattern)")
            : `edges ${step.edges.join(", ")}`;
        CLOG.log(`Step ${PRECREASE.current + 1}/${PRECREASE.steps.length}: Axiom ${step.axiom}, ${what}${auxNote}`);
    }

    // Draw the reference points/lines used by the current step
    const refGroup = SVG.clear("guideRefs");
    if (refGroup && PRECREASE.current >= 0) {
        const {refs} = PRECREASE.steps[PRECREASE.current];

        // Auxiliary extensions: parts of earlier creases that are not in the crease pattern,
        // but must be creased (or pinched) so this step's references can be seen.
        // Extensions from earlier steps stay on the paper, so they are drawn faded.
        // Auxiliary creases from ReferenceFinder: earlier ones dashed grey, the current one dashed green
        const auxPast = [];
        for (let k = 0; k < PRECREASE.current; k++) {
            if (PRECREASE.steps[k].auxiliary) auxPast.push(PRECREASE.steps[k].seg);
        }
        PRECREASE.drawExtensions(refGroup, auxPast, 1);
        const cur = PRECREASE.steps[PRECREASE.current];
        if (cur.auxiliary) {
            const g = SVG.append("g", refGroup, {class: "auxCrease"});
            SVG.draw_segments(g, [cur.seg], {stroke: "#2bb673", stroke_width: 8});
            g.querySelectorAll("line").forEach(l => l.setAttribute("stroke-dasharray", "16 10"));
        }

        const ext = (k) => PRECREASE.steps[k].refs.ext ?? [];
        const past = [];
        for (let k = 0; k < PRECREASE.current; k++) past.push(...ext(k));
        PRECREASE.drawExtensions(refGroup, past, 0.35);
        PRECREASE.drawExtensions(refGroup, ext(PRECREASE.current), 1);

        // Reference lines: drawn long, the SVG clips them to the paper
        const segments = refs.lines.map(l => {
            const p = M.mul(l.u, l.d);          // closest point to origin
            const dir = M.perp(l.u);            // direction along the line
            return [M.sub(p, M.mul(dir, 2)), M.add(p, M.mul(dir, 2))];
        });
        // Reference lines go in a group clipped to the paper; points stay unclipped
        const lineGroup = SVG.append("g", refGroup, {"clip-path": "url(#paperClip)"});
        SVG.draw_segments(lineGroup, segments, {stroke: "#8605b5", stroke_width: 5});
        lineGroup.querySelectorAll("line").forEach(l => l.setAttribute("stroke-dasharray", "12 8"));
        // Reference points
        SVG.draw_points(refGroup, refs.points, {fill: "#8605b5", r: 20});
    }

},

// Jump the guide to the step that creases edge i (edge index from the .fold file).
// Output: the step index, or -1 if edge i belongs to no step (boundary or unplaced)
goToEdge: (i) => {
    const k = PRECREASE.steps.findIndex(step => step.edges.includes(i));
    if (k === -1) {
        if (PRECREASE.unplaced.includes(i)) {
            CLOG.error(`Edge ${i} can't be located with the axioms from existing landmarks, so it has no step`);
        }
        return -1;
    }
    PRECREASE.stop();
    PRECREASE.current = k;
    PRECREASE.update(); // logs the step's axiom and references
    return k;
},

// Draws auxiliary extension segments as grey dashed lines
drawExtensions: (group, segs, opacity) => {
    if (segs.length === 0) return;
    const g = SVG.append("g", group, {class: "auxExtension", opacity});
    SVG.draw_segments(g, segs, {stroke: "#7a7a7a", stroke_width: 4});
    g.querySelectorAll("line").forEach(l => l.setAttribute("stroke-dasharray", "10 8"));
},

// Moves to the next step in the pre-creasing sequence. Returns true if successful, false if already at the last step.
next: () => {
    if (PRECREASE.current < PRECREASE.steps.length -1) {
        PRECREASE.current++;
        PRECREASE.update();
        return true;
    }
    return false;
},

// Movess back to the previous step in the pre-creasing sequence. Does nothing if already at the first step.
previous: () => {
    if (PRECREASE.current >= 0) {
        PRECREASE.current--;
        PRECREASE.update();
    }
},

// Stop and hide all creases
reset: () => {
    PRECREASE.stop();
    PRECREASE.current = -1;
    PRECREASE.update();
},

// Automatically play after every 1000ms. Stops when the last step is reached.
play: (ms = 1000) => {
    // clear exisiting timer if any
    PRECREASE.stop();

    // change play button to pause button
    const playBtn = document.getElementById("play");
    if (playBtn) playBtn.textContent = "⏸";
    PRECREASE.timer = setInterval(() => {
        if (!PRECREASE.next()) PRECREASE.stop();
    }, ms);
},

// Stops animation and reset pause icon to play icon.
stop: () => {
    clearInterval(PRECREASE.timer);
    PRECREASE.timer = null;
    const playBtn = document.getElementById("play");
    if (playBtn) playBtn.textContent = "▶";
},
}