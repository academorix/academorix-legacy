import { randomUUID } from "node:crypto";

import { api } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { close, open, roomOf, type MessagingFrame } from "./realtime";

const PING_MS = 25_000;
/** Reconnect re-reads AuthData, so a revoked membership stops nudges within this window. */
const MAX_LIFETIME_MS = 30 * 60_000;

/** The caller's own inbox stream: `hello`, a `message` frame (thread id only) per new message, `ping`. */
export const messages = api.streamOut<MessagingFrame>(
  { expose: true, auth: true, path: "/messages/stream" },
  async (stream) => {
    const a = tenantCaller();
    const id = randomUUID();
    const room = roomOf(a.tenantID, a.userID);
    let finish: () => void = () => undefined;
    const done = new Promise<void>((r) => (finish = r));
    let live = true;
    const stop = () => {
      live = false;
      finish();
    };
    const send = (f: MessagingFrame) => {
      if (!live) return;
      try {
        const r = stream.send(f) as Promise<unknown> | undefined;
        if (r && typeof r.catch === "function") r.catch(stop);
      } catch {
        stop();
      }
    };
    const ping = setInterval(() => send({ t: "ping" }), PING_MS);
    const lifetime = setTimeout(stop, MAX_LIFETIME_MS);
    try {
      await open(room, id, send);
      send({ t: "hello" });
      await done;
    } finally {
      clearInterval(ping);
      clearTimeout(lifetime);
      close(room, id);
      try {
        await stream.close();
      } catch {
        // already closed by the client
      }
    }
  },
);
