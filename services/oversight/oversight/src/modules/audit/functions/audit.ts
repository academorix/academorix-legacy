import { canonicalJson, GENESIS_HASH, sha256Hex } from "@academorix/audit";

/*
 * The authority's own audit log (ADR 0065 decisions 1 and 3; ACA-845): append-only and hash-chained per
 * authority (`UNIQUE (authority_id, seq)`), never in the tenant chain of `services/platform/audit`, since
 * an authority has no tenant (ADR 0057). Pure: the rules of a line, the chain and the wire. The store is
 * audit-store.ts.
 *
 * A line holds ids, words and codes only: a catalogue key with code-like parameters, the actor's user
 * id and role, the academy's register reference (or `all` / `hidden`) and a reference already masked.
 * Never a name, a typed reason, a case's words or a note's text: a parameter value may not hold a space,
 * so no sentence fits in one.
 */

export const AUDIT_KINDS = [
  "opening",
  "export",
  "request",
  "inspection",
  "sign_in",
  "system",
  "settings",
  "decision",
  "enforcement",
  "answer",
  "read",
  "refused",
  "granted",
] as const;
export type AuditKind = (typeof AUDIT_KINDS)[number];

/** The contract's OfficialRole words (`@academorix/oversight-api`, contracts/session.ts). */
export const OFFICIAL_ROLES = [
  "chairman",
  "head_of_licensing",
  "inspector",
  "safeguarding_lead",
  "analyst",
  "technical_director",
  "call_centre",
  "auditor",
] as const;

/**
 * The roles that read the log (`can.viewAudit`: the chairman and the auditor). The auditor reads only
 * inside a granted, unexpired window (ADR 0065 point 3, enforced by the server); the store of those
 * windows is not built yet, so the auditor is refused for now (fail closed), never let in without one.
 */
export const AUDIT_READER_ROLES: readonly string[] = ["chairman"];

export const canReadAudit = (role: string): boolean => AUDIT_READER_ROLES.includes(role);

export type AuditParams = Readonly<Record<string, string | number>>;

/** A catalogue sentence: its key and code-like parameters. */
export interface AuditText {
  key: string;
  params: AuditParams;
}

export type AuditActor = { kind: "official"; userId: string; role: string } | { kind: "system" };

export type AuditAcademy =
  | { kind: "one"; academyRef: string }
  | { kind: "all" }
  | { kind: "hidden" }
  | null;

/** What a caller asks to be written. The store adds the authority, the sequence, the time and the hashes. */
export interface AuditDraft {
  actor: AuditActor;
  kind: AuditKind;
  what: AuditText;
  detail?: AuditText | null;
  academy: AuditAcademy;
  /** Already masked where it must be; must be null when the academy is hidden. */
  reference?: string | null;
}

/** One sealed line, as stored. */
export interface AuditLine extends AuditDraft {
  authorityId: string;
  seq: number;
  /** ISO instant, millisecond precision. */
  at: string;
  prevHash: string;
  hash: string;
}

const KEY = /^oversight\.audit\.[a-z0-9_]+(\.[a-z0-9_]+){0,6}$/;
const PARAM_NAME = /^[a-zA-Z][a-zA-Z0-9_]{0,31}$/;
/** A code, an id, a day or a count: no space, so never a sentence or a name. */
const PARAM_TEXT = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,63}$/;
const MAX_PARAMS = 8;
export const ACADEMY_REF = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/;
/** A reference, masked with `•` or `*` where it must be. */
const REFERENCE = /^[A-Za-z0-9•*][A-Za-z0-9•*._/-]{0,63}$/;
const USER_ID = /^usr_[0-9A-Za-z]{1,96}$/;

function textProblem(t: AuditText, field: string): string | null {
  if (!KEY.test(t.key)) return `${field}.key`;
  const entries = Object.entries(t.params ?? {});
  if (entries.length > MAX_PARAMS) return `${field}.params`;
  for (const [name, value] of entries) {
    if (!PARAM_NAME.test(name)) return `${field}.params`;
    if (typeof value === "number") {
      if (!Number.isFinite(value)) return `${field}.params.${name}`;
    } else if (typeof value !== "string" || !PARAM_TEXT.test(value)) {
      return `${field}.params.${name}`;
    }
  }
  return null;
}

/** The first field of a draft that breaks the rules, or null. */
export function auditDraftProblem(d: AuditDraft): string | null {
  if (!(AUDIT_KINDS as readonly string[]).includes(d.kind)) return "kind";
  if (d.actor.kind === "official") {
    if (!USER_ID.test(d.actor.userId)) return "actor.userId";
    if (!(OFFICIAL_ROLES as readonly string[]).includes(d.actor.role)) return "actor.role";
  } else if (d.actor.kind !== "system") return "actor.kind";
  const what = textProblem(d.what, "what");
  if (what) return what;
  if (d.detail) {
    const detail = textProblem(d.detail, "detail");
    if (detail) return detail;
  }
  if (d.academy !== null) {
    if (d.academy.kind === "one") {
      if (!ACADEMY_REF.test(d.academy.academyRef)) return "academy.academyRef";
    } else if (d.academy.kind !== "all" && d.academy.kind !== "hidden") return "academy.kind";
  }
  const reference = d.reference ?? null;
  if (reference !== null) {
    if (d.academy?.kind === "hidden") return "reference";
    if (!REFERENCE.test(reference)) return "reference";
  }
  return null;
}

