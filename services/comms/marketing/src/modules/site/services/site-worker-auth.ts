import { createHash, timingSafeEqual } from "node:crypto";

import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";

import { coded } from "../../../../../../lib/errors";
import { readAppSecret } from "../../../../../../lib/secrets";

/*
 * The two protections every public academy-website write shares (CTO ruling 28 Nov, ACA-2451):
 *
 * - The sites Worker's bearer: `X-Sites-Forms-Token` carrying the Encore secret `SitesFormsToken`
 *   (its own header, so the site app never touches an Authorization header). The forms
 *   (site-forms.ts) and the widget counter (site-widget-keys.ts `widgetSeen`) accept a call only
 *   with it. Unset, it is accepted only in local runs and tests; every deployed environment
 *   refuses.
 * - A body cap: each public endpoint checks its request against its cap here first thing
 *   (`requireBodyWithin`, `invalid_argument`), and sets Encore's `bodyLimit` to twice the cap so
 *   the runtime stops a far bigger body before it is even read. The handler's check is the cap;
 *   the runtime's is the outer wall.
 */

const formsToken = secret("SitesFormsToken");

/** Local `encore run` and `encore test`: no owner-set secrets there. */
const localEnv = () => {
  const e = appMeta().environment;
  return e.type === "test" || e.cloud === "local";
};

function same(a: string, b: string): boolean {
  const h = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(h(a), h(b));
}

/** True when the call carries the Worker's bearer (pure on its inputs; exported for tests). */
export function workerAuthorised(
  header: string | undefined,
  token: string | undefined,
  local: boolean,
): boolean {
  if (!token) return local;
  return !!header && same(header, token);
}

let tokenForTests: string | null = null;

/**
 * Tests only: act as if `SitesFormsToken` were set to `token` (null puts it back), so a test can
 * prove a call without the bearer is refused. Ignored outside `encore test`.
 */
export function setSitesWorkerTokenForTests(token: string | null): void {
  if (appMeta().environment.type !== "test") return;
  tokenForTests = token;
}

/** Whether `header` is the sites Worker's bearer in this environment. */
export function sitesWorkerAuthorised(header: string | undefined): boolean {
  return workerAuthorised(header, tokenForTests ?? readAppSecret(formsToken), localEnv());
}

/** The largest body, in bytes, of a form step that carries only a handle (confirm, resend, view). */
export const SITE_STEP_BODY_LIMIT = 4_096;
/** The largest body of a form start: the details, at most ten answers and the embed facts. */
export const SITE_START_BODY_LIMIT = 65_536;
/** The largest body of a widget count (host, key, widget word, parent origin, event). */
export const SITE_SEEN_BODY_LIMIT = 4_096;
/** The largest body of a connect poll (the request code and the poll value). */
export const SITE_POLL_BODY_LIMIT = 2_048;
/**
 * The largest body of a plugin's connect start (platform, shop address, a return path of at most
 * 200 characters) and of its "the shop left" (site host, publishable key, shop address).
 */
export const SITE_CONNECT_BODY_LIMIT = 2_048;

/** The request's size as JSON, in bytes (pure; exported for tests). */
export const bodyBytes = (req: unknown): number => Buffer.byteLength(JSON.stringify(req ?? null));

/** `invalid_argument` when the request is bigger than `limit` bytes as JSON. */
export function requireBodyWithin(req: unknown, limit: number): void {
  if (bodyBytes(req) > limit) throw coded.invalidArgument("invalid_input", "request too large");
}
