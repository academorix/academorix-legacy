import { appMeta } from "encore.dev";
import { APIError } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { warn } from "encore.dev/log";
import { config } from "~encore/clients";

import { coded, withCode } from "../../lib/errors";
import { edgeClient } from "../../lib/rate-limit";
import { readAppSecret } from "../../lib/secrets";
import {
  enforcementFrom,
  judgeVerdict,
  precheck,
  presentKey,
  publicStatus,
  PUBLIC_TURNSTILE_FLAG,
  PUBLIC_TURNSTILE_MESSAGES,
  TURNSTILE_VERIFY_URL,
  verdictCodes,
  verifyBody,
  type PublicTurnstileAction,
  type TurnstileRefusal,
  type TurnstileVerdict,
} from "./public-turnstile-rule";

/*
 * Cloudflare Turnstile on the public AI (ACA-2952 wave f1), the Encore side. The decisions are pure
 * (public-turnstile-rule.ts); this file reads the switch, the two keys and asks Cloudflare.
 *
 * - Switch: the global flag `ai.publicHelp.turnstile` (off everywhere: inert until applied). A
 *   flag that cannot be read counts as ON (fail closed).
 * - Keys, by NAME only (the owner holds the values; Encore secrets are app-wide by name, so these
 *   are the same two the sign-up check and the academy forms read): `TurnstileSecretKey` and
 *   `TurnstileSiteKey`, through `readAppSecret` (undefined under `encore test`), with the reserved
 *   "unset" value read as missing (ACA-2736).
 * - Cloudflare: siteverify, 5 s; unreachable or not 2xx = refused.
 *
 * Never logs or returns the secret, the token or the visitor's address.
 */

const turnstileSecretKey = secret("TurnstileSecretKey");
const turnstileSiteKey = secret("TurnstileSiteKey");

/** The real call: Cloudflare's siteverify, 5 s. Never reached under `encore test`. */
async function cloudflareVerify(body: URLSearchParams): Promise<TurnstileVerdict> {
  const res = await fetch(TURNSTILE_VERIFY_URL, {
    method: "POST",
    body,
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) throw new Error(`siteverify answered ${res.status}`);
  return (await res.json()) as TurnstileVerdict;
}

const isLocal = (): boolean => {
  const env = appMeta().environment;
  return env.cloud === "local" || env.type === "test";
};

// Test seam (`encore test` only): pin the switch, the keys and Cloudflare's answer.
const testing: {
  enforce: boolean | null;
  secret: string | null | undefined;
  siteKey: string | null | undefined;
  verify: ((body: URLSearchParams) => Promise<TurnstileVerdict>) | null;
} = { enforce: null, secret: undefined, siteKey: undefined, verify: null };

export function publicTurnstileForTest(
  v: {
    enforce?: boolean | null;
    secret?: string | null;
    siteKey?: string | null;
    verify?: ((body: URLSearchParams) => Promise<TurnstileVerdict>) | null;
  } | null,
): void {
  if (appMeta().environment.type !== "test")
    throw new Error("public turnstile test seam is for tests only");
  testing.enforce = v?.enforce ?? null;
  testing.secret = v && "secret" in v ? v.secret : undefined;
  testing.siteKey = v && "siteKey" in v ? v.siteKey : undefined;
  testing.verify = v?.verify ?? null;
}

const secretKey = (): string | undefined =>
  testing.secret !== undefined
    ? presentKey(testing.secret)
    : presentKey(readAppSecret(turnstileSecretKey));

const siteKey = (): string | undefined =>
  testing.siteKey !== undefined
    ? presentKey(testing.siteKey)
    : presentKey(readAppSecret(turnstileSiteKey));

/** Whether the public AI asks for a Turnstile token now. Unreadable = yes (fail closed). */
export async function publicTurnstileEnforced(): Promise<boolean> {
  if (testing.enforce !== null) return testing.enforce;
  try {
    return enforcementFrom(await config.platformCapabilityFlag({ key: PUBLIC_TURNSTILE_FLAG }));
  } catch (e) {
    warn("public AI turnstile switch unreadable; asking for the check (fail closed)", {
      error: e instanceof Error ? e.message : String(e),
    });
    return enforcementFrom("unreadable");
  }
}

/** What a status endpoint answers, given the AI's own switch (`publicStatus`). */
export async function publicAiStatus(
  aiOn: boolean,
): Promise<{ enabled: boolean; turnstileSiteKey?: string }> {
  if (!aiOn) return { enabled: false };
  return publicStatus({
    aiOn,
    enforce: await publicTurnstileEnforced(),
    siteKey: siteKey(),
    secret: secretKey(),
  });
}

function refusal(kind: TurnstileRefusal): APIError {
  const message = PUBLIC_TURNSTILE_MESSAGES[kind];
  if (kind === "required") return coded.invalidArgument("assistant_turnstile_required", message);
  if (kind === "failed") return coded.permissionDenied("assistant_turnstile_failed", message);
  return withCode(APIError.unavailable(message), "assistant_turnstile_unavailable");
}

/** The visitor's address for siteverify, only when our own Worker vouched for it. */
function vouchedIp(): string | null {
  try {
    const c = edgeClient();
    return c.trusted && c.ip ? c.ip : null;
  } catch {
    return null;
  }
}

/**
 * The gate: resolves when the check is off or passed; throws a coded refusal otherwise. Called
 * after the AI's own switch and before the per-visitor limit and any model call.
 */
export async function requirePublicTurnstile(
  token: unknown,
  action: PublicTurnstileAction,
): Promise<void> {
  if (!(await publicTurnstileEnforced())) return;
  const pre = precheck({ token, secret: secretKey() });
  if ("refusal" in pre) {
    if (pre.refusal === "unavailable")
      warn("public AI turnstile is on but TurnstileSecretKey is not set; refusing (fail closed)");
    throw refusal(pre.refusal);
  }
  let verdict: TurnstileVerdict;
  try {
    verdict = await (testing.verify ?? cloudflareVerify)(
      verifyBody({ secret: pre.secret, token: pre.token, remoteIp: vouchedIp() }),
    );
  } catch (e) {
    warn("public AI turnstile verification unavailable; refusing (fail closed)", {
      error: e instanceof Error ? e.message : String(e),
    });
    throw refusal("unavailable");
  }
  const judged = judgeVerdict(verdict, action, isLocal());
  if (judged) {
    warn("public AI turnstile refused a token", { action, codes: verdictCodes(verdict) });
    throw refusal(judged);
  }
}
