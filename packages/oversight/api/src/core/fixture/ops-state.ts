import type { AssistantAnswer, AssistantContext } from "../../contracts/assistant";
import type { ApiKeyScope } from "../../contracts/api-keys";
import type { ApplicationEventKind, ApplicationStatus } from "../../contracts/applications";
import type { CallOutcome, CallerRelation } from "../../contracts/calls";
import type { ConnectionState } from "../../contracts/customconnections";
import type { DirectoryAttributeMap, DirectoryProtocol } from "../../contracts/directory";
import type { AuthorityReach } from "../../contracts/session";
import type { BoundaryFinding } from "../../contracts/boundary-import";
import type { OfficialKey } from "./base";
import type { FixtureRuntime } from "./runtime";

/*
 * What the demo remembers of the second production-completeness wave, as ONE field of the
 * fixture's state (`ops`): the call desk's clock and sessions, API keys (the hash only), the
 * directory connection, connection states, boundary imports, registration applications, the
 * academy's portal appeals, the Assistant's runs and the change feed. Like `admin`, it is filled in
 * place when a demo was stored before a part existed, and "Reset demo data" clears all of it.
 *
 * Nothing here is a secret, a name or a number as typed: an API key keeps its hash and its first
 * characters, a call its masked caller, a run the answer it will give (catalogue keys), a change
 * only the method that caused it.
 */

/** One call of the desk's script, as the agent (or nobody) handled it. */
export interface StoredCallSession {
  callId: string;
  /** The script's index: which scripted call this is. */
  index: number;
  answeredAt: number | null;
  answeredBy: OfficialKey | null;
  endedAt: number | null;
  outcome: CallOutcome | null;
  /** What was logged on this call: complaint references, and counts of the other two. */
  complaints: string[];
  unlicensed: number;
  safety: number;
}

export interface StoredApiKey {
  id: string;
  name: string;
  scopes: ApiKeyScope[];
  /** SHA-256 of the secret, hex. The secret itself is never kept. */
  hash: string;
  /** The first characters of the secret (public, to tell keys apart). */
  prefix: string;
  createdAt: number;
  createdBy: OfficialKey | null;
  expiresAt: number | null;
  revokedAt: number | null;
  revokedBy: OfficialKey | null;
  lastUsedAt: number | null;
  /** The key this one replaced; the old key's own `expiresAt` is the end of the overlap. */
  rotatedFrom: string | null;
}

export interface StoredDirectory {
  protocol: DirectoryProtocol;
  label: string;
  /** The provider's public certificate is kept as its fingerprint and end date only. */
  saml: { entityId: string; signInUrl: string; fingerprint: string; validTo: string } | null;
  /** The client secret is never kept in the demo: only that one was given. */
  oidc: { issuer: string; clientId: string; secretSet: boolean } | null;
  attributeMap: DirectoryAttributeMap;
  jit: boolean;
  groupToRole: { group: string; role: string; reach: AuthorityReach }[];
  savedAt: number;
  savedBy: OfficialKey;
}

/** SCIM: on or off, and the last four characters of the token made (never the token). */
export interface StoredScim {
  on: boolean;
  tokenEnding: string | null;
  madeAt: number | null;
  /** How many tokens were made, so each one differs. */
  made: number;
}

/** A domain the connection covers, as an administrator added it. */
export interface StoredDomain {
  domain: string;
  status: "pending" | "verified";
  verifiedAt: number | null;
}

export interface StoredProvisioningRun {
  at: number;
  by: OfficialKey;
  joiners: number;
  leavers: number;
  changed: number;
  errors: number;
}

export interface StoredConnection {
  id: string;
  state: ConnectionState;
  /** The day it was asked (clock ms), when it was. */
  askedAt: number | null;
  /** When the other system's simulated answer comes. */
  answerAt: number | null;
  /** What it answers: `connected` or `failing`. */
  willAnswer: "connected" | "failing";
  testStartedAt: number | null;
  testedAt: number | null;
  /** Ends (for `expired`) at this time, when the agreement runs out. */
  expiresAt: number | null;
}

export interface StoredBoundaryImport {
  importId: string;
  fileId: string;
  fileName: string;
  startedAt: number;
  by: OfficialKey;
  shapes: number;
  findings: BoundaryFinding[];
  importable: number;
  projectionNeeded: boolean;
  failed: "unsupported_format" | "file_unreadable" | null;
  discarded: boolean;
  appliedSetId: string | null;
  appliedAt: number | null;
}

