/*
 * Behaviour pin for `useAddressLocale` (src/components/land/states/last-resort.tsx), which reads the
 * address through `useSyncExternalStore` instead of setting state in an effect (oxlint
 * react/set-state-in-effect): English on the server and while hydrating, the language of the
 * address once the client knows. The server part runs the real React server renderer; the client
 * part runs the hook text on the small hook runtime in scripts/functions/hook-harness.function.mjs.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createElement, useSyncExternalStore } from "react";
import { renderToString } from "react-dom/server";

import { loadFunction, mount, react } from "../functions/hook-harness.function.mjs";

const subscribe = () => () => {};
const fakeLocaleOfPath = (p) => (p.split("/")[1] === "ar" ? "ar" : "en");

describe("useAddressLocale", () => {
  const load = (uses) =>
    loadFunction("src/components/land/states/last-resort.tsx", "useAddressLocale", {
      useSyncExternalStore: uses,
      subscribe,
      localeOfPath: fakeLocaleOfPath,
    });

  it("is English in the server render even when the address is Arabic", () => {
    globalThis.window = { location: { pathname: "/ar/pricing" } };
    const hook = load(useSyncExternalStore);
    const html = renderToString(createElement(() => createElement("p", null, hook())));
    delete globalThis.window;
    assert.match(html, />en</);
  });

  it("is the language of the address on the client", () => {
    const hook = load(react.useSyncExternalStore);
    globalThis.window = { location: { pathname: "/ar/pricing" } };
    assert.equal(mount(() => hook()).value, "ar");
    globalThis.window = { location: { pathname: "/pricing" } };
    assert.equal(mount(() => hook()).value, "en");
    delete globalThis.window;
  });
});
