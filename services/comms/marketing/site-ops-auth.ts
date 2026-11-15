import { error as logError } from "encore.dev/log";
import { support } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { caller } from "../../lib/authz";
import { coded } from "../../lib/errors";
import { requireOperatorStepUp } from "../../lib/operator-authority";
import { operatorFactorSatisfied } from "../../lib/support-access";

/*
 * Who may edit the platform's website content in Ops (sites revamp wave 3g: the word catalogue, the
 * starter templates and the policy templates): an Academorix operator (Operator Flag, outside an
 * Impersonation Session, a second factor on this sign-in and a live operator session) whose roster
 * has the `website_content` capability. Anyone else gets `not_found`, as if the routes did not
 * exist. A change that makes content live for every academy (publish, approve, retire) also needs a
 * second factor proved in the last few minutes (`stepUp`), asked last.
 *
 * Every write is also put in the operator trail (support owns it); a trail that cannot be written is
 * tried once more and then logged, never thrown (the change is already made).
 */

export const WEBSITE_CONTENT_CAPABILITY = "website_content";

export interface WebsiteOperator {
  auth: AuthData;
  userId: string;
  name: string;
}

export async function websiteOperator(opts: { stepUp?: boolean } = {}): Promise<WebsiteOperator> {
  const a = caller();
  if (a.operator !== true || a.actingFor || !operatorFactorSatisfied(a))
    throw coded.notFound("marketing_site_not_found", "not found");
  const { capabilities } = await support.operatorCapabilities({ userId: a.userID });
  if (!capabilities.includes(WEBSITE_CONTENT_CAPABILITY))
    throw coded.notFound("marketing_site_not_found", "not found");
  if (opts.stepUp) requireOperatorStepUp(a);
  return { auth: a, userId: a.userID, name: a.displayName };
}

/** One line in the operator trail (`action` like `site_words.approved`; the body names what, never a text). */
export async function trailWebsiteAction(
  op: WebsiteOperator,
  action: string,
  body: string,
): Promise<void> {
  for (let attempt = 1; attempt <= 2; attempt++)
    try {
      await support.recordOperatorAction(
        { tenantId: null, action, body: body.slice(0, 1800) },
        { authData: op.auth },
      );
      return;
    } catch (e) {
      if (attempt === 2)
        logError("site content: operator action not in the operator trail", {
          action,
          operator: op.userId,
          error: e instanceof Error ? e.name : "unknown",
        });
    }
}
