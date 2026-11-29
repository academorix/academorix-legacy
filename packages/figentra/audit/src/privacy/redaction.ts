/**
 * Redaction. Every reader of the audit log sees *that* a field changed; the
 * values of personal and special-category fields are masked unless the reader
 * holds the matching reveal permission. The free-text reason of an event on a
 * special-category record (a safeguarding case, a medical card) is masked too.
 *
 * The server redacts before a view leaves it; the console only renders what it
 * was sent and asks for a revealed copy (which is itself audited) on demand.
 */
import type { AuditEvent } from "../log/event";
import { AUDIT_ACTIONS } from "../log/actions";
import {
  classifyField,
  classRank,
  DEFAULT_CLASSIFICATION,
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
  return {
    ...e,
    changes,
    reason: reasonMasked ? MASK : e.reason,
    reasonMasked,
    redacted: top !== null,
    revealable: top,
  };
}

/** Shape a redacted view back into an event for `verifyChain` (links only). */
export function viewAsEvent(v: AuditEventView): AuditEvent {
  const { reasonMasked: _r, redacted: _d, revealable: _v, changes, ...rest } = v;
  return { ...rest, changes: changes.map(({ masked: _m, ...c }) => c) };
}
