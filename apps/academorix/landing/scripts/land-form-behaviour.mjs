#!/usr/bin/env node
/**
 * Deterministic behaviour harness for the landing forms (contact, enterprise, briefing).
 *
 *   node scripts/land-form-behaviour.mjs --form contact|enterprise|briefing --out <file.json>
 *        [--base http://localhost:4085] [--flows main,ref,already,e400,e429,e500,e503,e413,e415,abort,offline,sync]
 *
 * It drives a real Chromium (Playwright from apps/academorix/journeys) against a LOCAL dev server only (the base
 * must be http://localhost:<port>; nothing else is accepted) and never reaches a real endpoint:
 * every `/api/forms/<kind>` request is answered by `page.route` with a scripted answer, so nothing
 * is sent to anyone. It exists to prove that a refactor of a form (the move to `useLandForm`) did
 * not change what a visitor sees, where focus goes, which button states show, or the one request
 * that goes out.
 *
 * What makes it deterministic (the first attempt compared the old code with itself and found
 * differences, so every source of drift is fixed here and named):
 *   - `reducedMotion: 'reduce'`, a fixed viewport, a fixed locale and time zone;
 *   - a fake clock (`page.clock.install` then `pauseAt`): `Date.now`, timers, intervals and
 *     animation frames only move when the script calls `tick(ms)` (the focus move on the sent view
 *     is an animation frame; the limit countdown is an interval on `Date.now`);
 *   - the answer of the stub is held on a promise while the pending state is snapshotted, so the
 *     sending state never races the network;
 *   - after every step the script waits until the page is quiet (two identical snapshots in a row,
 *     at most 2 s of real time), so a snapshot never catches a half-rendered popover;
 *   - ids React and react-aria draw (`:r5:`, `react-aria123`) are renamed by first appearance in
 *     each snapshot (the ids' own text is not a behaviour; which element has which id is kept);
 *   - the dev server's own overlay and the consent bar are not part of the form region.
 *
 * A snapshot holds: the visible text of the form region, a normalized copy of its HTML, the
 * active element (tag, name, id, data-field, role, class), the text of every `aria-live` and
 * `role=alert|status` node, the submit button's state (text, disabled, aria-disabled, aria-busy,
 * data-pending), and the requests the stub received (URL, method, headers, body).
 *
 * Reproduce the proof from the repo: start a dev server (`SANITY_DISABLED=1 NEXT_DIST_DIR=.next-4085
 * pnpm exec next dev --port 4085`), then `node scripts/land-form-behaviour.mjs --check [--base
 * http://localhost:4085]`: it runs all three forms and compares every step with the committed
 * fixtures in `scripts/fixtures/land-form-behaviour/` (PASS or FAIL per form, EXPECTED for the
 * documented double-submit difference, exit 1 on any FAIL). Other modes: `--form <name> --out
 * <file>` records a full run, `--record` records the compact fixture form, `--reduce <full> <out>`
 * converts, `--diff <a> <b>` compares two full runs (the determinism proof: two runs on one code
 * must be identical). `scripts/__tests__/land-form-behaviour.test.mjs` checks the fixtures and the compare
 * function without a browser.
 */
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

const PICKER_WORDS = [
  "Owner or director",
  "Admin or finance",
  "Head coach",
  "Something else",
  "Fewer than 50 athletes",
  "50 – 150 athletes",
  "150 – 750 athletes",
  "More than 750 athletes",
  "United Arab Emirates",
  "Saudi Arabia",
  "Bahrain",
  "Qatar",
  "Kuwait",
  "Oman",
  "Somewhere else",
  "Football",
  "Swimming",
  "Tennis",
  "Basketball",
  "Karate and martial arts",
  "Athletics",
  "Gymnastics",
  "Volleyball",
  "Handball",
  "Padel",
  "Other sport",
  "1 selected",
];

/** The founding application's selects (the same words as the demo's, and "what do you use today"). */
const FOUNDING_WORDS = [
  ...PICKER_WORDS.slice(0, 15),
  "Spreadsheets and messaging apps",
  "Another academy system",
  "Paper",
  "Nothing yet, we are opening",
];

