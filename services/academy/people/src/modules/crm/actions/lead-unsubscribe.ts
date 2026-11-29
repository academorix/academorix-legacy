import { createHmac, timingSafeEqual } from "node:crypto";

import { withTenant } from "@academorix/db";
import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { error } from "encore.dev/log";

import { envConfig } from "../../../../../../lib/env-config";
import { hitIp, retryAfterOf } from "../../../../../../lib/rate-limit";
import { readAppSecret } from "../../../../../../lib/secrets";
import { recordSystemAudit } from "../../people/functions/audit-publish";
import { LeadRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { PUBLIC_LIMITS, publicRequestCounter } from "../services/rate-limit";
import { publishLeadChanged } from "../events/lead-events";
import { logActivity } from "../functions/shared";

/*
 * The unsubscribe link in CRM marketing mail to a lead (row 2.36). A lead has no account, so
 * the link is stateless: `<tenant id>.<lead id>.<HMAC-SHA256(tenant:lead), base64url>`, signed
 * with the application secret `LeadUnsubscribeSigningKey` (value set by a human per
 * environment). Local runs and tests use a fixed, obviously non-secret development key;
 * anywhere else an unset key signs nothing and the mail goes out with the "ask the academy"
 * line instead of a link. Following the link only withdraws marketing consent; it never shows
 * the lead's name or address.
 */
const signingKey = secret("LeadUnsubscribeSigningKey");

function keyValue(): string | null {
  const v = readAppSecret(signingKey);
  if (v) return v;
  const env = appMeta().environment;
  return env.cloud === "local" || env.type === "test" ? "academorix-local-lead-unsubscribe" : null;
}

const ID = /^[a-z]+_[A-Za-z0-9]+$/;

const mac = (key: string, tenantId: string, leadId: string) =>
  createHmac("sha256", key).update(`${tenantId}:${leadId}`).digest("base64url");

export function signLeadUnsubscribe(tenantId: string, leadId: string): string | null {
  const key = keyValue();
  return key ? `${tenantId}.${leadId}.${mac(key, tenantId, leadId)}` : null;
}

/** The one-click link for a lead's marketing mail; null when no signing key is set. */
export function leadUnsubscribeUrl(tenantId: string, leadId: string): string | null {
  const token = signLeadUnsubscribe(tenantId, leadId);
  return token ? `${envConfig().apiBaseUrl}/people/leads/unsubscribe/${token}` : null;
}

/** `{ tenantId, leadId }` when the signature holds; null otherwise. */
export function verifyLeadUnsubscribe(token: string): { tenantId: string; leadId: string } | null {
  const key = keyValue();
  const [tenantId, leadId, sig, extra] = token.trim().split(".");
  if (!key || !tenantId || !leadId || !sig || extra !== undefined) return null;
  if (!ID.test(tenantId) || !ID.test(leadId)) return null;
  const want = Buffer.from(mac(key, tenantId, leadId));
  const got = Buffer.from(sig);
  return got.length === want.length && timingSafeEqual(got, want) ? { tenantId, leadId } : null;
}

/** Withdraw the token's lead from marketing (idempotent). Exported for tests. */
export async function unsubscribeLead(token: string): Promise<"done" | "unknown"> {
  const v = verifyLeadUnsubscribe(token);
  if (!v) return "unknown";
  const orm = await getOrm();
  const changed = await withTenant(orm, { tenantID: v.tenantId }, async (em) => {
    const l = await em.findOne(LeadRow, { id: v.leadId as never }, { filters: { scope: false } });
    if (!l) return null;
    if (!l.consent.marketing) return { scopePath: null };
    l.consent = { marketing: false, recordedAt: new Date().toISOString(), via: "link" };
    l.updatedAt = new Date();
    logActivity(em, v.tenantId, l.id, "system", "Opted out of marketing (email link)", null);
    await em.flush();
    return { scopePath: l.scopePath };
  });
  if (!changed) return "unknown";
  if (changed.scopePath) {
    await publishLeadChanged(v.tenantId, v.leadId);
    await recordSystemAudit(v.tenantId, "Unsubscribe link", {
      action: "lead.updated",
      scopePath: changed.scopePath,
      target: { type: "lead", id: v.leadId, label: "Unsubscribe link" },
      changes: [{ field: "marketingConsent", before: true, after: false, class: "public" }],
    });
  }
  return "done";
}

const page = (title: string, body: string, form: string | null) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${title}</title>
<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#1f2328;background:#fff}
@media (prefers-color-scheme:dark){body{color:#e6edf3;background:#0d1117}}
button{font:inherit;padding:.6rem 1.2rem;border-radius:.5rem;border:1px solid currentColor;background:transparent;color:inherit;cursor:pointer}</style>
</head><body><h1>${title}</h1><p>${body}</p>${form ?? ""}</body></html>`;

/**
 * `GET|POST /people/leads/unsubscribe/:token` — PUBLIC (the link in CRM marketing mail and its
 * `List-Unsubscribe` one-click POST, RFC 8058). GET only shows a confirmation button (link
 * scanners must not unsubscribe anyone); POST withdraws the marketing consent. Rate-limited per IP.
 */
export const unsubscribeLeadLink = api.raw(
  { expose: true, auth: false, method: "*", path: "/people/leads/unsubscribe/:token" },
  async (req, resp) => {
    const token = decodeURIComponent((req.url ?? "").split("?")[0]!.split("/").pop() ?? "");
    resp.setHeader("cache-control", "no-store");
    resp.setHeader("content-type", "text/html; charset=utf-8");
    try {
      await hitIp(publicRequestCounter, PUBLIC_LIMITS.leadUnsubscribe);
    } catch (e) {
      resp.statusCode = 429;
      resp.setHeader("Retry-After", String(retryAfterOf(e) ?? 60));
      resp.end(page("Try again later", "Too many requests from this network.", null));
      return;
    }
    if (req.method === "GET") {
      resp.statusCode = 200;
      resp.end(
        page(
          "Unsubscribe / إلغاء الاشتراك",
          "Stop marketing emails from this academy? — إيقاف الرسائل التسويقية من هذه الأكاديمية؟",
          `<form method="post"><button type="submit">Unsubscribe · إلغاء الاشتراك</button></form>`,
        ),
      );
      return;
    }
    if (req.method !== "POST") {
      resp.statusCode = 405;
      resp.end();
      return;
    }
    let result: "done" | "unknown" = "unknown";
    try {
      result = await unsubscribeLead(token);
    } catch (e) {
      error("lead unsubscribe failed", { error: e instanceof Error ? e.message : "unknown" });
      resp.statusCode = 500;
      resp.end(page("Something went wrong", "Please try the link again in a minute.", null));
      return;
    }
    resp.statusCode = result === "done" ? 200 : 404;
    resp.end(
      result === "done"
        ? page(
            "You're unsubscribed / تم إلغاء الاشتراك",
            "You won't get marketing emails from this academy any more. — لن تصلك رسائل تسويقية من هذه الأكاديمية بعد الآن.",
            null,
          )
        : page("Link not recognised", "This unsubscribe link is not valid.", null),
    );
  },
);
