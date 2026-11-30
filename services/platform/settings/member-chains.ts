import type { Layer, LayerValue } from "@academorix/settings";

/*
 * The Scope Chain's layer assembly (chain.ts), and the chains of many members of one academy built
 * from two reads instead of a whole chain per member.
 *
 * `memberDigitsInternal` answers each recipient's `appearance.digits` for a bulk notice. It used to
 * build the full chain once per member, ten at a time: the platform values, tenancy's plan, the
 * academy's values and secrets, and the member's own values, three transactions and a tenancy call
 * each, for parts that are the same for every member of the academy. The emergency hand-off asked
 * it once per call of 25 recipients and waited 0.4 to 1 s each time on a loaded box (ACA-2630 r8,
 * batched-delivery). `memberChains` reads the shared part once and every member's own values in one
 * read for the set; each member's chain is the layers `buildChain` makes for that member read as
 * the system (`authAs({ tenantID, userID })`, no active scope, so no node layers).
 *
 * Pure: no Encore, no database. The reads are passed in (chain.ts `buildMemberChains` gives the real
 * ones), so the read counts are tested without either (member-chains.test.ts).
 */

/** One stored value row, as `platform_values`, `scope_values` and `user_values` hold it. */
export interface ValueRow {
  key: string;
  value: unknown;
  enforced?: boolean;
  cleared: boolean;
  version: number;
  seq: string | number;
}

const num = (v: string | number) => (typeof v === "number" ? v : Number(v));

/**
 * A layer from its stored rows: cleared rows are tombstones (left out of the values, counted in
 * the layer's sequence).
 *
 * @param scope - the layer's scope.
 * @param ref - null (platform, plan, tenant), the node id, or the user id.
 * @param rows - the layer's stored rows.
 * @returns the layer.
 */
export function layerOf(scope: Layer["scope"], ref: string | null, rows: ValueRow[]): Layer {
  const values: Record<string, LayerValue> = {};
  let seq = 0;
  for (const r of rows) {
    seq = Math.max(seq, num(r.seq));
    if (!r.cleared)
      values[r.key] = {
        value: r.value,
        enforced: !!r.enforced,
        seq: num(r.seq),
        version: r.version,
      };
  }
  return { scope, ref, values, seq };
}

/**
 * A member's own layer: their account-wide values (`user_values`) for keys not kept per academy,
 * and their answers in this academy (`scope_values`, kind `user`) for keys that are.
 *
 * @param userId - the member (`usr_…`).
 * @param own - the member's `user_values` rows.
 * @param perTenant - the member's `scope_values` rows of kind `user` in this academy.
 * @param isPerTenantUser - whether a key's user value is kept per academy (`perTenantUser`).
 * @returns the member's user layer.
 */
export function userLayerOf(
  userId: string,
  own: readonly ValueRow[],
  perTenant: readonly ValueRow[],
  isPerTenantUser: (key: string) => boolean,
): Layer {
  return layerOf("user", userId, [
    ...own.filter((r) => !isPerTenantUser(r.key)),
    ...perTenant.filter((r) => isPerTenantUser(r.key)),
  ]);
}

/** What is the same for every member of the academy: the platform, plan and tenant layers. */
export interface SharedChain {
  layers: Layer[];
  planHas: (gate: string) => boolean;
}

/** One member's chain: the shared layers, then their own. */
export interface MemberChain {
  layers: Layer[];
  planHas: (gate: string) => boolean;
}

/** A member of the academy, by public id and by the uuid their rows are stored under. */
export interface MemberRef {
  userId: string;
  uuid: string;
}

/** The two reads `memberChains` makes, once each per call. */
export interface MemberChainReads {
  /** The platform, plan and tenant layers of the academy. */
  shared(): Promise<SharedChain>;
  /**
   * Every listed member's own rows in one read, by user uuid: `own` from `user_values`,
   * `perTenant` from `scope_values` (kind `user`, this academy). A member with no rows is absent.
   */
  members(uuids: readonly string[]): Promise<{
    own: ReadonlyMap<string, ValueRow[]>;
    perTenant: ReadonlyMap<string, ValueRow[]>;
  }>;
}

/**
 * Each member's chain, from one shared read and one read of every member's own rows (both at once).
 *
 * @param members - the members, distinct.
 * @param reads - the two reads.
 * @param isPerTenantUser - whether a key's user value is kept per academy.
 * @returns each member's chain, by public user id.
 */
export async function memberChains(
  members: readonly MemberRef[],
  reads: MemberChainReads,
  isPerTenantUser: (key: string) => boolean,
): Promise<Map<string, MemberChain>> {
  const out = new Map<string, MemberChain>();
  if (members.length === 0) return out;
  const [shared, rows] = await Promise.all([
    reads.shared(),
    reads.members(members.map((m) => m.uuid)),
  ]);
  for (const m of members)
    out.set(m.userId, {
      layers: [
        ...shared.layers,
        userLayerOf(
          m.userId,
          rows.own.get(m.uuid) ?? [],
          rows.perTenant.get(m.uuid) ?? [],
          isPerTenantUser,
        ),
      ],
      planHas: shared.planHas,
    });
  return out;
}
