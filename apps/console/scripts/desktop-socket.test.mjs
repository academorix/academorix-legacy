#!/usr/bin/env node
/* The desktop app's live streams: the bearer goes in a header, through the shell's WebSocket. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { desktopWebSocket, pluginConnect } from "../src/lib/desktop-socket.ts";

const settle = () => new Promise((r) => setTimeout(r, 0));

function plugin() {
  const seen = { url: null, config: null, sent: [], disconnected: 0, listener: null };
  const connect = async (url, config) => {
    seen.url = url;
    seen.config = config;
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
  assert.equal(pluginConnect(), null);
});

test("the token travels in the Authorization header, never in the address", async () => {
  const { connect, seen } = plugin();
  const WS = desktopWebSocket(connect);
  const ws = new WS("wss://api.example.test/presence", undefined, {
    headers: { Authorization: "Bearer tok" },
  });
  const events = [];
  ws.onopen = () => events.push("open");
  ws.onmessage = (e) => events.push(e.data);
  ws.onclose = () => events.push("close");
  await settle();
  assert.equal(seen.url, "wss://api.example.test/presence");
  assert.deepEqual(seen.config, { headers: { Authorization: "Bearer tok" } });
  assert.equal(ws.readyState, 1);
  ws.send('{"a":1}');
  seen.listener({ type: "Text", data: '{"b":2}' });
  seen.listener({ type: "Ping", data: [] });
  seen.listener({ type: "Close", data: null });
  seen.listener({ type: "Close", data: null });
  assert.deepEqual(seen.sent, ['{"a":1}']);
  assert.deepEqual(events, ["open", '{"b":2}', "close"]);
  assert.equal(ws.readyState, 3);
});

test("a refused connection and a transport error both end as a close", async () => {
  const WS = desktopWebSocket(async () => {
    throw new Error("401");
  });
  const ws = new WS("wss://api.example.test/presence");
  let closed = 0;
  ws.onclose = () => closed++;
  await settle();
  assert.equal(closed, 1);
  assert.equal(ws.readyState, 3);

  const { connect, seen } = plugin();
  const ws2 = new (desktopWebSocket(connect))("wss://api.example.test/presence");
  let closed2 = 0;
  ws2.onclose = () => closed2++;
  await settle();
  seen.listener("Connection reset without closing handshake");
  assert.equal(closed2, 1);
});

test("closing before the connection is up disconnects it once it arrives", async () => {
  const { connect, seen } = plugin();
  const ws = new (desktopWebSocket(connect))("wss://api.example.test/presence");
  let opened = 0;
  ws.onopen = () => opened++;
  ws.close();
  await settle();
  assert.equal(opened, 0);
  assert.equal(seen.disconnected, 1);
});
