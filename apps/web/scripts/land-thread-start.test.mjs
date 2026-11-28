/*
 * The day thread starts at its first stop (`components/land/sections/home/thread-client.tsx`, owner
 * 28 Nov; ui.md 5g.11 "Loop"). It used to start its round with only the top of its stops showing
 * (the in-view rule on a short box) and reset only when wholly off screen, so a visitor met it part
 * way (17:05) and clipped at the window's edge; and with the thread on screen at load, its line was
 * hidden after hydration and drawn again. Now it holds at the first stop until the whole player is in
 * view (`useDemoInView(ref, { whole: true })`, `meetsWholeView`), and the first-view pass settles a
 * line that is already on screen (`data-ld-settle`). The player is rendered by the real React server
 * renderer (the .tsx is compiled with TypeScript's JSX transform on load).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import ts from "typescript";

import "../../../tools/scripts/ts-resolve.mjs";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(web, p), "utf8");

registerHooks({
  load(url, ctx, next) {
    if (!url.startsWith("file:") || !url.endsWith(".tsx")) return next(url, ctx);
    const js = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
      },
      fileName: fileURLToPath(url),
    }).outputText;
    return { format: "module", source: js, shortCircuit: true };
  },
});

const { createElement: h } = await import("react");
const { renderToString } = await import("react-dom/server");
const { ThreadPlayer } = await import(
  pathToFileURL(resolve(web, "components/land/sections/home/thread-client.tsx")).href
);
const { meetsWholeView, meetsInView, WHOLE_VIEW_RATIO } = await import(
  pathToFileURL(resolve(web, "components/land/kit/in-view.ts")).href
);

const stop = (key, time, title) => ({
  key,
  time,
  title,
  who: `${title} who`,
  label: `${title} label`,
  body: `${title} body`,
});
const STOPS = [
  stop("signup", "09:12", "Sign-up"),
  stop("checkin", "15:00", "Check-in"),
  stop("register", "17:05", "Attendance"),
];
const LABELS = {
  list: "The day, stop by stop",
  previous: "Previous",
  next: "Next",
  previousStop: "Previous: {name}",
  nextStop: "Next: {name}",
  count: "{n} of {total}",
};

describe("the day thread: first look", () => {
  const html = renderToString(
    h(ThreadPlayer, { stops: STOPS, labels: LABELS, groupLabel: "The day" }),
  );
  const player = /<div[^>]*class="h3t"[^>]*>/.exec(html)?.[0] ?? "";

  it("opens on the first stop, the line at its start, before anything has been seen", () => {
    const current = [...html.matchAll(/aria-current="step"/g)];
    assert.equal(current.length, 1);
    assert.ok(html.indexOf('aria-current="step"') < html.indexOf("15:00"));
    assert.match(player, /--p:0[;"]/);
    assert.match(html, /Sign-up body/);
    assert.doesNotMatch(html, /Attendance body/);
    assert.doesNotMatch(player, /data-seen/);
    assert.doesNotMatch(player, /data-play/);
  });

  it("asks the first-view pass to settle its line when it is already on screen", () => {
    assert.match(player, /data-ld-settle=""/);
    const motion = read("components/land/kit/motion-client.tsx");
    assert.match(motion, /querySelectorAll\("\[data-ld-settle\]:not\(\[data-ld-settled\]\)"\)/);
    assert.match(motion, /el\.setAttribute\("data-ld-settled", ""\)/);
    for (const css of [read("styles/land/home.css"), read("styles/land/phone/home.css")]) {
      // the hidden start state and the draw never apply to a settled line
      assert.match(css, /\.h3t:not\(\[data-seen\], \[data-ld-settled\]\)/);
      assert.match(css, /\.h3t\[data-seen\]:not\(\[data-ld-settled\]\)/);
      assert.doesNotMatch(css, /\.h3t:not\(\[data-seen\]\) /);
    }
  });

  it("holds at the first stop until the whole player is in view", () => {
    const src = read("components/land/sections/home/thread-client.tsx");
    assert.match(src, /useDemoInView\(box, \{ whole: true \}\)/);
    const hook = read("components/land/kit/in-view.ts");
    assert.match(hook, /demoRunning\(\{[^}]*\}\) && \(!whole \|\| wholeIn\)/);
  });
});

describe("the whole-view rule", () => {
  it("is not met while only the top of a short player peeks in (the old start)", () => {
    // the desktop player is about 250 px: the in-view rule starts at 63 px, the whole rule does not
    assert.equal(meetsInView(63, 250), true);
    assert.equal(meetsWholeView(63, 250, 900), false);
    assert.equal(meetsWholeView(249.5, 250, 900), true, "1 px of rounding");
    assert.equal(meetsWholeView(250, 250, 900), true);
    assert.equal(meetsWholeView(0, 250, 900), false);
  });

  it("asks a player taller than the window to fill three quarters of it", () => {
    // the phone list is about 710 px on a 660 px window
    assert.equal(WHOLE_VIEW_RATIO, 0.75);
    assert.equal(meetsWholeView(300, 710, 660), false);
    assert.equal(meetsWholeView(495, 710, 660), true);
  });
});
