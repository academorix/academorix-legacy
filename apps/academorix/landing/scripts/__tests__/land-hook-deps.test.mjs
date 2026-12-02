/*
 * Hook dependency fixes (oxlint react/exhaustive-effect-dependencies, react/memo-dependencies) that
 * change no behaviour by construction. Each case reads the component source and proves the
 * dependency that was added is stable (a `useCallback` with no dependencies, or a `useRef`), so the
 * effect or memo it joins fires exactly when it did before.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(resolve(web, "src", "components", "land", "sections", p), "utf8");

test("sport stage: follow and stop are stable callbacks, so the wipe effect and the context keep their timing", () => {
  const src = read("home/sport-cards-client.tsx");
  // The stage no longer keeps a timers ref (the progress line and the wipe's two halves drive it, on
  // the kit's in-view rule), so the stable callbacks that join dependency lists are `follow` and
  // `stop`. `follow` only touches the shelf ref, the window and the row's own scroll: no
  // dependencies, one identity for the life of the component.
  const follow =
    /const follow = useCallback\(\(i: number, instant = false\) => \{([\s\S]*?)\n {2}\}, \[\]\);/.exec(
      src,
    );
  assert.ok(follow, "follow is a useCallback with no dependencies");
  assert.doesNotMatch(follow[1], /\bset[A-Z]\w*\(|\bindex\b|\bon\b/, "follow reads no state");
  assert.match(src, /const box = useRef<HTMLDivElement>\(null\);/);
  // `stop` only calls state setters: stable too.
  assert.match(
    src,
    /const stop = useCallback\(\(\) => \{\n\s+setOn\(false\);\n\s+setWipe\(null\);\n\s+\}, \[\]\);/,
  );
  // the leave handler reads `on` through a ref, so the in-view hook gets no changing dependency
  assert.match(src, /const onRef = useRef\(on\);/);
  assert.match(src, /if \(!onRef\.current\) return;/);
  // the wipe effect and the stage context list them
  assert.match(src, /\}, \[wipe, keys, follow\]\);/);
  assert.match(src, /\[keys, index, back, wipe, on, demo\.running, stop\],/);
});

test("trust maps: focusPop and closeBtn are refs (stable), so the focus effect still runs on `pinned` only", () => {
  for (const f of ["trust/hero-map.tsx", "trust/residency-map.tsx"]) {
    const src = read(f);
    assert.match(src, /const closeBtn = useRef<HTMLButtonElement>\(null\);/, f);
    assert.match(src, /const focusPop = useRef\(false\);/, f);
    assert.match(
      src,
      /if \(focusPop\.current && pinned\) \{\n\s+focusPop\.current = false;\n\s+closeBtn\.current\?\.focus\(\);\n\s+\}\n\s+\}, \[pinned, focusPop, closeBtn\]\);/,
      f,
    );
  }
});
