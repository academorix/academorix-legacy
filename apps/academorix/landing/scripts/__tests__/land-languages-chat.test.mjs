/*
 * `src/components/land/sections/home/languages-client.tsx` `useChat`: the effect no longer sets the
 * settled state when the demo is not live (oxlint react/set-state-in-effect), because it is
 * already showing then: the state starts settled and every live run's cleanup settles it again.
 * Modelled with the old and new effect over a script of live / text changes and timer ticks; the
 * state after every step must match, and the "not live" branch must never change anything.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

function machine(resetWhenNotLive) {
  const st = { chat: "reply", typed: null, live: false, cleanup: null, changes: 0 };
  const set = (chat, typed) => {
    if (st.chat !== chat || st.typed !== typed) st.changes += 1;
    st.chat = chat;
    st.typed = typed;
  };
  const effect = () => {
    if (!st.live) {
      if (resetWhenNotLive) set("reply", null);
      return;
    }
    set("type", 0); // the first round starts after a delay, a tick below
    st.cleanup = () => set("reply", null);
  };
  return {
    st,
    // React: run the previous cleanup, then the effect, after the dependencies changed
    rerun(live) {
      st.cleanup?.();
      st.cleanup = null;
      st.live = live;
      effect();
    },
    tick(n) {
      if (st.live) set("type", n);
    },
  };
}

test("not live: nothing to settle, old and new states agree after every step", () => {
  const oldM = machine(true);
  const newM = machine(false);
  const script = [
    ["rerun", false],
    ["rerun", true],
    ["tick", 3],
    ["rerun", true], // the text changed while live
    ["tick", 5],
    ["rerun", false],
    ["rerun", false],
    ["rerun", true],
    ["rerun", false],
  ];
  for (const [fn, arg] of script) {
    oldM[fn](arg);
    newM[fn](arg);
    assert.deepEqual([newM.st.chat, newM.st.typed], [oldM.st.chat, oldM.st.typed], `${fn} ${arg}`);
  }
  // the old reset, when the demo is not live, never changed a value
  assert.equal(oldM.st.changes, newM.st.changes);
});

test("languages-client.tsx returns early when not live and sets nothing", () => {
  const web = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const src = readFileSync(
    resolve(web, "src", "components", "land", "sections", "home", "languages-client.tsx"),
    "utf8",
  );
  assert.match(src, /if \(!live\) return;\n\s+const chars = /);
  assert.match(src, /const \[chat, setChat\] = useState<Chat>\("reply"\);/);
  assert.match(src, /const \[typed, setTyped\] = useState<number \| null>\(null\);/);
  // the cleanup still settles the picture
  assert.match(src, /clearTimeout\(t\);\n\s+setChat\("reply"\);\n\s+setTyped\(null\);\n\s+\};/);
});
