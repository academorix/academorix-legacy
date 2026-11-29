import { currentRequest } from "encore.dev";
import { APIError } from "encore.dev/api";
import { error as logError } from "encore.dev/log";
import { identity, support } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { caller } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { requireOperatorStepUp } from "../../../../../../lib/operator-authority";
import { operatorFactorSatisfied } from "../../../../../../lib/support-access";

/*
 * Who may edit the platform's website content in Ops (sites revamp wave 3g: the word catalogue, the
 * starter templates and the policy templates): an Academorix operator (Operator Flag, outside an
 * Impersonation Session, a second factor on this sign-in and a live operator session) whose roster
 * has the `website_content` capability. Anyone else gets `not_found`, as if the routes did not
 * exist. A change that makes content live for every academy (publish, approve, retire) also needs a
 * second factor proved in the last few minutes (`stepUp`), asked last.
 *
 * Every Ops endpoint runs inside `opsGuard`: the error an operator sees carries the request id
 * (`details.requestId`, the trace id of the call) so a screen can say "Request wtp-3c71" and the
 * trace can be found. The client keeps the details object whole (`HttpApiError.extra`), so no
 * client contract changes; `requestIdOf` (@academorix/api) reads it.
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

/** Any operator on the roster with a proved second factor, whatever their capabilities (nobody else: `not_found`). */
export async function anyOperator(): Promise<WebsiteOperator> {
  const a = caller();
  if (a.operator !== true || a.actingFor || !operatorFactorSatisfied(a))
    throw coded.notFound("marketing_site_not_found", "not found");
  const { operators } = await support.listOperators();
  if (!operators.some((o) => o.userId === a.userID))
    throw coded.notFound("marketing_site_not_found", "not found");
  return { auth: a, userId: a.userID, name: a.displayName };
}

/**
 * Who administers the roster (capability `roster`), oldest first: the name and the work address the
 * operator signed up with ("Ask Omar Saleh for access", a mail link). Read only for a signed-in
 * operator (`anyOperator`); the address is the account's own, `null` when it cannot be read.
 */
export async function rosterAdmins(
  _op: Pick<WebsiteOperator, "userId">,
): Promise<{ name: string; email: string | null }[]> {
  const { operators } = await support.listOperators();
  const admins = operators.filter((o) => o.capabilities.includes("roster"));
  const [names, emails] = await Promise.all([operatorNames(admins), operatorEmails(admins)]);
  return admins.map((o) => ({ name: names.get(o.userId)!, email: emails.get(o.userId) ?? null }));
}

/** The account address of each operator (the identity directory's); missing when unreadable. */
async function operatorEmails(
  operators: readonly { userId: string }[],
): Promise<Map<string, string>> {
  if (!operators.length) return new Map();
  return identity
    .userDirectory({ userIds: operators.map((o) => o.userId) })
    .then(
      (r) =>
        new Map(
          r.users.flatMap((u) => (u.email?.trim() ? [[u.userId, u.email.trim()] as const] : [])),
        ),
    )
    .catch(() => new Map<string, string>());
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

/** An API error with the call's request id in its details (any other error is returned as it is). */
export function withRequestId<E>(e: E, traceId = currentRequest()?.trace?.traceId): E {
  if (!(e instanceof APIError) || !traceId) return e;
  const prev = (e.details ?? {}) as Record<string, unknown>;
  if (typeof prev.requestId === "string") return e;
  return e.withDetails({ ...prev, requestId: traceId }) as E;
}

/** `guard`, and the request id on whatever error comes out: every Ops endpoint's body. */
export async function opsGuard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await guard(fn);
  } catch (e) {
    throw withRequestId(e);
  }
}

/**
 * The operators who may approve a words change: on the roster with `website_content`, never the
 * caller (the author cannot approve their own change). Names are the roster's.
 */
export async function websiteApprovers(
  op: Pick<WebsiteOperator, "userId">,
): Promise<{ userId: string; name: string }[]> {
  const { operators } = await support.listOperators();
  const wanted = operators.filter(
    (o) => o.userId !== op.userId && o.capabilities.includes(WEBSITE_CONTENT_CAPABILITY),
  );
  const names = await operatorNames(wanted);
  return wanted
    .map((o) => ({ userId: o.userId, name: names.get(o.userId)! }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The roster's name for each operator, else the account's own name, else "Operator". */
async function operatorNames(
  operators: readonly { userId: string; name: string }[],
): Promise<Map<string, string>> {
  const blank = operators.filter((o) => !o.name.trim()).map((o) => o.userId);
  const directory = blank.length
    ? await identity
        .userDirectory({ userIds: blank })
        .then((r) => new Map(r.users.map((u) => [u.userId, u.name])))
        .catch(() => new Map<string, string>())
    : new Map<string, string>();
  return new Map(
    operators.map((o) => [
      o.userId,
      o.name.trim() || directory.get(o.userId)?.trim() || "Operator",
    ]),
  );
}
