import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

/*
 * The new shell after its self-opening overlays (the owner's 27 Nov report: "nothing on the page is
 * clickable"). A modal's lock (inert and aria-hidden outside it, React Aria's ariaHideOutside) lasts
 * exactly as long as the modal is mounted, so each self-opening dialog must unmount when it ends, the
 * tour must never be modal, and no console code may lock the page by hand.
 */

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const SRC = new URL("../../../../", import.meta.url);

/** Every console source file, tests left out. */
function sources(): { file: string; text: string }[] {
  return readdirSync(SRC, { recursive: true })
    .map(String)
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.includes("node_modules"))
    .map((file) => ({ file, text: readFileSync(new URL(file, SRC), "utf8") }));
}

describe("no page lock outlives a self-opening overlay", () => {
  it("no console code sets inert, aria-hidden or pointer-events on the page by hand", () => {
    const lock = [
      /\b(body|documentElement)\b[^;\n]*\.(inert\b|style\.pointerEvents)/,
      /setAttribute\(\s*["']inert["']/,
      /\.inert\s*=[^=]/,
      /\b(body|documentElement)\b[^;\n]*setAttribute\(\s*["']aria-hidden["']/,
    ];
    const found = sources().filter(({ text }) => lock.some((re) => re.test(text)));
    assert.deepEqual(
      found.map((f) => f.file),
      [],
    );
  });

  it("the first-visit story is mounted only while it plays, and its end unmounts it", () => {
    const host = read("../../story-host.tsx");
    assert.match(host, /\{active && storyCopy \? \(/);
    assert.match(
      host,
      /const onEnd = \(end: StoryEnd\) => \{\s*if \(!active\) return;\s*const \{[^}]*\} = active;\s*setActive\(null\);/,
    );
    assert.match(read("../../story-dialog.tsx"), /<Modal\.Backdrop\s+isOpen\b/);
  });

  it("What's new is mounted only while it shows, and the new shell does not mount it", () => {
    const note = read("../../whats-new.tsx");
    assert.match(note, /if \(!note\) return null;/);
    const shell = read("../console-shell-v2.tsx");
    assert.ok(!/WhatsNewHost|LogoHandover/.test(shell), "the new shell has the rail card instead");
  });

  it("the welcome tour is never modal and its spotlight lets every press through", () => {
    const player = read("../../../../walkthroughs/guide-player.tsx");
    assert.ok(!/\bModal\b|\binert\b/.test(player), "the guide bubble is not a modal");
    // A non-modal dialog: it says so, and nothing outside it is hidden or locked.
    assert.match(player, /aria-modal=\{inline \? undefined : false\}/);
    assert.match(
      read("../../ui-tools/spotlight.tsx"),
      /aria-hidden className="pointer-events-none fixed inset-0/,
    );
  });

  it("the page is inert only while a record page covers it", () => {
    const outlet = read("../page-outlet.tsx");
    assert.match(outlet, /const hidden = \(outlet\?\.active \?\? 0\) > 0;/);
    assert.match(outlet, /inert=\{hidden \|\| undefined\}/);
  });
});
