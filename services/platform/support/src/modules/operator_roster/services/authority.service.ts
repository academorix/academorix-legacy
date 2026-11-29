// Academorix file contract:
// Purpose: The one gate of every operator write: reads the caller's roster capabilities and applies the capability check and the second-factor step-up.
// Boundary: what authority.service declares and nothing the rest of the operator_roster module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { withGlobal } from "@academorix/db";

import type { AuthData } from "../../../../../../lib/auth-data";
import { caller } from "../../../../../../lib/authz";
import { coded } from "../../../../../../lib/errors";
import { requireOperatorStepUp } from "../../../../../../lib/operator-authority";
import { OperatorRosterRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { requireOperatorFlag, type OperatorCapability } from "../../support/functions/policy";

/*
 * The one gate of every operator WRITE in this service (ops auth hardening):
 *
 *   1. the Operator Flag outside an Impersonation Session, a second factor on this sign-in and an
 *      operator session that is neither idle-locked nor past its maximum age (`requireOperatorFlag`);
 *   2. the roster capability the write needs, read from the roster on every call (so a change of
 *      capabilities applies to the very next request) — anyone without it gets `not_found`;
 *   3. for a write that changes platform behaviour or an academy's commercial state (`stepUp`):
 *      a second factor proved in the last few minutes, else `operator_step_up_required`
 *      (lib/operator-authority.ts). Asked last, so only someone who may make the change is told.
 *
 * Which capability carries what:
 *
 *   support           academy notes, suspend / reinstate, go-live, owner email, access request,
 *                     tickets, entering a Support Grant, academy invites, dead-letter retry,
 *                     the live balance read
 *   platform_config   global, per-academy and per-user flag writes, the platform banner /
 *                     maintenance, platform-scope settings (settings service)
 *   billing           plan, trial, credit, founding offer, unpaid-subscription hold,
 *                     billing-country review (later: prices)
 *   releases          minimum / force-update versions
 *   roster            the roster, another operator's factor reset, the operator trail
 *   verification_review  identity-verification decisions (verification service)
 *   website_content   the academy websites' words catalogue, starter and policy templates and the native
 *                     readers' records: marketing serves them under `/marketing/ops/*` and asks
 *                     `operatorCapabilities` (ADR 0050 section 5); not an operator write of this service
 */

/** The caller's roster capabilities right now (empty = not on the roster). */
export async function capabilitiesOf(userID: string): Promise<string[]> {
  const row = await withGlobal(await getOrm(), (em) =>
    em.findOne(OperatorRosterRow, { userId: userID as never }),
  );
  return row?.capabilities ?? [];
}

export async function operatorWith(
  cap: OperatorCapability,
  opts: { stepUp?: boolean } = {},
): Promise<AuthData> {
  const a = caller();
  requireOperatorFlag(a);
  if (!(await capabilitiesOf(a.userID)).includes(cap))
    throw coded.notFound("support_not_found", "not found");
  if (opts.stepUp) requireOperatorStepUp(a);
  return a;
}