const FORMS = {
  contact: {
    path: "/contact",
    kind: "contact",
    region: ".co-form",
    // ACA-2339: the submit button is enabled while the form is empty (an empty submit shows the
    // field notes), and the topic is a row of radio chips (the Pro RadioButtonGroup), not a Select.
    fill: async (p, page) => {
      await p.locator("[data-field=name] input").fill("Khalid Al Mansoori");
      await p.locator("[data-field=email] input").fill("khalid@example.com");
      await p.locator("[data-field=topic] .radio-button-group__item").first().click();
      await settle(page);
      await p
        .locator("[data-field=message] textarea")
        .fill("We run three academies and want to talk.");
    },
  },
  enterprise: {
    path: "/enterprise",
    // The radio cards show the long words on every screen (the segmented row showed the short
    // ones from 640 px): the labels of the academies choice are not compared as text.
    dropLines: [
      "One academy, several branches",
      "One, several branches",
      "2 to 5 academies",
      "2 to 5",
      "More than 5 academies",
      "More than 5",
      "A federation or authority",
      "An authority",
    ],
    kind: "enterprise",
    region: ".en-form",
    // The academies choice: the second card (the hand-made radio cards, or the library's).
    choose: (p, opts) =>
      p
        .locator(
          opts?.inner
            ? "[data-field=academies] .en-acad-c, [data-field=academies] .radio-button-group__item"
            : "[data-field=academies] .en-acad-o, [data-field=academies] .radio-button-group__item",
        )
        .nth(1)
        .click(),
    optionalFlows: ["firsterr"],
    fill: async (p, page, opts) => {
      const choose = FORMS.enterprise.choose;
      await p.locator("[data-field=name] input").fill("Khalid Al Mansoori");
      await p.locator("[data-field=email] input").fill("khalid@example.com");
      await p.locator("[data-field=organization] input").fill("Oryx Sports Group");
      await pickSelect(page, p, "role");
      if (!opts?.skipChoice) await choose(p);
      await p.locator("[data-field=message] textarea").fill("Eight academies in two emirates.");
      await p.locator("[data-field=consent] label").first().click();
    },
  },
  briefing: {
    path: "/oversight",
    kind: "oversight",
    region: ".ov-form",
    // "You oversee": the second card (the hand-made radio cards, or the library's).
    choose: (p, opts) =>
      p
        .locator(
          opts?.inner
            ? "[data-field=scope] .ov-seg-c, [data-field=scope] .radio-button-group__item"
            : "[data-field=scope] .ov-seg-o, [data-field=scope] .radio-button-group__item",
        )
        .nth(1)
        .click(),
    optionalFlows: ["firsterr"],
    fill: async (p, page, opts) => {
      const choose = FORMS.briefing.choose;
      await p.locator("[data-field=name] input").fill("Khalid Al Mansoori");
      await p.locator("[data-field=email] input").fill("khalid@example.com");
      await p.locator("[data-field=organization] input").fill("Federation of Sport");
      await pickSelect(page, p, "role");
      if (!opts?.skipChoice) await choose(p);
      await p.locator("[data-field=message] textarea").fill("Oversight of club licensing.");
      await p.locator("[data-field=consent] label").first().click();
    },
  },
  beta: {
    path: "/download",
    kind: "beta",
    region: ".ld-form",
    // The server may name the choices field `platforms` (the form calls it `assistants`).
    e400Extra: { platforms: "Server: choose a platform" },
    // A "notify me" button elsewhere on the page ticks a device in the form (an event).
    eventName: "academorix:beta-platform",
    extraFlows: ["event"],
    fill: async (p, page, opts) => {
      await p.locator("[data-field=name] input").fill("Khalid Al Mansoori");
      await p.locator("[data-field=email] input").fill("khalid@example.com");
      await pickSelect(page, p, "role");
      if (!opts?.skipChoices) await p.locator("[data-field=assistants] label").first().click();
      await p.locator("[data-field=consent] label").first().click();
    },
  },
  dpa: {
    path: "/trust",
    kind: "dpa",
    region: ".ld-form",
    fill: async (p, page) => {
      await p.locator("[data-field=name] input").fill("Khalid Al Mansoori");
      await p.locator("[data-field=email] input").fill("khalid@example.com");
      await p.locator("[data-field=organisation] input").fill("Oryx Sports Group");
      await pickSelect(page, p, "country");
      await p.locator("[data-field=consent] label").first().click();
    },
  },
  // The founding application (`/founding`): posts through the demo endpoint; sports are chips.
  founding: {
    path: "/founding",
    kind: "demo",
    dropLines: FOUNDING_WORDS,
    region: "form.ld-form",
    noAnother: true,
    fill: async (p, page) => {
      await p.locator("[data-field=name] input").fill("Khalid Al Mansoori");
      await p.locator("[data-field=email] input").fill("khalid@example.com");
      await p.locator("[data-field=academy] input").fill("Oryx Sports Group");
      await pickSelect(page, p, "country");
      await pickSelect(page, p, "size");
      await pickSelect(page, p, "role");
      await p.locator("[data-field=sports] button").first().click();
      await p.locator("[data-field=message] textarea").fill("Opening a second branch in January.");
      await p.locator("[data-field=consent] label").first().click();
    },
  },
  // The academy letter sign-up (`/resources`): one email field and a button.
  newsletter: {
    path: "/resources",
    kind: "newsletter",
    region: ".rs-form",
    flows: ["main", "already", "e429", "e500", "e503", "abort", "offline", "sync"],
    noAnother: true,
    emailSel: "input[type=email]",
    fill: async (p) => {
      await p.locator("input[type=email]").fill("khalid@example.com");
    },
  },
  demo: demoForm("/demo?plan=pro"),
  demoplain: demoForm("/demo"),
  demobad: demoForm("/demo?plan=not-a-plan"),
};

