import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  dropIndex,
  isAddLabel,
  nextCardPos,
} from "../../src/functions/marketing/live-frame-board.function.ts";
import {
  frameScreens,
  swapRootClass,
} from "../../src/functions/marketing/live-frame-flows.function.ts";
import { LIVE_FRAME_REELS } from "../../src/functions/marketing/live-frame-reels.function.ts";
import {
  FRAME_WORDS_EN,
  frameWords,
} from "../../src/functions/marketing/live-frame-words.function.ts";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const SHOTS = new Set([
  "modules/staff-photos-1",
  "modules/staff-photos-2",
  "modules/staff-photos-3",
  "roles/solo-1",
  "roles/athlete-goals",
  "sports/console-a",
  "sports/console-b",
]);
const has = (k) => SHOTS.has(k);

describe("frameScreens: the screens of a frame", () => {
  it("a phone that is one of a numbered series is that series, in order", () => {
    const f = frameScreens("modules/staff-photos-1", has, true, {});
    assert.deepEqual(f?.screens, [
      "modules/staff-photos-1",
      "modules/staff-photos-2",
      "modules/staff-photos-3",
    ]);
    assert.equal(f?.index, 0);
    assert.equal(f?.autoplay, false);
    // a page that shows the second screen first still gets the whole series
    assert.equal(frameScreens("modules/staff-photos-2", has, true, {})?.index, 1);
  });

  it("a console frame, a lone screen and a name without a number are not flows by themselves", () => {
    assert.equal(frameScreens("modules/staff-photos-1", has, false, {}), null);
    assert.equal(frameScreens("roles/solo-1", has, true, {}), null);
    assert.equal(frameScreens("roles/athlete-goals", has, true, {}), null);
  });

  it("the registry names a flow of differently named shots, and may make it play on its own", () => {
    const registry = {
      "sports/console-a": { screens: ["sports/console-b", "sports/missing"], autoplay: true },
    };
    const f = frameScreens("sports/console-a", has, false, registry);
    assert.deepEqual(f?.screens, ["sports/console-a", "sports/console-b"]);
    assert.equal(f?.autoplay, true);
    // an entry whose screens do not exist is no flow
    assert.equal(
      frameScreens("sports/console-b", has, false, { "sports/console-b": { screens: ["x/y"] } }),
      null,
    );
  });

  it("autoplay of a series is asked on its first screen", () => {
    const registry = { "modules/staff-photos-1": { autoplay: true } };
    assert.equal(frameScreens("modules/staff-photos-3", has, true, registry)?.autoplay, true);
  });
});

