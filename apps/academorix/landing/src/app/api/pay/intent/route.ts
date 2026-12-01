import { createPayIntent, PAY_TOKEN } from "@/src/functions/pay/api.function";

/**
 * PUBLIC BY DESIGN — the pay page's card step (row 2.59). The token is the credential and comes in
 * the BODY (ACA-2952 u5: never a URL, so neither this Worker nor the API logs it); this only forwards
 * it to commerce, which answers not_found for any dead link. Never cached.
 */
export async function POST(req: Request) {
  const headers = { "cache-control": "no-store", "referrer-policy": "no-referrer" };
  const raw: unknown = await req.json().catch(() => null);
  const token =
    raw && typeof raw === "object" && "token" in raw ? (raw as { token: unknown }).token : null;
  const intent =
    typeof token === "string" && PAY_TOKEN.test(token) ? await createPayIntent(token) : null;
  return intent?.clientSecret
    ? Response.json(intent, { headers })
    : Response.json({ error: "not_found" }, { status: 404, headers });
}
