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

test("languages-client.tsx sets nothing when not live: it starts settled, steps only while the loop runs, and settles on leaving", () => {
  const web = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const src = readFileSync(
    resolve(web, "src", "components", "land", "sections", "home", "languages-client.tsx"),
    "utf8",
  );
  // The chat now plays on the kit's loop (`useLoop`): there is no effect that sets state when the demo
  // is not live. Settled is `null` for both (the whole notice, every reply), the state starts there,
  // a step only runs while the loop does, and leaving the screen settles the picture again.
  assert.match(src, /const \[chat, setChat\] = useState<Chat \| null>\(null\);/);
  assert.match(src, /const \[typed, setTyped\] = useState<number \| null>\(null\);/);
  assert.match(src, /useLoop\(demo, \{\n\s+first: LEAD,\n\s+every: TICK,\n\s+onStep: \(n\) => \{/);
  assert.match(src, /onLeave: \(\) => \{\n\s+setChat\(null\);\n\s+setTyped\(null\);\n\s+\},/);
  // reduced motion shows the settled end whatever the state holds
  assert.match(
    src,
    /return \{ chat: demo\.reduced \? null : chat, typed: demo\.reduced \? null : typed \};/,
  );
  // no effect of its own sets the chat
  assert.doesNotMatch(src, /useEffect\(\(\) => \{\s*if \(!live\)/);
});
