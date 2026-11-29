import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { iam } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { requirePermission, tenantCaller } from "../../../../../../lib/authz";
import { isFamilyRole } from "../../../../../../lib/staff-role";
import { coded, guard } from "../../../../../../lib/errors";
import { idempotent, idempotencyActor } from "../../../../../../lib/idempotency";
import { recordAudit } from "../functions/audit-publish";
import { idempotencyStore } from "../../../infra/cache";
import { rootPathOf, roleKeys, wire } from "../services/cases";
import {
  evaluatePolicy,
  isPurpose,
  MAX_ATTEMPTS,
  REQUESTABLE_PURPOSES,
  type Purpose,
} from "../functions/domain";
import { VerificationCaseRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { verificationPolicy } from "../../cases/services/policy-read.service";
import type { VerificationCaseWire } from "../services/wire";

/*
 * `POST /verification/cases` (openCase) and `POST /verification/requests` (requestCheck), written
 * by hand (not generated), moved here unchanged from api.ts: both check the caller's grants and
 * policy before the replay lookup, requestCheck calls iam between its checks and the replay, and
 * both end in `openOrReuse` (two transactions around one audit line, shared with kyb.ts). See
 * service.declaration.ts.
 */

interface OpenCaseRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** staff_onboarding | guardian_step_up | tenant_admin */
  purpose: string;
  /** ISO 3166-1 alpha-2 country of the document, as claimed. */
  country?: string;
}

export const openCase = api(
  { expose: true, auth: true, method: "POST", path: "/verification/cases" },
  async (req: OpenCaseRequest): Promise<VerificationCaseWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isPurpose(req.purpose))
        throw coded.invalidArgument("verification_unknown_purpose", "unknown purpose");
      if (req.country !== undefined && !/^[A-Z]{2}$/.test(req.country))
        throw coded.invalidArgument(
          "verification_country_must_be_iso_3166_1",
          "country must be an ISO 3166-1 alpha-2 code",
        );
      const rootPath = rootPathOf(a.grantedPaths);
      if (!rootPath)
        throw coded.failedPrecondition(
          "verification_academy_has_no_root_scope",
          "the academy has no root scope",
        );
      // The caller is a signed-in adult; a minor never holds a session (guardian-led flow, 17.6).
      const decision = evaluatePolicy(
        {
          purpose: req.purpose,
          roles: roleKeys(a),
          subjectIsMinor: false,
          country: req.country ?? null,
        },
        await verificationPolicy(a.tenantID),
      );
      if (!decision.allowed)
        throw coded.failedPrecondition(
          "verification_is_not_available",
          `verification is not available (${decision.code})`,
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `openCase:${a.userID}`,
          key: req.idempotencyKey,
        },
        () =>
          openOrReuse(a, {
            subjectUserId: a.userID,
            purpose: req.purpose as Purpose,
            country: req.country ?? null,
            policyVersion: decision.version,
            rootPath,
            idempotencyKey: req.idempotencyKey,
          }),
      );
    }),
);

