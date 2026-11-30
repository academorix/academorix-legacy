/**
 * The landing's door to the website endpoints (`services/platform/website`, the public reads: no
 * sign-in, no personal data, `Cache-Control: public, max-age=60`). Server only.
 *
 * It reaches the backend the way the help chat does (`src/app/api/help/route.ts`): the API origin from
 * `ACADEMORIX_API_URL` through `resolveApiMode`. A render has no visitor, so no forwarded address
 * is sent (the reads carry no proof either; the one counting POST does, `edgeProofHeader`): the
 * backend counts the Worker, and Next's data cache (60 s) keeps the calls to a handful a minute.
 * Reading `headers()` here would make every page dynamic.
 *
 * Every read answers `{ status: "ok", data }`, or says why it did not:
 *   - `unconfigured`: no API origin in this environment (local fixtures, tests). Nothing failed, so
 *     nothing is recorded; the caller draws the repo snapshot.
 *   - `unreachable`: the backend did not answer, answered an error or something that is not the
 *     contract. The caller draws the repo snapshot and the fallback is recorded
 *     (`POST /website/public/fallback-report`, best effort, at most once a minute per kind and path).
 *
 * Reads are memoised per render (`cache`), so "one fetch per kind per render" holds however many
 * components ask.
 */
import { resolveAppEnv } from "@academorix/api";
import type {
  PublicCatalogue,
  PublicPrivacyLeadContact,
  PublicPromotions,
  PublicProviderGroup,
  PublicStatus,
  WebsiteCurrency,
  WebsiteLocale,
} from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";
import { cache } from "react";

import { edgeProofHeader } from "@/src/functions/edge-headers.function";
import { sanityDisabled } from "@/src/functions/sanity/env.function";

/** How long Next keeps a public read (the backend says the same: `max-age=60`). */
export const REVALIDATE_SECONDS = 60;
/** A slow backend must not hold a page: past this the read counts as unreachable. */
const READ_TIMEOUT_MS = 4_000;
const REPORT_TIMEOUT_MS = 1_500;

/** What the backend counts as a served-from-fallback (`website-content.ts`). */
export type FallbackKind =
  | "prices"
  | "places_left"
  | "words"
  | "promotions"
  | "navigation"
  | "settings";

export type WebsiteRead<T> =
  | { status: "ok"; data: T }
  | { status: "unconfigured" }
  | { status: "unreachable" };

/** The API origin, with whether it is the local development one; null when there is none. */
export function websiteOrigin(): { origin: string; local: boolean } | null {
  // Tests and offline builds (`SANITY_DISABLED=1`) serve the repo snapshot and call nothing.
  if (sanityDisabled) return null;
  const mode = resolveApiMode(
    process.env.ACADEMORIX_API_URL,
    undefined,
    resolveAppEnv(process.env.ACADEMORIX_APP_ENV),
  );
  return mode.mode === "http" ? { origin: mode.baseURL, local: mode.localDevelopment } : null;
}

/** A GET of a public endpoint, cached 60 s by Next. Never throws. */
async function get<T>(path: string, query: Record<string, string> = {}): Promise<WebsiteRead<T>> {
  const target = websiteOrigin();
  if (!target) return { status: "unconfigured" };
  const qs = new URLSearchParams(query).toString();
  try {
    const res = await fetch(`${target.origin}${path}${qs ? `?${qs}` : ""}`, {
      headers: { accept: "application/json" },
      next: { revalidate: REVALIDATE_SECONDS, tags: ["website"] },
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    });
    if (!res.ok) return { status: "unreachable" };
    const data = (await res.json()) as T | null;
    return data && typeof data === "object" ? { status: "ok", data } : { status: "unreachable" };
  } catch {
    return { status: "unreachable" };
  }
}

/** Last time a fallback was reported, by kind + path + locale (this process only). */
const reported = new Map<string, number>();

/**
 * Records that the site served a kind of content from the repo snapshot because the backend did
 * not answer. Best effort: it never throws and never waits long. Skipped while building (the
 * build runs without the backend on purpose), in local development, and where there is no API.
 */
export async function reportFallback(
  kind: FallbackKind,
  path: string,
  locale?: string,
): Promise<void> {
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const target = websiteOrigin();
  if (!target || target.local) return;
  const key = `${kind}|${path}|${locale ?? ""}`;
  const now = Date.now();
  if (now - (reported.get(key) ?? 0) < REVALIDATE_SECONDS * 1000) return;
  reported.set(key, now);
  try {
    await fetch(`${target.origin}/website/public/fallback-report`, {
      method: "POST",
      // A redirect must never carry the proof to another host. The backend accepts this beacon only
      // with our Worker's proof (the same EDGE_WORKER_SHARED_SECRET binding the forms use).
      redirect: "manual",
      headers: { "content-type": "application/json", ...edgeProofHeader() },
      body: JSON.stringify({ kind, path, ...(locale ? { locale } : {}) }),
      cache: "no-store",
      signal: AbortSignal.timeout(REPORT_TIMEOUT_MS),
    });
  } catch {
    // The backend is the thing that is down: nothing more to do.
  }
}

/** A read that records its fallback: used by every reader below. */
export async function readPublic<T>(
  path: string,
  query: Record<string, string>,
  record: { kind: FallbackKind; path: string; locale?: string },
): Promise<WebsiteRead<T>> {
  const read = await get<T>(path, query);
  if (read.status === "unreachable") await reportFallback(record.kind, record.path, record.locale);
  return read;
}

/* ------------------------------------------------------------------------------ memoised reads */

/** `GET /website/public/promotions`: what to show on `path` now. One per render per arguments. */
export const readPromotions = cache(
  (path: string, locale: WebsiteLocale, currency: WebsiteCurrency) =>
    readPublic<PublicPromotions>(
      "/website/public/promotions",
      { path, locale, currency },
      { kind: "promotions", path, locale },
    ),
);

/** `GET /website/public/catalogue`: the price catalogue in force. One per render. */
export const readCatalogue = cache(() =>
  readPublic<PublicCatalogue>("/website/public/catalogue", {}, { kind: "prices", path: "/" }),
);

/** `GET /website/public/status`: the status chips. One per render. */
export const readStatuses = cache(() =>
  readPublic<{ statuses: PublicStatus[] }>(
    "/website/public/status",
    {},
    { kind: "navigation", path: "/" },
  ),
);

/** `GET /website/public/privacy-lead`: the platform's Privacy Lead contact (ACA-2014). One per render. */
export const readPrivacyLead = cache(() =>
  readPublic<{ contact: PublicPrivacyLeadContact | null }>(
    "/website/public/privacy-lead",
    {},
    { kind: "settings", path: "/legal/privacy" },
  ),
);

/** `GET /website/public/providers`: the providers the site names. One per render. */
export const readProviders = cache(() =>
  readPublic<{ groups: PublicProviderGroup[] }>(
    "/website/public/providers",
    {},
    { kind: "settings", path: "/" },
  ),
);
