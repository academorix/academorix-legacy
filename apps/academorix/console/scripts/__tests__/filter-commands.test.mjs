#!/usr/bin/env node
/* Spec 056 X.5 5/2.4: filter commands for the command center */
import assert from "node:assert/strict";
import { test } from "node:test";

import { filterCommandSpecs } from "../../src/components/platform/command-center/filter-commands.ts";

test("one spec per option except all", () => {
  const filters = [
    {
      id: "status",
      label: "Status",
      options: [
        { id: "all", label: "All statuses" },
        { id: "active", label: "Active" },
        { id: "inactive", label: "Inactive" },
      ],
    },
  ];
  const specs = filterCommandSpecs(filters, {}, "all");
  assert.equal(specs.length, 2);
  assert.equal(specs[0].id, "filter.status.active");
  assert.equal(specs[1].id, "filter.status.inactive");
});

test("a filter with too many options is skipped", () => {
  const filters = [
    {
      id: "team",
      label: "Team",
      options: Array.from({ length: 15 }, (_, i) => ({ id: `team-${i}`, label: `Team ${i}` })),
    },
    {
      id: "status",
      label: "Status",
      options: [
        { id: "all", label: "All" },
        { id: "active", label: "Active" },
      ],
    },
  ];
  const specs = filterCommandSpecs(filters, {}, "all", 12);
  assert.equal(specs.length, 1);
  assert.equal(specs[0].filterId, "status");
});

test("the active option is marked current", () => {
  const filters = [
    {
      id: "status",
      label: "Status",
      options: [
        { id: "all", label: "All" },
        { id: "active", label: "Active" },
        { id: "inactive", label: "Inactive" },
      ],
    },
  ];
  const specs = filterCommandSpecs(filters, { status: "active" }, "all");
  assert.equal(specs.length, 2);
  assert.equal(specs[0].isCurrent, true);
  assert.equal(specs[1].isCurrent, false);
});

test("ids are stable and dotted", () => {
  const filters = [
    {
      id: "status",
      label: "Status",
      options: [
        { id: "all", label: "All" },
        { id: "active", label: "Active" },
      ],
    },
    {
      id: "branch",
      label: "Branch",
      options: [{ id: "branch-1", label: "Main branch" }],
    },
  ];
  const specs = filterCommandSpecs(filters, {}, "all");
  assert.equal(specs[0].id, "filter.status.active");
  assert.equal(specs[1].id, "filter.branch.branch-1");
});

test("multiple filters each contribute their options", () => {
  const filters = [
    {
      id: "status",
      label: "Status",
      options: [
        { id: "all", label: "All" },
        { id: "active", label: "Active" },
      ],
    },
    {
      id: "level",
      label: "Level",
      options: [
        { id: "all", label: "All" },
        { id: "beginner", label: "Beginner" },
        { id: "advanced", label: "Advanced" },
      ],
    },
  ];
  const specs = filterCommandSpecs(filters, {}, "all");
  assert.equal(specs.length, 3);
  assert.equal(specs[0].filterId, "status");
  assert.equal(specs[1].filterId, "level");
  assert.equal(specs[2].filterId, "level");
});
