import assert from "node:assert/strict";
import { test } from "node:test";

import type { OperatorTenantDetail } from "@academorix/api";

import { diagnostics, diagnosticsText } from "./workbench.ts";

const detail = {
  tenant: {
    id: "ten_abc",
    name: "Falcons FC",
    slug: "falcons",
    status: "active",
    plan: "club",
    planStatus: "trialing",
    trialEndsAt: "2026-12-01T00:00:00.000Z",
    country: "AE",
    dataRegion: "uae",
    createdAt: "2026-11-01T00:00:00.000Z",
    live: true,
    liveAt: "2026-11-05T00:00:00.000Z",
    usage: { branches: 1, athletes: 40, staffLogins: 6 },
    limits: { branches: 2, athletes: null, staffLogins: 10 },
    noSafeguardingLead: false,
  },
  subscription: null,
  payments: null,
  owners: [{ userId: "usr_1", name: "Layla Owner", emailMasked: "l•••@falcons.test" }],
  staff: [],
  flags: [{ key: "shop.enabled", value: true, updatedAt: "2026-11-02T00:00:00.000Z" }],
  grants: [
    {
      id: "gr_1",
      scope: "academy",
      tenantId: "ten_abc",
      tenantName: "Falcons FC",
      grantorName: "Layla Owner",
      impersonatedName: "Omar Coach",
      reason: "Check the Tuesday register",
      special: false,
      expiresAt: "2026-11-25T00:00:00.000Z",
    },
  ],
  log: [
    {
      id: "l1",
      kind: "action",
      action: "academy.went_live",
      body: "Marked live after call with Layla",
      operatorName: "Sam Operator",
      at: "2026-11-05T00:00:00.000Z",
    },
    {
      id: "l2",
      kind: "note",
      action: null,
      body: "Owner prefers WhatsApp",
      operatorName: "Sam Operator",
      at: "2026-11-06T00:00:00.000Z",
    },
  ],
  liveMarkedBy: null,
  offer: null,
} as unknown as OperatorTenantDetail;

test("the diagnostics keep ids, codes, states, counts and times", () => {
  const d = diagnostics(detail);
  assert.equal(d.academy.id, "ten_abc");
  assert.equal(d.academy.dataRegion, "uae");
  assert.deepEqual(d.usage, { branches: 1, athletes: 40, staffLogins: 6 });
  assert.deepEqual(d.flags, [
    { key: "shop.enabled", value: true, updatedAt: "2026-11-02T00:00:00.000Z" },
  ]);
  assert.deepEqual(d.grants, [
    { id: "gr_1", scope: "academy", special: false, expiresAt: "2026-11-25T00:00:00.000Z" },
  ]);
  assert.deepEqual(
    d.trail.map((e) => [e.kind, e.action]),
    [
      ["action", "academy.went_live"],
      ["note", null],
    ],
  );
});

test("no name, address, reason or note text reaches the copied text", () => {
  const text = diagnosticsText(detail);
  for (const word of [
    "Falcons FC",
    "Layla",
    "Omar",
    "Sam Operator",
    "falcons.test",
    "Tuesday register",
    "WhatsApp",
    "Marked live",
  ])
    assert.ok(!text.includes(word), word);
  assert.doesNotThrow(() => JSON.parse(text));
});