export interface StoredApplication {
  /** `2026-0301`. The authority's prefix is added in the reference. */
  serial: string;
  academyName: string;
  sports: string[];
  areaId: string;
  contactRole: string;
  status: ApplicationStatus;
  receivedAt: number;
  by: OfficialKey | null;
  timeline: {
    at: number;
    kind: ApplicationEventKind;
    by: OfficialKey | null;
    /** For a decision or a request: the official's words (never a person). */
    note?: string;
  }[];
  /** The licence number once approved. */
  licenceNumber: string | null;
  /** Set by `decideApplication` approve: the academy the register now holds. */
  academyId: string | null;
}

export interface StoredPortalAppeal {
  caseSerial: string;
  at: number;
}

export interface StoredAssistantRun {
  runId: string;
  official: string;
  startedAt: number;
  /** The whole answer, worked out at the start (catalogue keys only; the question is not kept). */
  answer: AssistantAnswer;
  /** The run ends in `failed` for this reason (the provider was lost), after `failAfterMs`. */
  failure: string | null;
  stoppedAt: number | null;
  /** Where the official asked from (a route; never a person). */
  context?: AssistantContext;
}

export interface StoredChange {
  seq: number;
  at: number;
  method: string;
}

export interface OpsState {
  /** When the call script started (clock ms); `null` until the desk is first read. */
  callClockStart: number | null;
  callSessions: Record<string, StoredCallSession>;
  /** Each agent's own setting (`available`, `away`, `offline`). */
  agentAvailability: Record<string, "available" | "away" | "offline">;
  /** What a test or the demo menu sets for the telephony provider. */
  callProvider: "up" | "degraded" | "down";
  /** The caller relation a complaint carries is not kept here; see `calls`. */
  apiKeys: StoredApiKey[];
  apiKeysSeeded: boolean;
  directory: StoredDirectory | null;
  /** SCIM and the domains, `null` while nobody changed the sample's own. */
  scim: StoredScim | null;
  domains: StoredDomain[] | null;
  provisioningRuns: StoredProvisioningRun[];
  connections: Record<string, StoredConnection>;
  boundaryImports: StoredBoundaryImport[];
  applications: StoredApplication[];
  portalAppeals: Record<string, StoredPortalAppeal>;
  assistantRuns: StoredAssistantRun[];
  /** Run starts, by official id, in clock ms (the rate limit). */
  assistantStarts: Record<string, number[]>;
  changes: StoredChange[];
  changeSeq: number;
}

export const freshOpsState = (): OpsState => ({
  callClockStart: null,
  callSessions: {},
  agentAvailability: {},
  callProvider: "up",
  apiKeys: [],
  apiKeysSeeded: false,
  directory: null,
  scim: null,
  domains: null,
  provisioningRuns: [],
  connections: {},
  boundaryImports: [],
  applications: [],
  portalAppeals: {},
  assistantRuns: [],
  assistantStarts: {},
  changes: [],
  changeSeq: 0,
});

type WithOps = { ops?: Partial<OpsState> };

/** The demo's ops state, whole even when it was stored before a part existed (filled in place). */
export function opsOf(rt: FixtureRuntime): OpsState {
  const holder = rt.state as unknown as WithOps;
  const stored = holder.ops;
  const fresh = freshOpsState();
  if (stored) {
    for (const key of Object.keys(fresh) as (keyof OpsState)[])
      if (stored[key] === undefined) (stored as Record<string, unknown>)[key] = fresh[key];
    return stored as OpsState;
  }
  holder.ops = fresh;
  return fresh;
}

/** Calls with no complaint relation here: re-exported so the types stay in one import. */
export type { CallerRelation };

const MAX_CHANGES = 300;

/**
 * Notes that a write was made (the method only), for the change feed. Called by the runtime after
 * every successful write; keeps the last 300.
 */
export function recordWrite(rt: FixtureRuntime, method: string): void {
  const ops = opsOf(rt);
  ops.changeSeq += 1;
  ops.changes.push({ seq: ops.changeSeq, at: rt.now(), method });
  if (ops.changes.length > MAX_CHANGES) ops.changes.splice(0, ops.changes.length - MAX_CHANGES);
}
