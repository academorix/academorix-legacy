#!/usr/bin/env node
/* Backlog 3D.3 / 3D.4: what a link opened in the desktop app may do. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { parseDeepLink, safeAppPath } from "../src/lib/desktop/deep-link.ts";

const ORIGIN = "https://console.example.test";
const CODE = "c".repeat(43);
const STATE = "s".repeat(43);

test("the auth callback needs a well-formed code and state", () => {
  assert.deepEqual(
    parseDeepLink(`academorix://auth/callback?code=${CODE}&state=${STATE}`, ORIGIN),
    {
      kind: "auth",
      code: CODE,
      state: STATE,
    },
  );
  assert.equal(parseDeepLink(`academorix://auth/callback?code=x&state=${STATE}`, ORIGIN), null);
  assert.equal(parseDeepLink(`academorix://auth/callback?state=${STATE}`, ORIGIN), null);
  assert.equal(parseDeepLink(`academorix://auth/other?code=${CODE}&state=${STATE}`, ORIGIN), null);
});

test("open links carry an in-app path", () => {
  assert.deepEqual(parseDeepLink("academorix://open?path=/people/athletes", ORIGIN), {
    kind: "path",
    path: "/people/athletes",
  });
  assert.deepEqual(parseDeepLink("academorix://open/finance/invoices?status=overdue", ORIGIN), {
    kind: "path",
    path: "/finance/invoices?status=overdue",
  });
  assert.equal(parseDeepLink("academorix://open", ORIGIN), null);
});

test("console https links open in the app; other sites and schemes never do", () => {
  assert.deepEqual(parseDeepLink(`${ORIGIN}/front-desk/approvals`, ORIGIN), {
    kind: "path",
    path: "/front-desk/approvals",
  });
  assert.equal(parseDeepLink("https://evil.example.test/front-desk", ORIGIN), null);
  assert.equal(parseDeepLink(`${ORIGIN}/front-desk`, null), null);
  assert.equal(parseDeepLink("javascript:alert(1)", ORIGIN), null);
  assert.equal(parseDeepLink("file:///etc/passwd", ORIGIN), null);
  assert.equal(parseDeepLink("not a url", ORIGIN), null);
});

test("a path can't escape the app or reach the sign-in pages", () => {
  assert.equal(safeAppPath("//evil.example.test"), null);
  assert.equal(safeAppPath("https://evil.example.test"), null);
  assert.equal(safeAppPath("/a\\b"), null);
  assert.equal(safeAppPath("/a\nb"), null);
  assert.equal(safeAppPath("/sign-in?next=/"), null);
  assert.equal(safeAppPath("/desktop/sign-in?challenge=x"), null);
  assert.equal(safeAppPath("/signed-out"), null);
  assert.equal(
    safeAppPath("/schedule/calendar?view=week#today"),
    "/schedule/calendar?view=week#today",
  );
  assert.equal(safeAppPath(null), null);
});
