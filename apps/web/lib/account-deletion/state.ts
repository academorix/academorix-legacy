/**
 * Account deletion from the website (ACA-2557, Legal v2.2 T10), the pure parts: what the two route
 * handlers answer for each answer of identity, and which view the confirm page shows. No Next, no
 * browser global, so `scripts/account-deletion.test.mjs` imports it as it is.
 *
 *   POST /api/account-deletion           → identity `POST /identity/deletion-requests`
 *   POST /api/account-deletion/confirm   → identity `POST /identity/deletion-requests/confirm`
 */

/** A link token as identity mints it: 43 base64url characters. */
export const DELETION_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** What identity answered (`null`: no answer: not configured, network, timeout). */
export interface IdentityReply {
  status: number;
  body: unknown;
  /** The `Retry-After` header as sent, when there was one. */
  retryAfter: string | null;
}

/** What a route handler sends back to the page. */
export interface RouteAnswer {
  status: number;
  body: Record<string, unknown>;
  retryAfter?: string;
}

/** One property of an unknown JSON value (`undefined` when it is not an object or has no such key). */
export function prop(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null && key in value
    ? Reflect.get(value, key)
    : undefined;
}

/** The request form's answer: sent, a field error, a wait, or "try again" (never "no such account"). */
export function requestAnswer(reply: IdentityReply | null): RouteAnswer {
  if (!reply) return { status: 503, body: { error: "unavailable" } };
  if (reply.status === 200) return { status: 200, body: { ok: true } };
  if (reply.status === 429)
    return { status: 429, body: { error: "rate_limited" }, retryAfter: reply.retryAfter ?? "60" };
  if (reply.status === 400) return { status: 400, body: { errors: { email: "invalid" } } };
  return { status: 503, body: { error: "unavailable" } };
}

/** What a confirm did, as identity names it. */
export type DeletionOutcome = "requested" | "owner_must_transfer" | "operator_must_sign_in";

const OUTCOMES: readonly string[] = ["requested", "owner_must_transfer", "operator_must_sign_in"];

const isOutcome = (v: unknown): v is DeletionOutcome =>
  typeof v === "string" && OUTCOMES.includes(v);

/** The confirm's answer: the outcome, the link gone (410), a wait, or "try again". */
export function confirmAnswer(reply: IdentityReply | null): RouteAnswer {
  if (!reply) return { status: 503, body: { error: "unavailable" } };
  const outcome = prop(reply.body, "outcome");
  if (reply.status === 200 && isOutcome(outcome)) return { status: 200, body: { outcome } };
  // identity answers every spent, expired, replaced or made-up link with the same invalid_argument.
  if (reply.status === 400) return { status: 410, body: { error: "gone" } };
  if (reply.status === 429)
    return { status: 429, body: { error: "rate_limited" }, retryAfter: reply.retryAfter ?? "60" };
  return { status: 503, body: { error: "unavailable" } };
}

/** The confirm page's views (board PayLinkPage's shape: one notice per state). */
export type ConfirmView =
  | "ready"
  | "requested"
  | "owner"
  | "operator"
  | "gone"
  | "limited"
  | "error";

/** The view for the route handler's answer (`null`: the request got no answer at all). */
export function confirmViewOf(answer: { status: number; body: unknown } | null): ConfirmView {
  if (!answer) return "error";
  const outcome = prop(answer.body, "outcome");
  if (answer.status === 200 && isOutcome(outcome))
    return outcome === "requested"
      ? "requested"
      : outcome === "owner_must_transfer"
        ? "owner"
        : "operator";
  if (answer.status === 410) return "gone";
  if (answer.status === 429) return "limited";
  return "error";
}
