// Module for main processing logic of CREASER

// Supporting Module Imports
import {M} from "./math.js";
import {CLOG} from "./console.js";
import {SVG} from "./svg.js";
import {PRECREASE} from "./precrease.js";

// Very small tolerance value used for floating point comparisons.
// Coords in FOLD files are approximate float values.
// So its hard to determine if they lie along the same vertices lie along the same line.
// For example, X1 = 1.000000003 and X2 = 1.00000006. We can't say X1 = X2.
// But we can consider X1 and X2 to be the same coords if X1-X2 < EPSILON.
const EPSILON = 10 ** -8;

export const CREASER = {
    process: async (file,svg) => {
        console.log("CREASER.process() Called!")
        CLOG.time("Total Processing",true)
        try{
            CLOG.time("Reading & Validating");
            // Validating JSON Syntax
            CLOG.log(` Validating ${file.name} for JSON Syntax `);
            let fold;
            try {
                fold =  await CREASER.readFold(file);
            }
                catch (error){
                    return; // readFold will log the eror
            }
                console.log("File successfully read!");
                // Validating whether file contains required .FOLD properties
                CLOG.log(`Validating ${file.name} for .FOLD properties`)
                if (!CREASER.validateFold(fold, file)) {
                    console.error("File failed validation");
                    CLOG.error("FILE HAS FAILED VALIDATION");
                    return;
                }
                console.log("File is fully validated!")
                CLOG.success("FILE HAS PASSED VALIDATION")
                CLOG.timeEnd("Reading & Validating");

                // Rendering
                console.log("rendering crease pattern")
                CLOG.log("Crease Pattern will now be rendered")

                try{
                    // await is required: render is async, so without it any error thrown
                    // while building the guide would skip this catch block entirely.
                    await CREASER.render(fold,svg);
                }
                catch(error){
                    console.log("Render Failed");
                    console.error(error);
                    CLOG.endProgress();
                    CLOG.error(`RENDER FAILED: ${error.message}`);
                }
            } finally {
                // Finally runs after every return call so the total time is always logged.
                CLOG.timeEnd("Total Processing");
            }    
    },

    // Validates whether file has proper JSON syntax
    readFold: async(file) => {
        // Retreive file text
        console.log("CREASER.readFold Called!");
        console.log("Reading file contents...");
        const text = await file.text(); // Await -> only proceed after file.text() is completed.
        console.log("Finished reading file contents");

        // Try JSON.parse(text) and return parsed text if successful
        // Try and Catch is used because passed text may throwback an error.
        console.log("Trying JSON.parse(text)...")
        try {
            const fold = JSON.parse(text);
            CLOG.success("File contains valid JSON Syntax!")

            return fold;
        }
        // If JSON.parse(text) fails it will throw a SyntaxError
        // error is not a keyword
        catch (error) {
            console.error("JSON.parse(text) Failed");
            CLOG.error("ERROR: FILE CONTAINS INVALID JSON SYNTAX");

            // Throws/Passes error to whichever function called readFold()
            // Functions like return;
            // Key Distinction: throw cannot be replaced with return.
            // Return doesn't assign a special meaning to the returned value.
            // So, return error; means error is still treated as a normal value.
            // However, throw error; highlights that the value is an exception.
            throw error;
        };
    },

    // Validates whether .fold files contain required properties
    validateFold: (fold, file) => {
        console.log("CREASER.validateFold Called!");
        // Array containing required .fold properties
        const requiredProperties = ["vertices_coords","edges_vertices","edges_assignment"];

        let valid = true;

        // Iterate through array to validate if all of them are present in fold.
        for (let i = 0; i < requiredProperties.length; i++) {
            let property = requiredProperties[i];

            if (fold[property] === undefined) {
                CLOG.error(`${file.name} is missing ${property} property!`);
                valid = false;
            }

        }

        if (!valid) {
            console.error("Missing .fold properties");
            CLOG.error(` ERROR: ${file.name} is INVALID due to MISSING .FOLD PROPERTIES `);
            return false;
        }

        CLOG.success(`${file.name} contains all required .FOLD properties!`);
        console.log("File validated. All properties present!");
        
        return true;
    },

    COLOURS: {
        M: "red", // Mountain
        V: "blue", // Valley
        B: "black", // Boundary
        F: "gray", // Flat
        U: "gray", // Unassigned
    },

    // takes in fold JSON obj and svg id="foldDisplay"
    // async because PRECREASE.render pauses during long builds so the page can repaint
    render: async (fold, svg) => {
        console.log("CREASER.render is called!");
        CLOG.log("Rendering started...");
        CLOG.time("Rendering Crease Pattern [Left Display]");

        // Scale vertice coords into a [0,1] Square. Scaling happens in SVG.draw_segments.
        const Vertices = M.normalize_points(fold.vertices_coords);

        // retreieve each edge [v1,v2] into [[x1,y1],[x2,y2]] segments.
        const segments = fold.edges_vertices.map(([v1,v2]) => [Vertices[v1],Vertices[v2]]);

        // Style edges according to their assignment. Return all-caps of edges_asignment.
        const EdgeAssign = fold.edges_assignment.map(a => a.toUpperCase());
        // left ?? right, always returns left unless left is null or undefined in which right is returned.
        const colours = EdgeAssign.map(a => CREASER.COLOURS[a] ?? "gray");
        // If edges is assigned B, set widths to 4 else set to 2.
        const widths = EdgeAssign.map(a => (a === "B") ? 4:2);
        // Retrieve max width in widths array and divide by 2 because strokes are centred on the its line and not flushed to either side.
        const pad = Math.max(...widths) / 2 + 20;
        svg.setAttribute("viewBox", `${-pad} ${-pad} ${SVG.SCALE + 2*pad} ${SVG.SCALE + 2*pad}`);

        SVG.clear(svg.id);
        CREASER.selected = null; // Resets previous selections

        // Drawing Layer [For Mountain, Valley, Flat, Unassigned. Border will be drawn in a separate layer so it always draws on top]]
        const layers = [
            (a) => (a === "F" || a ===  "U"), // Draw Flat and Unassigned
            (a) => (a !== "F" && a !== "U" && a !== "B"), // Draw only Mountain and Valley
        ];

         // Create empty group element edges inside svg. Contains all non-boundary lines
         // SelectEdge() only interacts with this group.
        const edgeGroup = SVG.append("g", svg, {id: "edges"});
        for (const inLayer of layers) {
            SVG.draw_segments(edgeGroup, segments, {
                stroke: colours,
                stroke_width: widths,
                filter: (i) => inLayer(EdgeAssign[i]),
                id: true,
            });
        }

        // Create empty group for the boundary lines.
        const borderGroup = SVG.append("g", svg, {id: "border"});
        SVG.draw_segments(borderGroup, segments, {
            stroke: colours,
            stroke_width: widths,
            filter: (i) => EdgeAssign[i] === "B", //Boundary cannot be clicked
        });

        // Create wide invisible lines on top of drawing layer to easily click.
        // Create empty group element inside svg.
        const Selection = SVG.append("g", svg, {id: "selected"});
        SVG.draw_segments(Selection, segments, {
            stroke: "transparent",
            stroke_width: 10,
            id: true,
            filter: (i) => EdgeAssign[i] !== "B", // Cannot click boundary
        });

        Selection.addEventListener("click", (e) => {
            // line id="select12", stores 12 into i.
            const i = Number(e.target.id.slice("selected".length));
            CREASER.selectEdge(i, fold, EdgeAssign);
        });

        // Console Summary
        const count = (t) => EdgeAssign.filter(a => a === t).length;
        CLOG.success(`Rendered ${segments.length} edges!`);  
        CLOG.success(`(Mountain: ${count("M")}, Valley: ${count("V")}, Boundary: ${count("B")}, Flat: ${count("F")}, Unassigned: ${count("U")})`);
        CLOG.timeEnd("Rendering Crease Pattern [Left Display]");

        // The guide build pauses regularly, so the crease pattern above and the
        // logs so far appear on screen while the guide is still being worked out.
        const guideSvg = document.getElementById("guideDisplay");
        if (guideSvg) {
            await PRECREASE.render(fold, guideSvg, Vertices, segments, EdgeAssign, colours, widths, pad);
        }
    },

    selected: null,

    selectEdge: (i, fold, EdgeAssign) => {
        // Unhighlight previous selections
        if (CREASER.selected !== null) {
            // left ? right, if left retrieves null stop and return undefined. else, continue and remove classlist.
            document.getElementById(`edges${CREASER.selected}`)?.classList.remove("selected");
        }

        // Click same edge will deselects it
        if (CREASER.selected === i) {
            CREASER.selected = null;
            return;
        }

        // Highlight and log newly selected line 
        const element = document.getElementById(`edges${i}`)
        element.classList.add("selected");
        element.parentNode.appendChild(element); // Move selected line to the end of #edges so it draws on top
        CREASER.selected = i;
        
        const [v1,v2] = fold.edges_vertices[i];
        CLOG.log(`Edge ${i} selected: ${EdgeAssign[i]} | vertices ${v1} -> ${v2}`);

        // Show the step that creases this edge in the guide display
        PRECREASE.goToEdge(i);
    }
};