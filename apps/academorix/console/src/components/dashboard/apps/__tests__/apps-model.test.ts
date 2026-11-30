import assert from "node:assert/strict";
import { test } from "node:test";

import {
  capabilityProviders,
  capabilityUnlocked,
  installAction,
  chosenScopes,
  defaultScopes,
  grantState,
  matchApps,
  parseCategory,
  parseConsentParams,
  scopeAccess,
  shelves,
  sortGrants,
  yourApps,
  type AppEntry,
} from "../apps-model.ts";

const app = (id: string, over: Partial<AppEntry> = {}): AppEntry => ({
  id,
  name: id,
  description: "",
  category: "messaging",
  provides: [],
  status: "off",
  reason: null,
  ...over,
});

test("shelves keep shelf order, drop empty ones and count apps in use", () => {
  const s = shelves([
    app("a", { category: "developer", status: "connected" }),
    app("b", { category: "payments" }),
    app("c", { category: "payments", status: "attention" }),
  ]);
  assert.deepEqual(
    s.map((x) => [x.category, x.apps.length, x.inUse]),
    [
      ["payments", 2, 1],
      ["developer", 1, 1],
    ],
  );
});

test("your apps are the ones in use, attention first", () => {
  const list = yourApps([
    app("a", { status: "connected" }),
    app("b", { status: "off" }),
    app("c", { status: "soon" }),
    app("d", { status: "attention" }),
  ]);
  assert.deepEqual(
    list.map((x) => x.id),
    ["d", "a"],
  );
});

test("search matches name and words, empty shows all", () => {
  const apps = [app("stripe"), app("twilio")];
  assert.equal(matchApps(apps, "  ", () => "").length, 2);
  assert.deepEqual(
    matchApps(apps, "TWI", () => "").map((a) => a.id),
    ["twilio"],
  );
  assert.deepEqual(
    matchApps(apps, "cards", (a) => (a.id === "stripe" ? "Take cards" : "")).map((a) => a.id),
    ["stripe"],
  );
});

test("a capability lists the other providers only", () => {
  const apps = [
    app("unifonic", { provides: ["sms"] }),
    app("twilio", { provides: ["sms"] }),
    app("stripe", { provides: ["cards"] }),
  ];
  const r = capabilityProviders(apps[0]!, apps);
  assert.deepEqual(
    r[0]!.others.map((a) => a.id),
    ["twilio"],
  );
  assert.deepEqual(capabilityProviders(apps[2]!, apps)[0]!.others, []);
});

test("category and consent params parse safely", () => {
  assert.equal(parseCategory("payments"), "payments");
  assert.equal(parseCategory("nope"), null);
  assert.equal(parseCategory(null), null);
  assert.equal(parseConsentParams("?client=abc&name=Claude")?.name, "Claude");
  assert.equal(parseConsentParams("?client=abc")?.name, undefined);
  assert.equal(parseConsentParams("?client=%20"), null);
  assert.equal(parseConsentParams("?name=x"), null);
});

test("scopes: read starts on, anything else starts off, unknown counts as change", () => {
  assert.equal(scopeAccess("billing.read"), "read");
  assert.equal(scopeAccess("bookings.with_confirmation"), "write");
  assert.equal(scopeAccess("things.delete"), "write");
  assert.deepEqual(defaultScopes(["billing.read", "bookings.with_confirmation"]), ["billing.read"]);
  assert.deepEqual(
    chosenScopes(
      ["billing.read", "bookings.with_confirmation"],
      new Set(["bookings.with_confirmation", "x"]),
    ),
    ["bookings.with_confirmation"],
  );
});

test("grant states and order", () => {
  const now = Date.parse("2026-11-17T00:00:00Z");
  const day = 86_400_000;
  const at = (d: number) => new Date(now + d * day).toISOString();
  assert.equal(grantState({ expiresAt: at(30) }, now), "active");
  assert.equal(grantState({ expiresAt: at(7) }, now), "expiring");
  assert.equal(grantState({ expiresAt: at(-1) }, now), "expired");
  assert.equal(grantState({ expiresAt: "bad" }, now), "expired");
  const sorted = sortGrants(
    [{ expiresAt: at(-2) }, { expiresAt: at(30) }, { expiresAt: at(3) }],
    now,
  );
  assert.deepEqual(
    sorted.map((g) => g.expiresAt),
    [at(3), at(30), at(-2)],
  );
});

test("install action and capability unlock", () => {
  const mk = (id: string, status: "connected" | "attention" | "off" | "soon", href?: string) => ({
    id,
    name: id,
    description: "",
    category: "messaging" as const,
    provides: ["sms_channel"],
    status,
    reason: null,
    ...(href ? { configHref: href } : {}),
  });
  assert.equal(installAction(mk("a", "off", "/x")), "connect");
  assert.equal(installAction(mk("a", "attention", "/x")), "manage");
  assert.equal(installAction(mk("a", "connected", "/x")), "manage");
  assert.equal(installAction(mk("a", "soon")), "none");
  assert.equal(installAction(mk("a", "off")), "none");
  assert.equal(capabilityUnlocked("sms_channel", [mk("a", "off"), mk("b", "connected")]), true);
  assert.equal(capabilityUnlocked("sms_channel", [mk("a", "attention")]), false);
  assert.equal(capabilityUnlocked("payouts", [mk("b", "connected")]), false);
});
