import { createHmac } from "node:crypto";

import { warn } from "encore.dev/log";

import { edgeCountryCode } from "../../../../../../platform/service-kit/edge-country";
import { recordAccountChange } from "./account-change";
import { countryCode, isNewCountry } from "./account-events";
import { db } from "../../../database/database";
import { authSecret } from "../services/secrets.service";
import { deviceLabel } from "../../sign_in/services/sign-in-alert.service";

/** HMAC of (user, country code), keyed like `deviceHash`: the code itself is never stored. */
export function countryHash(userId: string, code: string): string {
  const key = authSecret() ?? "academorix-local-device-key";
  return createHmac("sha256", key).update(`${userId}\ncountry\n${code}`).digest("hex");
}

/**
 * ACA-2772: a sign-in from a new country. The edge's country (Cloudflare's, trusted only on a
 * request it connected: lib/edge-country.ts) is remembered per account as an HMAC; when an account
 * already seen in a country signs in from another, the change is told (the `new country` email
 * with the device and the country's name, the push, the event and the audit lines), once per
 * country. The first country is remembered silently; no edge country (local, tests, a Worker's
 * subrequest) records nothing. Failure never blocks the sign-in. `code` is for tests (the edge's
 * otherwise).
 */
export async function noteSignInCountry(
  session: { id: string; userId: string; userAgent?: string | null },
  code: string | null = countryCode(edgeCountryCode()),
): Promise<"new_country" | "known_country" | "first_country" | "no_country"> {
  if (!code) return "no_country";
  try {
    const hash = countryHash(session.userId, code);
    const prior = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM known_countries WHERE user_id = ${session.userId}`;
    const row = await db.queryRow<{ inserted: boolean }>`
      INSERT INTO known_countries (user_id, country_hash) VALUES (${session.userId}, ${hash})
      ON CONFLICT (user_id, country_hash) DO UPDATE SET last_seen_at = now()
      RETURNING (xmax = 0) AS inserted`;
    const seenBefore = prior?.n ?? 0;
    if (!isNewCountry(code, seenBefore, row?.inserted !== true))
      return seenBefore === 0 ? "first_country" : "known_country";
    await recordAccountChange({
      event: "sign_in.new_country",
      userUuid: session.userId,
      dedupe: hash,
      device: deviceLabel(session.userAgent),
      country: code,
      details: { via: "sign-in" },
    });
    return "new_country";
  } catch (e) {
    warn("new-country check failed", { error: e instanceof Error ? e.name : "error" });
    return "no_country";
  }
}
