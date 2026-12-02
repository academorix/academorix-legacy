import { describe, expect, it } from "vitest";

import type { RecordChangedV1 } from "../../../infra/topics";
import {
  changeFrame,
  FAMILY_RESOURCES,
  hasFamilyGrant,
  isRecordChange,
  medicalOnly,
  staffPaths,
  visibleTo,
  type LiveFrame,
  type Viewer,
} from "../functions/filter.function";
import { ChangeHub, type ChangeRelay } from "../functions/hub.function";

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

describe("family admission (row 2.63)", () => {
  const U12 = "root.north.downtown.u12";
  const U14 = "root.north.downtown.u14";
  const family = (familyPaths: string[], tenantID = T1): Viewer => ({
    tenantID,
    grantedPaths: [],
    familyPaths,
  });

  it("a U12 guardian hears a match / schedule change for that team", () => {
    for (const resource of ["match", "fixture", "event", "standing"])
      expect(visibleTo(family([U12]), change({ resource, scopePath: U12 }))).toBe(true);
    expect(visibleTo(family([U12]), change({ resource: "event", scopePath: `${U12}.x` }))).toBe(
      true,
    );
  });

  it("hears nothing for another team, a parent path or another tenant", () => {
    expect(visibleTo(family([U12]), change({ resource: "match", scopePath: U14 }))).toBe(false);
    expect(
      visibleTo(family([U12]), change({ resource: "event", scopePath: "root.north.downtown" })),
    ).toBe(false);
    expect(
      visibleTo(family([U12], T2), change({ resource: "match", scopePath: U12, tenantId: T1 })),
    ).toBe(false);
  });

  it("never hears resources outside the allow-list, even on its own team", () => {
    for (const resource of ["athlete", "attendance", "invoice", "document", "enrollment"]) {
      expect(FAMILY_RESOURCES.has(resource)).toBe(false);
      expect(visibleTo(family([U12]), change({ resource, scopePath: U12 }))).toBe(false);
    }
  });

  it("no team paths (no rostered athlete) hears nothing", () => {
    expect(visibleTo(family([]), change({ resource: "match", scopePath: U12 }))).toBe(false);
    expect(visibleTo(family([""]), change({ resource: "match", scopePath: U12 }))).toBe(false);
  });

  it("hasFamilyGrant: a guardian / athlete grant on an active path only", () => {
    expect(hasFamilyGrant([{ role: "guardian", scopePath: "root" }], ["root"])).toBe(true);
    expect(hasFamilyGrant([{ role: "athlete", scopePath: "root" }], ["root"])).toBe(true);
    expect(hasFamilyGrant([{ role: "guardian", scopePath: "root" }], [])).toBe(false);
    expect(hasFamilyGrant([{ role: "coach", scopePath: "root" }], ["root"])).toBe(false);
    expect(hasFamilyGrant([{ role: null, scopePath: "root" }], ["root"])).toBe(false);
  });

  it("the hub delivers a team's match to its family and not to another team's", async () => {
    const relay: ChangeRelay = {
      current: async () => 0,
      watch: () => undefined,
      rewind: () => undefined,
      unwatch: () => undefined,
      publish: async () => undefined,
    };
    const hub = new ChangeHub(relay);
    const mine: LiveFrame[] = [];
    const other: LiveFrame[] = [];
    await hub.open({ id: "g1", viewer: family([U12]), send: (f) => mine.push(f) });
    await hub.open({ id: "g2", viewer: family([U14]), send: (f) => other.push(f) });
    hub.deliver(T1, 1, change({ resource: "match", scopePath: U12, id: "fix_1" }));
    hub.deliver(T1, 2, change({ resource: "athlete", scopePath: U12 }));
    expect(mine.map((f) => f.id)).toEqual(["fix_1"]);
    expect(other).toEqual([]);
  });
});

describe("member-targeted notices (the notification inbox)", () => {
  const U1 = "usr_01JUSERONE000000000000000";
  const U2 = "usr_01JUSERTWO000000000000000";
  const mine = change({ resource: "notification", scopePath: "member", userId: U1, id: "ntf_1" });

  it("reaches only that member's own connection, with or without grants", () => {
    expect(visibleTo({ tenantID: T1, userID: U1, grantedPaths: [] }, mine)).toBe(true);
    expect(visibleTo({ tenantID: T1, userID: U1, grantedPaths: ["root"] }, mine)).toBe(true);
    // Another member, even an owner of the whole academy, never hears it.
    expect(visibleTo({ tenantID: T1, userID: U2, grantedPaths: ["root"] }, mine)).toBe(false);
    expect(visibleTo({ tenantID: T1, grantedPaths: ["root"] }, mine)).toBe(false);
  });

  it("never crosses a tenant", () => {
    expect(visibleTo({ tenantID: T2, userID: U1, grantedPaths: ["root"] }, mine)).toBe(false);
  });

  it("is a well-formed notice, and its frame carries no user, tenant or content", () => {
    expect(isRecordChange(mine)).toBe(true);
    expect(isRecordChange({ ...mine, userId: "" })).toBe(false);
    expect(changeFrame(mine)).toEqual({
      t: "change",
      resource: "notification",
      id: "ntf_1",
      op: "update",
      at: mine.at,
    });
  });
});

describe("Match Day channels (plan §16)", () => {
  const team = "root.north.u12";
  const family: Viewer = { tenantID: T1, grantedPaths: [], familyPaths: [team] };
  const coach: Viewer = { tenantID: T1, grantedPaths: [team] };
  const medic: Viewer = { tenantID: T1, grantedPaths: ["root"], medicalOnly: true };
  const match = (audience: RecordChangedV1["audience"]) =>
    change({ resource: "match", id: "fxt_01JFIXTURE000000000000000", scopePath: team, audience });

  it("the scoreboard reaches staff and the team's families", () => {
    expect(visibleTo(family, match("family"))).toBe(true);
    expect(visibleTo(coach, match("family"))).toBe(true);
  });

  it("an injury flag never reaches a family; staff and medical staff hear it", () => {
    expect(visibleTo(family, match("medical"))).toBe(false);
    expect(visibleTo(coach, match("medical"))).toBe(true);
    expect(visibleTo(medic, match("medical"))).toBe(true);
  });

  it("staff-only events (cards, notes) never reach a family; medical-only hears injuries only", () => {
    expect(visibleTo(family, match("staff"))).toBe(false);
    expect(visibleTo(coach, match("staff"))).toBe(true);
    expect(visibleTo(medic, match("staff"))).toBe(false);
    expect(visibleTo(medic, match("family"))).toBe(false);
  });

  it("the audience is checked and never leaves in a frame", () => {
    expect(isRecordChange(match("family"))).toBe(true);
    expect(isRecordChange({ ...match("family"), audience: "everyone" })).toBe(false);
    expect(JSON.stringify(changeFrame(match("medical")))).not.toContain("medical");
  });

  it("medicalOnly: every staff grant is medical staff", () => {
    expect(medicalOnly([{ role: "medical", scopePath: "root" }])).toBe(true);
    expect(
      medicalOnly([
        { role: "medical", scopePath: "root" },
        { role: "coach", scopePath: team },
      ]),
    ).toBe(false);
    expect(medicalOnly([{ role: "guardian", scopePath: "root" }])).toBe(false);
  });
});
