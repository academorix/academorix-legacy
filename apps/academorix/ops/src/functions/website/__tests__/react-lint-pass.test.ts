import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * React lint in the Ops website screens (set-state-in-effect, purity, dependencies), fixed without
 * changing behaviour. The tests read the screens' source:
 *  - the nav group opens on arrival and closes its flyout off the rail while rendering, from seen
 *    values that start as the state starts (so nothing runs on mount);
 *  - the preview's "loading" reset happens while rendering from a seen key that starts empty, so
 *    the first render with an address loads it as the old effect did; the timer stays an effect;
 *  - "now" is the moment a board or dialog opened, read once in a state initialiser;
 *  - the provider list is one array per answer, so its counts are not rebuilt every render.
 */
const read = (p: string) =>
  readFileSync(new URL(`../../../screens/website/${p}`, import.meta.url), "utf8");

test("the nav group follows navigation and the rail while rendering", () => {
  const src = read("nav-group.tsx");
  assert.match(src, /const \[wasActive, setWasActive\] = useState\(active\);/);
  assert.match(src, /if \(wasActive !== active\) \{[^}]*if \(active\) setOpen\(true\);/);
  assert.match(src, /const \[wasRail, setWasRail\] = useState\(rail\);/);
  assert.match(src, /if \(wasRail !== rail\) \{[^}]*if \(!rail\) setFlyout\(false\);/);
  assert.doesNotMatch(src, /useEffect\(/);
});

test("the preview resets its state while rendering; the timer stays an effect", () => {
  const src = read("page-detail.tsx");
  assert.match(src, /const \[seenLoad, setSeenLoad\] = useState<string \| null>\(null\);/);
  assert.match(src, /if \(seenLoad !== loadKey\) \{[^}]*setState\(src \? "loading" : "failed"\);/);
  assert.match(
    src,
    /setTimeout\(\s*\(\) => setState\(\(s\) => \(s === "loading" \? "failed" : s\)\)/,
  );
});

test("now is the moment the board or the dialog opened", () => {
  assert.match(
    read("promotions.tsx"),
    /const \[openedAt, setOpenedAt\] = useState\(\(\) => Date\.now\(\)\);/,
  );
  // Check 022246 note 1: a board left open still moves on, once a minute.
  assert.match(
    read("promotions.tsx"),
    /setInterval\(\(\) => setOpenedAt\(Date\.now\(\)\), 60_000\)/,
  );
  assert.match(read("promotions.tsx"), /timelineWindow\(openedAt\)/);
  assert.match(read("page-detail.tsx"), /new Date\(iso\)\.getTime\(\) > openedAt/);
});

test("the provider list is one array per answer", () => {
  assert.match(
    read("providers.tsx"),
    /const list = useMemo\(\(\) => q\.data\?\.providers \?\? \[\], \[q\.data\]\);/,
  );
});
