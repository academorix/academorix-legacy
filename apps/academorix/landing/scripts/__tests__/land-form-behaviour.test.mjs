/**
 * HIGH RISK (forms): the fixtures of the behaviour harness (`land-form-behaviour.mjs`) are checked
 * WITHOUT a browser: all five forms are there with every flow, every flow has steps and the
 * recorded requests, no recorded request leaves localhost, the text holds no real data (only the
 * fake test values and the published contact address), and the compare function flags a changed
 * step, a missing flow and a changed request while it lets the documented difference through.
 * The proof itself (a browser against a dev server) is `node scripts/land-form-behaviour.mjs --check`.
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { behaviourView, compareForms, reduceResult, stripPaths } from "../land-form-behaviour.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const FORMS = ["contact", "enterprise", "briefing", "beta", "dpa", "demo", "demoplain", "demobad"];
/** Flows only some forms have (the beta form reacts to a button elsewhere on the page). */
const EXTRA = { beta: ["event"] };
const FLOWS = "main,ref,already,e400,e429,e500,e503,e404,e413,e415,abort,offline,sync".split(",");
/** The demo request has phases instead of one form: only the flows that need no failed-phase button. */
const DEMO_FLOWS = "main,ref,e400,e429,e500".split(",");
const flowsOf = (n) => (n.startsWith("demo") ? DEMO_FLOWS : [...FLOWS, ...(EXTRA[n] ?? [])]);
/** The plan the demo's request must carry, from the address the form was recorded on. */
const PLAN = { demo: "pro", demoplain: undefined, demobad: undefined };
const fixture = (n) =>
  JSON.parse(
    readFileSync(resolve(here, "..", "fixtures", "land-form-behaviour", `${n}.json`), "utf8"),
  );
const kindOf = {
  contact: "contact",
  enterprise: "enterprise",
  briefing: "oversight",
  beta: "beta",
  dpa: "dpa",
  demo: "demo",
  demoplain: "demo",
  demobad: "demo",
};

describe("land form behaviour fixtures", () => {
  for (const name of FORMS) {
    const fx = fixture(name);

    it(`${name}: every flow is there, with steps`, () => {
      assert.equal(fx.form, name);
      assert.deepEqual(Object.keys(fx.flows), flowsOf(name));
      for (const flow of Object.keys(fx.flows)) {
        const steps = fx.flows[flow];
        assert.ok(steps.length > 2, `${name} ${flow} has steps`);
        assert.equal(steps[0].name, "initial");
        assert.equal(steps.at(-1).name, "requests");
        assert.ok(Array.isArray(steps.at(-1).requests));
        for (const st of steps.slice(0, -1)) {
          assert.ok(st.text && st.text.length > 0, `${name} ${flow} ${st.name} has text`);
          assert.match(st.htmlSha256, /^[0-9a-f]{64}$/);
          assert.ok(st.htmlLength > 0);
        }
      }
      assert.ok(Object.keys(fx.expected).every((f) => FLOWS.includes(f) && fx.expected[f].reason));
    });

    it(`${name}: the recorded requests stay on localhost, to the form's endpoint, with the same body shape`, () => {
      let seen = 0;
      for (const flow of Object.keys(fx.flows)) {
        for (const r of fx.flows[flow].at(-1).requests) {
          seen++;
          assert.equal(r.method, "POST");
          assert.equal(r.url, `/api/forms/${kindOf[name]}`);
          assert.equal(r.headers["x-page-locale"], "en");
          assert.equal(r.headers["content-type"], "application/json");
          for (const h of ["origin", "referer"])
            assert.match(r.headers[h], /^http:\/\/localhost:PORT(\/|$)/);
          const body = JSON.parse(r.body);
          assert.equal(Object.keys(body).at(-1), "website", "the honeypot field goes last");
          assert.equal(body.website, "");
          assert.equal(body.email, "khalid@example.com");
          if (name in PLAN) assert.equal(body.plan, PLAN[name], `${name}: the plan sent`);
        }
      }
      assert.ok(seen >= (name in PLAN ? 5 : 10), `${name} recorded ${seen} requests`);
    });

    it(`${name}: no real data in the fixture`, () => {
      const raw = readFileSync(
        resolve(here, "..", "fixtures", "land-form-behaviour", `${name}.json`),
        "utf8",
      );
      const text = raw.replace(/"htmlSha256": "[0-9a-f]{64}"/g, "");
      for (const m of text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []) {
        assert.match(
          m,
          /@(example|academorix|academy)\.com/,
          `an address that is not a test value: ${m}`,
        );
      }
      assert.equal(text.match(/\+?\d[\d ()-]{8,}\d/g), null, "a phone-like number");
      assert.equal(/https?:\/\/(?!localhost:PORT)/.test(text), false, "a URL outside localhost");
    });
  }

  describe("compareForms", () => {
    const fx = fixture("contact");
    const clone = () => JSON.parse(JSON.stringify(fx));

    it("passes a run equal to the fixture", () => {
      const rows = compareForms(fx, clone());
      assert.ok(rows.length > 40);
      assert.ok(rows.every((r) => r.status === "PASS"));
    });

    it("flags a changed step (text, focus, button, request)", () => {
      for (const [flow, i, field, value] of [
        ["main", 1, "text", "changed"],
        ["main", 6, "active", { tag: "body" }],
        ["main", 4, "buttons", []],
        ["e500", 1, "htmlSha256", "0".repeat(64)],
      ]) {
        const live = clone();
        live.flows[flow][i][field] = value;
        const bad = compareForms(fx, live).filter((r) => r.status === "FAIL");
        assert.equal(bad.length, 1, `${flow} #${i} ${field}`);
        assert.deepEqual(bad[0].fields, [field]);
      }
      const live = clone();
      live.flows.ref.at(-1).requests[0].body = "{}";
      assert.equal(compareForms(fx, live).filter((r) => r.status === "FAIL").length, 1);
    });

    it("flags a missing flow and a missing step", () => {
      const live = clone();
      delete live.flows.e429;
      live.flows.main.pop();
      const bad = compareForms(fx, live).filter((r) => r.status === "FAIL");
      assert.deepEqual(bad.map((r) => r.flow).sort(), ["e429", "main"]);
    });

    it("lets the documented double-submit difference through, and only that", () => {
      // The contact fixture was re-recorded on the hook (ACA-2339): the enterprise one still holds
      // the old code's two requests and the documented difference.
      const ent = fixture("enterprise");
      const live = JSON.parse(JSON.stringify(ent));
      const sync = live.flows.sync;
      sync[1].requests = 1;
      sync[1].held = 1;
      sync.at(-1).requests = sync.at(-1).requests.slice(0, 1);
      const rows = compareForms(ent, live);
      assert.equal(rows.filter((r) => r.status === "FAIL").length, 0);
      assert.ok(rows.filter((r) => r.status === "EXPECTED").length >= 2);
      live.flows.sync[1].text = "changed";
      assert.equal(compareForms(ent, live).filter((r) => r.status === "FAIL").length, 1);
    });
  });

  it("reduceResult keeps the text and hashes the HTML, with the port renamed", () => {
    const full = {
      form: "x",
      flows: {
        a: [
          {
            name: "s",
            text: "t",
            html: "<p>x</p>",
            requests: [{ headers: { origin: "http://localhost:4085" } }],
          },
        ],
      },
    };
    const r = reduceResult(full).flows.a[0];
    assert.equal(r.text, "t");
    assert.equal(r.html, undefined);
    assert.equal(r.htmlLength, 8);
    assert.match(r.htmlSha256, /^[0-9a-f]{64}$/);
    assert.equal(r.requests[0].headers.origin, "http://localhost:PORT");
  });
});

