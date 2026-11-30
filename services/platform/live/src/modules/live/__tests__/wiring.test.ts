import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { RoomRelay, type RelayMessage } from "#lib/realtime/relay";
import { relayLog, relaySeq } from "../../../infra/cache";
import type { RecordChangedV1 } from "../../../infra/topics";
import { recordChanged } from "../../../infra/topics";
import { forwardRecordChanged, hub } from "../listeners/fanout.listener";
import type { LiveFrame } from "../functions/filter.function";
import { ChangeHub } from "../functions/hub.function";

/*
 * live against the real cache (and, where the runtime delivers it, the real topic): the
 * subscription handler on one instance, a connection on another instance tailing the shared
 * log, and the grant filter in between.
 */

const change = (tenantId: string, over: Partial<RecordChangedV1> = {}): RecordChangedV1 => ({
  version: 1,
  tenantId,
  scopePath: "root.north",
  resource: "athlete",
  id: `ath_${randomUUID()}`,
  op: "update",
  at: new Date().toISOString(),
  ...over,
});

async function until(ok: () => boolean, ms = 5_000) {
  const end = Date.now() + ms;
  while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
}

/** A second instance: its own relay (tailing by hand) and hub over the same cache. */
function otherInstance() {
  let ref: ChangeHub | null = null;
  const relay: RoomRelay<RecordChangedV1> = new RoomRelay<RecordChangedV1>(
    { seq: relaySeq, log: relayLog },
    (m: RelayMessage) => relay.materialize(m),
    (room, seq, ev) => ref?.deliver(room, seq, ev),
    Date.now,
    false,
  );
  const h = new ChangeHub(relay);
  ref = h;
  return { relay, hub: h };
}

describe("live fan-out (real cache)", () => {
  it("the subscription handler reaches a connection on this instance, filtered by grants", async () => {
    const tenant = randomUUID();
    const granted: LiveFrame[] = [];
    const other: LiveFrame[] = [];
    await hub.open({
      id: "a",
      viewer: { tenantID: tenant, grantedPaths: ["root.north"] },
      send: (f) => granted.push(f),
    });
    await hub.open({
      id: "b",
      viewer: { tenantID: tenant, grantedPaths: ["root.south"] },
      send: (f) => other.push(f),
    });
    try {
      const e = change(tenant);
      await forwardRecordChanged(e);
      await until(() => granted.length > 0);
      expect(granted).toEqual([
        { t: "change", resource: "athlete", id: e.id, op: "update", at: e.at },
      ]);
      expect(other).toEqual([]);
    } finally {
      hub.close("a");
      hub.close("b");
    }
  });

  it("another instance's connection hears it through the shared log; other tenants do not", async () => {
    const tenant = randomUUID();
    const stranger = randomUUID();
    const b = otherInstance();
    const mine: LiveFrame[] = [];
    const theirs: LiveFrame[] = [];
    await b.hub.open({
      id: "x",
      viewer: { tenantID: tenant, grantedPaths: ["root"] },
      send: (f) => mine.push(f),
    });
    await b.hub.open({
      id: "y",
      viewer: { tenantID: stranger, grantedPaths: ["root"] },
      send: (f) => theirs.push(f),
    });
    try {
      const e = change(tenant);
      await forwardRecordChanged(e);
      await b.relay.tick();
      expect(mine.map((f) => f.id)).toEqual([e.id]);
      expect(theirs).toEqual([]);
    } finally {
      b.hub.close("x");
      b.hub.close("y");
    }
  });

  it("a published record-changed reaches a connection through the subscription", async () => {
    const tenant = randomUUID();
    const got: LiveFrame[] = [];
    await hub.open({
      id: "p",
      viewer: { tenantID: tenant, grantedPaths: ["root"] },
      send: (f) => got.push(f),
    });
    try {
      const e = change(tenant, { scopePath: "root" });
      await recordChanged.publish(e);
      // The whole suite shares the topic (every service now publishes record-changed), so
      // delivery can queue behind other tests' messages.
      await until(() => got.length > 0, 45_000);
      expect(got.map((f) => f.id)).toEqual([e.id]);
    } finally {
      hub.close("p");
    }
  }, 60_000);
});
