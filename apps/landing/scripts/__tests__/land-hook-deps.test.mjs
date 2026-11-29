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

test("sport stage: clear is a stable callback, so the effect, stop and play keep their timing", () => {
  const src = read("home/sport-cards-client.tsx");
  // clear only touches the timers ref and window: no dependencies, one identity for the life of the component
  assert.match(
    src,
    /const clear = useCallback\(\(\) => \{\n\s+for \(const t of timers\.current\) window\.clearTimeout\(t\);\n\s+timers\.current = \[\];\n\s+\}, \[\]\);/,
  );
  assert.match(src, /const timers = useRef<number\[\]>\(\[\]\);/);
  // the mount effect (which returns clear in its cleanup), stop and play list it
  assert.match(src, /clear\(\);\n\s+\};\n\s+\}, \[clear\]\);/);
  assert.match(src, /setWipe\(null\);\n\s+\}, \[clear\]\);\n\n\s+const waiting/);
  assert.match(src, /\[on, held, reduced, clear\],/);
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
