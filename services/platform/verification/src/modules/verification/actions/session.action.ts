import { newPublicId, withTenant } from "@academorix/db";
import { appMeta } from "encore.dev";
import { api, APIError, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { idempotencyStore } from "../../../infra/cache";
import { asSubject, LOCALES, loadCase } from "../services/cases.service";
import { isTerminal, returnUrlAllowed, type CaseStatus } from "../functions/domain.function";
import {
  VerificationAttemptRow,
  VerificationCaseRow,
  VerificationConsentRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { ProviderSetupError } from "../../cases/drivers/didit.driver";
import { activeKybProvider, activeKycProvider } from "../../cases/drivers/provider-registry.driver";
import type { SessionWire } from "../services/wire.service";

/*
 * `POST /verification/cases/:id/sessions`, written by hand (not generated), moved here from api.ts
 * (with today's subject check in front of the replay, C-37 / ACA-830): two transactions around the kill-switch check and the provider call (no network
 * inside a transaction). See service.declaration.ts.
 */

interface SessionRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  locale: string;
  /** Where the provider sends the person afterwards (https; loopback http outside production). */
  returnUrl?: string;
}

/**
 * What the person is told when the provider can't start a session (exported for tests): a set-up
 * fault is `failed_precondition` with a sentence the console shows as is; anything else is a
 * transient `unavailable`.
 */
export function sessionFailure(e: unknown): APIError {
  if (e instanceof ProviderSetupError)
    return coded.failedPrecondition(
      "verification_identity_checks_are_not_set_up_on",
      "Identity checks aren't set up on this environment yet. Ask Academorix support to finish the set-up.",
    );
  return APIError.unavailable(
    "The verification service didn't answer. Try again in a few minutes.",
  );
}

export const createSession = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/verification/cases/:id/sessions",
    sensitive: true,
  },
  async (req: SessionRequest): Promise<SessionWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!LOCALES.includes(req.locale))
        throw coded.invalidArgument("verification_unsupported_locale", "unsupported locale");
      const production = appMeta().environment.type === "production";
      if (req.returnUrl !== undefined && !returnUrlAllowed(req.returnUrl, production))
        throw coded.invalidArgument(
          "verification_returnurl_must_be_https_or_http",
          "returnUrl must be https (or http://localhost outside production)",
        );
      await asSubject(
        a,
        req.id,
        "verification_only_person_being_verified_can_start",
        "only the person being verified can start the check",
      );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `session:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const c = await withTenant(orm, a, async (em) => {
            // idem-sweep: checked. Only the subject starts the check (asSubject, above); the
            // not-found is the case's own existence.
            const row = await loadCase(em, a, req.id);
            if (isTerminal(row.status as CaseStatus))
              throw coded.failedPrecondition(
                "verification_this_case_is_closed",
                "this case is closed",
              );
            const consented =
              (await em.count(VerificationConsentRow, {
                caseId: row.id as never,
                withdrawnAt: null,
              })) > 0;
            if (!consented)
              throw coded.failedPrecondition(
                "verification_consent_is_required_first",
                "consent is required first",
              );
            const n = await em.count(VerificationAttemptRow, { caseId: row.id as never });
            if (n >= row.attemptAllowance)
              throw coded.failedPrecondition(
                "verification_attempt_limit_reached_ask_reviewer",
                "attempt limit reached; ask a reviewer to reopen",
              );
            return {
              id: row.id as string,
              attemptNo: n + 1,
              org: row.subjectKind === "organization",
            };
          });
          // Per-provider kill switch (17.7): checked before any provider call.
          const provider = c.org ? await activeKybProvider() : await activeKycProvider();
          if (!provider)
            throw coded.failedPrecondition(
              "verification_identity_verification_is_switched_off",
              "identity verification is switched off for now; try again later",
            );
          // Provider call outside the DB transaction (no network inside a tx). The correlation
          // carries our ids only; the webhook uses it to find the tenant, then checks the attempt.
          const session = await provider
            .createSession({
              correlation: `${a.tenantID}:${c.id}`,
              locale: req.locale,
              returnUrl: req.returnUrl ?? null,
            })
            .catch((e: unknown) => {
              // Backlog S8: the cause was swallowed (an `unavailable` answer is never logged) and
              // the console read the code as "couldn't reach the server". Log the reason (no
              // personal data: our case id and the provider's status only) and tell a set-up
              // fault from an outage.
              const reason = e instanceof Error ? e.message : "unknown";
              warn("verification: provider session failed", { caseId: c.id, org: c.org, reason });
              throw sessionFailure(e);
            });
          return withTenant(orm, a, async (em) => {
            const now = new Date();
            const attemptId = newPublicId("verificationAttempt");
            em.create(VerificationAttemptRow, {
              id: attemptId as never,
              tenantId: a.tenantID as never,
              caseId: c.id as never,
              attemptNo: c.attemptNo,
              provider: provider.key,
              providerSessionId: session.sessionId,
              result: null,
              reason: null,
              createdAt: now,
              completedAt: null,
            });
            const row = await em.findOneOrFail(VerificationCaseRow, { id: c.id as never });
            if (row.status === "not_started") row.status = "session_created";
            row.updatedAt = now;
            await em.flush();
            return { attemptId, launchUrl: session.launchUrl };
          });
        },
      );
    }),
);
