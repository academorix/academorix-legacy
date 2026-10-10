import { describe, expect, it } from "vitest";

import type { RecordChangedV1 } from "./events";
import {
  changeFrame,
  isRecordChange,
  staffPaths,
  visibleTo,
  type LiveFrame,
  type Viewer,
} from "./filter";
import { ChangeHub, type ChangeRelay } from "./hub";

/*
 * The grant filter and the hub, without Encore: no cache, no topic. The relay is a fake that
 * delivers synchronously, standing in for "the tail pass on this instance delivered it".
 */

const T1 = "ten_01JTENANTONE00000000000000";
const T2 = "ten_01JTENANTTWO00000000000000";

const change = (over: Partial<RecordChangedV1> = {}): RecordChangedV1 => ({
  version: 1,
  tenantId: T1,
  scopePath: "root.north.downtown",
  resource: "athlete",
  id: "ath_01JATHLETE0000000000000000",
  op: "update",
  at: "2026-10-04T10:00:00.000Z",
  ...over,
});

const viewer = (grantedPaths: string[], tenantID = T1): Viewer => ({ tenantID, grantedPaths });

describe("visibleTo — the grant filter", () => {
  it("passes a record at or below a granted path", () => {
    expect(visibleTo(viewer(["root"]), change())).toBe(true);
    expect(visibleTo(viewer(["root.north"]), change())).toBe(true);
    expect(visibleTo(viewer(["root.north.downtown"]), change())).toBe(true);
  });

  it("drops a sibling, a parent and a label-prefix lookalike", () => {
    expect(visibleTo(viewer(["root.south"]), change())).toBe(false);
    expect(visibleTo(viewer(["root.north.downtown.u12"]), change())).toBe(false);
    // `root.nor` is a string prefix of `root.north` but not an ancestor label.
    expect(visibleTo(viewer(["root.nor"]), change())).toBe(false);
  });

  it("any one of several grants is enough", () => {
    expect(visibleTo(viewer(["root.south", "root.north"]), change())).toBe(true);
  });

  it("never crosses tenants, even with a matching path", () => {
    expect(visibleTo(viewer(["root"], T2), change())).toBe(false);
  });

  it("empty grants (or an empty grant string) see nothing", () => {
    expect(visibleTo(viewer([]), change())).toBe(false);
    expect(visibleTo(viewer([""]), change())).toBe(false);
  });

  it("a tenant-wide record (root path) reaches only root-granted callers", () => {
    const season = change({ resource: "season", scopePath: "root" });
    expect(visibleTo(viewer(["root"]), season)).toBe(true);
    expect(visibleTo(viewer(["root.north"]), season)).toBe(false);
  });
});

describe("isRecordChange / changeFrame", () => {
  it("accepts a v1 notice and rejects anything else", () => {
    expect(isRecordChange(change())).toBe(true);
    expect(isRecordChange({ ...change(), version: 2 })).toBe(false);
    expect(isRecordChange({ ...change(), op: "purge" })).toBe(false);
    expect(isRecordChange({ ...change(), tenantId: "" })).toBe(false);
    expect(isRecordChange({ ...change(), scopePath: "" })).toBe(false);
    expect(isRecordChange(null)).toBe(false);
    expect(isRecordChange("x")).toBe(false);
  });

  it("the frame carries the resource, id, op and time — never the tenant or path", () => {
    const f = changeFrame(change());
    expect(f).toEqual({
      t: "change",
      resource: "athlete",
      id: "ath_01JATHLETE0000000000000000",
      op: "update",
      at: "2026-10-04T10:00:00.000Z",
    });
    expect(JSON.stringify(f)).not.toContain(T1);
    expect(JSON.stringify(f)).not.toContain("root");
  });
});

class FakeRelay implements ChangeRelay {
  heads = new Map<string, number>();
  watching = new Map<string, number>();
  rewound: [string, number][] = [];
  hub: ChangeHub | null = null;
  async current(room: string) {
    return this.heads.get(room) ?? 0;
  }
  watch(room: string, from: number) {
    this.watching.set(room, from);
  }
  rewind(room: string, head: number) {
    this.rewound.push([room, head]);
  }
  unwatch(room: string) {
    this.watching.delete(room);
  }
  async publish(room: string, e: RecordChangedV1) {
    const seq = (this.heads.get(room) ?? 0) + 1;
    this.heads.set(room, seq);
    if (this.watching.has(room)) this.hub?.deliver(room, seq, e);
  }
}

function setup() {
  const relay = new FakeRelay();
  const hub = new ChangeHub(relay);
  relay.hub = hub;
  const inbox = new Map<string, LiveFrame[]>();
  const connect = async (id: string, v: Viewer) => {
    inbox.set(id, []);
    await hub.open({ id, viewer: v, send: (f) => inbox.get(id)!.push(f) });
  };
  return { relay, hub, inbox, connect };
}

describe("ChangeHub", () => {
  it("delivers a notice only to connections of the tenant granted on its scope", async () => {
    const { hub, inbox, connect } = setup();
    await connect("owner", viewer(["root"]));
    await connect("north", viewer(["root.north"]));
    await connect("south", viewer(["root.south"]));
    await connect("other-tenant", viewer(["root"], T2));
    await hub.publish(change());
    expect(inbox.get("owner")).toHaveLength(1);
    expect(inbox.get("north")).toHaveLength(1);
    expect(inbox.get("south")).toHaveLength(0);
    expect(inbox.get("other-tenant")).toHaveLength(0);
  });

  it("watches a tenant from the current head and stops when the last connection closes", async () => {
    const { relay, hub, connect } = setup();
    relay.heads.set(T1, 41);
    await connect("a", viewer(["root"]));
    await connect("b", viewer(["root"]));
    expect(relay.watching.get(T1)).toBe(42);
    expect(relay.rewound).toContainEqual([T1, 41]);
    hub.close("a");
    expect(relay.watching.has(T1)).toBe(true);
    hub.close("b");
    expect(relay.watching.has(T1)).toBe(false);
    expect(hub.size(T1)).toBe(0);
  });

  it("ignores malformed payloads and a notice delivered under another tenant's room", async () => {
    const { hub, inbox, connect } = setup();
    await connect("a", viewer(["root"]));
    hub.deliver(T1, 1, { nope: true });
    hub.deliver(T1, 2, change({ tenantId: T2 }));
    await hub.publish({ ...change(), op: "purge" } as unknown as RecordChangedV1);
    expect(inbox.get("a")).toHaveLength(0);
  });

  it("a closed connection hears nothing more", async () => {
    const { hub, inbox, connect } = setup();
    await connect("a", viewer(["root"]));
    await connect("b", viewer(["root"]));
    hub.close("a");
    await hub.publish(change());
    expect(inbox.get("a")).toHaveLength(0);
    expect(inbox.get("b")).toHaveLength(1);
  });
});

describe("staffPaths — which grants a connection listens on", () => {
  const g = (role: string | null, scopePath: string) => ({ role, scopePath });

  it("keeps staff-role grant paths, deduped", () => {
    expect(staffPaths([g("admin", "root"), g("coach", "root.north"), g("admin", "root")])).toEqual([
      "root",
      "root.north",
    ]);
  });

  it("drops family roles and role-less grants (a guardian's root grant is not a feed)", () => {
    expect(staffPaths([g("guardian", "root"), g("athlete", "root"), g(null, "root")])).toEqual([]);
    expect(staffPaths([g("guardian", "root"), g("coach", "root.north.u10")])).toEqual([
      "root.north.u10",
    ]);
  });
});
