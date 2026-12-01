/**
 * HIGH RISK (forms): the pure reducer behind `kit/use-land-form.ts` (`kit/land-form-machine.ts`)
 * is driven through every transition of today's forms: idle, change, validate-on-change after the
 * first submit, invalid submit, sending, sent, each named failure (with and without field errors),
 * a limit with its countdown to zero, retry, reset, the honeypot text, and a second submit while
 * one is in flight. The hook is rendered through `react-dom/server` for its initial state.
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const { createSubmitGate, initLandForm, isResting, landFormReducer, postSafely } =
  await import("../../src/components/land/kit/land-form-machine.ts");

const EMPTY = { name: "", email: "" };
const validate = (v) => {
  const e = {};
  if (v.name.trim().length < 2) e.name = "name";
  if (!v.email.includes("@")) e.email = "email";
  return e;
};
const run = (state, ...actions) => actions.reduce(landFormReducer, state);
const idle = () => initLandForm(EMPTY);
const change = (field, value) => ({ type: "change", field, value, validate });

describe("land-form-machine: reducer", () => {
  it("starts idle", () => {
    assert.deepEqual(idle(), {
      values: EMPTY,
      errors: {},
      submitted: false,
      pending: false,
      done: null,
      failure: null,
      limit: null,
      limits: 0,
      trap: "",
    });
  });

  it("change before the first submit sets the value and shows no error", () => {
    const s = run(idle(), change("name", "K"));
    assert.equal(s.values.name, "K");
    assert.deepEqual(s.errors, {});
  });

  it("an invalid submit shows the errors and sends nothing", () => {
    const s = run(idle(), { type: "validate-fail", errors: { name: "name", email: "email" } });
    assert.equal(s.submitted, true);
    assert.equal(s.pending, false);
    assert.deepEqual(s.errors, { name: "name", email: "email" });
  });

  it("validate-on-change: after the first submit every change re-validates", () => {
    let s = run(idle(), { type: "validate-fail", errors: validate(EMPTY) });
    s = run(s, change("name", "Khalid"));
    assert.deepEqual(s.errors, { email: "email" });
    s = run(s, change("email", "k@x.ae"));
    assert.deepEqual(s.errors, {});
    s = run(s, change("email", "nope"));
    assert.deepEqual(s.errors, { email: "email" });
  });

  it("a change without validate keeps the errors", () => {
    let s = run(idle(), { type: "validate-fail", errors: { name: "name" } });
    s = run(s, { type: "change", field: "name", value: "K" });
    assert.deepEqual(s.errors, { name: "name" });
  });

  it("sending: pending, errors and failure cleared, submitted", () => {
    const s = run(
      idle(),
      { type: "post-result", result: { kind: "failed", failure: "offline" }, values: EMPTY },
      { type: "submit-start" },
    );
    assert.equal(s.pending, true);
    assert.equal(s.submitted, true);
    assert.equal(s.failure, null);
    assert.deepEqual(s.errors, {});
    assert.equal(isResting(s), true);
  });

  it("a second submit while pending is ignored (same state object)", () => {
    const s = run(idle(), { type: "submit-start" });
    assert.equal(landFormReducer(s, { type: "submit-start" }), s);
  });

  it("sent: the sent view holds the values as sent, with the reference", () => {
    const sent = { name: "Khalid", email: "k@x.ae" };
    const s = run(run(idle(), change("name", "later edit"), { type: "submit-start" }), {
      type: "post-result",
      result: { kind: "sent", reference: "R1" },
      values: sent,
    });
    assert.equal(s.pending, false);
    assert.deepEqual(s.done, { values: sent, reference: "R1" });
    const plain = run(s, { type: "post-result", result: { kind: "sent" }, values: sent });
    assert.equal(plain.done.reference, undefined);
  });

  for (const failure of ["invalid", "unavailable", "deliveryFailed", "rateLimited", "offline"]) {
    it(`failure ${failure} without field errors keeps the inline errors`, () => {
      const s = run(run(idle(), { type: "submit-start" }), {
        type: "post-result",
        result: { kind: "failed", failure },
        values: EMPTY,
      });
      assert.equal(s.pending, false);
      assert.equal(s.failure, failure);
      assert.deepEqual(s.errors, {});
      assert.equal(s.done, null);
      assert.equal(isResting(s), false);
    });
  }

  it("failure with field errors replaces the inline errors (even an empty set)", () => {
    const start = run(
      idle(),
      { type: "validate-fail", errors: { name: "old" } },
      { type: "submit-start" },
    );
    const s = run(start, {
      type: "post-result",
      result: { kind: "failed", failure: "invalid", errors: { email: "Server says no" } },
      values: EMPTY,
    });
    assert.deepEqual(s.errors, { email: "Server says no" });
    assert.equal(s.failure, "invalid");
    const empty = run(start, {
      type: "post-result",
      result: { kind: "failed", failure: "unavailable", errors: {} },
      values: EMPTY,
    });
    assert.deepEqual(empty.errors, {});
  });

  it("the next submit after a failure clears it", () => {
    let s = run(idle(), {
      type: "post-result",
      result: { kind: "failed", failure: "offline" },
      values: EMPTY,
    });
    s = run(s, { type: "submit-start" });
    assert.equal(s.failure, null);
  });

  it("limit: the wait counts down to zero and the form is ready again", () => {
    let s = run(
      idle(),
      { type: "submit-start" },
      {
        type: "post-result",
        result: { kind: "limit", retryAfter: 3 },
        values: EMPTY,
      },
    );
    assert.deepEqual(s.limit, { seconds: 3, key: 1, left: 3 });
    assert.equal(s.pending, false);
    assert.equal(isResting(s), true);
    for (const left of [2, 1]) {
      s = run(s, { type: "tick", left });
      assert.equal(s.limit.left, left);
      assert.equal(isResting(s), true);
    }
    const same = landFormReducer(s, { type: "tick", left: 1 });
    assert.equal(same, s);
    s = run(s, { type: "tick", left: 0 });
    assert.equal(s.limit, null);
    assert.equal(isResting(s), false);
    assert.equal(s.failure, null);
  });

  it("a second limit gets a new key, so the same wait restarts", () => {
    let s = run(idle(), {
      type: "post-result",
      result: { kind: "limit", retryAfter: 60 },
      values: EMPTY,
    });
    s = run(s, { type: "tick", left: 0 });
    s = run(s, { type: "post-result", result: { kind: "limit", retryAfter: 60 }, values: EMPTY });
    assert.equal(s.limit.key, 2);
  });

  it("a tick with no limit changes nothing", () => {
    const s = idle();
    assert.equal(landFormReducer(s, { type: "tick", left: 0 }), s);
  });

  it("retry drops the failure and the limit and keeps the text", () => {
    let s = run(idle(), change("name", "Khalid"), {
      type: "post-result",
      result: { kind: "limit", retryAfter: 30 },
      values: EMPTY,
    });
    s = run(s, { type: "retry" });
    assert.equal(s.limit, null);
    assert.equal(s.values.name, "Khalid");
    const f = run(idle(), {
      type: "post-result",
      result: { kind: "failed", failure: "offline" },
      values: EMPTY,
    });
    assert.equal(run(f, { type: "retry" }).failure, null);
    const none = idle();
    assert.equal(landFormReducer(none, { type: "retry" }), none);
  });

  it("the honeypot text is kept apart from the values", () => {
    const s = run(idle(), { type: "trap", value: "bot" });
    assert.equal(s.trap, "bot");
    assert.deepEqual(s.values, EMPTY);
  });

  it("reset (send another): empty values, no errors, not submitted, trap kept", () => {
    const sent = { name: "Khalid", email: "k@x.ae" };
    const s = run(
      idle(),
      { type: "trap", value: "t" },
      { type: "validate-fail", errors: { name: "name" } },
      { type: "post-result", result: { kind: "sent" }, values: sent },
      { type: "reset", values: EMPTY },
    );
    assert.equal(s.done, null);
    assert.deepEqual(s.values, EMPTY);
    assert.deepEqual(s.errors, {});
    assert.equal(s.submitted, false);
    assert.equal(s.failure, null);
    assert.equal(s.trap, "t");
  });

  it("adopt (a button elsewhere changes the values): the sent view goes, errors and failure stay, nothing re-validates", () => {
    const sent = { name: "Khalid", email: "k@x.ae" };
    const update = (v) => ({ ...v, name: "Sara" });
    // Before a submit: only the values change.
    let s = run(idle(), { type: "adopt", update });
    assert.equal(s.values.name, "Sara");
    assert.deepEqual(s.errors, {});
    assert.equal(s.submitted, false);
    // With errors showing: the errors stay as they were, even if the new values would be valid.
    s = run(
      idle(),
      { type: "validate-fail", errors: { name: "name", email: "email" } },
      { type: "adopt", update },
    );
    assert.deepEqual(s.errors, { name: "name", email: "email" });
    assert.equal(s.submitted, true);
    // After a send: the sent view goes and the text is kept.
    s = run(
      idle(),
      { type: "change", field: "email", value: "k@x.ae" },
      { type: "post-result", result: { kind: "sent" }, values: sent },
      { type: "adopt", update },
    );
    assert.equal(s.done, null);
    assert.deepEqual(s.values, { name: "Sara", email: "k@x.ae" });
    // An update that returns the same values still takes the sent view away.
    s = run(
      idle(),
      { type: "post-result", result: { kind: "sent" }, values: sent },
      {
        type: "adopt",
        update: (v) => v,
      },
    );
    assert.equal(s.done, null);
  });
});

describe("use-land-form: initial state through react-dom/server", () => {
  const require = createRequire(import.meta.url);
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const stub = new Proxy(() => null, { get: (_t, key) => (key === "__esModule" ? true : stub) });
  const cache = new Map();
  const load = (file) => {
    if (cache.has(file)) return cache.get(file).exports;
    const out = ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText;
    const mod = { exports: {} };
    cache.set(file, mod);
    const req = (id) => {
      if (id === "react" || id === "react/jsx-runtime") return require(id);
      if (id === "./land-form-machine")
        return load(resolve(root, "src", "components", "land", "kit", "land-form-machine.ts"));
      if (id === "./form-states")
        return load(resolve(root, "src", "components", "land", "kit", "form-states.tsx"));
      if (id === "@/src/functions/forms/schemas.function") return { HONEYPOT: "website" };
      return stub;
    };
    new Function("exports", "require", "module", out)(mod.exports, req, mod);
    return mod.exports;
  };
  const { useLandForm, fromAnswer, fromSubmit } = load(
    resolve(root, "src", "components", "land", "kit", "use-land-form.ts"),
  );

  it("renders the idle state, not resting, no limit", () => {
    const Probe = () => {
      const f = useLandForm({ empty: EMPTY, validate, post: async () => ({ kind: "sent" }) });
      return h("i", {
        "data-state": JSON.stringify(f.state),
        "data-resting": String(f.resting),
        "data-limited": String(f.limited),
        "data-left": String(f.left),
        "data-submit": typeof f.submit,
      });
    };
    const html = renderToStaticMarkup(h(Probe));
    const attr = (n) => new RegExp(`data-${n}="([^"]*)"`).exec(html)[1].replaceAll("&quot;", '"');
    assert.deepEqual(JSON.parse(attr("state")), initLandForm(EMPTY));
    assert.equal(attr("resting"), "false");
    assert.equal(attr("limited"), "false");
    assert.equal(attr("left"), "0");
    assert.equal(attr("submit"), "function");
  });

  it("maps the adapters' answers onto the machine's", () => {
    assert.deepEqual(fromAnswer({ kind: "sent", reference: "R" }), {
      kind: "sent",
      reference: "R",
    });
    assert.deepEqual(fromAnswer({ kind: "already" }), { kind: "sent" });
    assert.deepEqual(fromAnswer({ kind: "limit", retryAfter: 7 }), {
      kind: "limit",
      retryAfter: 7,
    });
    assert.deepEqual(fromAnswer({ kind: "invalid", errors: { a: "b" } }), {
      kind: "failed",
      failure: "invalid",
      errors: { a: "b" },
    });
    assert.deepEqual(fromAnswer({ kind: "failed", failure: "offline" }), {
      kind: "failed",
      failure: "offline",
    });
    assert.deepEqual(fromSubmit({ ok: true }), { kind: "sent" });
    assert.deepEqual(fromSubmit({ ok: false, failure: "offline" }), {
      kind: "failed",
      failure: "offline",
      errors: {},
    });
    assert.deepEqual(fromSubmit({ ok: false, failure: "invalid", errors: { a: "b" } }), {
      kind: "failed",
      failure: "invalid",
      errors: { a: "b" },
    });
  });
});

describe("the submit gate: a double submit before the next render sends one request", () => {
  it("lets the first submit in and refuses a second until the first leaves", () => {
    const gate = createSubmitGate();
    assert.equal(gate.busy, false);
    assert.equal(gate.enter(), true, "the first submit enters");
    assert.equal(gate.busy, true);
    assert.equal(gate.enter(), false, "a second submit before the first finishes is refused");
    assert.equal(gate.enter(), false, "and a third");
    gate.leave();
    assert.equal(gate.busy, false);
    assert.equal(
      gate.enter(),
      true,
      "after leaving, a new submit is allowed (retry, next attempt)",
    );
  });

  it("two submit events fired back to back call the post once (the hook's submit, simulated with the gate)", async () => {
    // The hook's submit is: `if (resting || !gate.enter()) return; try { await send() } finally { gate.leave() }`.
    // The render-time `resting` is still false for both events: only the gate stops the second.
    const gate = createSubmitGate();
    let posts = 0;
    let release;
    const slowPost = () => {
      posts += 1;
      return new Promise((r) => (release = r));
    };
    const submit = async () => {
      if (!gate.enter()) return;
      try {
        await slowPost();
      } finally {
        gate.leave();
      }
    };
    const first = submit();
    const second = submit();
    await second;
    assert.equal(posts, 1, "one request for two events");
    release();
    await first;
    assert.equal(gate.busy, false, "the gate opens again when the request ends, also on failure");
  });

  it("the gate opens again when the post throws (a network error must not lock the form)", async () => {
    const gate = createSubmitGate();
    const submit = async () => {
      if (!gate.enter()) return;
      try {
        throw new Error("network");
      } finally {
        gate.leave();
      }
    };
    await assert.rejects(submit(), /network/);
    assert.equal(gate.busy, false);
  });

  it("the hook really uses the gate before it posts, and leaves it in finally (static check of the source)", () => {
    const src = readFileSync(
      resolve(
        dirname(fileURLToPath(import.meta.url)),
        "..",
        "..",
        "src",
        "components",
        "land",
        "kit",
        "use-land-form.ts",
      ),
      "utf8",
    );
    assert.match(src, /createSubmitGate\(\)/, "the hook creates a gate");
    assert.match(src, /if \(resting \|\| !gate\.enter\(\)\) return;/, "submit asks the gate first");
    assert.match(src, /finally\s*\{\s*gate\.leave\(\);\s*\}/, "and leaves it in a finally");
    const enter = src.indexOf("gate.enter()");
    const post = src.indexOf("await postSafely(");
    assert.ok(enter > -1 && post > -1, "both calls exist");
    // `send` (which posts) is only called inside the guarded block of `submit`.
    assert.match(
      src,
      /await send\(ev\.currentTarget\)/,
      "the post lives in send, called under the gate",
    );
  });
});

describe("follow-ups 13 and 14", () => {
  it("13: an adapter that rejects or throws ends in a named failure, never a stuck pending", async () => {
    const boom = () => Promise.reject(new Error("network"));
    const thrown = () => {
      throw new Error("sync");
    };
    assert.deepEqual(await postSafely(boom, "deliveryFailed"), {
      kind: "failed",
      failure: "deliveryFailed",
    });
    assert.deepEqual(await postSafely(thrown, "deliveryFailed"), {
      kind: "failed",
      failure: "deliveryFailed",
    });
    // The same through the machine: pending ends and the visitor's text stays.
    const typed = run(idle(), change("name", "Ada"), { type: "submit-start" });
    assert.equal(typed.pending, true);
    const after = landFormReducer(typed, {
      type: "post-result",
      result: await postSafely(boom, "deliveryFailed"),
      values: typed.values,
      empty: EMPTY,
    });
    assert.equal(after.pending, false);
    assert.equal(after.failure, "deliveryFailed");
    assert.equal(after.values.name, "Ada");
    // An answer that does not reject passes through unchanged.
    const ok = { kind: "sent", reference: "r1" };
    assert.deepEqual(await postSafely(() => Promise.resolve(ok), "deliveryFailed"), ok);
  });

  it("14: a sent form forgets the values (the sent view keeps its own copy); other results keep them", () => {
    const typed = run(idle(), change("name", "Ada"), change("email", "ada@x.test"));
    const sending = landFormReducer(typed, { type: "submit-start" });
    const sent = landFormReducer(sending, {
      type: "post-result",
      result: { kind: "sent" },
      values: typed.values,
      empty: EMPTY,
    });
    assert.deepEqual(sent.values, EMPTY);
    assert.deepEqual(sent.done.values, typed.values);
    // A button elsewhere on the page (adopt) now shows an empty form, not the earlier visitor's.
    const adopted = landFormReducer(sent, { type: "adopt", update: (v) => ({ ...v, name: "" }) });
    assert.equal(adopted.done, null);
    assert.deepEqual(adopted.values, EMPTY);
    // Failure and limit keep what was typed.
    for (const result of [
      { kind: "failed", failure: "offline" },
      { kind: "limit", retryAfter: 30 },
    ]) {
      const kept = landFormReducer(sending, {
        type: "post-result",
        result,
        values: typed.values,
        empty: EMPTY,
      });
      assert.deepEqual(kept.values, typed.values, result.kind);
    }
    // Without `empty` (an older caller) the values stay as they were.
    const legacy = landFormReducer(sending, {
      type: "post-result",
      result: { kind: "sent" },
      values: typed.values,
    });
    assert.deepEqual(legacy.values, typed.values);
  });

  it("14b: after sent and an adopt, the first key typed shows no error on the empty fields", () => {
    const typed = run(idle(), change("name", "Ada"), change("email", "ada@x.test"));
    const sent = run(
      typed,
      { type: "submit-start" },
      {
        type: "post-result",
        result: { kind: "sent" },
        values: typed.values,
        empty: EMPTY,
      },
    );
    assert.equal(sent.submitted, false);
    assert.deepEqual(sent.errors, {});
    assert.equal(sent.failure, null);
    const adopted = run(sent, { type: "adopt", update: (v) => ({ ...v, name: "" }) });
    const keyed = run(adopted, change("name", "B"));
    assert.deepEqual(keyed.errors, {}, "no error on the empty email field after the first key");
    // A failed or limited send is still a tried form: errors and the submitted flag are kept.
    const failed = run(run(idle(), change("name", "A"), { type: "submit-start" }), {
      type: "post-result",
      result: { kind: "failed", failure: "invalid", errors: { name: "name" } },
      values: EMPTY,
      empty: EMPTY,
    });
    assert.equal(failed.submitted, true);
    assert.deepEqual(failed.errors, { name: "name" });
  });
});
