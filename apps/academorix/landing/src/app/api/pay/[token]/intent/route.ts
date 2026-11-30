import { createPayIntent } from "@/src/functions/pay/api.function";

/**
 * PUBLIC BY DESIGN — the pay page's card step (row 2.59). The token is the credential; this only
 * forwards it to commerce, which answers not_found for any dead link. Never cached.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const intent = await createPayIntent((await params).token);
  return intent?.clientSecret
    ? Response.json(intent, { headers: { "cache-control": "no-store" } })
    : Response.json(
        { error: "not_found" },
        { status: 404, headers: { "cache-control": "no-store" } },
      );
}
