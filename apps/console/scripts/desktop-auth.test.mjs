#!/usr/bin/env node
/*
 * Desktop sign-in (backlog 3D.4): the console's wait for the system browser, the realtime socket
 * over Tauri's websocket plugin, and the wiring invariants (keychain bearer, no cookie, no
 * token in a URL). Runs the TS modules directly: `pnpm --filter @academorix/console test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { signInWithBrowser } from "../src/lib/desktop-sign-in-flow.ts";
import { desktopWebSocket } from "../src/lib/desktop-socket.ts";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

const pkce = { verifier: "v".repeat(43), challenge: "c".repeat(43), state: "s".repeat(22) };

function deps(over = {}) {
  const opened = [];
  let handler = null;
  const store = {
    token: null,
    get: async () => store.token,
    set: async (t) => void (store.token = t),
    clear: async () => {},
  };
  return {
    opened,
    store,
    fire: (cb) => handler?.(cb),
    deps: {
      handoff: { issue: async () => "x", exchange: async () => "session-token" },
      store,
      open: async (url) => void opened.push(url),
      onCallback: async (h) => ((handler = h), () => (handler = null)),
      pkce: async () => pkce,
      authorizeUrl: (p) =>
        `https://console.academorix.com/desktop/authorize?challenge=${p.challenge}&state=${p.state}`,
      cancelled: () => Object.assign(new Error("cancelled"), { code: "cancelled" }),
      ...over,
    },
  };
}

test("opens the browser on the authorize page, then stores the exchanged token", async () => {
  const d = deps();
  const done = signInWithBrowser(d.deps);
  await new Promise((r) => setTimeout(r, 5));
  const url = new URL(d.opened[0]);
  assert.equal(url.pathname, "/desktop/authorize");
  assert.equal(url.searchParams.get("challenge"), pkce.challenge);
  assert.equal(url.searchParams.get("state"), pkce.state);
  assert.ok(!url.search.includes(pkce.verifier), "the verifier never leaves the app");
  d.fire({ code: "A".repeat(43), state: pkce.state });
  await done;
  assert.equal(d.store.token, "session-token");
});

test("sends the verifier with the code, and ignores a callback for another attempt", async () => {
  let seen = null;
  const d = deps({ handoff: { issue: async () => "x", exchange: async (i) => ((seen = i), "t") } });
  const done = signInWithBrowser(d.deps);
  await new Promise((r) => setTimeout(r, 5));
  d.fire({ code: "B".repeat(43), state: "someone-elses-state-0000" });
  assert.equal(seen, null);
  d.fire({ code: "A".repeat(43), state: pkce.state });
  await done;
  assert.deepEqual(seen, { code: "A".repeat(43), verifier: pkce.verifier });
});

test("a rejected code surfaces, stores nothing; cancel and timeout reject as cancelled", async () => {
  const d = deps({
    handoff: { issue: async () => "x", exchange: async () => Promise.reject(new Error("refused")) },
  });
  const failing = signInWithBrowser(d.deps);
  await new Promise((r) => setTimeout(r, 5));
  d.fire({ code: "A".repeat(43), state: pkce.state });
  await assert.rejects(failing, /refused/);
  assert.equal(d.store.token, null);

  const controller = new AbortController();
  const c = deps();
  const cancelled = signInWithBrowser(c.deps, controller.signal);
  await new Promise((r) => setTimeout(r, 5));
  controller.abort();
  await assert.rejects(cancelled, (e) => e.code === "cancelled");

  const t = deps({ timeoutMs: 10 });
  await assert.rejects(signInWithBrowser(t.deps), (e) => e.code === "cancelled");
});

test("the desktop socket sends the bearer as a header and speaks text frames", async () => {
  const sent = [];
  const listeners = [];
  let config;
  const fake = {
    addListener: (cb) => listeners.push(cb),
    send: async (m) => void sent.push(m),
    disconnect: async () => {},
  };
  const WS = desktopWebSocket(async (url, c) => ((config = { url, c }), fake));
  const ws = new WS("wss://api.test/presence", undefined, {
    headers: { Authorization: "Bearer jwt" },
  });
  const messages = [];
  ws.onmessage = (e) => messages.push(e.data);
  let opened = false;
  ws.onopen = () => (opened = true);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(opened, true);
  assert.equal(ws.readyState, 1);
  assert.deepEqual(config.c, { headers: { Authorization: "Bearer jwt" } });
  ws.send('{"a":1}');
  assert.deepEqual(sent, ['{"a":1}']);
  listeners[0]({ type: "Text", data: '{"b":2}' });
  listeners[0]({ type: "Ping", data: [] });
  assert.deepEqual(messages, ['{"b":2}']);
  let closed = 0;
  ws.onclose = () => closed++;
  listeners[0]({ type: "Close", data: null });
  assert.equal(closed, 1);
  assert.equal(ws.readyState, 3);
});

test("a failed connection reports an error then a close", async () => {
  const WS = desktopWebSocket(async () => Promise.reject(new Error("no")));
  const ws = new WS("wss://api.test/x");
  const events = [];
  ws.onerror = () => events.push("error");
  ws.onclose = () => events.push("close");
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(events, ["error", "close"]);
});

test("wiring: keychain bearer on desktop, no token in storage or URLs, commands per window", () => {
  const live = read("../src/lib/live.ts");
  assert.match(live, /isDesktop\(\) \? desktopBearer\(baseURL\) : null/);
  assert.match(live, /desktop \?\? \{ kind: "cookie" \}/);
  const auth = read("../src/lib/desktop-auth.ts");
  assert.doesNotMatch(auth, /localStorage/);
  assert.match(auth, /keychainTokenStore/);
  const caps = JSON.parse(read("../src-tauri/capabilities/default.json"));
  for (const c of ["get-token", "set-token", "clear-token", "open-browser"])
    assert.ok(caps.permissions.includes(`allow-auth-${c}`), c);
  const build = read("../src-tauri/build.rs");
  for (const c of ["auth_get_token", "auth_set_token", "auth_clear_token", "auth_open_browser"])
    assert.match(build, new RegExp(`"${c}"`));
  const cfg = JSON.parse(read("../src-tauri/tauri.conf.json"));
  assert.deepEqual(cfg.plugins["deep-link"].desktop.schemes, ["academorix", "amx-console"]);
});
