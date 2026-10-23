#!/usr/bin/env node
/* ACA-463: the Sales & billing section draws only registered pages and groups. */
import {
  SETTINGS_FORM,
  SETTINGS_PAGES,
} from "../../../packages/academorix/api/src/generated/settings.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  SALES_SECTIONS,
  settingsRouteOf,
} from "../src/components/dashboard/settings/framework/sales-sections.ts";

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
