import type { DelegationScope, ExtraRole } from "../../contracts/access";
import type { GovernedAction } from "../../contracts/approvals";
import type { AuditChange, AuditKind } from "../../contracts/audit";
import type { TextRef } from "../../contracts/common";
import type { AuthorityReach, OfficialRole } from "../../contracts/session";
import type { BrandValues, SignInPolicy } from "../../contracts/settings";
import type { AcademyKey, OfficialKey } from "./base";
import type { StoredApproval } from "./approvals";
import type { Caller, FixtureRuntime } from "./runtime";

/*
 * What the demo remembers of the ACCESS, AUDIT and SETTINGS domains: one field of the fixture's
 * state (`admin`), so the three domains add one line to `FixtureState`. Every write of these
 * domains also appends a line to `auditLog`, which the audit log then shows: a demo flow leaves
 * the trace a real one would. "Reset demo data" clears all of it.
 */

export interface StoredInvite {
  id: string;
  email: string;
  role: OfficialRole;
  /** An office id, or `all`: the first office of the grant (the sign-in flow reads this). */
  reach: string;
  /** The whole grant as asked (offices, areas, a sports limit). */
  grant?: AuthorityReach;
  extraRoles: ExtraRole[];
  /** The invited person will administer the authority's sign-in and members. */
  admin?: boolean;
  by: OfficialKey;
  /** Local instant. */
  at: string;
}

/**
 * What an administrator changed about a member (`updateOfficial`), by official id: the sample's
 * own values stand for everything not named. Single sign-on, SCIM and a sync never write here.
 */
export interface StoredMember {
  suspended?: boolean;
  admin?: boolean;
  role?: OfficialRole;
  /** An office id, or `all`: what was stored before a whole grant could be (the grant wins). */
  reach?: string;
  /** The reach an administrator gave: the wire's own grant (`allReach`, offices or areas, a sports limit). */
  grant?: AuthorityReach;
}

export interface StoredDelegation {
  id: string;
  /** Official ids. */
  to: string;
  from: string;
  scopes: DelegationScope[];
  starts: string;
  ends: string;
  reason: string;
}

export interface StoredAuditLine {
  id: string;
  /** Local instant of the sample world. */
  at: string;
  actor: OfficialKey;
  kind: AuditKind;
  what: TextRef;
  detail?: TextRef;
  academy?: AcademyKey | "all";
  reference?: string;
  changes?: AuditChange[];
  /** The other officials the line is about, in its order (`AuditEntry.officials`). */
  officials?: OfficialKey[];
}

export interface StoredBrand {
  draft: BrandValues | null;
  published: BrandValues | null;
  versions: { version: number; at: string; by: OfficialKey; colour: string }[];
}

export interface StoredBoundarySet {
  id: string;
  fileName: string;
  fileId?: string;
  shapes: number;
  at: string;
  by: OfficialKey;
}

export interface StoredCustomChain {
  id: string;
  name: string;
  steps: string[];
  /** The action the chain governs, when it governs one (`contracts/approvals.ts`). */
  governs?: GovernedAction;
  by: OfficialKey;
  /** Local instant. */
  at: string;
}

export interface StoredCustomConnection {
  id: string;
  name: string;
  purpose: string;
  mode: "check" | "counts" | "file";
  by: OfficialKey;
  /** Local instant. */
  at: string;
}

/** A change to an alert rule (ALERTS domain), by signal: only what differs from the platform's own. */
export interface StoredAlertRule {
  threshold?: number;
  enabled?: boolean;
  audience?: string[];
  by: OfficialKey;
  /** Local instant. */
  at: string;
}

export interface AdminState {
  invites: StoredInvite[];
  /** The day a reminder went to an official who cannot sign in, by official id. */
  reminders: Record<string, string>;
  /** Removals sent for approval, by official id. */
  removals: Record<string, { by: OfficialKey; on: string }>;
  /** What administrators changed about a member (role, administration, reach, suspension), by official id. */
  members: Record<string, StoredMember>;
  /** When an invitation's message last went out, by invitation id (milliseconds on the fixture's clock). */
  resends: Record<string, number>;
  delegations: StoredDelegation[];
  auditLog: StoredAuditLine[];
  /** A change to the day the auditor's access ends. */
  auditAccess: { until: string | null; ended: boolean } | null;
  auditNotes: { id: string; text: string; result: "question" | "done"; at: string }[];
  auditPapersShared: boolean;
  signInPolicy: SignInPolicy | null;
  signInTest: { at: string; by: OfficialKey } | null;
  /** By authority id: a brand belongs to one authority. */
  brands: Record<string, StoredBrand>;
  brandAddressCheckedAt: string | null;
  /** By connection id. */
  connections: Record<string, { retriedAt?: string; askedOn?: string }>;
  boundaries: StoredBoundarySet[];
  /** Chains and connections an official added (boards CcApprovalChain, CcConnections). */
  customChains: StoredCustomChain[];
  customConnections: StoredCustomConnection[];
  /** Alert rules an official changed, by signal (board CcAlerts). */
  alertRules: Record<string, StoredAlertRule>;
  /** The approvals engine: whether governing is on (`null`: the fixture's own default) and the approvals. */
  approvals: { enforced: boolean | null; items: StoredApproval[] };
}

export const freshAdminState = (): AdminState => ({
  invites: [],
  reminders: {},
  removals: {},
  members: {},
  resends: {},
  delegations: [],
  auditLog: [],
  auditAccess: null,
  auditNotes: [],
  auditPapersShared: false,
  signInPolicy: null,
  signInTest: null,
  brands: {},
  brandAddressCheckedAt: null,
  connections: {},
  boundaries: [],
  customChains: [],
  customConnections: [],
  alertRules: {},
  approvals: { enforced: null, items: [] },
});

/** The demo's admin state, whole even when it was stored before a field existed. */
export function adminOf(rt: FixtureRuntime): AdminState {
  const stored = rt.state.admin as Partial<AdminState> | undefined;
  // One object for the whole demo: a caller that holds it sees what another call writes to it
  // (a field that was stored before it existed is filled in place).
  if (stored) {
    const fresh = freshAdminState();
    for (const key of Object.keys(fresh) as (keyof AdminState)[])
      if (stored[key] === undefined) (stored as Record<string, unknown>)[key] = fresh[key];
    return stored as AdminState;
  }
  const whole = freshAdminState();
  rt.state.admin = whole;
  return whole;
}

/** One second after the last line written in the demo, so new lines stay newest first. */
function nextInstant(log: readonly StoredAuditLine[], now: string): string {
  const base = new Date(`${now}Z`).getTime();
  return new Date(base + (log.length + 1) * 1000).toISOString().slice(0, 19);
}

/** Appends a line to the audit log for something the caller just did in the demo. */
export function recordAudit(
  rt: FixtureRuntime,
  { official }: Caller,
  localNow: string,
  line: Omit<StoredAuditLine, "id" | "at" | "actor">,
): StoredAuditLine {
  const admin = adminOf(rt);
  const stored: StoredAuditLine = {
    ...line,
    id: `AUD-2026-${118300 + admin.auditLog.length + 1}`,
    at: nextInstant(admin.auditLog, localNow),
    actor: official.key,
  };
  admin.auditLog.push(stored);
  return stored;
}