/**
 * The demo request (`/demo`, `components/land/sections/demo`): phases (form, failed, done) instead
 * of one form, so the region is the page's plan wrapper (always there) and only the flows that need
 * no button of the failed phase run. `?plan=` is what the lint fix of the plan's effect must keep:
 * the plan in the request body (`demo` names a plan, `demoplain` none, `demobad` one the pricing
 * document does not name) and the wrapper's `data-plan` mark in the HTML.
 */
function demoForm(path) {
  return {
    path,
    dropLines: PICKER_WORDS,
    kind: "demo",
    region: "[data-plan-root]",
    flows: ["main", "ref", "e400", "e429", "e500"],
    noAnother: true,
    noRetry: true,
    optionalFlows: ["sports"],
    fill: async (p, page, opts) => {
      await p.locator("[data-field=name] input").fill("Khalid Al Mansoori");
      await p.locator("[data-field=email] input").fill("khalid@example.com");
      await p.locator("[data-field=academy] input").fill("Oryx Sports Group");
      await pickSelect(page, p, "role");
      await pickSelect(page, p, "size");
      await pickSelect(page, p, "country");
      await pickMulti(page, p, "sports", opts?.sports ?? 1);
      await p.locator("[data-field=message] textarea").fill("Three academies in two emirates.");
      await p.locator("[data-field=consent] label").first().click();
    },
  };
}

/** The flows a form is recorded with: its own list, else the common ones, then its extras. */
export function flowsFor(name) {
  return FORMS[name].flows ?? [...ALL_FLOWS.split(","), ...(FORMS[name].extraFlows ?? [])];
}

/**
 * Let the fake clock run a little and the page settle: react-aria restores focus to the Select's
 * trigger in an animation frame, so a pick must finish (frames run) before the next real event,
 * or `data-focused` lands on the trigger in one run and not in the other.
 */
async function settle(page) {
  await new Promise((r) => setTimeout(r, 120));
  await page.clock.runFor(250);
  await new Promise((r) => setTimeout(r, 120));
}

/**
 * The control that opens a picker: the hand-made picker's button, a library Select's trigger, or a
 * library Autocomplete's trigger group (its own button is a hidden twin for the keyboard).
 */
const opener = (p, field) =>
  p
    .locator(
      `[data-field=${field}] .autocomplete__trigger, [data-field=${field}] .select__trigger, [data-field=${field}] button`,
    )
    .first();

async function pickSelect(page, p, field) {
  await opener(p, field).click();
  const opt = page.locator("[role=option]").first();
  await opt.waitFor({ state: "visible" });
  await settle(page);
  await opt.click();
  await settle(page);
}

/** A multiple picker (chips): open it, take the first `count` options, close it with Escape. */
async function pickMulti(page, p, field, count = 1) {
  await opener(p, field).click();
  const options = page.locator("[role=option]");
  await options.first().waitFor({ state: "visible" });
  await settle(page);
  for (let i = 0; i < count; i++) {
    await options.nth(i).click();
    await settle(page);
  }
  await page.keyboard.press("Escape");
  await settle(page);
}

/** Scripted answers of the stub endpoint. */
const ANSWERS = {
  ok: { status: 200, json: { ok: true } },
  ref: { status: 200, json: { ok: true, ref: "REF-1", reference: "ACD-2026-0001" } },
  already: { status: 200, json: { ok: true, already: true } },
  e400: {
    status: 400,
    json: {
      ok: false,
      errors: { email: "Server: this address is not accepted", name: "Server: name too short" },
    },
  },
  e429: {
    status: 429,
    headers: { "retry-after": "3" },
    json: { ok: false, error: "rate_limited" },
  },
  e500: { status: 500, json: { ok: false, error: "delivery_failed" } },
  e503: { status: 503, json: { ok: false, error: "unavailable" } },
  e404: { status: 404, json: { ok: false } },
  e413: { status: 413, json: { ok: false, error: "too_large" } },
  e415: { status: 415, json: { ok: false, error: "unsupported" } },
};

