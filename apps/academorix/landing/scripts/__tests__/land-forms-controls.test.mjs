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

const SECTIONS = new URL("../../src/components/land/sections/", import.meta.url);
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

/**
 * The opening tags of every `<Button ...>` in a source: read attribute by attribute, so a `>` inside
 * a `{...}` expression (an `onPress={() => ...}`), a string or a template does not end the tag early.
 */
export function buttonTags(src) {
  const tags = [];
  const re = /<Button(?=[\s/>])/g;
  let m;
  while ((m = re.exec(src))) {
    let i = m.index + "<Button".length;
    let depth = 0;
    let quote = "";
    for (; i < src.length; i++) {
      const c = src[i];
      if (quote) {
        if (c === "\\") i++;
        else if (c === quote) quote = "";
        continue;
      }
      if (c === '"' || c === "'" || (depth > 0 && c === "`")) quote = c;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    tags.push(src.slice(m.index, i + 1));
  }
  return tags;
}

test("the Button scanner reads past a > inside an expression, a string or a template", () => {
  const src = [
    '<Button className="rounded-(--radius)" onPress={() => go(a > b ? "x>" : `y>${z}`)} variant="ghost">',
    'ok</Button><ButtonGroup><Button\n  size="lg" type="submit" />',
  ].join("");
  const tags = buttonTags(src);
  assert.equal(tags.length, 2);
  assert.ok(tags[0].endsWith('variant="ghost">'), tags[0]);
  assert.ok(tags[0].includes('rounded-(--radius)"'));
  assert.ok(tags[1].includes('type="submit"') && tags[1].endsWith("/>"));
});

test("no form button wears a corner, press, keyline, height or padding class string", () => {
  let seen = 0;
  for (const f of FORM_FILES) {
    const src = read(f);
    assert.ok(!/shadow-\[0_0_0_1\.5px_var\(--keyline\)\]/.test(src), `${f}: keyline ring`);
    assert.ok(!/active:scale-\[0\.98\]/.test(src), `${f}: press scale`);
    for (const tag of buttonTags(src)) {
      seen++;
      assert.ok(!/rounded-\(--radius\)(?!-)/.test(tag), `${f}: corner class on a Button: ${tag}`);
      assert.ok(!/\b(h-12|px-5|text-base)\b/.test(tag), `${f}: size classes on a Button: ${tag}`);
      assert.ok(!/active:scale|keyline/.test(tag), `${f}: press or keyline on a Button: ${tag}`);
    }
  }
  assert.ok(seen > 15, `only ${seen} Buttons were scanned`);
});

test("each submit is large, and never the outline variant (the lime primary or the flat secondary)", () => {
  for (const f of FORM_FILES) {
    const tags = buttonTags(read(f));
    for (const tag of tags) {
      assert.ok(!/variant="outline"/.test(tag), `${f}: outline variant: ${tag}`);
      if (/type="submit"/.test(tag))
        assert.ok(/size="lg"/.test(tag), `${f}: submit not size lg: ${tag}`);
    }
  }
  // the letter's submit is a library Button too
  assert.ok(buttonTags(read("library/subscribe-form.tsx")).some((t) => /type="submit"/.test(t)));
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
    assert.ok(!/<dialog\b/.test(src), `${f}: no hand-built dialog`);
    assert.ok(!/showModal/.test(src), `${f}: no showModal`);
    assert.ok(!/useRef|requestAnimationFrame/.test(src), `${f}: no focus bookkeeping`);
    assert.ok(/<(Select|Autocomplete)\b/.test(src), `${f}: Select or Autocomplete`);
  }
  const demo = read("demo/pickers.tsx");
  assert.ok(!/matchMedia\(/.test(demo) && !/addEventListener\(/.test(demo), "demo: no phone check");
  assert.ok(/<Autocomplete\b/.test(demo) && /selectionMode: "multiple"/.test(demo));
  assert.ok(/<Tag\b/.test(demo) && /Tag\.RemoveButton/.test(demo), "the chosen sports are Tags");
});

test("the founding picker opens as the library's bottom sheet on a phone (ui.md: on phones the picker is a bottom sheet)", () => {
  const src = read("founding/picker.tsx");
  assert.ok(
    /useSyncExternalStore/.test(src) && /max-width: 767\.98px/.test(src),
    "phone width read live",
  );
  assert.ok(/<Drawer\.Backdrop\b/.test(src) && /placement="bottom"/.test(src), "a bottom Drawer");
  assert.ok(/<Drawer\.CloseTrigger aria-label=\{closeLabel\}/.test(src), "a named close button");
  assert.ok(
    /<ListBox\b/.test(src) && /<ListBox\.ItemIndicator \/>/.test(src),
    "the same list, check at the end",
  );
  // the form passes the shared "Close" word and keeps the field's posted value (the id) untouched
  const form = read("founding/apply-form.tsx");
  assert.ok(
    /closeLabel=\{form\.close\}/.test(form),
    "the close word is the founding form's own `close` field (Studio schema and dataset already have it)",
  );
  assert.ok(
    /<Autocomplete\b/.test(src) && !/<Select\b/.test(src),
    "desktop: Autocomplete, no Select",
  );
  assert.ok(/SEARCH_FROM = 8/.test(src) && /<SearchField\b/.test(src), "search from eight options");
  assert.ok(
    /aria-labelledby=\{`\$\{labelId\} \$\{valueId\}`\}/.test(src),
    "the phone trigger's name holds label and value",
  );
  assert.ok(
    /min-h-11/.test(src) && /data-\[selected=true\]:bg-accent-soft/.test(src),
    "44 px rows, chosen row tinted",
  );
  assert.ok(
    /onChange\(String\(k\)\)/.test(src),
    "the chosen id is what onChange gets, as in the Select",
  );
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

const FIXTURES = new URL("../fixtures/land-form-behaviour/", import.meta.url);
/** The body keys of the request each form sends, in the order the golden recorded them. */
const BODY_KEYS = {
  contact: ["name", "email", "topic", "message", "website"],
  enterprise: [
    "name",
    "email",
    "organization",
    "role",
    "academies",
    "message",
    "consent",
    "website",
  ],
  briefing: ["name", "email", "organization", "role", "scope", "message", "consent", "website"],
  beta: null,
  dpa: null,
  demo: [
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
  demoplain: null,
  demobad: null,
  founding: [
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
  newsletter: ["email", "list", "website"],
};

test("the goldens pin the request URL and body key order of every form", () => {
  for (const [name, keys] of Object.entries(BODY_KEYS)) {
    const fx = JSON.parse(readFileSync(new URL(`${name}.json`, FIXTURES), "utf8"));
    const reqs = fx.flows.main.at(-1).requests;
    assert.ok(reqs.length >= 1, `${name}: a request was recorded`);
    const req = reqs[0];
    assert.equal(req.method, "POST", name);
    assert.match(req.url, /^\/api\/forms\/[a-z]+$/, name);
    const order = Object.keys(JSON.parse(req.body));
    if (keys) assert.deepEqual(order, keys, `${name}: body key order`);
    else assert.ok(order.length >= 4 && order.at(-1) === "website", `${name}: ${order}`);
    // every other flow's request has the same keys in the same order
    for (const [flow, steps] of Object.entries(fx.flows)) {
      for (const r of steps.at(-1).requests) {
        assert.deepEqual(Object.keys(JSON.parse(r.body)), order, `${name} ${flow}: key order`);
      }
    }
  }
});
