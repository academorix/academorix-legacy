import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";

import { envConfig } from "../../lib/env-config";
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
 * provider call goes through `setCalendarFetchForTests` (recorded payloads, zero network).
 */

const googleSecret = secret("GoogleCalendarClientSecret");
const microsoftSecret = secret("MicrosoftCalendarClientSecret");
const tokenKey = secret("CalendarTokenEncryptionKey");

export type Provider = "google" | "microsoft";
export const PROVIDERS: readonly Provider[] = ["google", "microsoft"];

function read(s: () => string): string | undefined {
  try {
    const v = s();
    return v ? v : undefined;
  } catch {
    return undefined;
  }
}

export function isLocal(): boolean {
  const env = appMeta().environment;
  return env.cloud === "local" || env.type === "test";
}

const isTest = () => appMeta().environment.type === "test";

export interface ProviderConfig {
  clientId: string;
  clientSecret: () => string;
  redirectUri: string;
  notifyUrl: string;
}

export function providerConfig(p: Provider): ProviderConfig {
  const cfg = envConfig();
  const base = cfg.apiBaseUrl;
  return {
    clientId: cfg.calendar[p],
    clientSecret: () => {
      const v = read(p === "google" ? googleSecret : microsoftSecret);
      if (v) return v;
      if (isLocal()) return "local-sandbox-not-a-secret";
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
    value: read(tokenKey),
    allowDevKey: isLocal(),
    name: "CalendarTokenEncryptionKey",
  });
  return ring;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
let fetchOverride: FetchLike | null = null;

/** Tests only: route every provider call to recorded payloads. */
export function setCalendarFetchForTests(f: FetchLike | null): void {
  if (!isTest()) throw new Error("setCalendarFetchForTests is for tests only");
  fetchOverride = f;
}

export const calendarFetch: FetchLike = (input, init) =>
  fetchOverride ? fetchOverride(input, init) : fetch(input, init);
