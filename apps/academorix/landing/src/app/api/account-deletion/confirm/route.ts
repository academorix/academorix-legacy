import { confirmDeletionLink } from "@/src/functions/account-deletion/api.function";
import {
  DELETION_TOKEN,
  confirmAnswer,
  prop,
} from "@/src/functions/account-deletion/state.function";

/**
 * PUBLIC BY DESIGN — "Delete my account" on `/delete-account/<token>` (ACA-2557). The emailed
 * single-use token is the credential; this only forwards it to identity, which spends it and marks
 * the account (or says the owner or operator must take another path). A malformed token is gone
 * without a call. Never cached.
 */
export async function POST(req: Request) {
  const raw: unknown = await req.json().catch(() => null);
  const token = prop(raw, "token");
  const headers = { "cache-control": "no-store" };
  if (typeof token !== "string" || !DELETION_TOKEN.test(token))
    return Response.json({ error: "gone" }, { status: 410, headers });
  const answer = confirmAnswer(await confirmDeletionLink(token));
  return Response.json(answer.body, {
    status: answer.status,
    headers: answer.retryAfter ? { ...headers, "Retry-After": answer.retryAfter } : headers,
  });
}
