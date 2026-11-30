/**
 * ACA-2135 (owner scope, 23 Nov 2026): "Sign-up by invitation only" is an Ops setting, off by
 * default. While it is ON, the public catalogue says `signup.inviteOnly: true` and every landing
 * "Start free trial" call to action reads "Book a demo" (`src/functions/website/signup-gate.function.ts`, applied by
 * the content loader to every page and the navigation). While it is OFF nothing changes.
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const { gateSignupCtas, isSignupCta } =
  await import("../../src/functions/website/signup-gate.function.ts");
const { DOCS: PRICING } =
  await import("../../src/constants/marketing/content/docs/land/pricing.constant.ts");
const { DOCS: FOUNDING } =
  await import("../../src/constants/marketing/content/docs/land/founding.constant.ts");
const { DOCS: HOME } =
  await import("../../src/constants/marketing/content/docs/land/home.constant.ts");
const { NAVIGATION } = await import("../../src/constants/marketing/content/navigation.constant.ts");

const ON = { inviteOnly: true, demo: { label: "Book a demo", href: "/demo" } };
const OFF = { ...ON, inviteOnly: false };

/** Every `{ label | title, href }` in a value. */
function ctas(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => ctas(n, out));
  else if (node && typeof node === "object") {
    if (
      typeof node.href === "string" &&
      (typeof node.label === "string" || typeof node.title === "string")
    )
      out.push({ text: node.label ?? node.title, href: node.href });
    Object.values(node).forEach((n) => ctas(n, out));
  }
  return out;
}

const pages = [...PRICING, ...FOUNDING, ...HOME, NAVIGATION];

test("the sign-up links are the console's sign-up, before and after the href is resolved", () => {
  for (const href of [
    "console:/sign-up",
    "console:/sign-up?plan=pro",
    "https://app.academorix.com/sign-up",
    "https://app.academorix.com/sign-up/?plan=starter",
  ])
    assert.equal(isSignupCta(href), true, href);
  for (const href of [
    "/demo",
    "console:/sign-in",
    "/pricing#sign-up",
    "/founding#apply",
    "/sign-upgrade",
  ])
    assert.equal(isSignupCta(href), false, href);
});

test("the landing has sign-up calls to action today (the setting is off by default)", () => {
  const signups = pages.flatMap((p) => ctas(p)).filter((c) => isSignupCta(c.href));
  assert.ok(signups.length >= 5, `found ${signups.length}`);
  assert.ok(signups.some((c) => /Start (?:\d+-day )?free trial/.test(c.text)));
  // Off: the very same objects come back, nothing rewritten.
  for (const p of pages) assert.equal(gateSignupCtas(p, OFF), p);
});

test("invite-only ON: every 'Start free trial' reads 'Book a demo' and leads to the demo request", () => {
  for (const page of pages) {
    const gated = gateSignupCtas(page, ON);
    const after = ctas(gated);
    assert.equal(after.filter((c) => isSignupCta(c.href)).length, 0, "no sign-up link is left");
    assert.equal(
      after.filter((c) => /Start (?:\d+-day )?free trial/.test(c.text)).length,
      0,
      "no 'Start free trial' is left",
    );
    // Every former sign-up link is now the demo, with the plan a card named.
    const before = ctas(page);
    before.forEach((c, i) => {
      if (!isSignupCta(c.href)) return assert.deepEqual(after[i], c);
      assert.equal(after[i].text, "Book a demo");
      assert.match(after[i].href, /^\/demo(\?plan=[a-z]+)?$/);
    });
  }
  assert.equal(gateSignupCtas(NAVIGATION, ON).ctas.startTrial.label, "Book a demo");
  assert.equal(gateSignupCtas(NAVIGATION, ON).ctas.startTrial.href, "/demo");
  // The original documents are never changed in place.
  assert.equal(NAVIGATION.ctas.startTrial.href, "console:/sign-up");
});

test("the words and the href come from the page's language", () => {
  const ar = gateSignupCtas(
    {
      cta: { label: "ابدأ التجربة المجانية", href: "https://app.academorix.com/sign-up?plan=pro" },
    },
    { inviteOnly: true, demo: { label: "احجز عرضاً توضيحياً", href: "/ar/demo" } },
  );
  assert.deepEqual(ar, { cta: { label: "احجز عرضاً توضيحياً", href: "/ar/demo?plan=pro" } });
});
