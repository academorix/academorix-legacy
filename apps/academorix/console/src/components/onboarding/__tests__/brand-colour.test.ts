/*
 * ACA-2468: the onboarding branding step crashed with React #185 (maximum update depth). The step
 * hands its live preview to the theme provider in an effect (`setPreview(previewInput)`), and that
 * provider re-renders the step. `previewInput` was rebuilt on every render (the parsed colour was a
 * new object each time, so the palette memo and the preview memo never held), so each render set
 * the provider's state again: an endless loop.
 *
 * The probe below does what the provider does, in the render phase so it runs under
 * `react-dom/server` with no DOM: when the preview it was handed changes identity, it stores the
 * new one, which renders again. React gives up after 25 such renders ("Too many re-renders").
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { EMPTY_TENANT_THEME, type TenantThemeInput } from "@academorix/theming";
import { createElement, useState } from "react";
import { renderToString } from "react-dom/server";

import { useBrandColour } from "../brand-colour.ts";

const BASE: TenantThemeInput = {
  ...EMPTY_TENANT_THEME,
  logo: { ...EMPTY_TENANT_THEME.logo },
  primary: "#1D4ED8",
};

function Probe(props: {
  base: TenantThemeInput;
  answered: string | null;
  seen: ReturnType<typeof useBrandColour>[];
}) {
  const view = useBrandColour(props.base, props.answered);
  props.seen.push(view);
  // One re-render, as any provider update would cause.
  const [tick, setTick] = useState(0);
  if (tick === 0) setTick(1);
  // The theme provider's `setPreview`: a new preview object is new state, and renders again.
  const [preview, setPreview] = useState(view.previewInput);
  if (preview !== view.previewInput) setPreview(view.previewInput);
  return null;
}

function renders(base: TenantThemeInput, answered: string | null) {
  const seen: ReturnType<typeof useBrandColour>[] = [];
  renderToString(createElement(Probe, { base, answered, seen }));
  return seen;
}

test("the branding step's preview settles: no render loop (React #185)", () => {
  const seen = renders(BASE, null);
  assert.ok(seen.length <= 3, `rendered ${seen.length} times`);
});

test("the same colour keeps its parsed value, palette and preview between renders", () => {
  const [first, second] = renders(BASE, null);
  assert.ok(first && second);
  assert.equal(second.picked, first.picked);
  assert.equal(second.palette, first.palette);
  assert.equal(second.previewInput, first.previewInput);
  assert.equal(first.previewInput?.primary, "#1D4ED8");
});

test("a resumed answer or the first swatch stands in when the theme has no colour", () => {
  const empty = { ...BASE, primary: null };
  const [answered] = renders(empty, "#7C3AED");
  assert.equal(answered?.color, "#7C3AED");
  const [fallback] = renders(empty, null);
  assert.equal(fallback?.color, "#0E7C66");
  assert.ok(renders(empty, "#7C3AED").length <= 3);
});

test("an unparseable colour has no palette and no preview, and still settles", () => {
  const seen = renders({ ...BASE, primary: "not a colour" }, null);
  assert.ok(seen.length <= 3, `rendered ${seen.length} times`);
  assert.equal(seen[0]?.picked, null);
  assert.equal(seen[0]?.previewInput, null);
});
