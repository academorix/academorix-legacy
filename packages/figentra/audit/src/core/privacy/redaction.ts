/**
 * Redaction. Every reader of the audit log sees *that* a field changed; the
 * values of personal and special-category fields are masked unless the reader
 * holds the matching reveal permission. The free-text reason of an event on a
 * special-category record (a safeguarding case, a medical card) is masked too,
 * and so is the label of a medical record (ACA-4003: an injury's label was its
 * diagnosis), old events included.
 *
 * The server redacts before a view leaves it; the console only renders what it
 * was sent and asks for a revealed copy (which is itself audited) on demand. A
 * view leaves without the chain hashes and without the device hashes (ACA-4009,
 * `toWireView`).
 */
import type { AuditEvent } from "../log/event";
import { AUDIT_ACTIONS } from "../log/actions";
import {
  classifyField,
  classRank,
  DEFAULT_CLASSIFICATION,
  labelClass,
  type FieldClass,
  type FieldClassification,
} from "./classification";
import type { AuditValue, FieldChange } from "../integrity/diff";

/** Permission keys (checked by IAM; the audit package only names them). */
export const AUDIT_PERMISSIONS = {
  /** Matches `@academorix/iam`'s catalog. */
  view: "audit.view",
  revealPii: "audit.reveal_pii",
  revealSpecial: "audit.reveal_special",
} as const;

export type AuditPermission = (typeof AUDIT_PERMISSIONS)[keyof typeof AUDIT_PERMISSIONS];

export interface RevealGrant {
  pii: boolean;
  special: boolean;
}

export const REVEAL_NONE: RevealGrant = { pii: false, special: false };

export function revealFromPermissions(perms: Iterable<string>): RevealGrant {
  const set = new Set(perms);
  return {
    pii: set.has(AUDIT_PERMISSIONS.revealPii),
    special: set.has(AUDIT_PERMISSIONS.revealSpecial),
  };
}

export function canSee(cls: FieldClass, grant: RevealGrant): boolean {
  if (cls === "special") return grant.special;
  if (cls === "pii") return grant.pii;
  return true;
}

export const MASK = "••••••";

export interface FieldChangeView extends Omit<FieldChange, "before" | "after"> {
  before: AuditValue | undefined;
  after: AuditValue | undefined;
  /** True when the values were withheld; `before` / `after` are then the mask (or absent). */
  masked: boolean;
}

export interface AuditEventView extends Omit<AuditEvent, "changes" | "reason"> {
  changes: FieldChangeView[];
  reason: string | null;
  reasonMasked: boolean;
  /**
   * ACA-4003: the target's label was withheld (`target.label` is then the mask). The label is
   * part of the hashed header, so such a view verifies by its links only (`isHeaderRedacted`).
   * Set by `redactEvent`; the audit API keeps it server-side (its wire carries `redacted` and the
   * masked label), so a client copy may not have it.
   */
  labelMasked?: boolean;
  /** Any value on this event was withheld from this reader. */
  redacted: boolean;
  /** Withheld values the reader could reveal with a permission they lack — or have. */
  revealable: FieldClass | null;
}

const maskSide = (v: AuditValue | undefined) => (v === undefined ? undefined : MASK);

/** The class of the record itself (a safeguarding case is special end to end). */
export function targetClass(
  e: Pick<AuditEvent, "target" | "action">,
  c: FieldClassification = DEFAULT_CLASSIFICATION,
): FieldClass {
  return c.targets[e.target.type] ?? c.targets[AUDIT_ACTIONS[e.action].target] ?? "public";
}

