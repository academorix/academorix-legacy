#!/usr/bin/env node
/* The desktop app's live streams: opened by the shell, which adds the bearer itself. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { desktopWebSocket, shellConnect } from "../../src/functions/desktop-socket.function.ts";

const settle = () => new Promise((r) => setTimeout(r, 0));

function plugin() {
  const seen = { url: null, args: 0, sent: [], disconnected: 0, listener: null };
  const connect = async (...args) => {
    seen.url = args[0];
    seen.args = args.length;
    return {
      addListener: (cb) => {
        seen.listener = cb;
      },
      send: async (m) => {
        seen.sent.push(m);
      },
      disconnect: async () => {
        seen.disconnected++;
      },
    };
  };
  return { connect, seen };
}

test("outside the app there is no shell socket", () => {
  assert.equal(shellConnect(), null);
});

test("the page passes the address only: no token, no header", async () => {
  const { connect, seen } = plugin();
  const WS = desktopWebSocket(connect);
  const ws = new WS("wss://api.example.test/presence", undefined, {
    headers: { Authorization: "Bearer tok" },
  });
  const events = [];
  // oxlint-disable-next-line unicorn/prefer-add-event-listener -- the test drives the shim's onopen / onmessage / onclose properties, which are the API under test
  ws.onopen = () => events.push("open");
  // oxlint-disable-next-line unicorn/prefer-add-event-listener -- the onmessage property is the API under test
  ws.onmessage = (e) => events.push(e.data);
  // oxlint-disable-next-line unicorn/prefer-add-event-listener -- the onclose property is the API under test
  ws.onclose = () => events.push("close");
  await settle();
  assert.equal(seen.url, "wss://api.example.test/presence");
  assert.equal(seen.args, 1);
  assert.equal(ws.readyState, 1);
  ws.send('{"a":1}');
  seen.listener({ type: "Text", data: '{"b":2}' });
  seen.listener({ type: "Ping", data: [] });
  seen.listener({ type: "Close" });
  seen.listener({ type: "Close" });
  assert.deepEqual(seen.sent, ['{"a":1}']);
  assert.deepEqual(events, ["open", '{"b":2}', "close"]);
  assert.equal(ws.readyState, 3);
});

test("the shell's commands carry the address, the frames and the id, never a credential", async () => {
  const calls = [];
  let channel;
  globalThis.__TAURI__ = {
    core: {
      // oxlint-disable-next-line typescript/no-extraneous-class -- stands in for Tauri's Channel class, which the shim constructs with `new`
      Channel: class {
        constructor() {
          channel = this;
          // oxlint-disable-next-line unicorn/prefer-add-event-listener -- Tauri's Channel exposes an onmessage property; the fake mirrors it
          this.onmessage = null;
        }
      },
      invoke: async (cmd, args) => {
        calls.push([cmd, args]);
        return cmd === "live_connect" ? 7 : undefined;
      },
    },
  };
  try {
    const connect = shellConnect();
    const socket = await connect("wss://api.example.test/presence");
    const got = [];
    socket.addListener((m) => got.push(m));
    channel.onmessage({ type: "Text", data: "x" });
    await socket.send("hello");
    await socket.disconnect();
    assert.deepEqual(got, [{ type: "Text", data: "x" }]);
    assert.equal(calls[0][0], "live_connect");
    assert.deepEqual(Object.keys(calls[0][1]).sort(), ["onMessage", "url"]);
    assert.deepEqual(calls.slice(1), [
      ["live_send", { id: 7, text: "hello" }],
      ["live_close", { id: 7 }],
    ]);
  } finally {
    delete globalThis.__TAURI__;
  }
});

test("a refused connection and a transport error both end as a close", async () => {
  const WS = desktopWebSocket(async () => {
    throw new Error("401");
  });
  const ws = new WS("wss://api.example.test/presence");
  let closed = 0;
  // oxlint-disable-next-line unicorn/prefer-add-event-listener -- the onclose property is the API under test
  ws.onclose = () => closed++;
  await settle();
  assert.equal(closed, 1);
  assert.equal(ws.readyState, 3);

  const { connect, seen } = plugin();
  const ws2 = new (desktopWebSocket(connect))("wss://api.example.test/presence");
  let closed2 = 0;
  // oxlint-disable-next-line unicorn/prefer-add-event-listener -- the onclose property is the API under test
  ws2.onclose = () => closed2++;
  await settle();
  seen.listener("Connection reset without closing handshake");
  assert.equal(closed2, 1);
});

test("closing before the connection is up disconnects it once it arrives", async () => {
  const { connect, seen } = plugin();
  const ws = new (desktopWebSocket(connect))("wss://api.example.test/presence");
  let opened = 0;
  // oxlint-disable-next-line unicorn/prefer-add-event-listener -- the onopen property is the API under test
  ws.onopen = () => opened++;
  ws.close();
  await settle();
  assert.equal(opened, 0);
  assert.equal(seen.disconnected, 1);
});