/** The in-page snapshot: serialized and run inside the browser. */
function snapshotInPage({ region }) {
  const root = document.querySelector(region);
  const ids = new Map();
  const ID = /(react-aria-?\d*-?)?(:r[0-9a-z]+:|_r_[0-9a-z]+_|react-aria\d+)/gi;
  const norm = (s) =>
    String(s ?? "").replace(ID, (m) => {
      if (!ids.has(m)) ids.set(m, `#${ids.size + 1}`);
      return ids.get(m);
    });
  const clean = (n) => {
    const c = n.cloneNode(true);
    c.querySelectorAll("style, script, svg path").forEach((x) => x.remove());
    return c.outerHTML.replace(/\s+/g, " ").replace(/> </g, ">\n<");
  };
  const describe = (el) => {
    if (!el) return null;
    const fld = el.closest("[data-field]");
    return {
      tag: el.tagName.toLowerCase(),
      id: norm(el.id) || null,
      name: el.getAttribute("name"),
      type: el.getAttribute("type"),
      dataField: fld ? fld.getAttribute("data-field") : null,
      role: el.getAttribute("role"),
      cls: el === document.body ? "" : String(el.getAttribute("class") ?? "").slice(0, 80),
      inRegion: Boolean(root && root.contains(el)),
      text: ["button", "a", "label"].includes(el.tagName.toLowerCase())
        ? (el.textContent || "").trim().slice(0, 60)
        : null,
    };
  };
  const live = [];
  document.querySelectorAll("[aria-live], [role=alert], [role=status]").forEach((el) => {
    if (!root || !(root.contains(el) || el.contains(root) || el === root)) return;
    live.push({
      tag: el.tagName.toLowerCase(),
      live: el.getAttribute("aria-live"),
      role: el.getAttribute("role"),
      text: (el.textContent || "").replace(/\s+/g, " ").trim(),
    });
  });
  const buttons = root
    ? [...root.querySelectorAll("button")]
        .filter((b) => !b.closest("[data-field]"))
        .map((b) => ({
          text: (b.textContent || "").replace(/\s+/g, " ").trim(),
          disabled: b.disabled,
          ariaDisabled: b.getAttribute("aria-disabled"),
          busy: b.getAttribute("aria-busy"),
          pending: b.getAttribute("data-pending"),
          cls: b.getAttribute("class"),
        }))
    : [];
  const fields = root
    ? [...root.querySelectorAll("input, textarea")].map((i) => ({
        name: i.getAttribute("name"),
        type: i.getAttribute("type"),
        value: i.type === "checkbox" || i.type === "radio" ? String(i.checked) : i.value,
        disabled: i.disabled,
        invalid: i.getAttribute("aria-invalid"),
        describedby: norm(i.getAttribute("aria-describedby")),
      }))
    : [];
  return {
    exists: Boolean(root),
    tag: root ? root.tagName.toLowerCase() : null,
    ariaBusy: root ? root.getAttribute("aria-busy") : null,
    ariaLabelledby: root ? norm(root.getAttribute("aria-labelledby")) : null,
    text: root
      ? root.innerText
          .replace(/[ \t]+/g, " ")
          .replace(/\n{2,}/g, "\n")
          .trim()
      : null,
    html: root ? norm(clean(root)) : null,
    active: describe(document.activeElement),
    live,
    buttons,
    fields,
  };
}

const ALL_FLOWS = "main,ref,already,e400,e429,e500,e503,e404,e413,e415,abort,offline,sync";
const FIXTURES = resolve(here, "fixtures/land-form-behaviour");

/**
 * The fixtures' text: the first three levels (form, flow, step) one line each, everything below a step
 * on that step's line. Same JSON as `JSON.stringify(value, null, 1)`, about 40 times fewer lines, so a
 * recording can be diffed and its steps counted without paging through thousands of lines.
 */
function inlineJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(inlineJson).join(", ")}]`;
  return `{${Object.entries(value)
    .map(([k, v]) => `${JSON.stringify(k)}: ${inlineJson(v)}`)
    .join(", ")}}`;
}

export function compactJson(value, depth = 0, expand = 3) {
  const pad = " ".repeat(depth);
  const isBox = value !== null && typeof value === "object";
  if (!isBox || Object.keys(value).length === 0) return JSON.stringify(value);
  if (depth >= expand) return inlineJson(value);
  if (Array.isArray(value))
    return `[\n${value.map((v) => `${pad} ${compactJson(v, depth + 1, expand)}`).join(",\n")}\n${pad}]`;
  return `{\n${Object.entries(value)
    .map(([k, v]) => `${pad} ${JSON.stringify(k)}: ${compactJson(v, depth + 1, expand)}`)
    .join(",\n")}\n${pad}}`;
}

/**
 * The compact form of a recorded run, what the fixtures hold: the snapshot's HTML becomes its
 * sha256 and length (the text, the focus, the live regions, the buttons, the fields and the
 * requests stay in full), and the port of the local server is replaced, so a check against a
 * dev server on any port compares equal.
 */
export function reduceResult(result) {
  const port = (v) =>
    JSON.parse(JSON.stringify(v).replace(/http:\/\/localhost:\d+/g, "http://localhost:PORT"));
  const flows = {};
  for (const [flow, steps] of Object.entries(result.flows)) {
    flows[flow] = steps.map((st) => {
      const { html, ...rest } = port(st);
      if (typeof html === "string") {
        return {
          ...rest,
          htmlSha256: createHash("sha256").update(html).digest("hex"),
          htmlLength: html.length,
        };
      }
      return rest;
    });
  }
  return { ...result, flows };
}

/**
 * The behaviour view of a (reduced) run: the same steps without what only a change of markup
 * moves (the HTML hash and length, the class names of the focused element and of the buttons).
 * What stays: every request (URL, method, headers, body), the visible text, the focus (tag, name,
 * field, role), the live regions, the buttons' words and states, the fields' values and validity.
 * `dropLines` removes lines of the options a library picker keeps in its hidden native select (and
 * in the open list), which the hand-made picker did not have in the page text; blank lines go too.
 * `--check --behaviour` compares this view, for a refactor that swaps a hand-made control for a
 * library one (the markup differs by design; what the visitor can do and what is sent must not).
 */
export function behaviourView(result, dropLines = []) {
  const drop = new Set(dropLines);
  const flows = {};
  for (const [flow, steps] of Object.entries(result.flows)) {
    flows[flow] = steps.map((st) => {
      const { htmlSha256: _a, htmlLength: _b, html: _c, ...rest } = st;
      if (rest.active) {
        // The ids react-aria draws are numbered by first appearance: a library field draws more.
        const { cls: _d, id: _i, ...active } = rest.active;
        rest.active = active;
      }
      if (rest.buttons) rest.buttons = rest.buttons.map(({ cls: _e, ...b }) => b);
      if (drop.size && typeof rest.text === "string") {
        rest.text = rest.text
          .split("\n")
          .filter((l) => l.trim() !== "" && !drop.has(l.trim()))
          .join("\n");
      }
      return rest;
    });
  }
  return { ...result, flows };
}

/**
 * A step without the named properties: `"live[].tag"` drops `tag` from every element of the step's
 * `live` list, `"held"` drops a plain key. A fixture lists these under `expected[flow].strip` for a
 * documented difference that is smaller than a whole key (everything else is still compared).
 */
export function stripPaths(step, paths) {
  if (!paths.length) return step;
  const out = { ...step };
  for (const path of paths) {
    const m = /^(\w+)\[\]\.(\w+)$/.exec(path);
    if (m) {
      if (Array.isArray(out[m[1]])) {
        out[m[1]] = out[m[1]].map(({ [m[2]]: _drop, ...rest }) => rest);
      }
    } else {
      delete out[path];
    }
  }
  return out;
}

/**
 * Compares a live (reduced) run with a fixture, step by step. A step is PASS when equal, EXPECTED
 * when it differs only in fields the fixture lists for that flow (the documented intended
 * difference, with its reason), and FAIL otherwise. A flow or step missing on either side fails.
 */
export function compareForms(fixture, live) {
  const out = [];
  const names = new Set([...Object.keys(fixture.flows), ...Object.keys(live.flows)]);
  for (const flow of names) {
    const fa = fixture.flows[flow];
    const fb = live.flows[flow];
    if (!fa || !fb) {
      out.push({
        flow,
        index: -1,
        name: "(flow)",
        status: "FAIL",
        fields: [fa ? "missing in live" : "missing in fixture"],
      });
      continue;
    }
    const allowed = fixture.expected?.[flow]?.fields ?? [];
    const strip = fixture.expected?.[flow]?.strip ?? [];
    for (let i = 0; i < Math.max(fa.length, fb.length); i++) {
      const x = stripPaths(fa[i] ?? {}, strip);
      const y = stripPaths(fb[i] ?? {}, strip);
      const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
      const which = [...keys].filter((k) => JSON.stringify(x[k]) !== JSON.stringify(y[k]));
      const status =
        which.length === 0 ? "PASS" : which.every((k) => allowed.includes(k)) ? "EXPECTED" : "FAIL";
      out.push({ flow, index: i, name: x.name ?? y.name, status, fields: which });
    }
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const get = (k, d) => {
    const i = args.indexOf(`--${k}`);
    return i >= 0 ? args[i + 1] : d;
  };
  if (args[0] === "--diff") return diff(args[1], args[2]);
  if (args[0] === "--reduce") {
    const full = JSON.parse(readFileSync(args[1], "utf8"));
    writeFileSync(args[2], compactJson(reduceResult(full)) + "\n");
    return;
  }
  const check = args.includes("--check");
  const names = get("form") ? [get("form")] : check ? Object.keys(FORMS) : [];
  if (!names.length || names.some((n) => !FORMS[n]))
    throw new Error("--form contact|enterprise|briefing (or --check for all three)");
  const base = get("base", "http://localhost:4085");
  if (!/^http:\/\/localhost:\d+$/.test(base))
    throw new Error("local servers only: http://localhost:<port>");
  const out = get("out");
  const flowsArg = get("flows");
  let failed = 0;
  for (const name of names) {
    const result = await runForm(name, base, flowsArg ? flowsArg.split(",") : flowsFor(name));
    if (!check) {
      const body = JSON.stringify(
        args.includes("--record") ? reduceResult(result) : result,
        null,
        1,
      );
      if (out) writeFileSync(out, body);
      else console.log(body);
      continue;
    }
    const fixture = JSON.parse(readFileSync(resolve(FIXTURES, `${name}.json`), "utf8"));
    const live = reduceResult(result);
    const behaviour = args.includes("--behaviour");
    const rows = behaviour
      ? compareForms(
          behaviourView(fixture, FORMS[name].dropLines),
          behaviourView(live, FORMS[name].dropLines),
        )
      : compareForms(fixture, live);
    for (const r of rows) {
      if (r.status === "PASS") continue;
      const why = r.status === "EXPECTED" ? ` (${fixture.expected[r.flow].reason})` : "";
      console.log(
        `${r.status} ${name} ${r.flow} #${r.index} ${r.name}: ${r.fields.join(", ")}${why}`,
      );
    }
    const n = (st) => rows.filter((r) => r.status === st).length;
    console.log(
      `${n("FAIL") ? "FAIL" : "PASS"} ${name}: ${n("PASS")} equal, ${n("EXPECTED")} expected differences, ${n("FAIL")} differ, of ${rows.length} steps`,
    );
    failed += n("FAIL");
  }
  if (failed) process.exit(1);
}