export function redactEvent(
  e: AuditEvent,
  grant: RevealGrant,
  c: FieldClassification = DEFAULT_CLASSIFICATION,
): AuditEventView {
  let top: FieldClass | null = null;
  const changes = e.changes.map((ch): FieldChangeView => {
    // Re-classify at read time: a rule added later still protects old events.
    const cls =
      classRank(ch.class) >= classRank(classifyField(e.target.type, ch.field, c))
        ? ch.class
        : classifyField(e.target.type, ch.field, c);
    if (canSee(cls, grant)) return { ...ch, class: cls, masked: false };
    if (!top || classRank(cls) > classRank(top)) top = cls;
    return {
      ...ch,
      class: cls,
      before: maskSide(ch.before),
      after: maskSide(ch.after),
      masked: true,
    };
  });
  const tcls = targetClass(e, c);
  const reasonMasked = !!e.reason && tcls === "special" && !grant.special;
  if (reasonMasked && (!top || classRank("special") > classRank(top))) top = "special";
  // ACA-4003: classified by the target type at read time, so an old event whose label carries a
  // diagnosis is masked like a new one with a neutral label.
  const lcls = labelClass(e.target.type, c);
  const labelMasked = e.target.label !== null && !canSee(lcls, grant);
  if (labelMasked && (!top || classRank(lcls) > classRank(top))) top = lcls;
  return {
    ...e,
    target: labelMasked ? { ...e.target, label: MASK } : e.target,
    changes,
    reason: reasonMasked ? MASK : e.reason,
    reasonMasked,
    labelMasked,
    redacted: top !== null,
    revealable: top,
  };
}

/**
 * ACA-4009: the chain fields of an event. Each is a SHA-256 over content a redacted view withholds
 * (`contentDigest` over the diff and reason, `hash` over the header with the label), so a reader
 * could test a guess ("Grade 2 ACL tear"?) against them. A redacted view never carries them, and
 * neither does an unredacted one: its `prevHash` IS the previous event's `hash`, and its own `hash`
 * is computed from that, so a neighbour's chain fields would test a guess at a redacted event just
 * the same. The chain is verified on the server, over the stored events (`verifyChain`).
 */
export type AuditChainField = "hash" | "prevHash" | "contentDigest";

export const AUDIT_CHAIN_FIELDS = [
  "hash",
  "prevHash",
  "contentDigest",
] as const satisfies readonly AuditChainField[];

/**
 * ACA-4009 (wave h3): the request's device hashes, a keyed hash of the caller's IP and of their user
 * agent (`clientHash`). The stored event keeps them for the server's abuse checks only (storage is
 * unchanged); no view carries them: the same value on two events links them to one device, so a
 * reader could follow a withheld reporter, or a member, across the log.
 */
export type AuditDeviceHashField = "ipHash" | "uaHash";

export const AUDIT_DEVICE_HASH_FIELDS = [
  "ipHash",
  "uaHash",
] as const satisfies readonly AuditDeviceHashField[];

/**
 * A view as it leaves the server (ACA-4009): no `labelMasked` (that stays server-side; the wire
 * carries `redacted`), no chain fields and no device hashes. A client never verifies the chain
 * itself.
 */
export type AuditEventWireView = Omit<
  AuditEventView,
  AuditChainField | AuditDeviceHashField | "labelMasked"
>;

/** The value without its chain fields (any shape that may carry them). */
export function withoutChain<T extends Partial<Record<AuditChainField, string>>>(
  v: T,
): Omit<T, AuditChainField> {
  const { hash: _h, prevHash: _p, contentDigest: _c, ...rest } = v;
  return rest;
}

/**
 * The wire copy of a view (ACA-4009): without `hash`, `prevHash` and `contentDigest`, whatever this
 * reader may see (a redacted view's own hashes, or an unredacted neighbour's, would test a guess at
 * what was withheld), without the device hashes `ipHash` / `uaHash` (wave h3; kept on the stored
 * event for abuse checks), and without `labelMasked`. The server's chain check is unchanged.
 */
export function toWireView(v: AuditEventView): AuditEventWireView {
  const { labelMasked: _l, ipHash: _i, uaHash: _u, ...rest } = v;
  return withoutChain(rest);
}

/** Shape a redacted view back into an event for `verifyChain` (links only, server-side). */
export function viewAsEvent(v: AuditEventView): AuditEvent {
  const { reasonMasked: _r, labelMasked: _l, redacted: _d, revealable: _v, changes, ...rest } = v;
  return { ...rest, changes: changes.map(({ masked: _m, ...c }) => c) };
}
