import {
  organizationBreakGlassIntent,
  organizationDomainLapsedIntent,
  type Iso,
} from "@academorix/domain";

import type { AuditRecordedV1 } from "../../../../../audit/src/infra/topics";
import type { OrgMemberNotice } from "../../org/functions/org-member-notices.function";

/*
 * A break-glass sign-in (CTO ruling, 28 Nov 2026): an organization's owner signed in with their
 * passkey while the organization requires its single sign-on (identity org-sso-sign-in.ts). Its
 * other owners and admins are told, in-app. Pure, so the rules are tested on their own:
 *
 *   - owners and admins only (a viewer can't change the sign-in rules, so isn't asked to check);
 *   - never the owner who signed in;
 *   - notifications live inside one academy, so each notice is delivered in ONE academy of the
 *     recipient's reach (the first by id, stable across retries, as org-member-notices.ts); a
 *     member with no academy in reach has nowhere to receive it and is skipped.
 * Ids only ride along: no name, address, device or place.
 */

export interface BreakGlassMember {
  /** usr_… */
  userId: string;
  role: string;
  /** Academies in reach (`ten_…`); null = every academy. */
  academyIds: readonly string[] | null;
}

export function breakGlassNotices(input: {
  accountId: string;
  actorUserId: string;
  members: readonly BreakGlassMember[];
  /** Every academy of the organization (`ten_…`). */
  academyIds: readonly string[];
  at: Iso;
}): OrgMemberNotice[] {
  const all = [...new Set(input.academyIds.filter(Boolean))].sort();
  return input.members.flatMap((m) => {
    if (m.userId === input.actorUserId) return [];
    if (m.role !== "owner" && m.role !== "admin") return [];
    const reach = m.academyIds === null ? all : all.filter((t) => m.academyIds?.includes(t));
    const tenantId = reach[0];
    if (!tenantId) return [];
    return [
      {
        tenantId,
        intent: organizationBreakGlassIntent({
          recipientUserId: m.userId,
          accountId: input.accountId,
          actorUserId: input.actorUserId,
          at: input.at,
        }),
      },
    ];
  });
}

/**
 * A lapsed single sign-on domain kept verified so no owner or admin is locked out (auth realm r3;
 * identity sso.ts `recheckDomains`): every owner and admin of the organization is told, in ONE
 * academy of their reach, as for a break-glass sign-in. The domain and the count only.
 */
export function domainLapsedNotices(input: {
  accountId: string;
  domain: string;
  people: number;
  members: readonly BreakGlassMember[];
  academyIds: readonly string[];
  at: Iso;
}): OrgMemberNotice[] {
  const all = [...new Set(input.academyIds.filter(Boolean))].sort();
  return input.members.flatMap((m) => {
    if (m.role !== "owner" && m.role !== "admin") return [];
    const reach = m.academyIds === null ? all : all.filter((t) => m.academyIds?.includes(t));
    const tenantId = reach[0];
    if (!tenantId) return [];
    return [
      {
        tenantId,
        intent: organizationDomainLapsedIntent({
          recipientUserId: m.userId,
          accountId: input.accountId,
          domain: input.domain,
          people: input.people,
          at: input.at,
        }),
      },
    ];
  });
}

/** The audit action a break-glass sign-in leaves (in @academorix/audit's catalogue). */
export const BREAK_GLASS_AUDIT_ACTION = "organization.break_glass_sign_in";

/**
 * The audit lines a break-glass sign-in leaves (security review r5): one in each academy of the
 * organization, so "Open the audit log" from the alert shows it wherever the reader looks. The
 * actor is the owner by id and role (no name: ids only), the target the owner with the
 * organization as its parent, the time the sign-in's. An academy whose root isn't known gets no
 * line. A retry of the same sign-in seals once per academy (the dedupe key).
 */
export function breakGlassAuditMessages(input: {
  accountId: string;
  actorUserId: string;
  /** Every academy of the organization (`ten_…`) with its root scope path. */
  roots: ReadonlyMap<string, string>;
  at: Iso;
  requestId: string;
}): AuditRecordedV1[] {
  return [...input.roots.entries()]
    .filter(([tenantId, root]) => !!tenantId && !!root)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([tenantId, scopePath]) => ({
      version: 1,
      dedupeKey: `organization-break-glass:${input.accountId}:${input.actorUserId}:${input.at}`,
      tenantId,
      scopePath,
      actor: {
        userId: input.actorUserId,
        personId: null,
        name: "Organization owner",
        role: "owner",
        onBehalfOf: null,
      },
      action: BREAK_GLASS_AUDIT_ACTION,
      target: {
        type: "user",
        id: input.actorUserId,
        label: null,
        athleteId: null,
        eventId: null,
        parent: { type: "organization", id: input.accountId },
      },
      changes: [],
      reason: null,
      requestId: input.requestId,
      idempotencyKey: null,
      ipHash: null,
      uaHash: null,
      occurredAt: input.at,
    }));
}
