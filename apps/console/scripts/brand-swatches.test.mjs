#!/usr/bin/env node
/*
 * Onboarding branding step: PATCH /tenancy/theme refuses a primary that `validateTenantTheme`
 * flags, so the step offers only colours it accepts and blocks Continue on one it refuses.
 */
import "../../../packages/theming/scripts/ts-resolve.mjs";

import assert from "node:assert/strict";
import { test } from "node:test";

const { EMPTY_TENANT_THEME, validateTenantTheme } =
  await import("../../../packages/theming/src/core/input.ts");
const { BRAND_SWATCHES } = await import("../src/components/onboarding/brand-swatches.ts");

const primary = (c) =>
  validateTenantTheme(
    { ...EMPTY_TENANT_THEME, logo: { ...EMPTY_TENANT_THEME.logo }, primary: c },
    { fonts: { byId: new Map() } },
  ).filter((f) => f.severity === "error");

test("every suggested swatch is a primary the server accepts", () => {
  for (const c of BRAND_SWATCHES) assert.deepEqual(primary(c), [], c);
});

test("a red or orange typed by hand is refused as a semantic conflict", () => {
  assert.deepEqual(
    primary("#DC2626").map((f) => `${f.code}:${f.expected}`),
    ["BRAND_TENANT_SEMANTIC_CONFLICT:danger"],
  );
  assert.deepEqual(
    primary("#EA580C").map((f) => `${f.code}:${f.expected}`),
    ["BRAND_TENANT_SEMANTIC_CONFLICT:warning"],
  );
});
