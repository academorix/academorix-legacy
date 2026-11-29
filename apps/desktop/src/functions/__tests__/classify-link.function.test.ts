// Academorix file contract:
// Purpose: the link classifier's table, ported from src-tauri/src/links.rs tests (workspace hosts, other sites, schemes).
// Boundary: pure function tests.
// Runtime: node --test.
// Governing contract: functions/classify-link.function.ts; ADR 0014.

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  NOT_THE_CONSOLE,
  PRODUCTION_SCHEME,
  STAGING_SCHEME,
} from "../../constants/origin.constant.ts";
import {
  classifyLink,
  consoleApexes,
  inAppPath,
  safePath,
  schemeFor,
} from "../classify-link.function.ts";

const prod = { scheme: PRODUCTION_SCHEME, apexes: consoleApexes(null) };
const p = (url: string) => inAppPath(url, prod);
const c = (url: string) => classifyLink(url, prod);

test("the custom scheme's first segment is the host slot", () => {
  assert.equal(p("academorix://athletes/456"), "/athletes/456");
  assert.equal(p("academorix://athletes"), "/athletes");
  assert.equal(
    p("academorix://people/athletes/ath_1?tab=medical"),
    "/people/athletes/ath_1?tab=medical",
  );
  assert.equal(p("academorix:///teams"), "/teams");
  assert.equal(p("academorix:athletes/1"), "/athletes/1");
});

test("the web console's open-in-the-app link carries a whole path", () => {
  assert.equal(p("academorix:///people/athletes?view=all"), "/people/athletes?view=all");
  assert.equal(p("academorix:///"), "/");
});

test("the custom scheme with a console host", () => {
  assert.equal(p("academorix://console.academorix.com/athletes/1?x=2"), "/athletes/1?x=2");
});

test("console https links", () => {
  assert.equal(p("https://console.academorix.com/teams"), "/teams");
  assert.equal(p("https://staging.console.academorix.com/teams"), "/teams");
  assert.equal(p("https://console.academorix.com"), "/");
});

test("a workspace host becomes a hint; the session still picks the academy", () => {
  assert.equal(p("https://elite.console.academorix.com/teams"), "/teams?workspace=elite");
  assert.equal(p("https://elite.console.academorix.com/teams?a=1"), "/teams?a=1&workspace=elite");
  assert.equal(p("https://elite.staging.console.academorix.com/"), "/?workspace=elite");
  assert.equal(p("https://a.b.console.academorix.com/"), null);
  assert.equal(p("https://app.academorix.com/teams"), "/teams");
  assert.equal(p("https://auth.academorix.com/sign-in"), "/sign-in");
  assert.equal(p("https://kouta.academorix.com/teams"), "/teams?workspace=kouta");
  assert.equal(p("https://a.b.academorix.com/teams"), null);
  assert.equal(p("https://elite.academorix.com/x?workspace=other"), "/x?workspace=other");
});

test("foreign and dangerous links are ignored", () => {
  for (const url of [
    "https://evil.example/teams",
    "https://console.academorix.com.evil.example/teams",
    "http://console.academorix.com/teams",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "amx-console://athletes/1",
  ])
    assert.equal(p(url), null, url);
});

test("never yields a protocol-relative path", () => {
  assert.equal(p("https://console.academorix.com//evil.example/x"), null);
  assert.equal(p("academorix:////evil.example/x"), null);
  assert.equal(safePath("//evil.example"), false);
  assert.equal(safePath("/a\\b"), false);
  assert.equal(safePath("/a\u0007b"), false);
  assert.equal(safePath(`/${"a".repeat(2048)}`), false);
  assert.equal(safePath("/schedule?event=evt_1"), true);
});

test("the app's own pages load", () => {
  assert.deepEqual(c("app://console/sign-in"), { kind: "app" });
  assert.deepEqual(c("app://console/"), { kind: "app" });
  assert.deepEqual(c("about:blank"), { kind: "app" });
  // Another host of the scheme, a port, or the Tauri origins are not this app.
  assert.deepEqual(c("app://console.evil/x"), { kind: "drop" });
  assert.deepEqual(c("app://console:8080/x"), { kind: "drop" });
  assert.deepEqual(c("tauri://localhost/"), { kind: "drop" });
});

test("the landing and other sites open in the browser", () => {
  for (const url of [
    "https://academorix.com/book-a-demo",
    "https://www.academorix.com/pricing",
    "https://downloads.academorix.com/mac/Academorix.dmg",
    "https://docs.academorix.com/",
    "https://help.academorix.com/articles/1",
    "https://go.academorix.com/k7Qx2",
    "https://ops.academorix.com/tenants",
    "https://checkout.stripe.com/c/pay/cs_test",
    "https://apps.apple.com/app/id1",
    "http://example.com/",
    "mailto:support@academorix.com",
    "tel:+97140000000",
  ])
    assert.deepEqual(c(url), { kind: "external" }, url);
});

test("console links route in-app", () => {
  assert.deepEqual(c("https://console.academorix.com/teams"), { kind: "route", path: "/teams" });
  assert.deepEqual(c("https://elite.academorix.com/people/athletes"), {
    kind: "route",
    path: "/people/athletes?workspace=elite",
  });
  assert.deepEqual(c("academorix://schedule/calendar"), {
    kind: "route",
    path: "/schedule/calendar",
  });
});

test("unknown and dangerous schemes are dropped", () => {
  for (const url of [
    "file:///etc/passwd",
    "javascript:alert(1)",
    "data:text/html,<script>1</script>",
    "blob:app://console/1",
    "ftp://example.com/x",
    "x-apple.systempreferences:com.apple.preference",
    "smb://server/share",
    "not a url",
  ])
    assert.deepEqual(c(url), { kind: "drop" }, url);
});

test("our other hosts are never a workspace", () => {
  for (const label of NOT_THE_CONSOLE)
    assert.equal(p(`https://${label}.academorix.com/x`), null, label);
});

test("each channel has its own scheme and ignores the other", () => {
  assert.equal(schemeFor("app.academorix.console"), "academorix");
  assert.equal(schemeFor("app.academorix.desktop.staging"), "academorix-staging");
  const staging = { scheme: STAGING_SCHEME, apexes: consoleApexes(null) };
  assert.equal(inAppPath("academorix:///teams", prod), "/teams");
  assert.equal(inAppPath("academorix-staging:///teams", prod), null);
  assert.equal(inAppPath("academorix-staging:///teams", staging), "/teams");
  assert.equal(inAppPath("academorix-staging://athletes/456", staging), "/athletes/456");
  assert.equal(inAppPath("academorix:///teams", staging), null);
  assert.equal(inAppPath("https://console.academorix.com/teams", staging), "/teams");
});

test("a build's extra apex is recognised, once", () => {
  assert.deepEqual(consoleApexes(" Console.Example.Test "), [
    "console.academorix.com",
    "staging.console.academorix.com",
    "console.example.test",
  ]);
  assert.equal(consoleApexes("console.academorix.com").length, 2);
  const rules = { scheme: PRODUCTION_SCHEME, apexes: consoleApexes("console.example.test") };
  assert.equal(inAppPath("https://club.console.example.test/a", rules), "/a?workspace=club");
});
