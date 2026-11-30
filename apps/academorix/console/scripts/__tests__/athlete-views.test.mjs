#!/usr/bin/env node
/* Spec 056: athletes list uses SavedViewsMenu + table-memory, imports legacy views once. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { importLegacyViews } from "../../src/components/dashboard/athletes/filters.ts";

test("importLegacyViews keeps well-formed views and fills missing filters", () => {
  const raw = [
    { id: "v1", name: "Active", filters: { status: "active" } },
    { id: "v2", name: "U12", filters: { sportKey: "football" } },
    { id: "v3", name: "No filters", filters: {} },
  ];
  const result = importLegacyViews(raw);
  assert.equal(result.length, 3);
  assert.equal(result[0].id, "v1");
  assert.equal(result[0].label, "Active");
  assert.deepEqual(result[0].filters, {
    status: "active",
    sportKey: "all",
    teamId: "all",
    branchScopeId: "all",
    eligibility: "all",
    documentAlert: "all",
  });
  assert.deepEqual(result[2].filters, {
    status: "all",
    sportKey: "all",
    teamId: "all",
    branchScopeId: "all",
    eligibility: "all",
    documentAlert: "all",
  });
});

test("importLegacyViews drops entries without an id or name", () => {
  const raw = [
    { id: "v1", name: "Good" },
    { name: "No id", filters: {} },
    { id: "v2", filters: {} },
    { id: "", name: "Empty id", filters: {} },
    { id: "v3", name: "", filters: {} },
  ];
  const result = importLegacyViews(raw);
  assert.equal(result.length, 1);
  assert.equal(result[0].id, "v1");
});

test("importLegacyViews ignores non-string filter values", () => {
  const raw = [
    {
      id: "v1",
      name: "Mixed",
      filters: {
        status: "active",
        sportKey: 123,
        teamId: null,
        branchScopeId: undefined,
        eligibility: true,
        documentAlert: "any",
      },
    },
  ];
  const result = importLegacyViews(raw);
  assert.equal(result.length, 1);
  assert.deepEqual(result[0].filters, {
    status: "active",
    documentAlert: "any",
    sportKey: "all",
    teamId: "all",
    branchScopeId: "all",
    eligibility: "all",
  });
});

test("importLegacyViews returns [] for anything that is not an array", () => {
  assert.deepEqual(importLegacyViews(null), []);
  assert.deepEqual(importLegacyViews(undefined), []);
  assert.deepEqual(importLegacyViews({}), []);
  assert.deepEqual(importLegacyViews("string"), []);
  assert.deepEqual(importLegacyViews(123), []);
});

test("importLegacyViews caps at 20 views", () => {
  const raw = Array.from({ length: 25 }, (_, i) => ({
    id: `v${i}`,
    name: `View ${i}`,
    filters: {},
  }));
  const result = importLegacyViews(raw);
  assert.equal(result.length, 20);
  assert.equal(result[0].id, "v0");
  assert.equal(result[19].id, "v19");
});

test("importLegacyViews handles malformed objects gracefully", () => {
  const raw = [
    { id: "v1", name: "Valid", filters: { status: "active" } },
    null,
    undefined,
    "string",
    123,
    { id: "v2", name: "Also valid", filters: {} },
    { id: "v3", name: "No filters field" },
    { id: 123, name: "Number id", filters: {} },
  ];
  const result = importLegacyViews(raw);
  assert.equal(result.length, 3);
  assert.equal(result[0].id, "v1");
  assert.equal(result[1].id, "v2");
  assert.equal(result[2].id, "v3");
});
