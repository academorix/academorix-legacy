import assert from "node:assert/strict";
import { test } from "node:test";

import {
  continueLink,
  openSessions,
  sessionEnd,
  sessionMatches,
  startableGrants,
  stateTone,
  type SessionLike,
} from "../support-sessions-page.ts";

const NOW = Date.parse("2026-11-30T12:00:00Z");
const inMinutes = (n: number) => new Date(NOW + n * 60_000).toISOString();

const session = (over: Partial<SessionLike>): SessionLike => ({
  state: "active",
  expiresAt: inMinutes(42),
  tenantName: "Elite Sports Academy",
  operatorName: "Lina",
  memberName: "Khalid Al Mansoori",
  reason: "Invoice shows the wrong branch",
  ...over,
});

test("open sessions count the active ones not yet past their end; next end is the soonest", () => {
  const out = openSessions(
    [
      session({ expiresAt: inMinutes(190) }),
      session({ expiresAt: inMinutes(42) }),
      session({ state: "ended", expiresAt: inMinutes(10) }),
      session({ state: "active", expiresAt: inMinutes(-1) }),
    ],
    NOW,
  );
  assert.deepEqual(out, { open: 2, nextEndsAt: inMinutes(42) });
  assert.deepEqual(openSessions([], NOW), { open: 0, nextEndsAt: null });
});

test("state tones: active success, expired warning, ended default", () => {
  assert.equal(stateTone("active"), "success");
  assert.equal(stateTone("expired"), "warning");
  assert.equal(stateTone("ended"), "default");
});

test("startable grants are the open ones, by academy name", () => {
  const g = (id: string, tenantName: string | null, min: number) => ({
    id,
    tenantName,
    impersonatedName: `Member ${id}`,
    grantorName: "Owner",
    special: false,
    expiresAt: inMinutes(min),
  });
  const out = startableGrants(
    [g("b", "Marina", 30), g("a", "Ace Tennis", 90), g("x", "Old", -5)],
    NOW,
  );
  assert.deepEqual(
    out.map((x) => x.id),
    ["a", "b"],
  );
});

test("a session ends after its length, or with the grant when the grant ends first", () => {
  assert.deepEqual(sessionEnd(60, inMinutes(24 * 60), NOW), {
    endsAt: inMinutes(60),
    cutByGrant: false,
  });
  assert.deepEqual(sessionEnd(240, inMinutes(42), NOW), {
    endsAt: inMinutes(42),
    cutByGrant: true,
  });
});

test("the continue link names the session on the console's operator view only", () => {
  assert.equal(
    continueLink("https://console.academorix.com", "ims_01abc"),
    "https://console.academorix.com/operator?session=ims_01abc",
  );
  assert.equal(continueLink(null, "ims_01abc"), null);
  assert.equal(continueLink("https://console.academorix.com", "../x"), null);
  assert.equal(continueLink("https://console.academorix.com", "sag_1"), null);
});

test("search matches academy, operator, member and reason", () => {
  const s = session({});
  assert.equal(sessionMatches("", s), true);
  assert.equal(sessionMatches("elite", s), true);
  assert.equal(sessionMatches("lina", s), true);
  assert.equal(sessionMatches("mansoori", s), true);
  assert.equal(sessionMatches("wrong branch", s), true);
  assert.equal(sessionMatches("karate", s), false);
  assert.equal(sessionMatches("x", session({ reason: null, tenantName: null })), false);
});
