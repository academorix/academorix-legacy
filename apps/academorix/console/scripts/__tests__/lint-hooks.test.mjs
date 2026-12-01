#!/usr/bin/env node
/*
 * Lint pass, group 2 (react/refs, react/exhaustive-effect-dependencies, react/set-state-in-effect),
 * pinned from the sources: a ref is read or written in an effect or a handler, never while
 * rendering; an effect lists what it reads; a value that follows a prop is derived while rendering
 * and not copied into state by an effect. The panel memory and the work rail pin keep their meaning
 * (`website-w17-memory.test.mjs`, `website-focus.test.mjs` and `work-surface.test.mjs` pin the rest).
 * Part of `pnpm test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p) => readFileSync(new URL(`../../src/components/${p}`, import.meta.url), "utf8");

/** Every line of `src` that assigns to `<name>.current` (a ref write). */
const refWrites = (src, name) =>
  src.split("\n").filter((l) => new RegExp(`\\b${name}\\.current = `).test(l));

test("the panel memory follows the latest render through an effect, not by writing refs while rendering", () => {
  const src = read("website/use-editor-panel-memory.ts");
  assert.match(
    src,
    /useEffect\(\(\) => \{\s*startRef\.current = start;\s*endRef\.current = end;\s*currentRef\.current = current;\s*\}\);/,
  );
  assert.match(src, /useEffect\(\(\) => \{\s*write\.current = \(text\) => \{/);
  // The ref sync effects come before the effects that read the refs.
  assert.ok(src.indexOf("startRef.current = start;") < src.indexOf("applied.current = true;"));
  assert.ok(src.indexOf("write.current = (text)") < src.indexOf("write.current(json)"));
  // No bare top-level (two-space) assignment to these refs remains in the hook body.
  for (const name of ["startRef", "endRef", "currentRef", "write"])
    for (const line of refWrites(src, name))
      assert.match(line, /^\s{4,}/, `${name}.current is not written at the hook's top level`);
});

test("the publish refusal keeps the latest saved version through an effect", () => {
  const src = read("website/use-publish-refusal.tsx");
  assert.match(src, /useEffect\(\(\) => \{\s*current\.current = \{ version, saved \};\s*\}\);/);
  assert.ok(
    src.indexOf("current.current = { version, saved }") < src.indexOf("const w = waiting.current"),
  );
  assert.match(src, /await retry\(current\.current\.version\);/);
});

test("the policy toolbar's tools carry the edit, and only a press reads the text box", () => {
  const src = read("website/policy-text-field.tsx");
  assert.equal((src.match(/make: \(v: string, f: number, to: number\)/g) ?? []).length, 4);
  assert.match(src, /onPress=\{\(\) => apply\(x\.make\)\}/);
  assert.doesNotMatch(src, /run: \(\) =>/);
  for (const marker of ['"### "', '"- "', '"**", "**"', '"](https://)"'])
    assert.ok(src.includes(marker), `the ${marker} marker is still written`);
});

test("a download block remembers the file it had as state, not as a ref written in render", () => {
  const src = read("website/editor-downloads.tsx");
  assert.match(
    src,
    /const \[had, setHad\] = useState<string \| null>\(s\.file\?\.key \?\? null\);/,
  );
  assert.match(src, /if \(s\.file && had !== s\.file\.key\) setHad\(s\.file\.key\);/);
  assert.match(
    src,
    /const gone = !s\.file && had \? files\.find\(\(f\) => f\.key === had\) : undefined;/,
  );
  assert.doesNotMatch(src, /\bhad\.current\b/);
});

test("the memory's save effect reads the `ready` state it lists, and it still waits for the saved choice", () => {
  const src = read("website/use-editor-panel-memory.ts");
  assert.match(
    src,
    /if \(!ready \|\| json === lastSaved\.current\) \{\s*pending\.current = null;\s*if \(ready\) writeUnsent\(false\);/,
  );
  assert.match(src, /\}, \[json, ready, editable\]\);/);
  // `ready` turns true in the same effect that marks the saved choice applied.
  assert.match(
    src,
    /applied\.current = true;\s*const pref = parseEditorPanels\(loadedValue\);\s*setReady\(true\);/,
  );
});

test("the resend countdown reads the clock inside its effect, so it lists only the code it depends on", () => {
  const src = read("website/widgets/confirm-its-you.tsx");
  assert.match(src, /if \(!sent \|\| sent\.resendAt <= Date\.now\(\)\) return;/);
  assert.match(
    src,
    /setNow\(Date\.now\(\)\);\s*if \(Date\.now\(\) >= sent\.resendAt\) window\.clearInterval\(id\);/,
  );
  assert.match(src, /\}, \[sent\]\);/);
});

test("the work rail derives its state from the change while rendering, and keeps its timer in an effect", () => {
  const src = read("platform/work-surface/work-rail.tsx");
  // The pin is read again for a different person, set from the key change itself.
  assert.match(
    src,
    /const \[pinKey, setPinKey\] = useState\(key\);\s*if \(pinKey !== key\) \{\s*setPinKey\(key\);\s*setPinnedState\(readPinned\(key\)\);/,
  );
  assert.doesNotMatch(src, /useEffect\(\(\) => setPinnedState\(/);
  // A new page closes the menu.
  assert.match(
    src,
    /const \[seenPath, setSeenPath\] = useState\(pathname\);\s*if \(seenPath !== pathname\) \{\s*setSeenPath\(pathname\);\s*setOver\(false\);\s*setByButton\(false\);/,
  );
  // Leaving the work surface closes it too; the pending hover timer is still cleared in an effect.
  assert.match(
    src,
    /if \(wasActive !== active\) \{\s*setWasActive\(active\);\s*if \(!active\) \{\s*setOver\(false\);\s*setByButton\(false\);/,
  );
  assert.match(src, /useEffect\(\(\) => \{\s*if \(!active\) clear\(\);\s*\}, \[active, clear\]\);/);
  // No effect sets state any more, and the pin is still announced to a page that keeps it elsewhere.
  assert.doesNotMatch(src, /useEffect\(\(\) => \{\s*setOver\(false\)/);
  assert.match(
    src,
    /lastPinned = pinned;\s*window\.dispatchEvent\(new CustomEvent<boolean>\(PIN_CHANGED, \{ detail: pinned \}\)\);\s*\}, \[pinned\]\);/,
  );
});
