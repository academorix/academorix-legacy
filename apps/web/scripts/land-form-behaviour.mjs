#!/usr/bin/env node
/**
 * Deterministic behaviour harness for the landing forms (contact, enterprise, briefing).
 *
 *   node scripts/land-form-behaviour.mjs --form contact|enterprise|briefing --out <file.json>
 *        [--base http://localhost:4085] [--flows main,ref,already,e400,e429,e500,abort,offline,sync]
 *
 * It drives a real Chromium (Playwright from tests/e2e) against a LOCAL dev server only (the base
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
 * Usage in the proof: run it twice on unchanged code and diff the two JSON files (they must be
 * identical), then once after a form was switched and diff against the first (`--diff a b`).
 */
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

const FORMS = {
  contact: {
    path: "/contact",
    kind: "contact",
    region: ".co-form",
    // The submit button stays disabled while the form is untouched: type one letter first.
    prepEmpty: async (p) => p.locator("[data-field=name] input").fill("x"),
    fill: async (p, page) => {
      await p.locator("[data-field=name] input").fill("Khalid Al Mansoori");
      await p.locator("[data-field=email] input").fill("khalid@example.com");
      await pickSelect(page, p, "topic");
      await p
        .locator("[data-field=message] textarea")
        .fill("We run three academies and want to talk.");
    },
  },
  enterprise: {
    path: "/enterprise",
    kind: "enterprise",
    region: ".en-form",
    fill: async (p, page) => {
      await p.locator("[data-field=name] input").fill("Khalid Al Mansoori");
      await p.locator("[data-field=email] input").fill("khalid@example.com");
      await p.locator("[data-field=organization] input").fill("Oryx Sports Group");
      await pickSelect(page, p, "role");
      await p.locator("[data-field=academies] .en-acad-o").nth(1).click();
      await p.locator("[data-field=message] textarea").fill("Eight academies in two emirates.");
      await p.locator("[data-field=consent] label").first().click();
    },
  },
  briefing: {
    path: "/oversight",
    kind: "oversight",
    region: ".ov-form",
    fill: async (p, page) => {
      await p.locator("[data-field=name] input").fill("Khalid Al Mansoori");
      await p.locator("[data-field=email] input").fill("khalid@example.com");
      await p.locator("[data-field=organization] input").fill("Federation of Sport");
      await pickSelect(page, p, "role");
      await p.locator("[data-field=scope] .ov-seg-o").nth(1).click();
      await p.locator("[data-field=message] textarea").fill("Oversight of club licensing.");
      await p.locator("[data-field=consent] label").first().click();
    },
  },
};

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

async function pickSelect(page, p, field) {
  await p.locator(`[data-field=${field}] button`).first().click();
  const opt = page.locator("[role=option]").first();
  await opt.waitFor({ state: "visible" });
  await settle(page);
  await opt.click();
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

async function main() {
  const args = process.argv.slice(2);
  const get = (k, d) => {
    const i = args.indexOf(`--${k}`);
    return i >= 0 ? args[i + 1] : d;
  };
  if (args[0] === "--diff") return diff(args[1], args[2]);
  const formName = get("form");
  const form = FORMS[formName];
  if (!form) throw new Error("--form contact|enterprise|briefing");
  const base = get("base", "http://localhost:4085");
  if (!/^http:\/\/localhost:\d+$/.test(base))
    throw new Error("local servers only: http://localhost:<port>");
  const out = get("out");
  const flows = get("flows", "main,ref,already,e400,e429,e500,e404,abort,offline,sync").split(",");

  const require = createRequire(resolve(here, "../../../tests/e2e/package.json"));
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
      await root().locator("[data-field=email] input").fill("not-an-email");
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
      const another = root().locator("button").last();
      await another.click();
      await tick();
      await step("send-another");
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
        e404: "e404",
        abort: "ok",
        offline: "ok",
      }[flow];
      answer = ANSWERS[key];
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
        await root().locator("[data-field=email] input").fill("fixed@example.com");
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
        answer = ANSWERS.ok;
        await clickSubmit();
        await real(300);
        await tick(200);
        await step("sent-after-countdown");
      }
      if (["e500", "e404", "abort", "offline"].includes(flow)) {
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
    await context.close();
  }
  await browser.close();
  if (out) writeFileSync(out, JSON.stringify(result, null, 1));
  else console.log(JSON.stringify(result, null, 1));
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

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
