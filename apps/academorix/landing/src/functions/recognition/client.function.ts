/**
 * The public certificate check, client side of the contract written for the build lane
 * (`.claude/worktrees/PUBLIC-CERTIFICATE-CHECK-CONTRACT.md`): `services/recognition`, no sign-in, no
 * session, no tenant.
 *
 *   GET /recognition/public/check?number=<string>
 *   GET /recognition/public/certificate/:token
 *
 * TODO(build lane): the generated `@academorix/api` client does not have these functions yet. When
 * it has `checkCertificate(number)` and `getCertificateByToken(token)` (and the error code
 * `rate_limited`), replace `request` below with them and delete the types in this file that the
 * generated client carries. The rules in here (normalisation, never a name for a typed number,
 * the 429 countdown, never throwing) stay.
 *
 * Rules this file keeps (design lane, privacy):
 *   - a typed number never shows a name, a group or an age band: whatever the service sends for a
 *     number, `holder` is dropped here too (defence in depth);
 *   - only the token from the QR may carry `holder.name`, exactly as printed;
 *   - an unknown or malformed number or token is `not_found` (the service answers HTTP 200 for them,
 *     and a malformed one never leaves this file);
 *   - the number and the token are never logged, never put in an error, never cached.
 *
 * No Next imports here: the node test (`scripts/__tests__/recognition-client.test.mjs`) runs this file as it
 * is. The server's door (origin, forwarded address) is `./server.function.ts`.
 */

export type CertificateStatus = "valid" | "revoked" | "not_found";

/** What the service says about a certificate (what the landing keeps of it). */
export interface CertificateAnswer {
  status: CertificateStatus;
  /** What was awarded: the kind ("Player of the Month") and the title as printed. */
  award?: { kind: string; title: string };
  /**
   * `verified` is not in the contract yet (the board shows the chip on every certificate): when the
   * service sends `false` the page hides the chip; absent means the board's drawing (shown).
   */
  academy?: { name: string; verified?: boolean };
  /** `YYYY-MM-DD`. */
  issuedOn?: string;
  /** `YYYY-MM-DD`: the day the academy withdrew it. */
  revokedOn?: string;
  /**
   * The certificate's number. Not in the contract for the token answer yet (the board shows it
   * under a QR scan): the page shows it when the service sends it. For a typed number the page
   * already knows it.
   */
  number?: string;
  /** The name as printed on the certificate. Only for an answer opened from the QR token. */
  holder?: { name: string };
}

/** The three things a check can come to. It never throws: a failure is `unavailable`. */
export type CheckOutcome =
  | { kind: "answer"; answer: CertificateAnswer }
  | { kind: "limited"; retryAfterSeconds: number }
  | { kind: "unavailable" };

/** One of the academy's prefixes, a year and a serial: `ELT-2026-0481`. Anything past 32 is unknown. */
export const NUMBER_MAX = 32;
const NUMBER_SHAPE = /^[A-Z0-9][A-Z0-9-]{1,31}$/;
/** 128 random bits, base64url: 22 characters; a little room either side. */
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{22,64}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TEXT_MAX = 160;

/** The seconds a limited visitor waits when the service sends no usable `Retry-After`. */
export const DEFAULT_RETRY_SECONDS = 300;
const RETRY_MIN = 1;
const RETRY_MAX = 3600;
export const READ_TIMEOUT_MS = 4_000;

/**
 * What a visitor typed, made comparable: trimmed and upper case. Null for anything the service
 * would call unknown without looking (empty, too long, a character outside letters, digits, hyphen).
 */
export function normaliseNumber(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim().toUpperCase();
  return NUMBER_SHAPE.test(value) ? value : null;
}

/** The token of a QR link, or null when it cannot be one. */
export function normaliseToken(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  return TOKEN_SHAPE.test(value) ? value : null;
}