async function runForm(formName, base, flows) {
  const form = FORMS[formName];
  const require = createRequire(resolve(here, "..", "..", "e2e", "package.json"));
  const { chromium } = require("@playwright/test");
  const browser = await chromium.launch();
  const result = { form: formName, flows: {} };
  const FIXED = new Date("2026-11-17T12:00:00.000Z");

  for (const flow of flows) {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      reducedMotion: "reduce",
      locale: "en-US",
      timezoneId: "UTC",
      serviceWorkers: "block",
    });
    // Local only, by construction: a request to any other host (a consent click, a font, an
    // analytics call) is aborted and recorded; the run fails when there is one.
    const outside = [];
    await context.route(
      (u) => /^(https?|wss?):$/.test(u.protocol) && !LOCAL_HOSTS.has(u.hostname),
      (route) => {
        outside.push(route.request().method() + " " + route.request().url());
        return route.abort("blockedbyclient");
      },
    );
    const page = await context.newPage();
    const received = [];
    const steps = [];
    let answer = ANSWERS.ok;
    let hold = null; // a promise the stub awaits before answering
    let abort = false;
    let waiting = 0; // requests that arrived and are held

    await page.route(`**/api/forms/${form.kind}`, async (route) => {
      const req = route.request();
      received.push({
        url: new URL(req.url()).pathname,
        method: req.method(),
        headers: Object.fromEntries(
          Object.entries(req.headers())
            .filter(([k]) => !["user-agent", "cookie"].includes(k) && !k.startsWith("sec-"))
            .sort(),
        ),
        body: req.postData(),
      });
      if (hold) {
        waiting++;
        await hold;
        waiting--;
      }
      if (abort) return route.abort("failed");
      return route.fulfill({
        status: answer.status,
        headers: answer.headers,
        contentType: "application/json",
        body: JSON.stringify(answer.json),
      });
    });

    await page.goto(base + form.path, { waitUntil: "load", timeout: 240000 });
    await page.locator(form.region).first().waitFor({ state: "visible", timeout: 240000 });
    // The consent bar must not cover the form: accept it the way a visitor would.
    const consent = page.locator(".st-consent .st-acts button").first();
    if (await consent.count()) await consent.click().catch(() => {});
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.locator(form.region).first().scrollIntoViewIfNeeded();
    // The form must be hydrated before anything is typed.
    await page.waitForFunction(
      (r) => {
        const f = document.querySelector(r);
        return (
          f &&
          Object.keys(f).some((k) => k.startsWith("__reactFiber") || k.startsWith("__reactProps"))
        );
      },
      form.region,
      { timeout: 60000 },
    );
    await page.clock.install({ time: FIXED });
    await page.clock.pauseAt(new Date(FIXED.getTime() + 1000));

    const root = () => page.locator(form.region).first();
    const real = (ms) => new Promise((r) => setTimeout(r, ms));
    const snap = () => page.evaluate(snapshotInPage, { region: form.region });
    /** Move the fake clock, then wait until two snapshots in a row are equal. */
    const tick = async (ms = 100) => {
      await real(60);
      if (ms > 0) await page.clock.runFor(ms);
      let prev = JSON.stringify(await snap());
      for (let i = 0; i < 20; i++) {
        await real(100);
        const cur = JSON.stringify(await snap());
        if (cur === prev) return;
        prev = cur;
        if (i % 3 === 2) await page.clock.runFor(16);
      }
    };
    const step = async (name, extra) => {
      const s = await snap();
      steps.push({ name, ...s, requests: received.length, ...extra });
      if (process.env.HARNESS_LOG)
        console.error(
          `[${flow}] ${name}: ${JSON.stringify(s.text).slice(0, 160)} active=${JSON.stringify(s.active)} btn=${JSON.stringify(s.buttons.map((b) => [b.text, b.disabled, b.busy]))}`,
        );
    };
    const submit = () => root().locator("button[type=submit]").first();

    const clickSubmit = async () => {
      await submit().click({ timeout: 10000 });
    };

    await tick(0);
    await step("initial");

    if (flow === "main") {
      await (form.prepEmpty ? form.prepEmpty(root(), page) : Promise.resolve());
      await tick();
      await clickSubmit();
      await tick();
      await step("submit-empty");
      await root()
        .locator(form.emailSel ?? "[data-field=email] input")
        .fill("not-an-email");
      await tick();
      await step("invalid-email-typed");
      await form.fill(root(), page);
      await tick();
      await step("filled-valid");
      let release;
      hold = new Promise((r) => (release = r));
      await clickSubmit();
      await real(300);
      await tick(0);
      await step("pending", { held: waiting });
      // A double click on the button while the request is in flight: still one request.
      const box = (await submit().count()) ? await submit().boundingBox({ timeout: 2000 }) : null;
      if (box) await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
      await real(200);
      await tick(0);
      await step("pending-after-double-click", { held: waiting });
      release();
      hold = null;
      await real(300);
      await tick(200);
      await step("sent");
      if (!form.noAnother) {
        const another = root().locator("button").last();
        await another.click();
        await tick();
        await step("send-another");
      }
    } else if (flow === "event") {
      // A button elsewhere on the page ticks a device: before a submit, with errors showing (no
      // re-check), and after the form was sent (the form comes back with the text kept).
      const ids = await page.evaluate(
        (r) =>
          [...document.querySelectorAll(`${r} [data-field=assistants] input[type=checkbox]`)].map(
            (i) => i.value,
          ),
        form.region,
      );
      const fire = async (id) => {
        await page.evaluate(
          ([n, i]) => window.dispatchEvent(new CustomEvent(n, { detail: i })),
          [form.eventName, id],
        );
        await tick();
      };
      await fire(ids[0]);
      await step("event-first");
      await clickSubmit();
      await tick();
      await step("submit-with-one-device");
      await fire(ids[1]);
      await step("event-second-with-errors");
      await fire("not-a-device");
      await step("event-unknown-id");
      await form.fill(root(), page, { skipChoices: true });
      await tick();
      await step("filled");
      await clickSubmit();
      await real(300);
      await tick(200);
      await step("sent");
      await fire(ids[0]);
      await step("event-after-sent");
    } else if (flow === "sports") {
      // Several sports: the order they were chosen in, then one removed with its Tag's button.
      await form.fill(root(), page, { sports: 3 });
      await tick();
      await step("three-chosen");
      await root().locator('[data-field=sports] [aria-label^="Remove"]').nth(1).click();
      await tick();
      await step("second-removed");
      await clickSubmit();
      await real(300);
      await tick(200);
      await step("sent");
    } else if (flow === "firsterr") {
      // Every field filled except the radio group: the first field to fix is the radio group, and
      // focus goes there; then a card is chosen and the form is sent.
      await form.fill(root(), page, { skipChoice: true });
      await tick();
      await clickSubmit();
      await tick();
      await step("focus-first-error");
      await form.choose(root(), { inner: true });
      await tick();
      await step("chosen");
      await clickSubmit();
      await real(300);
      await tick(200);
      await step("sent");
    } else if (flow === "sync") {
      // Two submit events before React renders again: one request.
      await form.fill(root(), page);
      await tick();
      let release;
      hold = new Promise((r) => (release = r));
      await page.evaluate((r) => {
        const f = document.querySelector(r);
        f.requestSubmit();
        f.requestSubmit();
      }, form.region);
      await real(300);
      await tick(0);
      await step("pending-after-two-submit-events", { held: waiting });
      release();
      hold = null;
      await real(300);
      await tick(200);
      await step("sent");
    } else {
      const key = {
        ref: "ref",
        already: "already",
        e400: "e400",
        e429: "e429",
        e500: "e500",
        e503: "e503",
        e404: "e404",
        e413: "e413",
        e415: "e415",
        abort: "ok",
        offline: "ok",
      }[flow];
      answer = ANSWERS[key];
      if (flow === "e400" && form.e400Extra) {
        answer = {
          ...answer,
          json: { ...answer.json, errors: { ...answer.json.errors, ...form.e400Extra } },
        };
      }
      if (flow === "abort") abort = true;
      if (flow === "offline") {
        await context.setOffline(true);
        abort = true;
      }
      await form.fill(root(), page);
      await tick();
      await clickSubmit();
      await real(300);
      await tick(200);
      await step(`answer-${flow}`);
      if (flow === "e400") {
        // The server's field errors: fixing a field re-validates (validate-on-change).
        await root()
          .locator(form.emailSel ?? "[data-field=email] input")
          .fill("fixed@example.com");
        await tick();
        await step("e400-email-fixed");
        await root().locator("[data-field=name] input").fill("");
        await tick();
        await step("e400-name-cleared");
      }
      if (flow === "e429") {
        for (let s = 1; s <= 4; s++) {
          await page.clock.runFor(1000);
          await tick(0);
          await step(`countdown-${s}s`);
        }
        if (!form.noRetry) {
          answer = ANSWERS.ok;
          await clickSubmit();
          await real(300);
          await tick(200);
          await step("sent-after-countdown");
        }
      }
      if (
        !form.noRetry &&
        ["e500", "e503", "e404", "e413", "e415", "abort", "offline"].includes(flow)
      ) {
        if (flow === "offline") await context.setOffline(false);
        abort = false;
        answer = ANSWERS.ok;
        await clickSubmit();
        await real(300);
        await tick(200);
        await step("retry-sent");
      }
    }
    steps.push({ name: "requests", requests: received });
    result.flows[flow] = steps;
    if (outside.length) {
      await browser.close();
      throw new Error(
        `flow ${flow}: requests to a non-local host were attempted (and aborted): ${outside.join(", ")}`,
      );
    }
    await context.close();
  }
  await browser.close();
  return result;
}

