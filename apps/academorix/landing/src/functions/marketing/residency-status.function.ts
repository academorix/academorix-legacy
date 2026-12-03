/**
 * Where academy data is served from NOW, read at request time (ACA-3137 wave h3, CTO 3 Dec 2026): the
 * API's public `GET /platform/residency` (config service), fetched with ISR revalidation of five
 * minutes, so /trust follows the running region without a rebuild (no build-time variable). Server only.
 *
 * The answer becomes a view:
 * - `interim`: the API names a running interim entry (Milan, or Paris, the fallback): /trust shows it
 *   active (temporary) and the Gulf regions paused (the owner's display);
 * - `registry`: the API answers with the cell's own region, not temporary: /trust is the default page,
 *   unchanged;
 * - `unknown`: the API can't be reached, or its answer is not exactly the server's shape
 *   (`parseResidencyStatus`): /trust shows the always-true fallback words ("one location at a time;
 *   see current status"), never a Gulf region as active.
 *
 * No visitor header is forwarded (reading the request's headers would make the page dynamic and drop
 * ISR), and nothing but the GET leaves this server.
 */
import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";
import type { InterimRegion, ResidencyStatus } from "@academorix/domain";

import { interimRegion, parseResidencyStatus } from "./residency.function";

/** Five minutes: the API's own `Cache-Control: public, max-age=300`. */
export const RESIDENCY_REVALIDATE_SECONDS = 300;

/** How long one render waits for the API before it shows the fallback words. */
export const RESIDENCY_TIMEOUT_MS = 3000;

/** The API path (config service, `residency.action.ts`). */
export const RESIDENCY_PATH = "/platform/residency";

/** What /trust shows (see the file header). */
export type ResidencyView =
  | {
      readonly kind: "interim";
      readonly active: InterimRegion;
      readonly status: ResidencyStatus;
    }
  | { readonly kind: "registry"; readonly status: ResidencyStatus }
  | { readonly kind: "unknown" };

/** The view of an API answer (`undefined` when it could not be read). */
export function residencyView(json: unknown): ResidencyView {
  const status = parseResidencyStatus(json);
  if (!status) return { kind: "unknown" };
  if (!status.active.temporary) return { kind: "registry", status };
  const active = interimRegion(status.active.key);
  return active ? { kind: "interim", active, status } : { kind: "unknown" };
}

/** Where the answer is read from, and how (tests pass their own). */
export interface ResidencyFetchOptions {
  readonly fetchImpl?: typeof fetch;
  /** `ACADEMORIX_API_URL` and `ACADEMORIX_APP_ENV`, as the share and help readers use them. */
  readonly env?: Readonly<Record<string, string | undefined>>;
}

/** The API's answer as JSON; `undefined` on any failure (no API configured, network, non-200, not JSON). */
export async function fetchResidencyStatus(opts: ResidencyFetchOptions = {}): Promise<unknown> {
  const env = opts.env ?? process.env;
  const mode = resolveApiMode(
    env.ACADEMORIX_API_URL,
    undefined,
    resolveAppEnv(env.ACADEMORIX_APP_ENV),
  );
  if (mode.mode !== "http") return undefined;
  try {
    const res = await (opts.fetchImpl ?? fetch)(`${mode.baseURL}${RESIDENCY_PATH}`, {
      headers: { accept: "application/json" },
      // Never follow a redirect to another host. "manual", not "error": the landing runs on Cloudflare
      // Workers, where workerd rejects "error" before any request is made (only "follow" or "manual").
      // A 3xx is not `res.ok`, so a redirect answer shows the fallback words.
      redirect: "manual",
      signal: AbortSignal.timeout(RESIDENCY_TIMEOUT_MS),
      next: { revalidate: RESIDENCY_REVALIDATE_SECONDS, tags: ["residency"] },
    });
    return res.ok ? await res.json() : undefined;
  } catch {
    return undefined;
  }
}

/** The view /trust renders, read at request time (ISR). */
export async function getResidencyView(opts: ResidencyFetchOptions = {}): Promise<ResidencyView> {
  return residencyView(await fetchResidencyStatus(opts));
}