/** `Retry-After` as seconds: a number of seconds or an HTTP date; clamped, with a default. */
export function retryAfterSeconds(header: string | null | undefined, now = Date.now()): number {
  const value = header?.trim();
  if (!value) return DEFAULT_RETRY_SECONDS;
  let seconds = Number.NaN;
  if (/^\d+$/.test(value)) seconds = Number(value);
  else if (/^[A-Za-z]{3},\s/.test(value)) {
    const at = Date.parse(value);
    if (!Number.isNaN(at)) seconds = Math.ceil((at - now) / 1000);
  }
  if (!Number.isFinite(seconds)) return DEFAULT_RETRY_SECONDS;
  return Math.min(RETRY_MAX, Math.max(RETRY_MIN, Math.round(seconds)));
}

const text = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, TEXT_MAX) : undefined;
const day = (v: unknown): string | undefined =>
  typeof v === "string" && DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
    ? v
    : undefined;
const record = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/**
 * Reads a service answer into the one shape the page draws, or null when it is not the contract
 * (the caller then says "not available"). `withHolder` is true only for a QR token.
 */
export function parseAnswer(body: unknown, withHolder: boolean): CertificateAnswer | null {
  const b = record(body);
  if (!b) return null;
  const status = b.status;
  if (status !== "valid" && status !== "revoked" && status !== "not_found") return null;
  if (status === "not_found") return { status };
  const award = record(b.award);
  const academy = record(b.academy);
  const awardTitle = text(award?.title);
  const academyName = text(academy?.name);
  // A found certificate with no award or academy is not the contract.
  if (!awardTitle || !academyName) return null;
  const issuedOn = day(b.issuedOn);
  const revokedOn = day(b.revokedOn);
  const holderName = withHolder ? text(record(b.holder)?.name) : undefined;
  const number = normaliseNumber(b.number);
  return {
    status,
    award: { kind: text(award?.kind) ?? "", title: awardTitle },
    academy: {
      name: academyName,
      ...(typeof academy?.verified === "boolean" ? { verified: academy.verified } : {}),
    },
    ...(number ? { number } : {}),
    ...(issuedOn ? { issuedOn } : {}),
    ...(status === "revoked" && revokedOn ? { revokedOn } : {}),
    ...(holderName ? { holder: { name: holderName } } : {}),
  };
}

export interface RecognitionDeps {
  /** The API origin (`https://api…`), no trailing slash; null when this environment has none. */
  origin: string | null;
  /** Headers that make the API count the visitor's address (never a secret of the visitor's). */
  forward?: () => Promise<Record<string, string>>;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

const NOT_FOUND: CheckOutcome = { kind: "answer", answer: { status: "not_found" } };

async function request(
  deps: RecognitionDeps,
  path: string,
  withHolder: boolean,
): Promise<CheckOutcome> {
  if (!deps.origin) return { kind: "unavailable" };
  try {
    const forwarded = deps.forward ? await deps.forward().catch(() => ({})) : {};
    const res = await (deps.fetch ?? fetch)(`${deps.origin}${path}`, {
      headers: { accept: "application/json", ...forwarded },
      // The answer is live (a revocation shows within a minute) and about one certificate.
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(deps.timeoutMs ?? READ_TIMEOUT_MS),
    });
    if (res.status === 429)
      return {
        kind: "limited",
        retryAfterSeconds: retryAfterSeconds(res.headers.get("retry-after")),
      };
    // 5xx, or 404 for the route (not deployed yet): the check is not available. An unknown
    // certificate is HTTP 200 with `not_found`, never a 404.
    if (!res.ok) return { kind: "unavailable" };
    const answer = parseAnswer(await res.json(), withHolder);
    return answer ? { kind: "answer", answer } : { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}

/** `GET /recognition/public/check?number=`: what a typed number says (never a name). */
export async function checkCertificate(
  deps: RecognitionDeps,
  number: string,
): Promise<CheckOutcome> {
  const value = normaliseNumber(number);
  if (!value) return NOT_FOUND;
  return request(deps, `/recognition/public/check?number=${encodeURIComponent(value)}`, false);
}

/** `GET /recognition/public/certificate/:token`: what the QR says, with the name as printed. */
export async function getCertificateByToken(
  deps: RecognitionDeps,
  token: string,
): Promise<CheckOutcome> {
  const value = normaliseToken(token);
  if (!value) return NOT_FOUND;
  return request(deps, `/recognition/public/certificate/${encodeURIComponent(value)}`, true);
}
