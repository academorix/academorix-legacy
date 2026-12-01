/*
 * Behaviour pin for the resources hub's search and filters (`useHubFilter`,
 * src/components/land/sections/library/hub-controls.tsx). The filter from the address, the slot for the
 * empty state and the counts used to be set by effects that set state (oxlint
 * react/set-state-in-effect). They are now read while rendering once the page is in the DOM
 * (`useSlotReady`, a useSyncExternalStore: false in the server and hydrating render, so the markup
 * matches, and false in the first render of a client-side navigation, where the page is in the DOM
 * only after that render has committed) and counted from the cards already drawn; the effect only
 * hides and shows cards. The old component logic is copied here word for word; both run on
 * scripts/functions/hook-harness.function.mjs against the same fake page and the same typing, filter presses and
 * addresses, for a hydrating client and for a client-side navigation, and what the component would
 * draw (filter, empty, counts, slot, first render) and what the page shows (hidden cards and
 * sections) are compared after each step. The new code is cut out of the source;
 * `useSyncExternalStore` is a stand-in that returns the server snapshot while hydrating and checks
 * the client snapshot again after commit, as React does.
 */
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { loadFunction, mount, react } from "../functions/hook-harness.function.mjs";

const FILE = "src/components/land/sections/library/hub-controls.tsx";
const KINDS = ["articles", "playbooks", "templates"];

/**
 * How the client comes to the page. "hydrate": the server's page is already in the DOM and React
 * renders the server snapshot first. "navigate": a client-side navigation into the hub, where the
 * first render is a client one and the cards and the slot are only in the DOM once it has committed.
 */
let mode = "hydrate";
/** useSyncExternalStore as React runs it: the snapshot of the render, checked again after commit. */
const useSyncExternalStore = (_subscribe, get, getServer) => {
  const first = react.useRef(true);
  const [, force] = react.useState(0);
  const value = first.current && mode === "hydrate" ? getServer() : get();
  react.useEffect(() => {
    first.current = false;
    if (!Object.is(get(), value)) force((n) => n + 1);
  });
  return value;
};

const scan = loadFunction(FILE, "scan", {});
const apply = loadFunction(FILE, "apply", { scan });
const useSlotReady = loadFunction(FILE, "useSlotReady", {
  useSyncExternalStore,
  subscribe: () => () => {},
});
const useNew = loadFunction(FILE, "useHubFilter", {
  useSlotReady,
  useState: react.useState,
  useMemo: react.useMemo,
  useEffect: react.useEffect,
  scan,
  apply,
  KINDS,
});

/* ---------- the code that was there ---------- */
function oldApply(kind, query) {
  const q = query.trim().toLocaleLowerCase();
  const found = { articles: 0, playbooks: 0, templates: 0 };
  let shown = 0;
  for (const el of document.querySelectorAll("[data-rs-item]")) {
    const own = el.dataset.rsItem;
    const matches = !q || (el.dataset.rsText ?? "").includes(q);
    if (matches && own in found) found[own] += 1;
    const ok = (kind === "all" || own === kind) && matches;
    el.toggleAttribute("data-rs-hidden", !ok);
    if (ok) shown += 1;
  }
  for (const sec of document.querySelectorAll("[data-rs-sec]")) {
    const any = sec.querySelector("[data-rs-item]:not([data-rs-hidden])");
    sec.toggleAttribute("data-rs-hidden", !any);
  }
  return { shown, found };
}
function useOld(counts) {
  const [kind, setKind] = react.useState("all");
  const [query, setQuery] = react.useState("");
  const [empty, setEmpty] = react.useState(false);
  const [found, setFound] = react.useState(counts);
  const [slot, setSlot] = react.useState(null);

  react.useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("type");
    if (t && KINDS.includes(t)) setKind(t);
    setSlot(document.getElementById("rs-empty-slot"));
  }, []);

  react.useEffect(() => {
    const r = oldApply(kind, query);
    setEmpty(r.shown === 0);
    setFound(r.found);
  }, [kind, query]);

  react.useEffect(() => () => void oldApply("all", ""), []);
  return { kind, setKind, query, setQuery, slot, empty, found };
}

/* ---------- a fake page ---------- */
const realWindow = globalThis.window;
const realDocument = globalThis.document;
afterEach(() => {
  globalThis.window = realWindow;
  globalThis.document = realDocument;
});

