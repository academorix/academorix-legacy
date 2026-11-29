import { APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { people } from "~encore/clients";

import { withCode } from "../../../../../../lib/errors";

/*
 * Billing day 1 (review H1 / M1 / L4, re-review M): who may pay for a child's booking. People
 * decides. A definite answer from people is the answer; people unreachable is `unavailable`
 * (final review 4): never a guessed "yes", and never a "not this child's guardian" the desk
 * would act on.
 */

type PayerFacts = { guardian: boolean; self: boolean };

/** People's error codes that are an answer about the request, not an outage. */
const DEFINITE = new Set([
  "invalid_argument",
  "not_found",
  "permission_denied",
  "failed_precondition",
]);

/** Test seam: the payer facts through `call` (people's `payerAllowed` in production). */
export async function payerFactsFrom(call: () => Promise<PayerFacts>): Promise<PayerFacts> {
  try {
    return await call();
  } catch (e) {
    const code = e instanceof APIError ? String(e.code) : null;
    if (code && DEFINITE.has(code)) return { guardian: false, self: false };
    warn("payer check unavailable", { error: e instanceof Error ? e.message : "unknown" });
    throw withCode(
      APIError.unavailable(
        "We couldn't check who pays for this child just now; try again in a moment",
      ),
      "commerce_payer_check_unavailable",
    );
  }
}

const payerFacts = (tenantId: string, userId: string, athleteId: string) =>
  payerFactsFrom(() => people.payerAllowed({ tenantId, userId, athleteId }));

/**
 * May `userId` be NAMED the payer for `athleteId` (a desk booking, a trial)? Only a guardian of the
 * child whose link is active or still pending — never a suspended link, never anyone else.
 */
export async function isPayingGuardian(
  tenantId: string,
  userId: string,
  athleteId: string,
): Promise<boolean> {
  return (await payerFacts(tenantId, userId, athleteId)).guardian;
}

/**
 * May the caller pay for this child's booking themself? A paying guardian (as above) or the
 * athlete's own login. A staff member booking as themself (a waitlist offer they joined for a
 * child) is neither: they book without a payer and the family pays on acceptance.
 */
export async function mayPayFor(
  tenantId: string,
  userId: string,
  athleteId: string,
): Promise<boolean> {
  const f = await payerFacts(tenantId, userId, athleteId);
  return f.guardian || f.self;
}
