import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { iam } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { roleKeys, rootPathOf, seesAll, wire } from "../services/cases.service";
import {
  CASE_STATUSES,
  evaluatePolicy,
  isPartyRole,
  kybRequiredRoles,
  MAX_ATTEMPTS,
  missingRequiredRoles,
  POLICY_VERSION,
  type CaseStatus,
  type PartyRole,
  type PartySource,
} from "../functions/domain.function";
import {
  VerificationCaseRow,
  VerificationPartyRow,
  type VerificationCaseEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { openOrReuse } from "./open.action";
import { REGISTER_DEFAULT_REQUESTER } from "./register-domain";
import { syncBusinessRequirement } from "./register-kyb";
import type { KybGate } from "../../cases/functions/policy.function";
import { verificationPolicy } from "../../cases/services/policy-read.service";
import type { VerificationCaseWire } from "../services/wire.service";

/*
 * Business verification — KYB (backlog 17.4; D4: required before Academorix Pay is activated).
 * Owner / admin only; the academy is the subject (tenant from AuthData, no subject user):
 *
 *   POST /verification/business           open (or reuse) the academy's KYB case; the caller is
 *                                          linked as the authorized representative
 *   GET  /verification/business           the latest KYB case and its linked people
 *   POST /verification/business/parties   link a member (director, UBO …) to the open case
 *   POST /verification/business/parties/:partyId/link
 *                                          link a person the provider's registry / document result
 *                                          named (no member matched) to an academy member
 *
 * Consent and the provider session use the ordinary case routes (`/verification/cases/:id/…`).
 * Each required person (`kybRequiredRoles`: signatories and payout beneficiaries while the
 * `verification.kyc.subjects` setting names them, ACA-704) verifies through their own `business_payouts` KYC
 * case; the webhook aggregates (domain.ts `aggregateKyb`). A verified business never grants a
 * role or permission.
 */

export interface VerificationPartyWire {
  id: string;
  role: PartyRole;
  /** The academy member; null for a person the provider named that no member matched yet. */
  userId: string | null;
  /** declared (an owner / admin) | registry | document (the provider's KYB result). */
  source: PartySource;
  /** The KYB policy needs this person's own identity check. */
  required: boolean;
  /** Their individual case (required people only). */
  caseId: string | null;
  status: CaseStatus | null;
}

export interface BusinessCaseWire {
  businessCase: VerificationCaseWire | null;
  parties: VerificationPartyWire[];
  /**
   * Required roles (`kybRequiredRoles`) with no academy member linked yet: the owner / admin
   * must invite and link someone, or link a registry-named person to a member.
   */
  missingRoles: PartyRole[];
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
  if (!c) return { businessCase: null, parties: [], missingRoles: [] };
  const required = kybRequiredRoles(await verificationPolicy(a.tenantID));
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
      missingRoles: missingRequiredRoles(
        parties.map((p) => ({ role: p.role as PartyRole, hasSubject: !!p.subjectUserId })),
        required,
      ),
      parties: parties.map((p) => ({
        id: p.id as string,
        role: p.role as PartyRole,
        userId: (p.subjectUserId as string | null) ?? null,
        source: p.source as PartySource,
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
  const required = kybRequiredRoles(await verificationPolicy(a.tenantID)).includes(role);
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
      personRef: null,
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
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/verification/business" },
  async (req: { idempotencyKey: Header<"Idempotency-Key"> }): Promise<BusinessCaseWire> =>
    guard(async () => {
      const a = ownerOrAdmin();
      const rootPath = rootPathOf(a.grantedPaths);
      // Verifying the business is an academy-wide settings write: the permission at the academy's
      // root, so an owner or admin of one branch only is refused (ACA-2451, CTO 28 Nov).
      requirePermission(a, "settings.tenant.edit", rootPath);
      if (!rootPath)
        throw coded.failedPrecondition(
          "verification_academy_has_no_root_scope",
          "the academy has no root scope",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "openBusinessCase",
          key: req.idempotencyKey,
        },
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
            // The register row `business_verification` follows the case (ACA-2586).
            await syncBusinessRequirement(em, a.tenantID);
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
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/verification/business" },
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

/** The member is in this academy and the business-payout policy allows verifying them. */
async function requireVerifiableMember(
  a: AuthData & { tenantID: string },
  subjectUserId: string,
): Promise<void> {
  const subject = await iam.resolve({ userID: subjectUserId, tenantID: a.tenantID });
  if (subject.grants.length === 0)
    throw coded.notFound("verification_member_not_found", "member not found");
  const decision = evaluatePolicy(
    {
      purpose: "business_payouts",
      roles: roleKeys(subject),
      subjectIsMinor: false,
      country: null,
    },
    await verificationPolicy(a.tenantID),
  );
  if (!decision.allowed)
    throw coded.failedPrecondition(
      "verification_is_not_available",
      `verification is not available (${decision.code})`,
    );
}

export const addBusinessParty = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/verification/business/parties",
  },
  async (req: AddPartyRequest): Promise<BusinessCaseWire> =>
    guard(async () => {
      const a = ownerOrAdmin();
      // An academy-wide settings write: the permission at the academy's root (ACA-2451).
      requirePermission(a, "settings.tenant.edit", rootPathOf(a.grantedPaths));
      if (!isPartyRole(req.role))
        throw coded.invalidArgument("verification_unknown_party_role", "unknown party role");
      const role = req.role;
      try {
        fromPublicId("user", req.subjectUserId);
      } catch {
        throw coded.invalidArgument("verification_not_user_id", "not a user id");
      }
      // Only members are linked here (they verify by signing in); someone outside the academy is
      // invited as a member first (17.6), or arrives as a registry / document person from the
      // provider's KYB result and is linked with `linkBusinessParty`.
      await requireVerifiableMember(a, req.subjectUserId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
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
 *
 * ACA-2586: it reads the requirements register's row `business_verification` (the same row the
 * Requirements centre shows), brought up to date from the newest case first, so the gate and the
 * centre can never disagree. `status` is still the case's, for the callers that show it.
 */
export const businessVerified = api(
  { expose: false, auth: true, method: "GET", path: "/internal/verification/business-verified" },
  async (): Promise<{
    verified: boolean;
    status: CaseStatus | null;
    /** ACA-704: the moments KYB is required before (`verification.kyb.requiredBefore`). */
    requiredBefore: KybGate[];
  }> =>
    guard(async () => {
      const a = tenantCaller();
      const requiredBefore = [...(await verificationPolicy(a.tenantID)).kybRequiredBefore];
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const row = await withTenant(await getOrm(), a, async (em) => {
        await syncBusinessRequirement(em, a.tenantID);
        const [r] = await em.execute<{ state: string; status: string | null }[]>(
          `SELECT r.state, c.status
             FROM requirements r LEFT JOIN verification_cases c ON c.id = r.case_id
            WHERE r.tenant_id = ?::uuid AND r.kind = 'business_verification'
              AND r.requester = ? AND r.is_current`,
          [tenantUuid, REGISTER_DEFAULT_REQUESTER.business_verification],
        );
        return r ?? null;
      });
      const status = CASE_STATUSES.find((s) => s === row?.status) ?? null;
      return { verified: row?.state === "approved", status, requiredBefore };
    }),
);

interface LinkPartyRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  partyId: string;
  /** A member of the academy (usr_…). */
  subjectUserId: string;
}

/**
 * Link a person the provider's registry / document result named (and no member matched) to an
 * academy member. A required role opens the member's own KYC case; the business case waits for
 * it. Owner / admin only; anything not in this academy's open business case answers `not_found`.
 */
export const linkBusinessParty = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/verification/business/parties/:partyId/link",
  },
  async (req: LinkPartyRequest): Promise<BusinessCaseWire> =>
    guard(async () => {
      const a = ownerOrAdmin();
      // An academy-wide settings write: the permission at the academy's root (ACA-2451).
      requirePermission(a, "settings.tenant.edit", rootPathOf(a.grantedPaths));
      try {
        fromPublicId("verificationParty", req.partyId);
        fromPublicId("user", req.subjectUserId);
      } catch {
        throw coded.invalidArgument("verification_not_party_or_user_id", "not a party or user id");
      }
      await requireVerifiableMember(a, req.subjectUserId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `linkParty:${req.partyId}`,
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. ownerOrAdmin and requireVerifiableMember authorise above; the not-
          // found is the party's existence.
          const orm = await getOrm();
          const found = await withTenant(orm, a, async (em) => {
            const c = await em.findOne(VerificationCaseRow, {
              subjectKind: "organization",
              purpose: "business_payouts",
              status: OPEN,
            });
            const party = c
              ? await em.findOne(VerificationPartyRow, {
                  id: req.partyId as never,
                  caseId: c.id as never,
                })
              : null;
            return { c, party };
          });
          if (!found.c || !found.party)
            throw coded.notFound("verification_party_not_found", "party not found");
          const { c, party } = found;
          // Already linked (a replay): nothing to do.
          if (party.subjectUserId) return businessWire(a, c);
          const role = party.role as PartyRole;
          const clash = await withTenant(orm, a, (em) =>
            em.count(VerificationPartyRow, {
              caseId: c.id as never,
              subjectUserId: req.subjectUserId as never,
              role,
            }),
          );
          if (clash > 0)
            throw coded.alreadyExists(
              "verification_that_member_already_holds_this_role_in",
              "that member already holds this role in the business check",
            );
          const linked = party.required
            ? await openOrReuse(a, {
                subjectUserId: req.subjectUserId,
                purpose: "business_payouts",
                country: null,
                policyVersion: POLICY_VERSION,
                rootPath: c.rootPath,
                idempotencyKey: req.idempotencyKey,
              })
            : null;
          await withTenant(orm, a, async (em) => {
            const row = await em.findOneOrFail(VerificationPartyRow, { id: req.partyId as never });
            row.subjectUserId = req.subjectUserId as never;
            row.linkedCaseId = (linked?.id ?? null) as never;
            await em.flush();
          });
          await recordAudit(a, a.tenantID, {
            action: "verification_case.party_added",
            scopePath: c.rootPath,
            target: { type: "verification_case", id: c.id as string },
            changes: [
              { field: "role", after: role, class: "public" },
              { field: "subject_user_id", after: req.subjectUserId, class: "public" },
              { field: "source", after: party.source, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return businessWire(a, c);
        },
      );
    }),
);