/** What the hash covers: every field of the line but the hash itself, in canonical JSON. */
function header(l: Omit<AuditLine, "hash">): unknown {
  return {
    authorityId: l.authorityId,
    seq: l.seq,
    at: l.at,
    actor: l.actor,
    kind: l.kind,
    what: { key: l.what.key, params: l.what.params ?? {} },
    detail: l.detail ? { key: l.detail.key, params: l.detail.params ?? {} } : null,
    academy: l.academy,
    reference: l.reference ?? null,
  };
}

/** `sha256(prevHash ‖ "\n" ‖ canonical(header))`, the platform chain's shape (`@academorix/audit`). */
export function lineHash(l: Omit<AuditLine, "hash">): string {
  return sha256Hex(`${l.prevHash}\n${canonicalJson(header(l))}`);
}

export interface AuditChainHead {
  seq: number;
  hash: string;
}

/** Seal a draft as the next link after `head` (null for the authority's first line). */
export function sealLine(
  head: AuditChainHead | null,
  authorityId: string,
  draft: AuditDraft,
  at: Date,
): AuditLine {
  const unsealed: Omit<AuditLine, "hash"> = {
    authorityId,
    seq: (head?.seq ?? 0) + 1,
    at: at.toISOString(),
    actor: draft.actor,
    kind: draft.kind,
    what: { key: draft.what.key, params: draft.what.params ?? {} },
    detail: draft.detail ? { key: draft.detail.key, params: draft.detail.params ?? {} } : null,
    academy: draft.academy,
    reference: draft.reference ?? null,
    prevHash: head?.hash ?? GENESIS_HASH,
  };
  return { ...unsealed, hash: lineHash(unsealed) };
}

export type AuditChainBreak =
  | "seq_gap"
  | "prev_hash_mismatch"
  | "hash_mismatch"
  | "other_authority";

export type AuditChainCheck =
  | { ok: true; lines: number; head: AuditChainHead | null }
  | { ok: false; lines: number; seq: number; break: AuditChainBreak };

/**
 * Walk a chain in sequence order, continuing from `from` (the head of the part already checked; null
 * at the start). Names the first break: a gap or a reorder, a line whose `prevHash` is not the last
 * line's hash, a line whose content no longer matches its hash, or another authority's line.
 */
export function verifyLines(
  authorityId: string,
  lines: readonly AuditLine[],
  from: AuditChainHead | null = null,
  checkedBefore = 0,
): AuditChainCheck {
  let head = from;
  let n = checkedBefore;
  for (const l of lines) {
    if (l.authorityId !== authorityId)
      return { ok: false, lines: n, seq: l.seq, break: "other_authority" };
    if (l.seq !== (head?.seq ?? 0) + 1)
      return { ok: false, lines: n, seq: l.seq, break: "seq_gap" };
    if (l.prevHash !== (head?.hash ?? GENESIS_HASH))
      return { ok: false, lines: n, seq: l.seq, break: "prev_hash_mismatch" };
    const { hash, ...rest } = l;
    if (lineHash(rest) !== hash) return { ok: false, lines: n, seq: l.seq, break: "hash_mismatch" };
    head = { seq: l.seq, hash };
    n += 1;
  }
  return { ok: true, lines: n, head };
}

/** The line's own reference: Latin, never mirrored. */
export const lineIdOf = (seq: number): string => `AUD-${String(seq).padStart(6, "0")}`;

/** Opaque cursor: the sequence number of the last line of the page. */
export function encodeAuditCursor(seq: number): string {
  return Buffer.from(`aud:${seq}`, "utf8").toString("base64url");
}

/** The sequence number a cursor stands for, or null for one this service did not make. */
export function decodeAuditCursor(cursor: string): number | null {
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(cursor)) return null;
  const m = /^aud:([1-9][0-9]{0,15})$/.exec(Buffer.from(cursor, "base64url").toString("utf8"));
  if (!m) return null;
  const seq = Number(m[1]);
  return Number.isSafeInteger(seq) ? seq : null;
}

export const DEFAULT_AUDIT_PAGE = 25;
export const MAX_AUDIT_PAGE = 100;

/** The page size the contract allows: 1 to 100, 25 by default. */
export function auditPageSize(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return DEFAULT_AUDIT_PAGE;
  return Math.min(Math.max(Math.trunc(limit), 1), MAX_AUDIT_PAGE);
}

/** `%` and `_` taken literally in an ILIKE pattern. */
export const likePattern = (q: string): string => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
