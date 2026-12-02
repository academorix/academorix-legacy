/**
 * Behaviour pin for the certificate check's live region (`useAnnouncement`,
 * src/components/land/sections/flows/certificate-form.tsx). The text of the "check again in 2:00"
 * region used to be set by an effect that set state (oxlint react/set-state-in-effect); it is now
 * worked out while rendering, once the region is in the DOM (`useSyncExternalStore` on the region's
 * ref: empty in the server's, the hydrating and the first client render, filled after that render
 * has committed, as the effect did), and still keeps what it last said between its moments. The old
 * effect is copied here word for word; both run on scripts/functions/hook-harness.function.mjs over the same
 * inputs, for a hydrating client and for a client-side navigation: a countdown that every second is
 * seen, one that skips seconds (a throttled tab catching up), a wait that starts at zero or under
 * 30, no countdown words, a form that is not limited, a limit that appears and goes, a wait that
 * changes while the left time lags, words that change in the middle, and renders with nothing new.
 * After every step the region's text is compared, and so is the whole sequence of texts the region
 * showed after each commit (what a screen reader is told, in order).
 *
 * The one difference at React's level, by design: the old effect filled the text one commit after
 * the commit that changed the time; the new code fills it in the same commit. No text appears, goes
 * or changes order, and the region still starts empty before it is filled.
 */
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { loadFunction, mount, react } from "../functions/hook-harness.function.mjs";

const FILE = "src/components/land/sections/flows/certificate-form.tsx";

let mode = "hydrate";
/** Whether the region is in the DOM (it is drawn only while limited), set when a render ends. */
const dom = { region: false };
let lastRef;
const useRef = (init) => {
  lastRef = react.useRef(init);
  return lastRef;
};
/** useSyncExternalStore as React runs it: the snapshot of the render, checked again after commit. */
const useSyncExternalStore = (_subscribe, get, getServer) => {
  const first = react.useRef(true);
  const [, force] = react.useState(0);
  const value = first.current && mode === "hydrate" ? getServer() : get();
  react.useEffect(() => {
    first.current = false;
    // the ref is attached while the commit runs, before the passive effects
    lastRef.current = dom.region ? {} : null;
    if (!Object.is(get(), value)) force((n) => n + 1);
  });
  return value;
};

const clock = (total) => `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
const useNew = loadFunction(FILE, "useAnnouncement", {
  useRef,
  useSyncExternalStore,
  useState: react.useState,
  clock,
  subscribe: () => () => {},
});

/* ---------- the code that was there ---------- */
function useOld(limited, left, wait, button, countdown) {
  const [spoken, setSpoken] = react.useState("");
  react.useEffect(() => {
    if (!limited || !countdown) return;
    if (left === 0) setSpoken(button);
    else if (left === wait || left % 30 === 0) setSpoken(countdown.replace("{time}", clock(left)));
  }, [left, limited, wait, button, countdown]);
  return { spoken };
}

afterEach(() => {
  mode = "hydrate";
  dom.region = false;
});

const WORDS = { button: "Check again", countdown: "Check again in {time}" };

/** Runs `hook` through `steps` (each a props patch, or `null` for a render with nothing new). */
function run(hook, first, steps) {
  dom.region = false;
  let props = { wait: undefined, left: 0, ...WORDS, ...first };
  const commits = [];
  const texts = [];
  let latest;
  const root = mount(() => {
    const p = props;
    const limited = p.wait !== undefined;
    latest = hook(limited, p.left, p.wait, p.button, p.countdown);
    dom.region = limited;
    // after every commit: what the region shows (null while it is not drawn)
    react.useEffect(() => {
      commits.push(limited ? latest.spoken : null);
    });
    return latest;
  });
  const shown = () => (dom.region ? latest.spoken : null);
  texts.push(shown());
  for (const patch of steps) {
    if (patch) props = { ...props, ...patch };
    root.rerender();
    texts.push(shown());
  }
  root.unmount();
  // the commits' texts, a repeat dropped: what is told, in order
  const told = commits.filter((t, i) => i === 0 || t !== commits[i - 1]);
  return { texts, told };
}

const every = (from, to) => {
  const out = [];
  for (let l = from; l >= to; l--) out.push({ left: l });
  return out;
};

describe("the certificate check's live region", () => {
  const same = (name, first, steps) => {
    for (const how of ["hydrate", "navigate"]) {
      it(`${name} (${how})`, () => {
        mode = how;
        const was = run(useOld, first, steps);
        const now = run(useNew, first, steps);
        assert.deepEqual(now.texts, was.texts);
        assert.deepEqual(now.told, was.told);
      });
    }
  };

  it("the region is empty in the first render, then says the wait", () => {
    for (const how of ["hydrate", "navigate"]) {
      mode = how;
      dom.region = false;
      const props = { wait: 125, left: 125, ...WORDS };
      const seen = [];
      let latest;
      mount(() => {
        latest = useNew(true, props.left, props.wait, props.button, props.countdown);
        dom.region = true;
        seen.push(latest.spoken);
        return latest;
      });
      assert.equal(seen[0], "", `${how}: the first render is empty`);
      assert.equal(latest.spoken, "Check again in 2:05");
    }
  });

  same("a countdown seen every second", { wait: 95, left: 95 }, every(94, 0));
  same("a countdown that skips seconds", { wait: 95, left: 95 }, [
    { left: 70 },
    { left: 31 },
    { left: 30 },
    { left: 29 },
    { left: 3 },
    { left: 0 },
  ]);
  same("a wait of exactly a multiple of 30", { wait: 90, left: 90 }, every(89, 0));
  same("a wait that starts at zero", { wait: 0, left: 0 }, [{ left: 0 }, null]);
  same("a wait under 30 seconds", { wait: 29, left: 29 }, every(28, 0));
  same("a wait of one second", { wait: 1, left: 1 }, [{ left: 0 }]);
  same("no countdown words: the region stays empty", { wait: 40, left: 40, countdown: undefined }, [
    { left: 30 },
    { left: 0 },
  ]);
  same("not limited: no region, nothing said", { wait: undefined, left: 0 }, [{ left: 0 }, null]);
  same(
    "a limit that appears (the left time lags a render) and goes",
    { wait: undefined, left: 0 },
    [
      { wait: 60 },
      { left: 60 },
      { left: 59 },
      { left: 30 },
      { wait: undefined, left: 0 },
      { wait: undefined },
      { wait: 60, left: 60 },
      { left: 0 },
    ],
  );
  same("the same limit shown again after a gap", { wait: 60, left: 60 }, [
    { left: 30 },
    { wait: undefined },
    { wait: 60 },
    { left: 59 },
  ]);
  same("a wait that changes while the left time lags", { wait: 60, left: 20 }, [
    { wait: 200 },
    { left: 200 },
    { left: 199 },
    { left: 120 },
  ]);
  same("words that change in the middle", { wait: 100, left: 100 }, [
    { left: 60 },
    { left: 45, countdown: "Wait {time} more" },
    { left: 44 },
    { left: 30 },
    { left: 0, button: "Go" },
    { button: "Go now" },
  ]);
  same("countdown words that come and go", { wait: 100, left: 100, countdown: undefined }, [
    { countdown: "Again in {time}" },
    { left: 99 },
    { left: 90 },
    { countdown: undefined },
    { left: 60 },
    { countdown: "Again in {time}" },
  ]);
  same("renders with nothing new", { wait: 95, left: 95 }, [null, null, { left: 94 }, null]);
  same("a left time that goes back up (a new wait)", { wait: 40, left: 40 }, [
    { left: 10 },
    { wait: 40, left: 40 },
    { left: 39 },
  ]);
});
