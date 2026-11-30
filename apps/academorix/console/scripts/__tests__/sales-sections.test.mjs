#!/usr/bin/env node
/* ACA-463: the Sales & billing section draws only registered pages and groups. */
import {
  SETTINGS_FORM,
  SETTINGS_PAGES,
} from "../../../../../packages/academorix/api/src/core/generated/settings.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  SALES_SECTIONS,
  settingsRouteOf,
} from "../../src/components/dashboard/settings/framework/sales-sections.ts";

test("every section names a registered page and groups that exist, with console keys", () => {
  for (const s of SALES_SECTIONS) {
    const page = SETTINGS_PAGES.find((p) => p.id === s.page);
    assert.ok(page, s.page);
    const groups = page.groups.filter((g) => !s.groups || s.groups.includes(g.id));
    assert.equal(groups.length, s.groups?.length ?? page.groups.length, s.page);
    assert.ok(
      groups.some((g) => g.keys.some((k) => SETTINGS_FORM[k].surfaces.includes("console"))),
      s.page,
    );
  }
});

test("sales pages share one route; others keep theirs", () => {
  assert.equal(settingsRouteOf("tax"), "sales-billing");
  assert.equal(settingsRouteOf("security"), "security");
});

test("old saved values: the narrower scope wins, empty values are skipped", async () => {
  const { legacySalesValues, legacyNoticeId } =
    await import("../../src/components/dashboard/settings/framework/legacy-values.ts");
  const values = legacySalesValues([
    { page: "invoicing", values: { zatca: true, showTaxNumber: null, vatRate: 15 } },
    { page: "payments", values: { methods: [] } },
    { page: "invoicing", values: { zatca: false, showTaxNumber: false } },
    { page: "memberships", values: { proration: "daily", siblingPct: 0 } },
  ]);
  assert.deepEqual(values, [
    { page: "invoicing", key: "zatca", value: true },
    { page: "invoicing", key: "showTaxNumber", value: false },
    { page: "memberships", key: "siblingPct", value: 0 },
    { page: "memberships", key: "proration", value: "daily" },
  ]);
  assert.equal(legacySalesValues([{ page: "tax", values: { zatca: true } }]).length, 0);
  const id = legacyNoticeId("scp_01m40yja07e42bhr99wfrtbv5f", values);
  assert.equal(id, legacyNoticeId("scp_01m40yja07e42bhr99wfrtbv5f", [...values].reverse()));
  assert.notEqual(id, legacyNoticeId("scp_01m40yja07e42bhr99wfrtbv5f", values.slice(1)));
  assert.ok(id.length <= 120, id);
});
