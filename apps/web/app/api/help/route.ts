import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";

/*
 * The website's help chat proxy (phase 4, `POST /assistant/public/help`, flag `ai.publicHelp`).
 * Server only: the browser talks to this route; this route calls the backend with the visitor's
 * question, locale and address (forwarded for the backend's per-visitor limit, which keys on a
 * salted daily hash, never the address). Nothing is stored here.
 *
 *   GET  /api/help   { enabled, turnstileSiteKey? } — the widget shows itself only when the
 *                    backend says so; the public Turnstile site key only while it asks the check
 *   POST /api/help   { question, locale, turnstileToken? } → { answer, local, aiGenerated }
 *
 * Cloudflare Turnstile (ACA-2952): the token is forwarded as it came, once, and never kept.
 */

/** Cloudflare's site keys and tokens: their shape, nothing else is passed on. */
const SITE_KEY = /^[0-9A-Za-z_-]{8,128}$/;
const TOKEN_MAX = 2048;

export const dynamic = "force-dynamic";

function apiOrigin(): string | null {
  const mode = resolveApiMode(
    process.env.ACADEMORIX_API_URL,
    undefined,
    resolveAppEnv(process.env.ACADEMORIX_APP_ENV),
  );
  return mode.mode === "http" ? mode.baseURL : null;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

export async function GET(): Promise<Response> {
  const origin = apiOrigin();
  if (!origin) return json({ enabled: false });
  try {
    const r = await fetch(`${origin}/assistant/public/help/status`, { cache: "no-store" });
    const body = (await r.json().catch(() => ({}))) as {
      enabled?: boolean;
      turnstileSiteKey?: unknown;
    };
    const enabled = r.ok && body.enabled === true;
    const siteKey =
      enabled && typeof body.turnstileSiteKey === "string" && SITE_KEY.test(body.turnstileSiteKey)
        ? body.turnstileSiteKey
        : null;
    return json(siteKey ? { enabled, turnstileSiteKey: siteKey } : { enabled });
  } catch {
    return json({ enabled: false });
  }
}

export async function POST(req: Request): Promise<Response> {
  const origin = apiOrigin();
  if (!origin) return json({ code: "not_found" }, 404);
  const input = (await req.json().catch(() => null)) as {
    question?: unknown;
    locale?: unknown;
    turnstileToken?: unknown;
  } | null;
  const question = typeof input?.question === "string" ? input.question.slice(0, 500) : "";
  const locale = input?.locale === "ar" || input?.locale === "ru" ? input.locale : "en";
  if (!question.trim()) return json({ code: "invalid_argument" }, 400);
  const token =
    typeof input?.turnstileToken === "string" && input.turnstileToken.length <= TOKEN_MAX
      ? input.turnstileToken
      : "";
  const ip =
    req.headers.get("cf-connecting-ip") ??
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "";
  try {
    const r = await fetch(`${origin}/assistant/public/help`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(ip ? { "x-forwarded-for": ip } : {}) },
      body: JSON.stringify(
        token ? { question, locale, turnstileToken: token } : { question, locale },
      ),
      cache: "no-store",
    });
    const body = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    if (!r.ok) return json({ code: body.code ?? "unavailable" }, r.status);
    return json({
      answer: typeof body.answer === "string" ? body.answer : "",
      local: body.local === true,
      aiGenerated: body.aiGenerated === true,
    });
  } catch {
    return json({ code: "unavailable" }, 503);
  }
}
