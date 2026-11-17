/*
 * A very small stand-in for React's hook runtime, enough to run the landing's own hooks in node
 * (no DOM, no new dependency): state, refs, memo, callbacks, effects with cleanup, a render-phase
 * state update (React re-renders the component at once), and the effect queue flushed after each
 * commit. It is used by the lint-fix tests to show a hook behaves as before: the hook's source is
 * cut out of its .tsx / .ts file (`loadFunction`), stripped of its types, and run against this.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

/** The top-level `function <name>(` of `file` (exported or not), as a callable built over `scope`. */
export function loadFunction(file, name, scope = {}) {
  const src = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
  const at = src.search(new RegExp(`^(?:export )?function ${name}\\b`, "m"));
  assert.ok(at >= 0, `${name} not found in ${file}`);
  const end = src.indexOf("\n}\n", at);
  assert.ok(end > at, `end of ${name} not found in ${file}`);
  const js = stripTypeScriptTypes(src.slice(at, end + 2).replace(/^export /, ""));
  const keys = Object.keys(scope);
  return new Function(...keys, `${js}\nreturn ${name};`)(...keys.map((k) => scope[k]));
}

const same = (a, b) =>
  a !== undefined &&
  b !== undefined &&
  a.length === b.length &&
  a.every((x, i) => Object.is(x, b[i]));

let current = null;
/** The hooks a loaded function sees: they delegate to the component being rendered. */
export const react = Object.fromEntries(
  [
    "useState",
    "useRef",
    "useMemo",
    "useCallback",
    "useEffect",
    "useLayoutEffect",
    "useSyncExternalStore",
  ].map((n) => [n, (...a) => current[n](...a)]),
);

/** One mounted component. `mount(render)`: `render()` runs the hooks and returns what to read. */
export function mount(render) {
  const slots = [];
  let at = 0;
  let again = false;
  let rendering = false;
  let dirty = false;
  let gone = false;
  let value;
  let renders = 0;
  const queue = [];

  const hooks = {
    useState(init) {
      const i = at++;
      if (!slots[i]) slots[i] = { v: typeof init === "function" ? init() : init };
      const slot = slots[i];
      const set = (n) => {
        const next = typeof n === "function" ? n(slot.v) : n;
        if (Object.is(next, slot.v)) return;
        slot.v = next;
        if (rendering) again = true;
        else dirty = true;
      };
      return [slot.v, set];
    },
    useRef(init) {
      const i = at++;
      if (!slots[i]) slots[i] = { current: init };
      return slots[i];
    },
    useMemo(fn, deps) {
      const i = at++;
      if (!slots[i] || !same(slots[i].deps, deps)) slots[i] = { deps, v: fn() };
      return slots[i].v;
    },
    useCallback(fn, deps) {
      return hooks.useMemo(() => fn, deps);
    },
    useEffect(fn, deps) {
      const i = at++;
      const slot = (slots[i] ??= { deps: undefined, cleanup: undefined, ran: false });
      if (!slot.ran || deps === undefined || !same(slot.deps, deps)) queue.push([slot, fn, deps]);
    },
    useSyncExternalStore(_subscribe, get) {
      at++;
      return get();
    },
  };
  hooks.useLayoutEffect = hooks.useEffect;

  const run = () => {
    for (let guard = 0; ; guard++) {
      assert.ok(guard < 50, "the component keeps re-rendering");
      dirty = false;
      for (let inner = 0; ; inner++) {
        assert.ok(inner < 25, "too many re-renders while rendering");
        at = 0;
        again = false;
        queue.length = 0;
        rendering = true;
        current = hooks;
        value = render();
        current = null;
        rendering = false;
        renders++;
        if (!again) break;
      }
      for (const [slot, fn, deps] of queue.splice(0)) {
        slot.cleanup?.();
        slot.cleanup = undefined;
        slot.ran = true;
        slot.deps = deps;
        const out = fn();
        if (typeof out === "function") slot.cleanup = out;
      }
      if (!dirty) return;
    }
  };

  run();
  return {
    get value() {
      return value;
    },
    get renders() {
      return renders;
    },
    /** Render again (a parent re-rendered, or a prop the render closure reads changed). */
    rerender() {
      assert.ok(!gone, "unmounted");
      run();
    },
    /** Run state updates made outside React (an observer callback) and the effects they cause. */
    flush() {
      if (dirty) run();
    },
    unmount() {
      gone = true;
      for (const s of slots) s?.cleanup?.();
    },
  };
}
