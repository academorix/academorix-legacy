import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";
import { edgeForwardHeaders } from "../edge-headers.function";
import type { Money } from "@academorix/domain";

/**
 * Hosted invoice payment links (row 2.59). Server only: the site's `POST /api/pay/view` and
 * `POST /api/pay/intent` call commerce's public endpoints (services/pay/commerce/src/modules/commerce/actions/pay-links.action.ts) on
 * this environment's API with nothing but the token, IN THE BODY (ACA-2952 u5: never an API path,
 * which request logs keep; the browser read it from the page's fragment). Unknown, expired,
 * revoked, paid and void links all come back `null`.
 */
export const PAY_TOKEN = /^[A-Za-z0-9_-]{43}$/;

export interface PayLinkView {
  invoiceNumber: string;
  amountDue: Money;
  dueOn: string;
  academy: { name: string | null; logoUrl: string | null; defaultLocale: string | null };
}

export interface PayLinkIntent {
  clientSecret: string | null;
  /** The academy's connected account (`acct_…`) the Payment Element runs on; null = platform. */
  stripeAccountId: string | null;
  amount: Money;
}

function apiOrigin(): string | null {
  const mode = resolveApiMode(
    process.env.ACADEMORIX_API_URL,
    undefined,
    resolveAppEnv(process.env.ACADEMORIX_APP_ENV),
  );
  return mode.mode === "http" ? mode.baseURL : null;
}

async function call<T>(token: string, path: "/view" | "/intent"): Promise<T | null> {
  const origin = apiOrigin();
  if (!origin || !PAY_TOKEN.test(token)) return null;
  try {
    const edge = await edgeForwardHeaders();
    const res = await fetch(`${origin}/commerce/pay-links${path}`, {
      method: "POST",
      headers: {
        ...edge,
        "content-type": "application/json",
        // A fresh key per attempt is safe: commerce reuses the invoice's open intent for the same amount.
        ...(path === "/intent" ? { "Idempotency-Key": crypto.randomUUID() } : {}),
      },
      body: JSON.stringify({ token }),
      cache: "no-store",
      // A redirect must never carry the proof header (or the token) to another host.
      redirect: "manual",
    });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export const resolvePayLink = (token: string) => call<PayLinkView>(token, "/view");
export const createPayIntent = (token: string) => call<PayLinkIntent>(token, "/intent");
