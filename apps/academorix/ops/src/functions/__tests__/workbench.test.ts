import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  OperatorChange,
  OperatorJobs,
  OperatorRequestLogEntry,
  OperatorTenantDetail,
  OperatorTicket,
} from "@academorix/api";

import {
  diagnostics,
  diagnosticsText,
  routePattern,
  workbenchAttention,
  workbenchLists,
  type WorkbenchReads,
} from "../workbench.function.ts";

const NOW = Date.parse("2026-11-26T00:00:00.000Z");

const detail = {
  tenant: {
    id: "ten_abc",
    name: "Falcons FC",
    slug: "falcons",
    status: "active",
    plan: "club",
    planStatus: "trialing",
    trialEndsAt: "2026-12-20T00:00:00.000Z",
    country: "AE",
    dataRegion: "uae",
    createdAt: "2026-11-01T00:00:00.000Z",
    live: true,
    liveAt: "2026-11-05T00:00:00.000Z",
    usage: { branches: 2, athletes: 40, staffLogins: 6 },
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

const jobs = {
  deadLetters: [
    {
      id: "dl_1",
      tenantId: "ten_abc",
      tenantName: "Falcons FC",
      channel: "sms",
      kind: "session.reminder",
      category: "schedule",
      attempts: 5,
      error: "Provider refused +971•••12 for Hana",
      failedAt: "2026-11-25T08:00:00.000Z",
    },
    {
      id: "dl_2",
      tenantId: "ten_other",
      tenantName: "Other Club",
      channel: "email",
      kind: "invoice.sent",
      category: "billing",
      attempts: 5,
      error: null,
      failedAt: "2026-11-25T09:00:00.000Z",
    },
  ],
  jobs: [
    {
      id: "job_1",
      tenantId: "ten_abc",
      tenantName: "Falcons FC",
      kind: "import.athletes",
      status: "failed",
      done: 12,
      total: 40,
      step: "rows",
      error: "Row 13: Hana Saeed has no date of birth",
      startedAt: "2026-11-25T07:00:00.000Z",
      updatedAt: "2026-11-25T07:05:00.000Z",
    },
    {
      id: "job_2",
      tenantId: "ten_abc",
      tenantName: "Falcons FC",
      kind: "export.ledger",
      status: "done",
      done: 1,
      total: 1,
      step: null,
      error: null,
      startedAt: "2026-11-25T06:00:00.000Z",
      updatedAt: "2026-11-25T06:01:00.000Z",
    },
  ],
  crons: [],
  canRetry: true,
} as unknown as OperatorJobs;

const tickets = [
  {
    id: "tkt_1",
    tenantId: "ten_abc",
    userId: "usr_9",
    status: "open",
    category: "billing",
    surface: "console",
    route: "/athletes/ath_123",
    preview: "My card was charged twice for Hana",
    appVersion: "1.4.2",
    locale: "ar",
    createdAt: "2026-11-24T00:00:00.000Z",
    updatedAt: "2026-11-25T00:00:00.000Z",
    closedAt: null,
    mine: false,
    can: { reply: true, close: true },
  },
  {
    id: "tkt_2",
    tenantId: "ten_abc",
    userId: "usr_9",
    status: "closed",
    category: "other",
    surface: "mobile",
    route: "/",
    preview: "Thanks",
    appVersion: "1.4.1",
    locale: "en",
    createdAt: "2026-11-20T00:00:00.000Z",
    updatedAt: "2026-11-21T00:00:00.000Z",
    closedAt: "2026-11-21T00:00:00.000Z",
    mine: false,
    can: { reply: false, close: false },
  },
  {
    id: "tkt_3",
    tenantId: "ten_other",
    userId: "usr_8",
    status: "open",
    category: "bug",
    surface: "console",
    route: "/",
    preview: "Other academy",
    appVersion: "1.4.2",
    locale: "en",
    createdAt: "2026-11-24T00:00:00.000Z",
    updatedAt: "2026-11-25T00:00:00.000Z",
    closedAt: null,
    mine: false,
    can: { reply: true, close: true },
  },
] as unknown as OperatorTicket[];

const changes = [
  {
    id: "c1",
    source: "flags",
    action: null,
    key: "shop.enabled",
    layer: "tenant",
    tenantId: "ten_abc",
    tenantName: "Falcons FC",
    subjectUserId: null,
    actorId: "usr_op",
    actorName: "Sam Operator",
    before: "false",
    after: "true",
    reason: "Layla asked for the shop on the call",
    at: "2026-11-02T00:00:00.000Z",
  },
] as unknown as OperatorChange[];

const requests = [
  {
    id: "evt_1",
    at: "2026-11-25T10:00:00.000Z",
    endedAt: "2026-11-25T10:00:00.040Z",
    method: "GET",
    service: "people",
    route: "/people/athletes/ath_0123456789abcdefghjkmnpqrs",
    outcome: "ok",
    redacted: false,
    sessionId: "ims_session_hana",
    grantId: "sgr_grant_omar",
  },
  {
    id: "evt_2",
    at: "2026-11-25T10:01:00.000Z",
    endedAt: null,
    method: "POST",
    service: "medical",
    route: "/medical/…",
    outcome: null,
    redacted: true,
    sessionId: "ims_session_hana",
    grantId: "sgr_grant_omar",
  },
  {
    id: "evt_3",
    at: "2026-11-25T10:02:00.000Z",
    endedAt: "2026-11-25T10:02:01.000Z",
    method: "PATCH",
    service: "people",
    route: "/people/guardians/hana.saeed@falcons.test/phone?x=1",
    outcome: "error:invalid_argument",
    redacted: false,
    sessionId: "ims_session_hana",
    grantId: "sgr_grant_omar",
  },
] as unknown as OperatorRequestLogEntry[];

const reads: WorkbenchReads = { jobs, tickets, changes, requests };

test("the diagnostics keep ids, codes, states, counts and times", () => {
  const d = diagnostics(detail, {}, NOW);
  assert.equal(d.academy.id, "ten_abc");
  assert.equal(d.academy.dataRegion, "uae");
  assert.deepEqual(d.usage, { branches: 2, athletes: 40, staffLogins: 6 });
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
  // Without the side reads, their parts say "not read" rather than "none".
  assert.equal(d.deadLetters, null);
  assert.equal(d.jobs, null);
  assert.equal(d.tickets, null);
  assert.equal(d.changes, null);
  assert.equal(d.requests, null);
});

test("a served path becomes its pattern: route words stay, every value is :id", () => {
  assert.equal(
    routePattern("/people/athletes/ath_0123456789abcdefghjkmnpqrs"),
    "/people/athletes/:id",
  );
  assert.equal(
    routePattern("/scheduling/events/123/attendance?day=2026-11-25"),
    "/scheduling/events/:id/attendance",
  );
  assert.equal(routePattern("/people/guardians/hana.saeed@falcons.test"), "/people/guardians/:id");
  assert.equal(routePattern("/sites/Falcons_FC/pages"), "/sites/:id/pages");
  assert.equal(
    routePattern("/support/operator/tenants/:id/go-live"),
    "/support/operator/tenants/:id/go-live",
  );
  assert.equal(routePattern("/medical/…"), "/medical/…");
  assert.equal(routePattern(""), "/");
});

test("the copied request log: method, path pattern, outcome and times only", () => {
  const d = diagnostics(detail, reads, NOW);
  assert.deepEqual(d.requests, [
    {
      method: "GET",
      route: "/people/athletes/:id",
      outcome: "ok",
      at: "2026-11-25T10:00:00.000Z",
      endedAt: "2026-11-25T10:00:00.040Z",
      durationMs: 40,
    },
    {
      method: "POST",
      route: "/medical/…",
      outcome: null,
      at: "2026-11-25T10:01:00.000Z",
      endedAt: null,
      durationMs: null,
    },
    {
      method: "PATCH",
      route: "/people/guardians/:id/phone",
      outcome: "error:invalid_argument",
      at: "2026-11-25T10:02:00.000Z",
      endedAt: "2026-11-25T10:02:01.000Z",
      durationMs: 1000,
    },
  ]);
  for (const row of d.requests ?? [])
    assert.deepEqual(Object.keys(row).sort(), [
      "at",
      "durationMs",
      "endedAt",
      "method",
      "outcome",
      "route",
    ]);
});

test("the side reads are cut to this academy", () => {
  const l = workbenchLists(detail, reads);
  assert.deepEqual(
    l.deadLetters?.map((x) => x.id),
    ["dl_1"],
  );
  assert.deepEqual(
    l.jobs?.map((x) => x.id),
    ["job_1", "job_2"],
  );
  assert.deepEqual(
    l.tickets?.map((x) => x.id),
    ["tkt_1", "tkt_2"],
  );
  assert.deepEqual(
    l.changes?.map((x) => x.id),
    ["c1"],
  );
  const d = diagnostics(detail, reads, NOW);
  assert.deepEqual(
    d.tickets?.map((x) => [x.id, x.appVersion, x.locale]),
    [
      ["tkt_1", "1.4.2", "ar"],
      ["tkt_2", "1.4.1", "en"],
    ],
  );
  assert.deepEqual(d.changes, [
    { key: "shop.enabled", layer: "tenant", at: "2026-11-02T00:00:00.000Z" },
  ]);
});

test("what needs attention: this academy's failures, open tickets and a full meter", () => {
  const s = workbenchAttention(detail, reads, NOW);
  assert.deepEqual(
    s.map((x) => [x.kind, x.severity, x.count, x.meter]),
    [
      ["dead_letters", "danger", 1, null],
      ["at_limit", "warning", null, "branches"],
      ["failed_jobs", "warning", 1, null],
      ["open_tickets", "warning", 1, null],
    ],
  );
});

test("the account states come from the dashboard's own rule", () => {
  const ending = {
    ...detail,
    tenant: { ...detail.tenant, trialEndsAt: "2026-11-29T00:00:00.000Z", noSafeguardingLead: true },
    grants: [{ ...detail.grants[0], special: true }],
  } as unknown as OperatorTenantDetail;
  const s = workbenchAttention(ending, {}, NOW);
  assert.deepEqual(
    s.map((x) => [x.kind, x.days, x.count]),
    [
      ["no_safeguarding_lead", null, null],
      ["special_access", null, 1],
      ["at_limit", null, null],
      ["trial_ending", 3, null],
    ],
  );
});

test("nothing to show when the academy is in order", () => {
  const calm = {
    ...detail,
    tenant: { ...detail.tenant, usage: { branches: 1, athletes: 40, staffLogins: 6 } },
  } as unknown as OperatorTenantDetail;
  assert.deepEqual(
    workbenchAttention(calm, { jobs: { ...jobs, deadLetters: [], jobs: [] } }, NOW),
    [],
  );
});

test("no name, address, reason, note, ticket text, route or error reaches the copied text", () => {
  const text = diagnosticsText(detail, reads, NOW);
  for (const word of [
    "Falcons FC",
    "Other Club",
    "Layla",
    "Omar",
    "Sam Operator",
    "falcons.test",
    "Tuesday register",
    "WhatsApp",
    "Marked live",
    "Hana",
    "+971",
    "charged twice",
    "ath_123",
    "usr_9",
    "usr_op",
    "asked for the shop",
    "dl_2",
    "tkt_3",
    "ath_0123456789",
    "hana.saeed",
    "ims_session",
    "sgr_grant",
    "evt_1",
    "x=1",
  ])
    assert.ok(!text.includes(word), word);
  assert.doesNotThrow(() => JSON.parse(text));
});
