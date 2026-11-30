import assert from "node:assert/strict";
import { test } from "node:test";

import type { WebsiteStatusChip } from "@academorix/api";

import {
  changingCount,
  filterStatuses,
  savedMeanwhile,
  statusCounts,
  statusesCsv,
} from "../status-chips.function.ts";

const chip = (over: Partial<WebsiteStatusChip>): WebsiteStatusChip => ({
  key: "/product/schedule",
  label: "Schedule and registers",
  kind: "topic",
  status: "live",
  notes: {},
  codeCeiling: null,
  changedBy: null,
  changedAt: "2026-11-12T10:20:00.000Z",
  reason: null,
  ...over,
});

const list = [
  chip({}),
  chip({ key: "/pricing", label: "Pricing", kind: "page" }),
  chip({ key: "/integrations", label: "WhatsApp Business", status: "coming" }),
  chip({ key: "/enterprise", label: "Command Centre", status: "beta_invite" }),
];

test("counts by status and kind", () => {
  assert.deepEqual(statusCounts(list), {
    byStatus: { live: 2, beta_invite: 1, coming: 1 },
    topic: 3,
    page: 1,
    total: 4,
  });
});

test("search matches the name or the address, kind and status narrow", () => {
  assert.equal(filterStatuses(list, { query: "whats", kind: "all", status: "all" }).length, 1);
  assert.equal(filterStatuses(list, { query: "/pric", kind: "all", status: "all" }).length, 1);
  assert.equal(filterStatuses(list, { query: "", kind: "page", status: "all" }).length, 1);
  assert.equal(filterStatuses(list, { query: "", kind: "all", status: "live" }).length, 2);
  assert.equal(filterStatuses(list, { query: "zendesk", kind: "all", status: "all" }).length, 0);
});

test("the export quotes what needs it", () => {
  const csv = statusesCsv([chip({ label: 'Cards, "Pay"', reason: "line one\nline two" })]);
  const [head, row] = csv.split("\r\n");
  assert.equal(head, "key,name,kind,status,changed_at,reason");
  assert.ok(row?.includes('"Cards, ""Pay"""'));
});

test("a change saved meanwhile is noticed", () => {
  const opened = { changedAt: "2026-11-12T10:20:00.000Z", status: "live" as const };
  assert.equal(savedMeanwhile(opened, opened), false);
  assert.equal(savedMeanwhile(opened, { ...opened, changedAt: "2026-11-15T09:00:00.000Z" }), true);
  assert.equal(savedMeanwhile(opened, undefined), false);
});

test("bulk: the ones already at the status do not change", () => {
  assert.equal(changingCount(list, "live"), 2);
});
