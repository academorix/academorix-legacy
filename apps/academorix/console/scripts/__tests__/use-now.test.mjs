import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * react/purity: a screen read the clock while rendering (`new Date()`, `Date.now()`), so every
 * render saw a different "now" and memos built on it were never stable. These screens take the time
 * they opened from `useNow()` (src/hooks/use-now.ts), which reads the clock once, in useState's
 * initialiser, and keeps it for the component's life.
 */
const read = (p) => readFileSync(new URL(`../../src/${p}`, import.meta.url), "utf8");

test("useNow reads the clock once, in useState's initialiser", () => {
  const src = read("hooks/use-now.ts");
  assert.match(src, /const \[now\] = useState\(\(\) => Date\.now\(\)\);/);
  assert.doesNotMatch(src, /setNow|setInterval/);
});

const SCREENS = [
  "marketing/campaign-wizard/steps.tsx",
  "footbar/athlete-footbar-tab.tsx",
  "development/performance-view.tsx",
  "facilities/facilities-view.tsx",
  "marketing/short-links-view.tsx",
  "competition/competition-views.tsx",
  "studio/role-home.tsx",
  "audit/audit-log-page.tsx",
  "development/pathways-view.tsx",
  "competition/match-live.tsx",
  "development/awards-view.tsx",
  "registers/registers-view.tsx",
  "facilities/bookings-view.tsx",
  "care/message-parts.tsx",
  "enrollment/lead-drawer.tsx",
  "facilities/hires-view.tsx",
];

test("the studio's team sessions range starts from the opened time", () => {
  const src = read("components/studio/studio-kit.tsx");
  assert.match(src, /const from = new Date\(openedAt\);/);
  assert.match(src, /\}, \[openedAt\]\);/);
});

test("the screens that read the clock while rendering take the opened time instead", () => {
  for (const s of SCREENS) {
    const src = read(`components/dashboard/${s}`);
    assert.match(src, /import \{ useNow \} from "@\/hooks\/use-now";/, s);
    assert.match(src, /const openedAt = useNow\(\);/, s);
  }
});
