import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";
import { readAppSecret } from "../../../../../../lib/secrets";

import { envConfig } from "../../../../../../lib/env-config";
import { assertFakesAllowed, fakeProviders } from "../../../../../../lib/provider-mode";
import { recordedProviders } from "../functions/recorded-calendar";
import { keyringFrom, type Keyring } from "@academorix/backend-kit/token-crypto";

/*
 * Calendar configuration. Application secrets — names only; a human sets each value per
 * environment (`encore secret set --type <local|dev|prod> <Name>`), never in a file, test or log:
 *
 *   GoogleCalendarClientSecret      Google OAuth client secret (calendar app)
 *   MicrosoftCalendarClientSecret   Microsoft Entra app client secret (calendar app)
 *   CalendarTokenEncryptionKey      keyring `<kid>:<base64 32 bytes>[,…]` — first key encrypts
 *
 * Config (not secret) lives in code, per environment, in `../../lib/env-config.ts`: the calendar
 * client ids (empty = provider off), the API origin for callbacks + push notifications
 * (`<apiBaseUrl>/integrations/calendar/<provider>/callback|notify`) and the console origin a
 * connect started from the console returns to (`<consoleUrl>/settings/calendar`). Encore Cloud
 * provides no arbitrary process env vars, so nothing here reads `process.env`.
 *
 * Tests need none: local / test use a development keyring and placeholder client ids, and every
 * provider call goes through `setCalendarFetchForTests` (recorded payloads, zero network;
 * `fakeCalendar()` in fake-calendar.ts records and asserts them). A preview environment runs the
 * same sandbox against the recorded payloads (services/lib/provider-mode.ts, row 14.25).
 */

const googleSecret = secret("GoogleCalendarClientSecret");
const microsoftSecret = secret("MicrosoftCalendarClientSecret");
const tokenKey = secret("CalendarTokenEncryptionKey");

export type Provider = "google" | "microsoft";
export const PROVIDERS: readonly Provider[] = ["google", "microsoft"];

export function isLocal(): boolean {
  const env = appMeta().environment;
  return env.cloud === "local" || env.type === "test";
}

export interface ProviderConfig {
  clientId: string;
  clientSecret: () => string;
  redirectUri: string;
  notifyUrl: string;
}

/** Where a sandbox client (placeholder secret, development keyring) is enough: local, test, previews. */
const sandboxAllowed = () => isLocal() || fakeProviders();

export function providerConfig(p: Provider): ProviderConfig {
  const cfg = envConfig();
  const base = cfg.apiBaseUrl;
  return {
    // A preview (row 14.25) runs a sandbox client against the recorded providers.
    clientId: cfg.calendar[p] || (fakeProviders() ? `academorix-preview-${p}` : ""),
    clientSecret: () => {
      const v = fakeProviders()
        ? undefined
        : readAppSecret(p === "google" ? googleSecret : microsoftSecret);
      if (v) return v;
      if (sandboxAllowed()) return "local-sandbox-not-a-secret";
      throw new Error(
        `${p === "google" ? "GoogleCalendarClientSecret" : "MicrosoftCalendarClientSecret"} is not set`,
      );
    },
    redirectUri: base ? `${base}/integrations/calendar/${p}/callback` : "",
    notifyUrl: base ? `${base}/integrations/calendar/${p}/notify` : "",
  };
}

/**
 * Where the OAuth callback sends the browser back to — a named target, never a URL from the
 * request (the callback is public; a caller-chosen URL would make it an open redirect).
 */
export type CalendarReturn = "app" | "console";
export const CALENDAR_RETURNS: readonly CalendarReturn[] = ["app", "console"];

/** The mobile app's deep link (its `academorix://` scheme). */
const APP_RETURN = "academorix://integrations/calendar/connected";

/** The base URL for a return target, or "" when that target isn't configured here. */
export function calendarReturnUrl(target: CalendarReturn): string {
  if (target === "app") return APP_RETURN;
  return `${envConfig().consoleUrl}/settings/calendar`;
}

let ring: Keyring | null = null;
export function tokenKeyring(): Keyring {
  ring ??= keyringFrom({
    value: readAppSecret(tokenKey),
    allowDevKey: sandboxAllowed(),
    name: "CalendarTokenEncryptionKey",
  });
  return ring;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
let fetchOverride: FetchLike | null = null;

/** Tests only (and `fakeCalendar()`): route every provider call to recorded payloads. */
export function setCalendarFetchForTests(f: FetchLike | null): void {
  if (f) assertFakesAllowed("setCalendarFetchForTests");
  fetchOverride = f;
}

/**
 * Every Google / Graph call. A preview (row 14.25, services/lib/provider-mode.ts) answers from
 * the recorded payloads (test-recordings.ts), so connect, sync and push work without a provider.
 */
export const calendarFetch: FetchLike = (input, init) =>
  fetchOverride
    ? fetchOverride(input, init)
    : fakeProviders()
      ? recordedProviders().fetch(input, init)
      : fetch(input, init);
