#!/usr/bin/env node
/*
 * Onboarding branding step: PATCH /tenancy/theme refuses only a primary `validateTenantTheme`
 * reports as an error. A colour near a status colour is never an error: the status colour
 * moves instead (apps/academorix/help/src/internal/standards/ui.md, "Brand colour and status colours").
 */
import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

import assert from "node:assert/strict";
import { test } from "node:test";

const { EMPTY_TENANT_THEME, validateTenantTheme } =
  await import("../../../../../packages/figentra/theming/src/core/input.ts");
const { BRAND_SWATCHES } = await import("../../src/components/onboarding/brand-swatches.ts");

const findings = (c) =>
  validateTenantTheme(
    { ...EMPTY_TENANT_THEME, logo: { ...EMPTY_TENANT_THEME.logo }, primary: c },
    { fonts: { byId: new Map() } },
  );
const errors = (c) => findings(c).filter((f) => f.severity === "error");

test("every suggested swatch is a primary the server accepts", () => {
  for (const c of BRAND_SWATCHES) assert.deepEqual(errors(c), [], c);
});

test("gold, red and orange typed by hand are accepted, with an information note", () => {
  for (const [hex, statuses] of [
    ["#E1AF34", ["warning"]],
    ["#DC2626", ["danger"]],
    ["#EA580C", ["warning", "danger"]],
  ]) {
    assert.deepEqual(errors(hex), [], hex);
    assert.deepEqual(
      findings(hex).map((f) => `${f.code}:${f.expected}:${f.severity}`),
      statuses.map((s) => `BRAND_TENANT_STATUS_SHIFTED:${s}:info`),
      hex,
    );
  }
});
