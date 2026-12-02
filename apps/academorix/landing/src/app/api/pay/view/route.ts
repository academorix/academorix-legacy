import { initialsOf } from "@academorix/ui/names";

import { formatPrice } from "@/src/constants/marketing/prices/money.constant";
import { PAY_TOKEN, resolvePayLink, type PayLinkView } from "@/src/functions/pay/api.function";
import type { PayLinkDisplay } from "@/src/functions/pay/state.function";

/** Commerce's answer as the page draws it: the amount formatted and the crest's initials here. */
function displayOf(view: PayLinkView): PayLinkDisplay {
  return {
    invoiceNumber: view.invoiceNumber,
    dueOn: view.dueOn,
    amountLabel: formatPrice(view.amountDue),
    academy: {
      name: view.academy.name,
      logoUrl: view.academy.logoUrl,
      initials: view.academy.name ? initialsOf(view.academy.name) : null,
    },
  };
}

/**
 * PUBLIC BY DESIGN — the pay page's read (row 2.59; ACA-2952 u5). The page reads the token from its
 * fragment (`/pay#token=…`) and POSTs it here in the BODY, so it never rides a URL this Worker or the
 * API logs. This only forwards it to commerce, which answers not_found for any dead link: the
 * answer is the amount and the academy only. Never cached; the token is never logged.
 */
export async function POST(req: Request) {
  const headers = { "cache-control": "no-store", "referrer-policy": "no-referrer" };
  const raw: unknown = await req.json().catch(() => null);
  const token =
    raw && typeof raw === "object" && "token" in raw ? (raw as { token: unknown }).token : null;
  const view =
    typeof token === "string" && PAY_TOKEN.test(token) ? await resolvePayLink(token) : null;
  return view
    ? Response.json(displayOf(view), { headers })
    : Response.json({ error: "not_found" }, { status: 404, headers });
}