describe("tabs as reels (ui.md R2 to R6; the lead's ruling of 19 Nov: the registry lists the tab rows)", () => {
  const core = read("src/components/land/kit/live-frame-client.ts");
  const css = read("src/styles/land/live-frame.css");

  it("the registry is not empty and every name is a captured shot with a row of tabs", () => {
    assert.ok(LIVE_FRAME_REELS.size >= 1, "the reel registry lists the tab rows");
    for (const name of LIVE_FRAME_REELS) {
      const file = new URL(
        `../../src/constants/marketing/live-shots/generated/${name}.constant.ts`,
        import.meta.url,
      );
      let src = "";
      try {
        src = readFileSync(file, "utf8");
      } catch {
        assert.fail(`${name} is in the reel registry but is not a captured shot`);
      }
      assert.match(src, /class=\\?"tabs(?: |\\?")/, `${name} has no tab row`);
    }
  });

  it("follows the standard: dwell, loop, at most six tabs, stop for good, pauses, reduced motion", () => {
    assert.match(core, /const DWELL_MS = 4500/);
    assert.match(core, /const DWELL_LONG_MS = 7000/);
    assert.match(core, /const LONG_WORDS = 25/);
    assert.match(core, /const REEL_MIN = 2/);
    assert.match(core, /const REEL_MAX = 6/);
    // the line ends, the next tab opens, and it loops (the modulo)
    assert.match(core, /e\.animationName !== "ld-fc-line"/);
    assert.match(core, /all\[\(at \+ 1\) % all\.length\]/);
    // R4: a tap or a key stops it for good; the pointer over it, focus inside it, off screen and a
    // hidden page pause it
    assert.match(core, /const stopReel = /);
    assert.match(core, /box\.addEventListener\("pointerdown", stop/);
    assert.match(core, /touch\(\);\s*stopReel\(st\);/);
    assert.match(core, /!r\.hover &&\s*!r\.inside &&\s*!document\.hidden/);
    assert.match(core, /r\.visible/);
    // R5: nothing plays under reduced motion
    assert.match(
      core,
      /if \(reduce\.matches \|\| !st\.shot \|\| !LIVE_FRAME_REELS\.has\(st\.shot\)\) return false/,
    );
    assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{\s*\.ld-fc-reel \.axl/);
    // R6: real tablist, tab, tabpanel, linked; no live announcement of an automatic change
    assert.match(core, /panel\.setAttribute\("role", "tabpanel"\)/);
    assert.match(core, /tab\.setAttribute\("aria-controls", panel\.id\)/);
    assert.doesNotMatch(core, /aria-live/);
    // the line is never the only sign: the board's own heavier open tab stays (we only tone the mark)
    assert.match(
      css,
      /ld-fc-reel:not\(\.ld-fc-reel-off\) \.axl \[role="tab"\]\[aria-selected="true"\] \{\s*border-bottom-color/,
    );
    // the content changes with a short fade and lift of about 0.28 s
    assert.match(css, /animation: ld-fc-swap 280ms/);
    assert.match(css, /@keyframes ld-fc-swap \{\s*from \{\s*opacity: 0\.35;\s*translate: 0 6px;/);
  });
});

describe("swapRootClass", () => {
  it("keeps axl and the mode word, changes the board's scope class", () => {
    assert.equal(swapRootClass("axl dark lvs1", { rootClass: "lvs4" }), "axl dark lvs4");
    assert.equal(swapRootClass("axl  lvs2", { rootClass: undefined }), "axl");
  });
});

describe("frameWords", () => {
  it("falls back to English key by key", () => {
    assert.deepEqual(frameWords(null), FRAME_WORDS_EN);
    const w = frameWords({ hint: "Exemple", close: "  " });
    assert.equal(w.hint, "Exemple");
    assert.equal(w.close, FRAME_WORDS_EN.close);
  });
  it("has the labels the owner named", () => {
    assert.equal(FRAME_WORDS_EN.console, "Example of the console");
    assert.match(FRAME_WORDS_EN.hint, /nothing here is saved or sent/i);
  });
});

describe("the frame layer keeps the owner's rules (source pins)", () => {
  const core = read("src/components/land/kit/live-frame-client.ts");

  it("local state only: no network call, no storage, nothing sent", () => {
    for (const bad of [
      /\bfetch\(/,
      /XMLHttpRequest/,
      /sendBeacon/,
      /WebSocket/,
      /EventSource/,
      /localStorage/,
      /sessionStorage/,
      /indexedDB/,
      /document\.cookie/,
    ]) {
      assert.doesNotMatch(core, bad, `live-frame-client.ts must not use ${bad}`);
    }
    // the only thing it loads is the next screen of the phone's own series, from the shot index, and
    // the index itself (602 chunk references) is loaded lazily by a frame that may be a flow: a page
    // without one never imports it
    assert.match(core, /st\.shots\?\.\[/);
    assert.match(core, /import\("@\/src\/constants\/marketing\/live-shots"\)/);
    assert.doesNotMatch(
      core,
      /import \{[^}]*LIVE_SHOTS[^}]*\} from "@\/lib\/marketing\/live-shots"/,
    );
    assert.match(
      core,
      /Object\.hasOwn\(LIVE_FRAME_FLOWS, name\) \|\| \(phone && \/-\\d\+\$\/\.test\(name\)\)/,
    );
  });

  it("a self-playing frame: 4 s, stops on touch, resumes after 8 s, none under reduced motion", () => {
    assert.match(core, /const AUTO_MS = 4000/);
    assert.match(core, /const IDLE_MS = 8000/);
    assert.match(core, /reduce\.matches/);
    assert.match(core, /inEnterBand\(/);
    for (const ev of ["pointerdown", "wheel", "focusin", "keydown"]) {
      assert.ok(core.includes(`"${ev}"`), `a ${ev} inside the frame counts as a touch`);
    }
    // one timer for the page
    // one timer for the page: two places may start it (a reel or flow, a change), both guarded by `!timer`
    assert.equal((core.match(/setInterval\(/g) ?? []).length, 2);
    assert.equal((core.match(/!timer\)/g) ?? []).length, 2);
  });

  it("the frame is a labelled region and its controls are real buttons", () => {
    assert.match(core, /box\.setAttribute\("role", "region"\)/);
    assert.match(core, /document\.createElement\("button"\)/);
    assert.match(core, /b\.type = "button"/);
    assert.match(core, /if \(tabs\) group\.setAttribute\("role", "tablist"\)/);
    // a tablist owns only tabs: a non-tab child is presentational (axe aria-required-children)
    assert.match(core, /child\.setAttribute\("role", "presentation"\)/);
    // review fixes: the board's own label and radiogroup role stay; a radio is checked, not pressed;
    // the frame's own box is not a group of options (controls keep working after a screen swap)
    assert.match(core, /if \(!group\.getAttribute\("aria-label"\)\)/);
    assert.match(core, /group\.getAttribute\("role"\) !== "radiogroup"/);
    assert.equal((core.match(/getAttribute\("role"\) === "radio"/g) ?? []).length, 2);
    assert.match(core, /\[data-ld-fc\]:not\(\[data-ld-frame\]\)/);
    assert.match(core, /"role", "switch"/);
  });

  it("review fixes: phones, scrollers, pruning and pressable classes", () => {
    // a phone is a frame whose phone screen fills it, a console with a phone preview is not one
    assert.match(core, /screen\.offsetWidth - fr\.offsetWidth < 8/);
    // only a phone's page scrolls inside its frame, never the screen root
    assert.match(core, /if \(!st\.phone\) return 0;/);
    // a frame that left the page is forgotten
    assert.match(core, /if \(st\.box\.isConnected\) continue;/);
    // the swap follows the new board and keeps the focus
    assert.match(core, /st\.box\.style\.aspectRatio/);
    assert.match(core, /focus\(\{ preventScroll: true \}\)/);
    // what the captured CSS styles as pressable answers a press
    for (const cls of [
      ".li",
      ".cbx",
      ".radio",
      ".choice",
      ".acard",
      ".ev",
      ".drop",
      ".tabbar > *",
    ]) {
      assert.ok(core.includes(cls), `${cls} is a pressable class of a frame`);
    }
    assert.ok(core.includes(".sel,"), ".sel (a select-like field) answers a press");
    // a field that looks typeable takes typing in place, local only; a single-line one ignores Enter
    assert.match(core, /querySelectorAll<HTMLElement>\("\.input"\)/);
    assert.match(core, /contentEditable = "plaintext-only"/);
    assert.match(core, /setAttribute\("role", "textbox"\)/);
    assert.match(core, /e\.key === "Enter" && !typing\.classList\.contains\("area"\)/);
    assert.match(read("src/styles/land/live-frame.css"), /\[data-ld-fc-input\] \{\s*cursor: text;/);
    assert.match(core, /\[role='button'\], \[data-href\]/);
    assert.match(core, /box\.classList\.add\("ld-fc-top"\)/);
  });

  it("safe demo (landing-revamp's spec): a changed frame goes back to its first state after 20 s idle", () => {
    assert.match(core, /const IDLE_RESET_MS = 20_000/);
    // what a visitor changes marks the frame dirty: an option, a switch, a drawer, a screen, a field
    assert.match(core, /if \(byPerson\) markDirty\(st\)/);
    assert.match(core, /markDirty\(st\);\s*return;/); // the switch
    assert.match(core, /markDirty\(st\);\s*close\.focus\(\)/); // the drawer
    assert.match(core, /if \(focus\) markDirty\(st\)/); // a phone screen
    assert.match(core, /closest\("\[data-ld-fc-input\]"\)\) markDirty\(st\)/); // typing
    // the reel's own advance is not a visitor's change
    assert.match(core, /choose\(st, next, false\)/);
    // one page timer does the reset, also under reduced motion (the early return comes after it)
    const tickBody = core.slice(core.indexOf("function tick()"));
    assert.ok(
      tickBody.indexOf("IDLE_RESET_MS") <
        tickBody.indexOf("if (reduce.matches || document.hidden) return;"),
      "the idle reset runs before the reduced-motion / hidden-page return",
    );
    // the reset restores choices, lists, switches, fields, the drawer, the note and the first screen
    for (const part of [
      "closeDrawer(st, false)",
      "first.switches",
      "first.inputs",
      "first.groups",
      "go(st, first.flowIndex, false)",
    ]) {
      assert.ok(core.includes(part), `resetFrame restores ${part}`);
    }
  });

  it("safe demo: a pointer only where the frame responds", () => {
    const css = read("src/styles/land/live-frame.css");
    assert.match(css, /\.axl \[data-ld-fc-loose\] \{\s*cursor: default;/);
    assert.doesNotMatch(css, /\.axl \[data-ld-fc-loose\],\s*\.axl tr/);
    assert.match(css, /\.axl:has\(~ \.ld-fc-nav\) \[data-ld-fc-loose\] \{\s*cursor: pointer;/);
  });

  it("a frame inside a link, a menu or a dialog stays inert", () => {
    assert.match(core, /const SKIP_HOST =\s*"a, button, \[role='link'\], \.ld-mega, dialog/);
    assert.match(core, /box\.closest\(SKIP_HOST\)/);
  });

  it("is started with the page's motion runtime, outside the reduced-motion guard", () => {
    const rt = read("src/components/land/kit/motion-client.tsx");
    assert.match(rt, /stopFrames = startLiveFrames\(/);
    assert.match(rt, /startLiveFrames\(frameWords, frameLocale\)/);
    const shot = read("src/components/land/kit/live-shot.tsx");
    // the frame knows its shot by the attribute `LiveShot` already writes (no second attribute)
    assert.match(shot, /data-shot=\{base\}/);
    assert.match(read("src/components/land/kit/live-frame-client.ts"), /box\.dataset\.shot/);
  });

  it("styles use logical properties and a zero-specificity reset", () => {
    const css = read("src/styles/land/live-frame.css");
    assert.match(css, /:where\(\.axl\) :where\(button\[data-ld-fc-i\]/);
    assert.doesNotMatch(
      css,
      /(?:margin|padding|border)-(?:left|right)|(?:^|[\s;{])(?:left|right):/m,
    );
    assert.match(css, /inline-size: 44px;\s*block-size: 44px;/);
    assert.match(read("src/styles/globals.css"), /@import "\.\/land\/live-frame\.css";/);
    // rows an option moves do not replay their entrance (it plays once per visit)
    assert.match(css, /\.axl \.ld-fc-swap \* \{\s*animation: none !important;/);
  });
});

describe("boards and add-forms: the pure rules", () => {
  it("an Add button is one whose label starts with Add, New, Create or Invite (or the Arabic)", () => {
    for (const ok of [
      "Add",
      "+ Add athlete",
      "New session",
      "Create invoice",
      "Invite coach",
      "إضافة لاعب",
      "أضف موعدًا",
      "دعوة مدرب",
    ])
      assert.equal(isAddLabel(ok), true, ok);
    for (const no of ["Address book", "Newsletter", "Save", "Cancel", "Padding", "Invited by", ""])
      assert.equal(isAddLabel(no), false, no);
  });

  it("a lifted card moves a column with left and right (swapped in a right-to-left screen) and a place with up and down", () => {
    const sizes = [3, 2, 0];
    assert.deepEqual(nextCardPos({ col: 0, at: 2 }, "ArrowRight", sizes, false), { col: 1, at: 2 });
    assert.deepEqual(nextCardPos({ col: 1, at: 2 }, "ArrowRight", sizes, false), { col: 2, at: 0 });
    assert.deepEqual(nextCardPos({ col: 0, at: 0 }, "ArrowLeft", sizes, false), { col: 0, at: 0 });
    assert.deepEqual(nextCardPos({ col: 1, at: 0 }, "ArrowRight", sizes, true), { col: 0, at: 0 });
    assert.deepEqual(nextCardPos({ col: 1, at: 1 }, "ArrowDown", sizes, false), { col: 1, at: 2 });
    assert.deepEqual(nextCardPos({ col: 1, at: 2 }, "ArrowDown", sizes, false), { col: 1, at: 2 });
    assert.deepEqual(nextCardPos({ col: 1, at: 1 }, "ArrowUp", sizes, false), { col: 1, at: 0 });
    assert.deepEqual(nextCardPos({ col: 1, at: 1 }, "a", sizes, false), { col: 1, at: 1 });
  });

  it("a card dropped at a height goes after every card whose middle is above it", () => {
    assert.equal(dropIndex([100, 200, 300], 50), 0);
    assert.equal(dropIndex([100, 200, 300], 250), 2);
    assert.equal(dropIndex([100, 200, 300], 999), 3);
    assert.equal(dropIndex([], 10), 0);
  });

  it("the new words exist in English and the layer uses them", () => {
    for (const k of [
      "addForm",
      "addName",
      "addSubmit",
      "addCancel",
      "addEmpty",
      "cardRole",
      "cardLift",
      "cardMoved",
      "cardDrop",
      "cardBack",
    ])
      assert.ok(FRAME_WORDS_EN[k], k);
    const src = read("src/components/land/kit/live-frame-client.ts");
    for (const s of [
      "openAdd",
      "addItem",
      "cardKey",
      "startDrag",
      "data-ld-fc-card",
      "data-ld-fc-add",
      "data-ld-fc-added",
    ])
      assert.ok(src.includes(s), s);
    // the idle reset takes added items away and puts every card back
    assert.match(src, /querySelectorAll\("\[data-ld-fc-added\]"\)/);
    assert.match(src, /first\.cards/);
  });
});