const CARDS = [
  ["articles", "how to run a trial day", "s1"],
  ["articles", "attendance tips for coaches", "s1"],
  ["playbooks", "onboarding a new academy", "s2"],
  ["templates", "consent form for trips", "s3"],
  ["templates", "attendance sheet", "s3"],
];
function fakePage(search) {
  const hidden = new Set();
  const page = { present: mode === "hydrate" };
  const mark = (id) => ({
    toggleAttribute(name, force) {
      assert.equal(name, "data-rs-hidden");
      if (force) hidden.add(id);
      else hidden.delete(id);
    },
  });
  const items = CARDS.map(([kind, text, sec], i) => ({
    id: `item${i}`,
    sec,
    dataset: { rsItem: kind, rsText: text },
    ...mark(`item${i}`),
  }));
  const secs = ["s1", "s2", "s3"].map((id) => ({
    id,
    ...mark(id),
    querySelector: () => items.find((card) => card.sec === id && !hidden.has(card.id)) ?? null,
  }));
  const slot = { id: "rs-empty-slot" };
  globalThis.window = { location: { search } };
  globalThis.document = {
    querySelectorAll: (sel) => (!page.present ? [] : sel === "[data-rs-item]" ? items : secs),
    getElementById: (id) => (page.present && id === "rs-empty-slot" ? slot : null),
  };
  return Object.assign(page, { hidden, slot });
}

const counts = { articles: 2, playbooks: 1, templates: 2 };

function run(hook, steps, search = "") {
  const page = fakePage(search);
  const firstRender = [];
  let latest;
  const root = mount(() => {
    latest = hook(counts);
    // a navigation's cards and slot are in the DOM by the time the render has committed
    page.present = true;
    firstRender.push({
      kind: latest.kind,
      empty: latest.empty,
      found: latest.found,
      slot: latest.slot,
    });
    return latest;
  });
  const view = () => ({
    kind: latest.kind,
    query: latest.query,
    empty: latest.empty,
    found: { ...latest.found },
    slot: latest.slot === page.slot ? "slot" : latest.slot,
    hidden: [...page.hidden].sort(),
  });
  const seen = [view()];
  const env = {
    type: (q) => {
      latest.setQuery(q);
      root.flush();
    },
    choose: (k) => {
      latest.setKind(k);
      root.flush();
    },
    rerender: () => root.rerender(),
  };
  for (const step of steps) {
    step(env);
    seen.push(view());
  }
  root.unmount();
  return { first: firstRender[0], seen, after: [...page.hidden] };
}

describe("the resources hub's filters and search", () => {
  afterEach(() => {
    mode = "hydrate";
  });

  const same = (name, steps, search) => {
    for (const how of ["hydrate", "navigate"]) {
      it(`${name} (${how})`, () => {
        mode = how;
        const was = run(useOld, steps, search);
        const now = run(useNew, steps, search);
        assert.deepEqual(now, was);
      });
    }
  };

  it("the first render is the server's: all, not empty, the given counts, no slot", () => {
    mode = "hydrate";
    const first = run(useNew, [], "?type=playbooks").first;
    assert.deepEqual(first, { kind: "all", empty: false, found: counts, slot: null });
  });

  same("opens on all with every card", [() => {}]);
  same("opens on the address's filter", [() => {}, (e) => e.rerender()], "?type=playbooks");
  same("ignores an unknown filter in the address", [() => {}], "?type=nonsense");
  same("ignores other parameters", [() => {}], "?utm=1&q=x");
  same("a filter press hides the other kinds, and all brings them back", [
    (e) => e.choose("templates"),
    (e) => e.choose("articles"),
    (e) => e.choose("all"),
  ]);
  same("typing counts what the query finds, whatever the filter", [
    (e) => e.type("attendance"),
    (e) => e.choose("templates"),
    (e) => e.type("Attendance "),
    (e) => e.type(""),
  ]);
  same("a search with no result says so, and clearing it brings the cards back", [
    (e) => e.type("zzz"),
    (e) => e.type("zzz2"),
    (e) => e.type(""),
  ]);
  same("a filter with a query that rules everything out", [
    (e) => e.choose("playbooks"),
    (e) => e.type("attendance"),
    (e) => e.choose("all"),
  ]);
  same("a rerender with nothing new changes nothing", [
    (e) => e.type("trial"),
    (e) => e.rerender(),
  ]);
  same(
    "the address's filter is read once: later presses are not overridden",
    [(e) => e.choose("all"), (e) => e.rerender(), (e) => e.type("form")],
    "?type=templates",
  );
});

describe("a client-side navigation into the hub", () => {
  it("finds the cards and the empty slot once the page has committed, and shows the empty filter", () => {
    mode = "navigate";
    // `?type=playbooks` with a search that finds nothing: the empty state must be drawn at once
    const page = fakePage("?type=templates");
    let latest;
    const root = mount(() => {
      latest = useNew(counts);
      page.present = true;
      return latest;
    });
    assert.equal(latest.slot, page.slot);
    assert.deepEqual(latest.found, counts);
    assert.equal(latest.empty, false);
    latest.setQuery("zzz");
    root.flush();
    assert.equal(latest.empty, true);
    assert.equal(latest.slot, page.slot);
  });

  it("is told the slot in the first client render only if it is already there", () => {
    mode = "navigate";
    const page = fakePage("");
    page.present = false;
    const seen = [];
    mount(() => {
      const r = useNew(counts);
      seen.push([r.slot === page.slot, r.empty]);
      page.present = true;
      return r;
    });
    assert.deepEqual(seen[0], [false, false], "nothing is read before the DOM is there");
    assert.deepEqual(seen.at(-1), [true, false]);
  });
});
