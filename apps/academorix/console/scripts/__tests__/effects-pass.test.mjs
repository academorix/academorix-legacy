import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * react/set-state-in-effect, the last console list. Three kinds of change:
 *  - a guarded set while rendering (it converges: the guard is false after the set);
 *  - a reset while rendering from a remembered value that starts the way the reset state starts
 *    (the lesson of check 214640: otherwise cached data never loads);
 *  - an effect that does real outside work (server, storage, navigation, the clock, measuring) keeps
 *    its set, with the reason on the line.
 */
const read = (p) => readFileSync(new URL(`../../src/${p}`, import.meta.url), "utf8");

test("guarded sets while rendering", () => {
  assert.match(
    read("components/dashboard/settings/reply-to-card.tsx"),
    /^\s*if \(settling && landed\) setSettling\(false\);/m,
  );
  assert.match(
    read("components/dashboard/care/message-parts.tsx"),
    /^\s*if \(open && !url && fresh\) setUrl\(fresh\);/m,
  );
  const gate = read("components/onboarding/desktop-welcome-gate.tsx");
  assert.match(gate, /^\s*if \(!booted && !pending\) setBooted\(true\);/m);
  assert.match(gate, /if \(booted \|\| !pending\) return;/);
});

test("resets while rendering start the way their state starts", () => {
  const width = read("components/dashboard/drawer/use-drawer-width.ts");
  // The stored width is read from `key` at first, and so is the seen key.
  assert.match(width, /useState<number \| null>\(\(\) => read\(\)\[key\] \?\? null\)/);
  assert.match(width, /const \[seenKey, setSeenKey\] = useState\(key\);/);
  const journey = read("components/onboarding/academy-journey.tsx");
  assert.match(journey, /const \[wasLoading, setWasLoading\] = useState\(loading\);/);
  assert.match(journey, /if \(!loading\) setSlow\(false\);/);
  const links = read("components/dashboard/marketing/short-links-view.tsx");
  // Keyed on the address, never the object.
  assert.match(links, /const linkUrl = link\?\.url \?\? null;/);
  assert.match(links, /if \(seenUrl !== linkUrl\) \{\s*setSeenUrl\(linkUrl\);\s*setSrc\(null\);/);
});

test("effects that do outside work keep their set, with the reason on the line", () => {
  const cases = [
    ["components/dashboard/settings/reply-to-card.tsx", "the clock decides"],
    ["components/platform/logo-handover.tsx", 'it plays only after the "seen" mark is in storage'],
    ["components/platform/records/use-open-record.ts", "closes with the toast"],
    [
      "components/dashboard/front-desk/kiosk/kiosk-view.tsx",
      "ending an orphaned station's session is server work",
    ],
    [
      "components/walkthroughs/guide-player.tsx",
      "announced once the step's anchor is measured and wired",
    ],
    ["components/platform/import-drawer.tsx", "the dry run is server work"],
    ["components/dashboard/apps/open-in-app.tsx", "decided with the side effects above"],
    [
      "components/workspace-hint-switch/workspace-hint-switch.tsx",
      "decided with the address rewrite below",
    ],
  ];
  for (const [file, reason] of cases)
    assert.ok(read(file).includes(`react/set-state-in-effect -- ${reason}`), file);
});