describe("the behaviour view (a refactor that swaps a control for a library one)", () => {
  const live = (mutate) => {
    const fx = JSON.parse(JSON.stringify(fixture("briefing")));
    mutate(fx);
    return fx;
  };
  const view = (fx) => behaviourView(fx);

  it("ignores the HTML hash and length, the focused element's classes and the buttons' classes", () => {
    const changed = live((fx) => {
      for (const steps of Object.values(fx.flows)) {
        for (const st of steps) {
          if (st.htmlSha256) st.htmlSha256 = "0".repeat(64);
          if (st.htmlLength) st.htmlLength += 1;
          if (st.active) st.active.cls = "other";
          for (const b of st.buttons ?? []) b.cls = "other";
        }
      }
    });
    const rows = compareForms(view(fixture("briefing")), view(changed));
    assert.ok(rows.every((r) => r.status === "PASS"));
    // while the full comparison still sees it
    assert.ok(compareForms(fixture("briefing"), changed).some((r) => r.status === "FAIL"));
  });

  it("still flags a changed request, text or focus", () => {
    const body = live((fx) => {
      const req = fx.flows.main.at(-1).requests[0];
      req.body = req.body.replace("scope", "scoop");
    });
    assert.ok(compareForms(view(fixture("briefing")), view(body)).some((r) => r.status === "FAIL"));
    const text = live((fx) => {
      fx.flows.main[1].text += " x";
    });
    assert.ok(compareForms(view(fixture("briefing")), view(text)).some((r) => r.status === "FAIL"));
    const focus = live((fx) => {
      fx.flows.main[1].active = { ...fx.flows.main[1].active, tag: "div" };
    });
    assert.ok(
      compareForms(view(fixture("briefing")), view(focus)).some((r) => r.status === "FAIL"),
    );
  });
});

describe("a documented difference smaller than a key (expected[flow].strip)", () => {
  const step = (over = {}) => ({
    name: "s",
    live: [{ tag: "p", role: "alert", text: "x" }],
    fields: [{ name: "email", describedby: "#1-err", value: "" }],
    buttons: [{ text: "Go", busy: "true" }],
    requests: 0,
    ...over,
  });

  it("drops only the named properties", () => {
    const out = stripPaths(step(), ["live[].tag", "fields[].describedby", "buttons[].busy"]);
    assert.deepEqual(out.live, [{ role: "alert", text: "x" }]);
    assert.deepEqual(out.fields, [{ name: "email", value: "" }]);
    assert.deepEqual(out.buttons, [{ text: "Go" }]);
    assert.equal(out.requests, 0);
  });

  const fx = (strip) => ({
    flows: { main: [step()] },
    expected: { main: { strip, reason: "r" } },
  });

  it("lets the stripped difference through and still flags any other", () => {
    const strip = ["live[].tag"];
    const same = { flows: { main: [step({ live: [{ tag: "span", role: "alert", text: "x" }] })] } };
    assert.ok(compareForms(fx(strip), same).every((r) => r.status === "PASS"));
    const words = {
      flows: { main: [step({ live: [{ tag: "span", role: "alert", text: "y" }] })] },
    };
    assert.ok(compareForms(fx(strip), words).some((r) => r.status === "FAIL"));
    const value = {
      flows: { main: [step({ fields: [{ name: "email", describedby: "#1", value: "z" }] })] },
    };
    assert.ok(compareForms(fx(strip), value).some((r) => r.status === "FAIL"));
  });
});
