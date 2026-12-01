/*
 * Behaviour pin for `useMounted` (src/components/land/util/use-mounted.ts), which the theme switch uses
 * instead of setting state in an effect (oxlint react/set-state-in-effect): false on the server and
 * while hydrating, true on the client, so nothing is marked chosen before mount. The server part
 * runs the real React server renderer; the client part runs the hook text on the small hook
 * runtime in scripts/functions/hook-harness.function.mjs.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createElement, useSyncExternalStore } from "react";
import { renderToString } from "react-dom/server";

import { loadFunction, mount, react } from "../functions/hook-harness.function.mjs";

const subscribe = () => () => {};

describe("useMounted", () => {
  const useMounted = loadFunction("src/components/land/util/use-mounted.ts", "useMounted", {
    useSyncExternalStore,
    subscribe,
  });

  it("is false in the server render (and so in the hydrating render), where nothing is marked", () => {
    const html = renderToString(
      createElement(() => createElement("p", null, String(useMounted()))),
    );
    assert.match(html, />false</);
  });

  it("is true on the client", () => {
    const hook = loadFunction("src/components/land/util/use-mounted.ts", "useMounted", {
      useSyncExternalStore: react.useSyncExternalStore,
      subscribe,
    });
    assert.equal(mount(() => hook()).value, true);
  });
});
