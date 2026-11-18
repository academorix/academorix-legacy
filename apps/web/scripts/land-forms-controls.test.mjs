/*
 * The landing forms use library controls, and what they send did not move (HIGH RISK: forms,
 * personal data). A source-level guard, read with no browser: the radio cards are the Pro
 * RadioButtonGroup, the demo and founding pickers have no hand-built popover, sheet or focus code,
 * the subscribe email is a TextField, no form button wears a corner / press / keyline class string,
 * and each request's URL and the order of its body keys are pinned. The browser proof of the same
 * request equality is `scripts/land-form-behaviour.mjs --check --behaviour`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const SECTIONS = new URL("../components/land/sections/", import.meta.url);
const read = (p) => readFileSync(new URL(p, SECTIONS), "utf8");

const FORM_FILES = [
  "oversight/briefing-form.tsx",
  "orgs/contact-form.tsx",
  "demo/form.tsx",
  "demo/failed.tsx",
  "demo/pickers.tsx",
  "founding/apply-form.tsx",
  "founding/picker.tsx",
  "library/subscribe-form.tsx",
  "trust/dpa-form.tsx",
  "apps/beta-form.tsx",
  "company/contact-form.tsx",
  "flows/certificate-form.tsx",
];

test("no form button wears a corner, press or keyline class string", () => {
  for (const f of FORM_FILES) {
    const src = read(f);
    assert.ok(!/shadow-\[0_0_0_1\.5px_var\(--keyline\)\]/.test(src), `${f}: keyline ring`);
    assert.ok(!/active:scale-\[0\.98\]/.test(src), `${f}: press scale`);
    assert.ok(!/<Button[^>]*rounded-\(--radius\)/s.test(src), `${f}: corner class on a Button`);
    assert.ok(
      !/className="[^"]*\bh-12\b[^"]*"\s+(data-volt|isPending|type)/.test(src),
      `${f}: h-12`,
    );
  }
});

test("each submit is large, and one primary per form (the lime one) or the flat secondary", () => {
  for (const f of [
    "oversight/briefing-form.tsx",
    "orgs/contact-form.tsx",
    "demo/form.tsx",
    "founding/apply-form.tsx",
    "trust/dpa-form.tsx",
    "apps/beta-form.tsx",
    "company/contact-form.tsx",
    "flows/certificate-form.tsx",
    "library/subscribe-form.tsx",
  ]) {
    const src = read(f);
    assert.ok(/size="lg"/.test(src), `${f}: size="lg"`);
    assert.ok(
      !/variant="outline"/.test(src),
      `${f}: no outline variant (secondary or the lime primary)`,
    );
  }
});

test("the oversight and enterprise radio cards are the Pro RadioButtonGroup", () => {
  for (const [f, name] of [
    ["oversight/briefing-form.tsx", "scope"],
    ["orgs/contact-form.tsx", "academies"],
  ]) {
    const src = read(f);
    assert.ok(src.includes('from "@heroui-pro/react/radio-button-group"'), `${f}: import`);
    assert.ok(src.includes("<RadioButtonGroup.Item"), `${f}: items`);
    assert.ok(src.includes("<RadioButtonGroup.Indicator>"), `${f}: the check`);
    assert.ok(src.includes(`name="${name}"`), `${f}: field name ${name} kept`);
    assert.ok(src.includes(`data-field="${name}"`), `${f}: data-field ${name} kept`);
    assert.ok(!/ov-seg|en-acad|<RadioGroup|<Radio[ .>]/.test(src), `${f}: no hand-made radio`);
  }
});

test("the demo and founding pickers are library Select / Autocomplete, no hand-built open, close or focus code", () => {
  for (const f of ["demo/pickers.tsx", "founding/picker.tsx"]) {
    const src = read(f);
    assert.ok(!/<dialog\b/.test(src), `${f}: no phone sheet`);
    assert.ok(!/showModal|matchMedia\(/.test(src), `${f}: no sheet or phone check`);
    assert.ok(!/addEventListener\(/.test(src), `${f}: no outside-press or key listeners`);
    assert.ok(!/useRef|requestAnimationFrame/.test(src), `${f}: no focus bookkeeping`);
    assert.ok(/<Select\b/.test(src), `${f}: Select`);
  }
  const demo = read("demo/pickers.tsx");
  assert.ok(/<Autocomplete\b/.test(demo) && /selectionMode: "multiple"/.test(demo));
  assert.ok(/<Tag\b/.test(demo) && /Tag\.RemoveButton/.test(demo), "the chosen sports are Tags");
});

test("the subscribe email is a library TextField and the button a library Button", () => {
  const src = read("library/subscribe-form.tsx");
  assert.ok(/<TextField\b/.test(src) && /<Input\b/.test(src));
  assert.ok(!/<input\b/.test(src) && !/<button\b/.test(src) && !/buttonVariants\(/.test(src));
  assert.ok(/<Button\b/.test(src));
});

test("the requests are pinned: URL and body key order", () => {
  // the lead forms: one `submitLeadForm` call per form, the body is the form's values (useLandForm)
  for (const [f, url] of [
    ["oversight/briefing-form.tsx", "/api/forms/oversight"],
    ["orgs/contact-form.tsx", "/api/forms/enterprise"],
  ]) {
    const src = read(f);
    assert.equal(src.match(/submitLeadForm\("([^"]+)"/g)?.length, 1, `${f}: one request site`);
    assert.ok(src.includes(`submitLeadForm("${url}", values)`), `${f}: ${url}`);
  }
  // the newsletter: email, list, then the honeypot
  const sub = read("library/subscribe-form.tsx");
  const m = /postForm\("\/api\/forms\/newsletter", \{([^}]*)\}/s.exec(sub);
  assert.ok(m, "newsletter request");
  assert.deepEqual(
    m[1]
      .split(",")
      .map((s) => s.trim().split(":")[0].trim())
      .filter(Boolean),
    ["email", "list", "[HONEYPOT]"],
  );
  // the founding application: the demo endpoint's keys in the endpoint's order
  const ap = read("founding/apply-form.tsx");
  const call = /submitApplication\(\{([^}]*)\}\)/s.exec(ap);
  assert.ok(call, "founding request");
  assert.deepEqual(
    call[1]
      .split(",")
      .map((s) => s.trim().split(":")[0].trim())
      .filter(Boolean),
    [
      "name",
      "email",
      "phone",
      "academy",
      "role",
      "size",
      "country",
      "sports",
      "message",
      "consent",
      "plan",
      "website",
    ],
  );
});
