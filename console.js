export const CLOG = {

    // Enable/Disable Console Logging
    show: true,

    // Storing of Console Log Messages 
    lines: [],

    // main.js will assign DOMs.consolelog to variable
    console: undefined,

    // A single log line that is overwritten instead of appended. Used by CLOG.progress().
    // null means the next CLOG.progress() call creates a new line.
    progressLine: null,

    // Running timers by label: label -> node {label, start, ms, count, children}
    // e.g. {"Total Processing": {label: "Total Processing", start: 5200.4, ms: 0, count: 0, children: [...]}}
    timers: {},

    // Timers currently running, outermost first.
    // A timer started while another one is running becomes its child in the timer tree.
    timerStack: [],

    // main.js to call CLOG.define_console(DOMS.consolelog) to define console
    define_console:(element) => {
        CLOG.console = element;
    },

    scroll: () =>{
        // Scrolls to the bottom of Console Log
        if (CLOG.console) {
            CLOG.console.scrollTop = CLOG.console.scrollHeight;
        }
    },

    display: (str, type = "log") => {
        // str =  message, type =  adds classlist which will change formatting.
        if (!CLOG.console) {
            return;
        }

        const time = new Date().toLocaleTimeString();

        const line = document.createElement("div");
        line.classList.add("logLine", type);

        const timestamp = document.createElement("span");
        timestamp.classList.add("logTime");
        timestamp.textContent = time;

        const message = document.createElement("span");
        message.classList.add("logMessage");
        message.textContent = str;

        line.appendChild(timestamp);
        line.appendChild(message);

        CLOG.console.appendChild(line);

        CLOG.scroll();
    },

    log: (str) => {
        // If Console Logging Disabled don't log
        if (!CLOG.show) {
            return;
        }

        const time = new Date().toLocaleTimeString();

        const message = `${time}: ${str}`;

        // Log message in Browser Console
        console.log(message);

        // Storing Messages
        CLOG.lines.push(message);

        // Display in Sidebar Console
        if (CLOG.console) {
            // Append message into <div id="consolelog">
            CLOG.display(`❖ ${str} ...`, "log");

            // Scroll to latest log
            CLOG.scroll();
        }
    },

    // Shows a progress message on ONE line that is updated in place,
    // so long processes don't flood the console with hundreds of lines.
    // e.g. CLOG.progress("Locating crease lines: 12 / 80")
    progress: (str) => {
        if (!CLOG.show || !CLOG.console) {
            return;
        }

        // First call: create the line and remember it
        if (!CLOG.progressLine) {
            CLOG.display("", "progress");
            CLOG.progressLine = CLOG.console.lastElementChild;
        }

        // Later calls: overwrite the time and message of the same line
        CLOG.progressLine.querySelector(".logTime").textContent = new Date().toLocaleTimeString();
        CLOG.progressLine.querySelector(".logMessage").textContent = `⟳ ${str}`;

        CLOG.scroll();
    },

    // Finish the current progress line. The next CLOG.progress() call starts a fresh line.
    endProgress: () => {
        CLOG.progressLine = null;
    },

    file: (file) => {
        // If Console Logging Disabled or Console undefined return
        if (!CLOG.show || !CLOG.console) {
            return;
        }

        // Log Activity in Browser Console
        console.log("File Uploaded!");
        console.log(file);

        // main.js will handle file = DOMS.uploadfile.files[0];
        const time = new Date().toLocaleTimeString();

        const name = file.name;

        const extension = file.name.split(".").pop().toLowerCase();

        const size = (file.size / 1024).toFixed(2); // Change to KB

        const lastModified = new Date(file.lastModified).toLocaleString();

        // beforeend --> Append Div to be the latest entry to <div id="consolelog">. Essentially means before </div>.
        CLOG.console.insertAdjacentHTML("beforeend",
            `
                <div class="fileLog">

                    <div class="fileLogTitle">
                        <span class="logTime">${time}</span>
                        <span>▣ ${name} uploaded!</span>
                    </div>

                    <table>
                        <tr>
                            <td>Size</td>
                            <td>${size} KB</td>
                        </tr>

                        <tr>
                            <td>File Type</td>
                            <td>.${extension}</td>
                        </tr>

                        <tr>
                            <td>Last Modified</td>
                            <td>${lastModified}</td>
                        </tr>
                    </table>

                </div>
            `
        );

        CLOG.scroll();
    },

    status: () => {

        if (!CLOG.show){
            CLOG.display("CONSOLE LOGGING IS DISABLED", "error");
            CLOG.scroll();
            return;
        }

        CLOG.display("CONSOLE LOGGING IS ENABLED", "success");

        return;
    },

    clear: () => {
        // Empty lines array
        CLOG.lines = [];

        // The progress line is about to be deleted, so forget it
        CLOG.progressLine = null;

        // Timers are NOT cleared, so pressing Clear mid-build doesn't lose a running timer

        // Empty <div id="consolelog"> 
        if (CLOG.console) {
            CLOG.console.innerHTML = "";
        }
    },

    error: (str) => {

        if (!CLOG.show) {
            return;
        }

        const time = new Date().toLocaleTimeString();

        const message = `${time}: ${str}`;

        // Browser console
        console.error(message);

        // Store message
        CLOG.lines.push(message);

        // Sidebar console
        if (CLOG.console) {
            // Apply CSS class
            CLOG.display(`✗ ${str}`, "error");

            CLOG.scroll();
        }
    },

    success: (str) => {

        if (!CLOG.show) {
            return;
        }

        const time = new Date().toLocaleTimeString();

        const message = `${time}: ${str}`;

        console.log(message);

        CLOG.lines.push(message);

        CLOG.display(`✓ ${str}`, "success");
    },

    // ---------------------------------------------------------------------------------------------
    // Timers
    // ---------------------------------------------------------------------------------------------

    // Formats milliseconds as "850.2 ms" or "3.42 s"
    formatTime: (ms) => ms < 1000 ? `${ms.toFixed(1)} ms` : `${(ms/1000).toFixed(4)} s`,

    // Start a timer.
    // performance.now() counts ms since page load. Only the difference between start and end is used,
    // so the page load part cancels out and the result is just the duration.
    // root = true starts a fresh timer tree. Use it for the outermost timer only ("Total Processing"),
    // so unfinished timers from a cancelled upload don't get mixed into the new tree.
    time: (label, root = false) => {
        if (root) CLOG.timerStack = [];
        const parent = CLOG.timerStack.at(-1);

        // Reuse a child with the same label, so a timer run twice (e.g. ReferenceFinder) adds up
        let node = parent?.children.find(c => c.label === label);
        if (!node) {
            node = {label, ms: 0, count: 0, children: []};
            if (parent) parent.children.push(node);
        }
        node.start = performance.now();
        CLOG.timers[label] = node;
        CLOG.timerStack.push(node);
    },

    // Time since CLOG.time(label) was called, without stopping the timer (for live progress text)
    elapsed: (label) => {
        const node = CLOG.timers[label];
        return node ? CLOG.formatTime(performance.now() - node.start) : "";
    },

    // Stop a timer and log how long it took. Returns the duration in ms.
    // Ending the outermost timer also prints the whole timer tree.
    timeEnd: (label) => {
        const node = CLOG.timers[label];
        if (!node) return; // timer was never started
        delete CLOG.timers[label];

        const ms = performance.now() - node.start;
        node.ms += ms;
        node.count++;

        // Take it off the stack, along with any inner timers that never ended (e.g. after an early return)
        const i = CLOG.timerStack.lastIndexOf(node);
        if (i !== -1) {
            for (const n of CLOG.timerStack.splice(i)) {
                if (CLOG.timers[n.label] === n) delete CLOG.timers[n.label];
            }
        }

        const text = `⏱ ${label}: ${CLOG.formatTime(ms)}`;
        console.log(text);
        if (CLOG.show) CLOG.display(text, "timer");

        // Outermost timer finished: show the breakdown
        if (i === 0) CLOG.timerSummary(node);
        return ms;
    },

    // Prints a timer tree, e.g.
    //   Total Processing ................   421.0 ms
    //   ├─ Reading & Validating .........     1.0 ms
    //   ├─ Building Pre-Crease ..........   416.0 ms
    //   │  ├─ Calling ReferenceFinder ...   409.0 ms
    //   │  └─ other (untimed) ...........     7.0 ms
    //   └─ other (untimed) ..............     2.0 ms
    // "other (untimed)" = time inside a timer not covered by any of its child timers.
    timerSummary: (root) => {
        // Root is the outermost timer node like Total process, Building Pre-crease etc.
        const rows = [];
        // Collects one [text, ms] pair per printed line, e.g. ["├─ Reading & Validating", 1.4].
        // Text and times are kept apart so the times can be lined up in one column at the end.

        const walk = (node, prefix, isLast, depth) => {
            // A recursive function: it handles one node, then calls itself for each child.
            //   node   -> the timer being printed now
            //   prefix -> the vertical bars and spaces inherited from the parents ("│  ", "   ")
            //   isLast -> is this the last child of its parent? Decides └─ vs ├─
            //   depth  -> 0 for the root, 1 for its children, 2 for grandchildren...

            const branch = depth === 0 ? "" : prefix + (isLast ? "└─ " : "├─ ");
            // The tree drawing in front of the name.
            // Root: nothing. Others: the parents' prefix, then └─ if last child, ├─ otherwise.

            const name = node.label + (node.count > 1 ? ` (×${node.count})` : "");
            // The label, plus "(×3)" if this timer ran more than once (e.g. ReferenceFinder).

            rows.push([branch + name, node.ms]);
            // Save this line. node.ms is the total time, already summed over all runs.
            // Only timers that actually finished, plus the time not covered by any of them

            const kids = node.children.filter(c => c.count > 0);
            // Child timers that actually finished at least once.
            // A timer started but skipped by an early return has count 0, so it is left out.
            if (kids.length > 0) {
                // Only nodes with children get an "other" row (a leaf has nothing to compare with).
                const other = node.ms - kids.reduce((t, c) => t + c.ms, 0);
                // reduce adds up all the children's times (t is the running total, starting at 0).
                // Parent time minus children's time = time spent in the parent outside any child timer.
                if (other >= 0.5) kids.push({label: "other (untimed)", ms: other, count: 1, children: []});
                // Add it as a fake child, if it's at least 0.5 ms (smaller is just noise).
                // It goes on the end of kids, so it always prints last. kids is a copy made by filter,
                // so the real node.children is not changed.
            }
            const childPrefix = depth === 0 ? "" : prefix + (isLast ? "   " : "│  ");
            // The prefix the children will inherit.
            // If this node is the last child (└─), nothing continues below it, so add spaces.
            // Otherwise more siblings follow, so add a vertical bar │ to connect down to them.
            // The root's children get no prefix at all.

            kids.forEach((c, k) => walk(c, childPrefix, k === kids.length - 1, depth + 1));
            // Visit each child: c is the child, k is its position.
            // k === kids.length - 1 is true only for the last one, so only it gets └─.
        };
        walk(root, "", true, 0);
        // Start at the root with no prefix. After this, rows holds every line, top to bottom.

        // Line the times up in one column
        const width = Math.max(...rows.map(([n]) => n.length)) + 3;
        // Length of the longest line's text, plus 3 so even it gets some dots.
        // ...  spreads the array of lengths into separate arguments, since Math.max takes numbers, not an array.
        const text = rows
            .map(([n, ms]) => `${n} ${".".repeat(width - n.length)} ${CLOG.formatTime(ms).padStart(9)}`)
            // For each row: the text, then enough dots to reach the same width as the max width,
            // then the time padded on the left to 9 characters, so all times end in the same column.
            .join("\n");
            // Glue all lines into one string, one per line.

        console.log(text);
        // Print the tree in the browser console.

        if (!CLOG.show || !CLOG.console) return;
        // Stop here if logging is disabled or there's no sidebar console to draw in.

        const pre = document.createElement("pre");
        // <pre> keeps spaces and line breaks exactly as written, which the tree needs.
        // A normal <div> would collapse the spaces and break the alignment.
        // <pre> HTML element represents preformatted text that is displayed exactly as written in the source file.

        pre.classList.add("timerTree");
        // For the CSS: monospace font, colour, indent.
        // Monospace matters because every character must be the same width for columns to line up.

        pre.textContent = text;
        // textContent (not innerHTML) puts the text in as plain text, so labels can't be read as HTML.

        CLOG.console.appendChild(pre);
        // Add it to the bottom of the sidebar console.
        
        CLOG.scroll();
        // Scroll down so it's visible.
    },

};