#!/usr/bin/env node
/* X.20 U.4: prefetchRoute walks route elements for `.preload`; a page that is not built with
 * `named()` (or sits deeper than the walk) would silently lose its prefetch. Pin the invariant. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = readFileSync(new URL("../../src/app/router.tsx", import.meta.url), "utf8");
const preloadable = new Set([...src.matchAll(/^const (\w+) = named\(/gm)].map((m) => m[1]));
const routesSrc = src.slice(
  src.indexOf("export const routes"),
  src.indexOf("createBrowserRouter(routes)"),
);

test("home and a drawer route are preloadable pages", () => {
  assert.ok(preloadable.has("Overview"));
  assert.ok(preloadable.has("BranchCreate"));
  assert.match(routesSrc, /page\("nav\.item\.overview", <Overview \/>/);
  assert.match(routesSrc, /path: "branches\/new", element: <BranchCreate \/>/);
});

test("every page component placed in a route element is preloadable", () => {
  const used = new Set(
    [...routesSrc.matchAll(/(?:element:|page\([^,]+,)\s*<(\w+)[\s/>]/g)].map((m) => m[1]),
  );
  const exempt = new Set([
    "Navigate",
    "RoutePage",
    "Suspense",
    "AppRoot",
    "ConsoleGate",
    "OnboardingGate",
    "KioskGate",
    "RouteError",
    "AiRedirect",
    // Plain wrappers that pick between two lazy pages by flag; the pages inside are preloadable.
    "SettingsFrame",
    "ByShell",
  ]);
  const missing = [...used].filter((n) => !preloadable.has(n) && !exempt.has(n));
  assert.deepEqual(missing, []);
});
