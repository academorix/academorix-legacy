/*
 * Behaviour pin for the trust maps' default pin on a phone (`usePhonePin`,
 * src/components/land/sections/trust/use-phone-pin.ts, used by hero-map.tsx and residency-map.tsx). The
 * point used to be pinned by a mount effect that read the media query and set state (oxlint
 * react/set-state-in-effect); the hook now does it while rendering once the page is on the client
 * (`useMounted`: false on the server and while hydrating, so the markup matches). The old effect is
 * copied here word for word; both run on scripts/functions/hook-harness.function.mjs through the same sequences of
 * media answers, presses, closes and changes of the stored point, and the pinned point after each
 * step is compared, together with the first render (what the server markup would show). The hook
 * text is cut out of its file; `useMounted` is a stand-in that is false for the first render and
 * true after the first effect, as a hydrating client is.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { loadFunction, mount, react } from "../functions/hook-harness.function.mjs";

const useMounted = () => {
  const [m, set] = react.useState(false);
  react.useEffect(() => set(true), []);
  return m;
};

const usePhonePin = loadFunction(
  "src/components/land/sections/trust/use-phone-pin.ts",
  "usePhonePin",
  {
    useState: react.useState,
    useMounted,
  },
);

const PHONE = "(max-width: 767px)";
function useOldPin(first, query, setPinned) {
  react.useEffect(() => {
    if (first && window.matchMedia(query).matches) setPinned((k) => k ?? first);
  }, [first]);
}

function run(hook, steps, { phone = true } = {}) {
  const queries = [];
  let isPhone = phone;
  globalThis.window = {
    matchMedia: (q) => {
      queries.push(q);
      return { matches: isPhone };
    },
  };
  let first = "uae";
  let set;
  const firstRender = [];
  const root = mount(() => {
    const [pinned, setPinned] = react.useState(null);
    set = setPinned;
    hook(first, PHONE, setPinned);
    firstRender.push(pinned);
    return pinned;
  });
  const seen = [];
  const env = {
    press: (key) => {
      set((k) => (k === key ? null : key));
      root.flush();
    },
    close: () => {
      set(null);
      root.flush();
    },
    first: (k) => {
      first = k;
      root.rerender();
    },
    resize: (phoneNow) => {
      isPhone = phoneNow;
      root.rerender();
    },
    rerender: () => root.rerender(),
  };
  for (const step of steps) {
    step(env);
    seen.push(root.value);
  }
  return { first: firstRender[0], seen, asked: new Set(queries) };
}

describe("the maps' default pin on a phone", () => {
  const same = (name, steps, opts) =>
    it(name, () => {
      const was = run(useOldPin, steps, opts);
      const now = run(usePhonePin, steps, opts);
      assert.deepEqual(now, was);
    });

  same("pins the stored point on a phone, and the server render shows none", [() => {}]);
  it("the first render shows no pin (the server markup)", () => {
    assert.equal(run(usePhonePin, [() => {}]).first, null);
  });
  same("pins nothing on a larger screen", [() => {}, (e) => e.rerender()], { phone: false });
  same("a pin the visitor closed stays closed, across renders", [
    (e) => e.close(),
    (e) => e.rerender(),
    (e) => e.rerender(),
  ]);
  same("a point the visitor pressed is kept", [(e) => e.press("ie"), (e) => e.rerender()]);
  same("a press on the pinned point closes it, a second press opens it", [
    (e) => e.press("uae"),
    (e) => e.press("uae"),
  ]);
  same("a resize after mount changes nothing, either way", [
    (e) => e.close(),
    (e) => e.resize(true),
    (e) => e.resize(false),
    (e) => e.rerender(),
  ]);
  same(
    "a resize to a phone after mount does not pin",
    [(e) => e.resize(true), (e) => e.rerender()],
    {
      phone: false,
    },
  );
  same("a new stored point is pinned only if nothing is pinned", [
    (e) => e.first("de"),
    (e) => e.close(),
    (e) => e.first("sa"),
    (e) => e.press("ie"),
    (e) => e.first("uae"),
  ]);
  same("no stored point pins nothing", [(e) => e.first(null), (e) => e.rerender()]);
});

describe("the maps use it", () => {
  for (const f of ["hero-map.tsx", "residency-map.tsx"]) {
    it(`${f} pins through the hook and no longer reads the media query in an effect`, () => {
      const src = readFileSync(
        new URL(`../../src/components/land/sections/trust/${f}`, import.meta.url),
        "utf8",
      );
      assert.match(src, /usePhonePin\(first, PHONE, setPinned\);/);
      assert.doesNotMatch(src, /setPinned\(\(k\) => k \?\? first\)/);
    });
  }
});
