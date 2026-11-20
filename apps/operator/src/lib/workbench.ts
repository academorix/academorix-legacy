import type { OperatorTenantDetail } from "@academorix/api";

/*
 * The Ops workbench (R1-108a), pure: one academy's technical facts as a read-only diagnostics
 * record an engineer can copy into a ticket. Ids, codes, states, counts and times only: no owner or
 * staff name, no address, no reason text, no note body, no amount (the support grant's reason and
 * the operator's note are free text a person wrote). Everything here is already on the academy's
 * detail read; nothing is fetched twice.
 */

export interface Diagnostics {
  academy: {
    id: string;
    slug: string;
    status: string;
    plan: string | null;
    planStatus: string | null;
    trialEndsAt: string | null;
    country: string | null;
    dataRegion: string;
    createdAt: string;
    live: boolean | null;
    liveAt: string | null;
  };
  usage: OperatorTenantDetail["tenant"]["usage"];
  limits: OperatorTenantDetail["tenant"]["limits"];
  flags: { key: string; value: boolean | number | string | null; updatedAt: string }[];
  grants: { id: string; scope: string; special: boolean; expiresAt: string }[];
  /** The operator trail as action codes and times; a note is only "note". */
  trail: { kind: string; action: string | null; at: string }[];
}

/** The detail read cut down to the diagnostics record (see the header for what is left out). */
export function diagnostics(d: OperatorTenantDetail): Diagnostics {
  const a = d.tenant;
  return {
    academy: {
      id: a.id,
      slug: a.slug,
      status: a.status,
      plan: a.plan,
      planStatus: a.planStatus,
      trialEndsAt: a.trialEndsAt,
      country: a.country,
      dataRegion: a.dataRegion,
      createdAt: a.createdAt,
      live: a.live,
      liveAt: a.liveAt,
    },
    usage: a.usage,
    limits: a.limits,
    flags: d.flags.map((f) => ({ key: f.key, value: f.value, updatedAt: f.updatedAt })),
    grants: d.grants.map((g) => ({
      id: g.id,
      scope: g.scope,
      special: g.special,
      expiresAt: g.expiresAt,
    })),
    trail: d.log.map((e) => ({ kind: e.kind, action: e.action, at: e.at })),
  };
}

/** The diagnostics as the text the Copy button puts on the clipboard. */
export const diagnosticsText = (d: OperatorTenantDetail): string =>
  JSON.stringify(diagnostics(d), null, 2);
