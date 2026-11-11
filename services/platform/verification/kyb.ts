import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { iam } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { openOrReuse, roleKeys, rootPathOf, seesAll, wire, type VerificationCaseWire } from "./api";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import {
  evaluatePolicy,
  isPartyRole,
  KYB_REQUIRED_ROLES,
  MAX_ATTEMPTS,
  POLICY_VERSION,
  type CaseStatus,
  type PartyRole,
} from "./domain";
import { VerificationCaseRow, VerificationPartyRow, type VerificationCaseEntity } from "./entities";
import { getOrm } from "./orm";

/*
 * Business verification — KYB (backlog 17.4; D4: required before Academorix Pay is activated).
 * Owner / admin only; the academy is the subject (tenant from AuthData, no subject user):
 *
 *   POST /verification/business           open (or reuse) the academy's KYB case; the caller is
 *                                          linked as the authorized representative
 *   GET  /verification/business           the latest KYB case and its linked people
 *   POST /verification/business/parties   link a member (director, UBO …) to the open case
 *
 * Consent and the provider session use the ordinary case routes (`/verification/cases/:id/…`).
 * Each required person (KYB_REQUIRED_ROLES) verifies through their own `business_payouts` KYC
 * case; the webhook aggregates (domain.ts `aggregateKyb`). A verified business never grants a
 * role or permission.
 */

export interface VerificationPartyWire {
  id: string;
  role: PartyRole;
  userId: string;
  /** The KYB policy needs this person's own identity check. */
  required: boolean;
  /** Their individual case (required people only). */
  caseId: string | null;
  status: CaseStatus | null;
}

export interface BusinessCaseWire {
  businessCase: VerificationCaseWire | null;
  parties: VerificationPartyWire[];
}

const OPEN = { $nin: ["verified", "rejected", "expired", "cancelled"] };

function ownerOrAdmin(): AuthData & { tenantID: string } {
  const a = tenantCaller();
  if (!seesAll(a))
    throw coded.permissionDenied(
      "verification_only_owner_or_admin_can_verify",
      "only an owner or admin can verify the academy",
    );
  return a;
}

async function businessWire(
  a: AuthData & { tenantID: string },
  c: VerificationCaseEntity | null,
): Promise<BusinessCaseWire> {
  if (!c) return { businessCase: null, parties: [] };
  return withTenant(await getOrm(), a, async (em) => {
    const parties = await em.find(
      VerificationPartyRow,
      { caseId: c.id as never },
      { orderBy: { createdAt: "asc" } },
    );
    const ids = parties.map((p) => p.linkedCaseId as string | null).filter((x): x is string => !!x);
    const linked = ids.length
      ? await em.find(VerificationCaseRow, { id: { $in: ids as never[] } })
      : [];
    const status = new Map(linked.map((x) => [x.id as string, x.status as CaseStatus]));
    return {
      businessCase: await wire(em, c),
      parties: parties.map((p) => ({
        id: p.id as string,
        role: p.role as PartyRole,
        userId: p.subjectUserId as string,
        required: p.required,
        caseId: (p.linkedCaseId as string | null) ?? null,
        status: status.get(p.linkedCaseId as string) ?? null,
      })),
    };
  });
}

/** Link a member to the business case (idempotent per case + person + role); audited. */
async function linkParty(
  a: AuthData & { tenantID: string },
  c: VerificationCaseEntity,
  subjectUserId: string,
  role: PartyRole,
  idempotencyKey: string,
): Promise<void> {
  const required = KYB_REQUIRED_ROLES.includes(role);
  const orm = await getOrm();
  const exists = await withTenant(orm, a, (em) =>
    em.count(VerificationPartyRow, {
      caseId: c.id as never,
      subjectUserId: subjectUserId as never,
      role,
    }),
  );
  if (exists > 0) return;
  // A required person verifies through their own case (reused when one is already open).
  const linked = required
    ? await openOrReuse(a, {
        subjectUserId,
        purpose: "business_payouts",
        country: null,
        policyVersion: POLICY_VERSION,
        rootPath: c.rootPath,
        idempotencyKey,
      })
    : null;
  await withTenant(orm, a, async (em) => {
    em.create(VerificationPartyRow, {
      id: newPublicId("verificationParty") as never,
      tenantId: a.tenantID as never,
      caseId: c.id as never,
      role,
      subjectUserId: subjectUserId as never,
      required,
      linkedCaseId: (linked?.id ?? null) as never,
      source: "declared",
      createdBy: a.userID as never,
      createdAt: new Date(),
    });
    await em.flush();
  });
  await recordAudit(a, a.tenantID, {
    action: "verification_case.party_added",
    scopePath: c.rootPath,
    target: { type: "verification_case", id: c.id as string },
    changes: [
      { field: "role", after: role, class: "public" },
      { field: "subject_user_id", after: subjectUserId, class: "public" },
      { field: "required", after: String(required), class: "public" },
    ],
    idempotencyKey,
  });
}

