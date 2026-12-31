// Module Imports
import { CLOG } from "./console.js";
import { CREASER } from "./creaser.js";
import { PRECREASE } from "./precrease.js";

// DOM Element Definition
const DOMS = {
    sidebar: document.getElementById('sidebar'),
    sidebarToggle: document.getElementById('sidebarToggle'),
    clearlog: document.getElementById('clearlog'),
    consolelog: document.getElementById('consolelog'),
    uploadfile: document.getElementById('UploadFile'),
    foldDisplay: document.getElementById('foldDisplay'),
    guideDisplay: document.getElementById('guideDisplay'),
    play: document.getElementById('play'),
    next: document.getElementById('next'),
    previous: document.getElementById('prev'),
    reset: document.getElementById('reset'),
    fileName: document.getElementById('fileName')
};

// Module Setup
CLOG.define_console(DOMS.consolelog);
console.log(DOMS.consolelog);
console.log(CLOG.console);

// Event Listeners
DOMS.sidebarToggle.addEventListener("click", toggleSidebar);
DOMS.clearlog.addEventListener("click", clearLog);
DOMS.uploadfile.addEventListener("change", fileUpload);

// Control Buttons
DOMS.play.addEventListener("click", playPause);
DOMS.next.addEventListener("click", nextStep);
DOMS.previous.addEventListener("click", previousStep);
DOMS.reset.addEventListener("click", resetSteps);

// Keyboard Shortcuts
// Right arrow = next, Left arrow = previous, Space = play/pause, R = reset, C = console log
const SHORTCUTS = {
    ArrowRight: nextStep,
    ArrowLeft:  previousStep,
    " ":        playPause,
    r:          resetSteps,
    R:          resetSteps,  
    c:          toggleSidebar,
    C:          toggleSidebar,
};

// Keys whose browser default (scrolling the page) is blocked even though they have no action
const NO_SCROLL = new Set([" ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

// Listen on window in the capture phase, so this runs before anything else on the page
// (a focused button, the scrollable console log) gets to handle the key.
window.addEventListener("keydown", (e) => {
    // Leave Ctrl/Cmd/Alt combinations alone (e.g. Ctrl+R still reloads the page)
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    // Stop the browser's own behaviour: Space and arrows scroll the page,
    // and Space would also "click" whichever button was clicked last.
    // Done before the repeat check, so a held key doesn't start scrolling either.
    if (NO_SCROLL.has(e.key)) e.preventDefault();

    const action = SHORTCUTS[e.key];
    if (!action) return;

    // Holding Space, R or C down would toggle repeatedly. Arrows may repeat.
    if (e.repeat && [" ", "r", "c"].includes(e.key.toLowerCase())) return;

    action();
}, {capture: true});

// Space on a focused button fires its click on key RELEASE (keyup), separately from keydown.
// Block that too, otherwise Space would play/pause AND click the last clicked button.
window.addEventListener("keyup", (e) => {
    if (e.key === " ") e.preventDefault();
}, {capture: true});

// Control Actions: shared by the buttons and the keyboard shortcuts
function playPause() {
    // Press play while playing pauses it
    if (PRECREASE.timer) return PRECREASE.stop();
    // If finished, start over from the beginning
    if (PRECREASE.current >= PRECREASE.steps.length - 1) PRECREASE.reset();
    PRECREASE.play(1000);
}

function nextStep() {
    PRECREASE.stop();
    PRECREASE.next();
}

function previousStep() {
    PRECREASE.stop();
    PRECREASE.previous();
}

function resetSteps() {
    PRECREASE.reset();
}

function toggleSidebar() {
    DOMS.sidebar.classList.toggle("collapsed");
}

function clearLog() {
    CLOG.clear()
}

function fileUpload() {
    // Access the imported file
    const file = DOMS.uploadfile.files[0];
    if (!file) return; // user cancelation or no file selected
    // Clear console
    CLOG.clear();
    CLOG.status();
    CLOG.log("STARTING FILE IMPORT");
    console.log("pre clog.file");
    CLOG.file(file);
    console.log("finished clog.file");
    
    // Retrieve file extension/type
    const extension = file.name.split(".").pop().toLowerCase();

    // Checks if imported files are in .FOLD format
    if (extension != "fold") {
        CLOG.error(`Imported file ${file.name} is REJECTED. Files must be in FOLD format! `);
        DOMS.uploadfile.value = "";
        return;
    }
    console.log("file accepted")

    // Show the file's name above the displays. title shows the full name on hover if it is cut off.
    DOMS.fileName.textContent = file.name;
    DOMS.fileName.title = file.name;

    CREASER.process(file, DOMS.foldDisplay);
    DOMS.uploadfile.value = "";

}

// Console Log Test
 /* setInterval(() => {
    CLOG.log("Test");
}, 100); */