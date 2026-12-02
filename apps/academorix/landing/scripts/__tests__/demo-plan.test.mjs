/**
 * HIGH RISK (forms): behaviour pin for the demo request's plan (`useDemoPlan`,
 * src/components/land/sections/demo/booking-client.tsx). The plan sent with the request used to be set
 * by an effect that set state (oxlint react/set-state-in-effect); it is now a snapshot of the
 * address, read once the page is in the DOM (`useSyncExternalStore`: the server's and the
 * hydrating render's snapshot is "no plan", and so is the first render of a client-side
 * navigation, where the address is still the previous page's), kept once named. The old effect is
 * copied here word for word; both run on scripts/functions/hook-harness.function.mjs against the same fake
 * address and wrapper, for a hydrating client and for a client-side navigation, over the events
 * that can reach the form: the address with and without a plan, a plan the pricing document does
 * not name, a navigation from one plan to another or to none (a new `plans` array comes with the
 * new page), a `plans` array that loses or gains the plan, and a stale address in the first
 * render. What the request would carry (`plan`) and the mark on the wrapper (`data-plan`) are
 * compared after the first render and after every step. The browser proof of the request itself is
 * `node scripts/land-form-behaviour.mjs --check` (forms demo, demoplain, demobad).
 *
 * The one known difference (the last test): an address that changes its plan WITHOUT a new `plans`
 * array and without a navigation (nothing in the page does that) is followed by a later render now;
 * the old effect only looked again when `plans` changed.
 */
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { loadFunction, mount, react } from "../functions/hook-harness.function.mjs";

const FILE = "src/components/land/sections/demo/booking-client.tsx";

/** "hydrate": the server's page is in the DOM and React renders the server snapshot first. */
let mode = "hydrate";
/** The fake page: the address now, the address a render sees until its commit, the wrapper. */
let env;
/** useSyncExternalStore as React runs it: the snapshot of the render, checked again after commit. */
const useSyncExternalStore = (_subscribe, get, getServer) => {
  const first = react.useRef(true);
  const [, force] = react.useState(0);
  const value = first.current && mode === "hydrate" ? getServer() : get();
  react.useEffect(() => {
    first.current = false;
    // the address is committed before the passive effects (Next updates it in an insertion effect)
    env.visible = env.search;
    if (!Object.is(get(), value)) force((n) => n + 1);
  });
  return value;
};

const useNew = loadFunction(FILE, "useDemoPlan", {
  useSyncExternalStore,
  useState: react.useState,
  useEffect: react.useEffect,
  subscribe: () => () => {},
});

/* ---------- the code that was there ---------- */
function useOld(plans) {
  const [plan, setPlan] = react.useState(undefined);
  react.useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("plan") ?? undefined;
    if (p && plans.some((x) => x.id === p)) {
      setPlan(p);
      document.querySelector("[data-plan-root]")?.setAttribute("data-plan", p);
    }
  }, [plans]);
  return plan;
}

const realWindow = globalThis.window;
const realDocument = globalThis.document;
afterEach(() => {
  globalThis.window = realWindow;
  globalThis.document = realDocument;
  mode = "hydrate";
});

const PLANS = ["starter", "pro", "business", "enterprise"];
const plansOf = (ids = PLANS) => ids.map((id) => ({ id, label: id }));

function fakePage({ search, stale }) {
  const attrs = {};
  const wrapper = {
    setAttribute(k, v) {
      attrs[k] = v;
    },
  };
  env = {
    search,
    visible: mode === "hydrate" ? search : (stale ?? search),
    present: mode === "hydrate",
    rendering: false,
  };
  globalThis.window = {
    location: {
      get search() {
        // a render sees the address as it was before the navigation's commit
        return env.rendering ? env.visible : env.search;
      },
    },
  };
  globalThis.document = {
    querySelector: (sel) => {
      assert.equal(sel, "[data-plan-root]");
      return env.present ? wrapper : null;
    },
  };
  return attrs;
}

/** Runs `hook` on a fake page through `steps`; what the request would carry and the mark, per step. */
function run(hook, { search = "", stale, steps = [] }) {
  const attrs = fakePage({ search, stale });
  let plans = plansOf();
  let latest;
  const first = [];
  const root = mount(() => {
    env.rendering = true;
    latest = hook(plans);
    env.rendering = false;
    env.present = true; // the wrapper is in the DOM once the first render has committed
    if (!first.length) first.push(latest);
    return latest;
  });
  const view = () => ({ plan: latest, mark: attrs["data-plan"] });
  const seen = [view()];
  const env2 = {
    go(next, ids) {
      env.search = next; // the address changes with the new page
      if (ids) plans = plansOf(ids);
      else plans = plansOf(); // a new page brings a new array (a new object)
      root.rerender();
    },
    sameArray(next) {
      env.search = next;
      root.rerender();
    },
    swap(ids) {
      plans = plansOf(ids);
      root.rerender();
    },
    rerender: () => root.rerender(),
  };
  for (const step of steps) {
    step(env2);
    seen.push(view());
  }
  root.unmount();
  return { first: first[0], seen };
}

