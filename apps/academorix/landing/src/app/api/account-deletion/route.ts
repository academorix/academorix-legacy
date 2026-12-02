import { requestDeletionLink } from "@/src/functions/account-deletion/api.function";
import { prop, requestAnswer } from "@/src/functions/account-deletion/state.function";
import { PAGE_LOCALE_HEADER } from "@/src/functions/forms/acknowledge.function";
import { HONEYPOT } from "@/src/functions/forms/schemas.function";
import { DEFAULT_LOCALE, isLocale } from "@/src/functions/i18n/locale.function";

/**
 * PUBLIC BY DESIGN — the delete-account page's form (ACA-2557, Legal v2.2 T10). Forwards the
 * address and the page's language to identity, which emails a single-use link to the account's
 * own address and answers the same for every address; this answers the same too. A filled spam
 * trap is answered as sent and goes no further. Never cached.
 */
export async function POST(req: Request) {
  const raw: unknown = await req.json().catch(() => null);
  const headers = { "cache-control": "no-store" };
  const trap = prop(raw, HONEYPOT);
  if (typeof trap === "string" && trap.trim()) return Response.json({ ok: true }, { headers });
  const email = prop(raw, "email");
  if (typeof email !== "string" || !email.trim() || email.length > 254)
    return Response.json({ errors: { email: "invalid" } }, { status: 400, headers });
  const lang = req.headers.get(PAGE_LOCALE_HEADER) ?? "";
  const answer = requestAnswer(
    await requestDeletionLink(email.trim(), isLocale(lang) ? lang : DEFAULT_LOCALE),
  );
  return Response.json(answer.body, {
    status: answer.status,
    headers: answer.retryAfter ? { ...headers, "Retry-After": answer.retryAfter } : headers,
  });
}