/** Reuse the subject's open case for the purpose, or open one (audited). */
export async function openOrReuse(
  a: AuthData & { tenantID: string },
  o: {
    subjectUserId: string;
    purpose: Purpose;
    country: string | null;
    policyVersion: string;
    rootPath: string;
    idempotencyKey: string;
  },
): Promise<VerificationCaseWire> {
  const result = await withTenant(await getOrm(), a, async (em) => {
    const open = await em.findOne(VerificationCaseRow, {
      subjectUserId: o.subjectUserId as never,
      purpose: o.purpose,
      status: { $nin: ["verified", "rejected", "expired", "cancelled"] },
    });
    if (open) return { c: open, created: false };
    const now = new Date();
    const c = em.create(VerificationCaseRow, {
      id: newPublicId("verificationCase") as never,
      tenantId: a.tenantID as never,
      subjectKind: "individual",
      subjectUserId: o.subjectUserId as never,
      purpose: o.purpose,
      country: o.country,
      rootPath: o.rootPath,
      policyVersion: o.policyVersion,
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
  if (result.created)
    await recordAudit(a, a.tenantID, {
      action: "verification_case.opened",
      scopePath: o.rootPath,
      target: { type: "verification_case", id: result.c.id as string },
      changes: [
        { field: "purpose", after: o.purpose, class: "public" },
        { field: "policy_version", after: o.policyVersion, class: "public" },
        ...(o.subjectUserId !== a.userID
          ? [{ field: "subject_user_id", after: o.subjectUserId, class: "public" as const }]
          : []),
      ],
      idempotencyKey: o.idempotencyKey,
    });
  return withTenant(await getOrm(), a, (em) => wire(em, result.c));
}

interface RequestCheckRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The member asked to verify (usr_…). */
  subjectUserId: string;
  /** staff_onboarding | guardian_step_up */
  purpose: string;
}

/**
 * The scope nodes a check of this purpose is asked on: the member's staff grants for a staff
 * onboarding check, their family (guardian / athlete) grants for a guardian step-up. Empty when
 * they hold none of that kind; the caller is then asked at the academy's root. A grant with no
 * role name is staff: iam expands a custom role into one role-less grant per permission.
 */
function subjectScopes(
  grants: readonly { role?: string | null; scopePath: string }[],
  family: boolean,
): string[] {
  const isFamily = (g: { role?: string | null }) => !!g.role && isFamilyRole(g.role);
  return [
    ...new Set(
      grants
        .filter((g) => (family ? isFamily(g) : !g.role || !isFamilyRole(g.role)))
        .map((g) => g.scopePath),
    ),
  ];
}

/**
 * An owner / admin asks a member to verify (17.6: staff onboarding check, guardian step-up). The
 * policy runs on the member's own grants from iam, never on client input; the member still
 * consents and starts the session themselves. Who may ask is scoped to the member (CTO ruling
 * 28 Nov 2026): a staff onboarding check needs `iam.grants.manage` on every node the member holds a
 * staff grant on, a guardian step-up `guardians.manage` on every node of their family grants, so a
 * branch admin asks only for the people of their branch.
 */
export const requestCheck = api(
  { expose: true, auth: true, method: "POST", path: "/verification/requests" },
  async (req: RequestCheckRequest): Promise<VerificationCaseWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!REQUESTABLE_PURPOSES.includes(req.purpose as Purpose))
        throw coded.invalidArgument(
          "verification_this_purpose_cannot_be_requested",
          "this purpose cannot be requested for someone else",
        );
      try {
        fromPublicId("user", req.subjectUserId);
      } catch {
        throw coded.invalidArgument("verification_not_user_id", "not a user id");
      }
      const rootPath = rootPathOf(a.grantedPaths);
      if (!rootPath)
        throw coded.failedPrecondition(
          "verification_academy_has_no_root_scope",
          "the academy has no root scope",
        );
      const subject = await iam.resolve({ userID: req.subjectUserId, tenantID: a.tenantID });
      // No grant here = not a member of this academy: not_found, no existence leak.
      if (subject.grants.length === 0)
        throw coded.notFound("verification_member_not_found", "member not found");
      const stepUp = req.purpose === "guardian_step_up";
      const scopes = subjectScopes(subject.grants, stepUp);
      for (const node of scopes.length ? scopes : [rootPath]) {
        if (stepUp) requirePermission(a, "guardians.manage", node);
        else requirePermission(a, "iam.grants.manage", node);
      }
      const decision = evaluatePolicy(
        {
          purpose: req.purpose as Purpose,
          roles: roleKeys(subject),
          // shortcut: minors hold no staff grants and are not account holders today; check the
          // person's DOB here once guardian-led flows (athlete subject) exist.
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
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `requestCheck:${req.subjectUserId}`,
          key: req.idempotencyKey,
        },
        () =>
          openOrReuse(a, {
            subjectUserId: req.subjectUserId,
            purpose: req.purpose as Purpose,
            country: null,
            policyVersion: decision.version,
            rootPath,
            idempotencyKey: req.idempotencyKey,
          }),
      );
    }),
);