function diff(a, b) {
  const A = JSON.parse(readFileSync(a, "utf8"));
  const B = JSON.parse(readFileSync(b, "utf8"));
  let bad = 0;
  let steps = 0;
  const flows = new Set([...Object.keys(A.flows), ...Object.keys(B.flows)]);
  for (const f of flows) {
    const sa = A.flows[f] ?? [];
    const sb = B.flows[f] ?? [];
    for (let i = 0; i < Math.max(sa.length, sb.length); i++) {
      steps++;
      const ja = JSON.stringify(sa[i]);
      const jb = JSON.stringify(sb[i]);
      if (ja === jb) continue;
      bad++;
      const x = sa[i] ?? {};
      const y = sb[i] ?? {};
      const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
      const which = [...keys].filter((k) => JSON.stringify(x[k]) !== JSON.stringify(y[k]));
      console.log(`DIFF ${f} #${i} ${x.name ?? y.name}: ${which.join(", ")}`);
      for (const k of which.slice(0, 3)) {
        console.log(`  A.${k}: ${JSON.stringify(x[k]).slice(0, 300)}`);
        console.log(`  B.${k}: ${JSON.stringify(y[k]).slice(0, 300)}`);
      }
    }
  }
  console.log(
    bad ? `${bad} of ${steps} steps differ` : `identical: ${steps} steps in ${flows.size} flows`,
  );
  process.exit(bad ? 1 : 0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
