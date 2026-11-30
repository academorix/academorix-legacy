import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";
import type { SiteLiveData } from "@academorix/domain";
import { headers } from "next/headers";
import { cache } from "react";

import { requestAccess } from "./site.function";

/**
 * The public live data of a redesigned site (`GET /sites/data?host=`, plan §6.1): what the
 * academy chose to show from its records, already whitelisted by the API. The host is the only
 * input. Never cached here (`no-store`: the API keeps it per published version for at most 120 s,
 * so no stale answer is served past that, review F5). A miss or an outage is `null`: the page
 * then renders without its live sections (and their JSON-LD), never a 500.
 */
export const getLiveData = cache(async (host: string | null): Promise<SiteLiveData | null> => {
  const mode = resolveApiMode(
    process.env.ACADEMORIX_API_URL,
    undefined,
    resolveAppEnv(process.env.ACADEMORIX_APP_ENV),
  );
  if (mode.mode !== "http" || !host) return null;
  // Per visitor IP, like resolve: the edge-set address, never the Worker's own.
  const ip = (await headers()).get("cf-connecting-ip")?.trim();
  // A password-mode site's visitor: their access value, checked by the API (src/functions/site-access.function.ts).
  const access = await requestAccess();
  try {
    const res = await fetch(`${mode.baseURL}/sites/data?host=${encodeURIComponent(host)}`, {
      headers: {
        ...(ip ? { "X-Forwarded-For": ip } : {}),
        ...(access ? { "X-Site-Access": access } : {}),
      },
      cache: "no-store",
    });
    // Nothing is logged here (the app logs nothing, ADR-0021 §4): a failure is visible as
    // the section's "not available" line, and in the API's own logs.
    if (!res.ok) return null;
    return (await res.json()) as SiteLiveData;
  } catch {
    return null;
  }
});
