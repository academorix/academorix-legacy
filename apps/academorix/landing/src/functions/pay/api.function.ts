import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";
import { edgeForwardHeaders } from "../edge-headers.function";
import type { Money } from "@academorix/domain";

/**
 * Hosted invoice payment links (row 2.59). Server only: the page and `/api/pay/<token>/intent`
 * call commerce's public endpoints (services/academorix/money/commerce/src/modules/commerce/actions/pay-links.action.ts) on this environment's
 * API with nothing but the token, the way share links resolve (`src/functions/share/resolve.function.ts`). Unknown,
 * expired, revoked, paid and void links all come back `null`.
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

async function call<T>(token: string, path: "" | "/intent"): Promise<T | null> {
  const origin = apiOrigin();
  if (!origin || !PAY_TOKEN.test(token)) return null;
  try {
    const edge = await edgeForwardHeaders();
    const init: RequestInit = path
      ? // A fresh key per attempt is safe: commerce reuses the invoice's open intent for the same amount.
        {
          method: "POST",
          headers: { ...edge, "Idempotency-Key": crypto.randomUUID() },
          cache: "no-store",
          redirect: "manual",
        }
      : { headers: edge, cache: "no-store", redirect: "manual" };
    const res = await fetch(
      `${origin}/commerce/pay-links/${encodeURIComponent(token)}${path}`,
      init,
    );
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export const resolvePayLink = (token: string) => call<PayLinkView>(token, "");
export const createPayIntent = (token: string) => call<PayLinkIntent>(token, "/intent");