describe("the demo request's plan", () => {
  const same = (name, opts) => {
    for (const how of ["hydrate", "navigate"]) {
      it(`${name} (${how})`, () => {
        mode = how;
        const was = run(useOld, opts);
        const now = run(useNew, opts);
        assert.deepEqual(now, was);
      });
    }
  };

  it("the first render has no plan: the server's markup never depends on it", () => {
    mode = "hydrate";
    assert.equal(run(useNew, { search: "?plan=pro" }).first, undefined);
    mode = "navigate";
    assert.equal(run(useNew, { search: "?plan=pro" }).first, undefined);
  });

  it("names the plan of the address and marks the wrapper with it", () => {
    for (const how of ["hydrate", "navigate"]) {
      mode = how;
      const now = run(useNew, { search: "?plan=pro" });
      assert.deepEqual(now.seen[0], { plan: "pro", mark: "pro" });
    }
  });

  same("an address with a plan the pricing document names", { search: "?plan=pro" });
  same("an address without a plan", { search: "" });
  same("an address with other parameters", { search: "?utm=1&x=2" });
  same("an address with a plan among other parameters", { search: "?utm=1&plan=business&x=2" });
  same("a plan the pricing document does not name", { search: "?plan=nonsense" });
  same("an empty plan", { search: "?plan=" });
  same("a plan with different case", { search: "?plan=Pro" });
  same("the first plan of two", { search: "?plan=pro&plan=business" });
  same("a rerender with nothing new", { search: "?plan=pro", steps: [(e) => e.rerender()] });
  same("a new array with the same plans", {
    search: "?plan=pro",
    steps: [(e) => e.go("?plan=pro")],
  });
  same("a navigation from one plan to another", {
    search: "?plan=pro",
    steps: [(e) => e.go("?plan=business")],
  });
  same("a navigation from a plan to none keeps the plan (as before)", {
    search: "?plan=pro",
    steps: [(e) => e.go("")],
  });
  same("a navigation from none to a plan", {
    search: "",
    steps: [(e) => e.go("?plan=enterprise")],
  });
  same("a navigation to a plan the pricing document does not name", {
    search: "?plan=pro",
    steps: [(e) => e.go("?plan=nonsense")],
  });
  same("a navigation through several plans", {
    search: "",
    steps: [
      (e) => e.go("?plan=starter"),
      (e) => e.go("?plan=nonsense"),
      (e) => e.go("?plan=business"),
      (e) => e.go(""),
    ],
  });
  same("the plan leaves the pricing document", {
    search: "?plan=pro",
    steps: [(e) => e.swap(["starter", "business"])],
  });
  same("the plan joins the pricing document later", {
    search: "?plan=pro",
    steps: [(e) => e.swap(["starter"]), (e) => e.swap(["starter", "pro"])],
  });
  same("an address that names a plan only a later array knows", {
    search: "?plan=extra",
    steps: [(e) => e.swap([...PLANS, "extra"]), (e) => e.rerender()],
  });
  same("a stale address in the first render of a client navigation (no plan now)", {
    search: "",
    stale: "?plan=pro",
    steps: [(e) => e.rerender()],
  });
  same("a stale address in the first render of a client navigation (another plan now)", {
    search: "?plan=business",
    stale: "?plan=pro",
    steps: [(e) => e.rerender()],
  });

  it("a stale address never names the plan in a client navigation", () => {
    mode = "navigate";
    const now = run(useNew, { search: "", stale: "?plan=pro", steps: [(e) => e.rerender()] });
    assert.equal(now.first, undefined);
    assert.deepEqual(now.seen, [
      { plan: undefined, mark: undefined },
      { plan: undefined, mark: undefined },
    ]);
  });

  it("known difference: an address that changes plan with no new `plans` array and no navigation", () => {
    for (const how of ["hydrate", "navigate"]) {
      mode = how;
      const opts = {
        search: "?plan=pro",
        steps: [(e) => e.sameArray("?plan=business"), (e) => e.rerender()],
      };
      const was = run(useOld, opts);
      const now = run(useNew, opts);
      assert.equal(
        was.seen.at(-1).plan,
        "pro",
        "the old effect only looked again when plans changed",
      );
      assert.equal(now.seen.at(-1).plan, "business", "a later render follows the address");
    }
  });
});
