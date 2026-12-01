import { describe, expect, it } from "vitest";

import {
  layerOf,
  memberChains,
  userLayerOf,
  type MemberChainReads,
  type MemberRef,
  type ValueRow,
} from "../services/member-chains";

/*
 * ACA-2630 r8 (batched-delivery): `memberDigitsInternal` builds its members' chains from one shared
 * read and one read of every member's own values, instead of a whole chain per member. Pure: no
 * Encore, no database; the reads are counting fakes, so the work done is asserted (reads per call),
 * never wall-clock time.
 */

const row = (
  key: string,
  value: unknown,
  seq: number,
  extra: Partial<ValueRow> = {},
): ValueRow => ({
  key,
  value,
  cleared: false,
  version: 1,
  seq,
  ...extra,
});

const PER_TENANT = new Set(["marketing.website.showMe"]);
const isPerTenantUser = (key: string) => PER_TENANT.has(key);

const platform = layerOf("platform", null, [row("appearance.digits", "latn", 1)]);
const plan = { scope: "plan" as const, ref: "grow", values: {}, seq: 0 };
const tenant = layerOf("tenant", null, [row("appearance.digits", "arab", 7)]);

const membersOf = (n: number): MemberRef[] =>
  Array.from({ length: n }, (_, i) => ({ userId: `usr_${i}`, uuid: `uuid-${i}` }));

/** Counting fakes of the two reads; `own` / `perTenant` rows by member uuid. */
function countingReads(
  own: Record<string, ValueRow[]> = {},
  perTenant: Record<string, ValueRow[]> = {},
) {
  const calls = { shared: 0, members: [] as (readonly string[])[] };
  const reads: MemberChainReads = {
    shared: async () => {
      calls.shared++;
      return { layers: [platform, plan, tenant], planHas: (gate) => gate !== "scale" };
    },
    members: async (uuids) => {
      calls.members.push(uuids);
      const pick = (src: Record<string, ValueRow[]>) =>
        new Map(uuids.filter((u) => src[u]).map((u) => [u, src[u]!]));
      return { own: pick(own), perTenant: pick(perTenant) };
    },
  };
  return { reads, calls };
}

describe("member chains: two reads for a whole set of members (ACA-2630 r8)", () => {
  it("a hand-off call of 25 recipients: the shared layers once, the members' own values once", async () => {
    const members = membersOf(25);
    const { reads, calls } = countingReads();
    const chains = await memberChains(members, reads, isPerTenantUser);
    expect(calls.shared).toBe(1);
    expect(calls.members).toHaveLength(1);
    expect(calls.members[0]).toEqual(members.map((m) => m.uuid));
    expect([...chains.keys()]).toEqual(members.map((m) => m.userId));
  });

  it("500 members (the endpoint's cap) are still two reads", async () => {
    const { reads, calls } = countingReads();
    const chains = await memberChains(membersOf(500), reads, isPerTenantUser);
    expect(chains.size).toBe(500);
    expect(calls.shared).toBe(1);
    expect(calls.members).toHaveLength(1);
  });

  it("no members: no read at all", async () => {
    const { reads, calls } = countingReads();
    expect((await memberChains([], reads, isPerTenantUser)).size).toBe(0);
    expect(calls.shared).toBe(0);
    expect(calls.members).toHaveLength(0);
  });

  it("each member's chain is the shared layers, then only their own layer", async () => {
    const members = membersOf(3);
    const { reads } = countingReads(
      {
        "uuid-0": [row("appearance.digits", "latn", 9)],
        "uuid-2": [row("appearance.digits", "arab", 4)],
      },
      {},
    );
    const chains = await memberChains(members, reads, isPerTenantUser);
    for (const m of members) {
      const c = chains.get(m.userId)!;
      expect(c.layers.slice(0, 3)).toEqual([platform, plan, tenant]);
      expect(c.layers[3]).toMatchObject({ scope: "user", ref: m.userId });
      expect(c.planHas("grow")).toBe(true);
      expect(c.planHas("scale")).toBe(false);
    }
    expect(chains.get("usr_0")!.layers[3]!.values).toEqual({
      "appearance.digits": { value: "latn", enforced: false, seq: 9, version: 1 },
    });
    // A member with no own value: an empty layer (the academy's value applies), never another's.
    expect(chains.get("usr_1")!.layers[3]).toEqual({
      scope: "user",
      ref: "usr_1",
      values: {},
      seq: 0,
    });
    expect(chains.get("usr_2")!.layers[3]!.values["appearance.digits"]?.value).toBe("arab");
  });

  it("a key kept per academy comes from this academy's answer, never from the account-wide row", async () => {
    const { reads } = countingReads(
      { "uuid-0": [row("marketing.website.showMe", true, 3), row("appearance.digits", "arab", 2)] },
      {
        "uuid-0": [row("marketing.website.showMe", false, 5), row("appearance.digits", "latn", 6)],
      },
    );
    const chains = await memberChains(membersOf(1), reads, isPerTenantUser);
    const own = chains.get("usr_0")!.layers[3]!;
    expect(own.values["marketing.website.showMe"]?.value).toBe(false);
    expect(own.values["appearance.digits"]?.value).toBe("arab");
    expect(own.seq).toBe(5);
  });
});

describe("layer assembly", () => {
  it("a cleared row is a tombstone: out of the values, counted in the layer's sequence", () => {
    const l = layerOf("tenant", null, [
      row("a", 1, "3" as unknown as number),
      row("b", 2, 8, { cleared: true }),
      row("c", 3, 4, { enforced: true }),
    ]);
    expect(l.seq).toBe(8);
    expect(l.values).toEqual({
      a: { value: 1, enforced: false, seq: 3, version: 1 },
      c: { value: 3, enforced: true, seq: 4, version: 1 },
    });
  });

  it("the user layer is what buildChain always made: account-wide keys, then per-academy keys", () => {
    const own = [row("appearance.digits", "arab", 2), row("marketing.website.showMe", true, 1)];
    const perTenant = [
      row("marketing.website.showMe", false, 3),
      row("appearance.digits", "latn", 4),
    ];
    expect(userLayerOf("usr_9", own, perTenant, isPerTenantUser)).toEqual(
      layerOf("user", "usr_9", [own[0]!, perTenant[0]!]),
    );
  });
});
