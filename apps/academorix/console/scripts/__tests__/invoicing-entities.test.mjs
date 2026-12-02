#!/usr/bin/env node
/*
 * Business entities live on Settings → Invoicing & tax, not Organization (spec 056): the card
 * renders on the invoicing page, its drawers are invoicing children, and old organization links
 * redirect. node --test scripts/*.test.mjs (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p) => readFileSync(new URL(`../../src/${p}`, import.meta.url), "utf8");
const router = read("app/router.tsx");
const block = (path) => {
  const i = router.indexOf(`path: "${path}",`);
  assert.ok(i > 0, `route ${path} not found`);
  return router.slice(i, router.indexOf("},\n              {", i));
};

test("entity drawers are children of /settings/invoicing", () => {
  const inv = block("invoicing");
  assert.match(inv, /path: "entities\/new", element: <EntityCreate \/>/);
  assert.match(inv, /path: "entities\/:entityId", element: <EntityEdit \/>/);
});

test("old /settings/organization/entities links redirect to invoicing", () => {
  const org = block("organization");
  assert.doesNotMatch(org, /<EntityCreate|<EntityEdit/);
  assert.match(
    org,
    /path: "entities\/\*", element: <Navigate replace to="\/settings\/invoicing" \/>/,
  );
});

test("the entities card renders on the invoicing page, not the organization page", () => {
  const inv = read("components/dashboard/commerce/settings-invoicing.tsx");
  assert.match(inv, /<BusinessEntitiesCard \/>/);
  assert.match(inv, /<Outlet \/>/);
  const org = read("components/dashboard/settings/organization-page.tsx");
  const page = org.slice(org.indexOf("export function OrganizationSettingsPage"));
  assert.doesNotMatch(page.slice(0, page.indexOf("\n}\n")), /entitiesTitle|BusinessEntitiesCard/);
});
