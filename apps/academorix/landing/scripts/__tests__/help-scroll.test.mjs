/*
 * Behaviour pin for the help chat's scroll to the newest turn (src/components/land/help-chat/panel.tsx).
 * The effect listed `turns` and `failed` as dependencies only as its trigger (oxlint
 * react/exhaustive-effect-dependencies); it now remembers what it last scrolled for and runs again
 * only when the turns or the notice changed. The old effect is copied here word for word; both run
 * on scripts/functions/hook-harness.function.mjs through the same renders (typing in the field re-renders without a
 * new turn) and the writes to the log's scrollTop are compared. The new code is cut out of the
 * panel's source.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { describe, it } from "node:test";

import { mount, react } from "../functions/hook-harness.function.mjs";

const src = readFileSync(
  new URL("../../src/components/land/help-chat/panel.tsx", import.meta.url),
  "utf8",
);
const start = src.indexOf("  const scrolledFor = useRef");
const end = src.indexOf("  });\n", start) + "  });\n".length;
assert.ok(start > 0 && end > start, "the scroll effect was not found in the panel");

const wrap = (body) =>
  new Function(
    "useRef",
    "useEffect",
    `${stripTypeScriptTypes(`function useScroll(log: any, turns: any, failed: boolean) {\n${body}\n}`)}\nreturn useScroll;`,
  )(react.useRef, react.useEffect);

const useNew = wrap(src.slice(start, end));
const useOld = wrap(`  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns, failed]);
`);

/** A log that records every write to its scrollTop. */
const fakeLog = () => {
  const el = {
    writes: [],
    scrollHeight: 100,
    set scrollTop(v) {
      el.writes.push(v);
    },
  };
  return el;
};

function run(hook, steps, withLog = true) {
  const el = fakeLog();
  const log = { current: withLog ? el : null };
  let turns = [];
  let failed = false;
  const root = mount(() => hook(log, turns, failed));
  const seen = [];
  const env = {
    typing: () => root.rerender(),
    answer: (n) => {
      turns = [...turns, n];
      el.scrollHeight += 40;
      root.rerender();
    },
    fail: (v) => {
      failed = v;
      root.rerender();
    },
    /** The log element appears after the first commit. */
    attach: () => {
      log.current = el;
    },
  };
  for (const step of steps) {
    step(env);
    seen.push([...el.writes]);
  }
  return seen;
}

describe("the help chat's scroll to the newest turn", () => {
  const same = (name, steps, withLog) =>
    it(name, () => assert.deepEqual(run(useNew, steps, withLog), run(useOld, steps, withLog)));

  same("scrolls once on mount", [() => {}]);
  same("typing re-renders without scrolling again", [(e) => e.typing(), (e) => e.typing()]);
  same("a new turn scrolls to the end", [
    (e) => e.answer("a"),
    (e) => e.typing(),
    (e) => e.answer("b"),
  ]);
  same("a notice shown or cleared scrolls too", [
    (e) => e.fail(true),
    (e) => e.typing(),
    (e) => e.fail(false),
  ]);
  same("a turn and a notice in the same render scroll once", [
    (e) => {
      e.fail(true);
      e.answer("a");
    },
  ]);
  same(
    "nothing to scroll while the log is not there, and no catch-up when it appears",
    [(e) => e.typing(), (e) => e.attach(), (e) => e.typing(), (e) => e.answer("a")],
    false,
  );
});