export const openBusinessCase = api(
  { expose: true, auth: true, method: "POST", path: "/verification/business" },
  async (req: { idempotencyKey: Header<"Idempotency-Key"> }): Promise<BusinessCaseWire> =>
    guard(async () => {
      const a = ownerOrAdmin();
      const rootPath = rootPathOf(a.grantedPaths);
      if (!rootPath)
        throw coded.failedPrecondition(
          "verification_academy_has_no_root_scope",
          "the academy has no root scope",
        );
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "openBusinessCase", key: req.idempotencyKey },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
            const open = await em.findOne(VerificationCaseRow, {
              subjectKind: "organization",
              purpose: "business_payouts",
              status: OPEN,
            });
            if (open) return { c: open, created: false };
            const now = new Date();
            const c = em.create(VerificationCaseRow, {
              id: newPublicId("verificationCase") as never,
              tenantId: a.tenantID as never,
              subjectKind: "organization",
              subjectUserId: null,
              purpose: "business_payouts",
              country: null,
              rootPath,
              policyVersion: POLICY_VERSION,
              status: "not_started",
              reason: null,
              requestedBy: a.userID as never,
              createdAt: now,
              updatedAt: now,
              verifiedAt: null,
              expiresAt: null,
              attemptAllowance: MAX_ATTEMPTS,
              escalatedAt: null,
            });
            await em.flush();
            return { c, created: true };
          });
          if (out.created) {
            await recordAudit(a, a.tenantID, {
              action: "verification_case.opened",
              scopePath: rootPath,
              target: { type: "verification_case", id: out.c.id as string },
              changes: [
                { field: "purpose", after: "business_payouts", class: "public" },
                { field: "policy_version", after: POLICY_VERSION, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await linkParty(a, out.c, a.userID, "authorized_representative", req.idempotencyKey);
          }
          return businessWire(a, out.c);
        },
      );
    }),
);

export const getBusinessCase = api(
  { expose: true, auth: true, method: "GET", path: "/verification/business" },
  async (): Promise<BusinessCaseWire> =>
    guard(async () => {
      const a = ownerOrAdmin();
      const c = await withTenant(await getOrm(), a, (em) =>
        em.findOne(
          VerificationCaseRow,
          { subjectKind: "organization" },
          { orderBy: { createdAt: "desc" } },
        ),
      );
      return businessWire(a, c);
    }),
);

interface AddPartyRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** A member of the academy (usr_…). */
  subjectUserId: string;
  /** director | officer | shareholder | ubo | authorized_representative */
  role: string;
}

export const addBusinessParty = api(
  { expose: true, auth: true, method: "POST", path: "/verification/business/parties" },
  async (req: AddPartyRequest): Promise<BusinessCaseWire> =>
    guard(async () => {
      const a = ownerOrAdmin();
      if (!isPartyRole(req.role))
        throw coded.invalidArgument("verification_unknown_party_role", "unknown party role");
      const role = req.role;
      try {
        fromPublicId("user", req.subjectUserId);
      } catch {
        throw coded.invalidArgument("verification_not_user_id", "not a user id");
      }
      // shortcut: only members can be linked (they verify by signing in); invite non-member
      // officers when 17.6 needs it.
      const subject = await iam.resolve({ userID: req.subjectUserId, tenantID: a.tenantID });
      if (subject.grants.length === 0)
        throw coded.notFound("verification_member_not_found", "member not found");
      const decision = evaluatePolicy({
        purpose: "business_payouts",
        roles: roleKeys(subject),
        subjectIsMinor: false,
        country: null,
      });
      if (!decision.allowed)
        throw coded.failedPrecondition(
          "verification_is_not_available",
          `verification is not available (${decision.code})`,
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          op: `addParty:${req.subjectUserId}:${role}`,
          key: req.idempotencyKey,
        },
        async () => {
          const c = await withTenant(await getOrm(), a, (em) =>
            em.findOne(VerificationCaseRow, {
              subjectKind: "organization",
              purpose: "business_payouts",
              status: OPEN,
            }),
          );
          if (!c)
            throw coded.failedPrecondition(
              "verification_open_academy_business_check_first",
              "open the academy's business check first",
            );
          await linkParty(a, c, req.subjectUserId, role, req.idempotencyKey);
          return businessWire(a, c);
        },
      );
    }),
);

/**
 * Internal (17.6): whether the caller's academy has a verified business check — commerce's gate
 * before Academorix Pay is activated. Tenant from AuthData; status only, no parties. A verified
 * business is a precondition for payouts, never a role or permission.
 */
export const businessVerified = api(
  { expose: false, auth: true, method: "GET", path: "/internal/verification/business-verified" },
  async (): Promise<{ verified: boolean; status: CaseStatus | null }> =>
    guard(async () => {
      const a = tenantCaller();
      const c = await withTenant(await getOrm(), a, (em) =>
        em.findOne(
          VerificationCaseRow,
          { subjectKind: "organization", purpose: "business_payouts" },
          { orderBy: { createdAt: "desc" } },
        ),
      );
      const status = (c?.status as CaseStatus | undefined) ?? null;
      return { verified: status === "verified", status };
    }),
);
