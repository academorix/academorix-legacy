/*
 * Stable error codes as the API sweep reads them (backlog K1). Encore's top-level `code`
 * (`not_found`, `invalid_argument` …) is always present and says nothing about whether the service
 * named the refusal; the stable code rides in `details.fields` as `{ field: "code", message:
 * <snake_case code> }` (services/platform/service-kit/errors.ts `withCode`), which is where the console's
 * `HttpApiError.errorCode` reads it (packages/academorix/api/src/core/http/errors.ts). Dependency-free so
 * `node --test` can load it (error-code.unit.mjs).
 */

/** The pseudo field that carries the stable code (`ERROR_CODE_FIELD` in @academorix/domain). */
export const ERROR_CODE_FIELD = "code";

const SNAKE = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;

/** The stable code in an Encore error body (`{ code, message, details }`), if there is one. */
export function stableErrorCode(body: unknown): string | undefined {
  if (!body || typeof body !== "object") return undefined;
  const details = (body as { details?: unknown }).details;
  const list = Array.isArray(details)
    ? details
    : details &&
        typeof details === "object" &&
        Array.isArray((details as { fields?: unknown }).fields)
      ? (details as { fields: unknown[] }).fields
      : [];
  for (const d of list) {
    if (!d || typeof d !== "object") continue;
    const f = d as { field?: unknown; message?: unknown };
    if (f.field === ERROR_CODE_FIELD && typeof f.message === "string" && SNAKE.test(f.message))
      return f.message;
  }
  return undefined;
}

/*
 * Refusals the Encore runtime writes itself while decoding a request, before any handler (or
 * middleware) runs: a service cannot attach a code to them, so the sweep does not count them as a
 * missing stable code. Matched on the runtime's fixed public wording (Encore 1.58); anything else
 * without a code is a gap.
 */
const DECODE_REJECTION =
  /^(unable to decode (request body|query string|path param)|unable to read request body|invalid path (parameter|segment)|missing field in request payload|unsupported type in request payload|invalid request data type)/i;

/** True when an error body is the Encore runtime's own request-decoding refusal. */
export function isDecodeRejection(body: unknown): boolean {
  const m = body && typeof body === "object" ? (body as { message?: unknown }).message : undefined;
  return typeof m === "string" && DECODE_REJECTION.test(m.trim());
}

/** The runtime's refusal of a plain request to a streaming (WebSocket) endpoint (Encore 1.58). */
const UPGRADE_REJECTION = /^connection header did not include 'upgrade'/i;

/**
 * True when no handler named the refusal because none ran: the runtime's decoding refusals, its
 * refusal of a plain GET to a streaming endpoint, and an answer that is not an Encore error object
 * at all (an empty body: the HTTP layer refusing an oversized request line before Encore routes
 * it). Every error a handler throws reaches the client as `{ code, message, details }`.
 */
export function isRuntimeRejection(body: unknown): boolean {
  if (!body || typeof body !== "object" || Array.isArray(body)) return true;
  const { code, message } = body as { code?: unknown; message?: unknown };
  if (typeof code !== "string") return true;
  if (isDecodeRejection(body)) return true;
  return typeof message === "string" && UPGRADE_REJECTION.test(message.trim());
}

/** One known gap: `<service> <METHOD> <path> [<check>] <variant>`. */
export function gapKey(g: {
  service: string;
  method: string;
  path: string;
  check: string;
  variant: string;
}): string {
  return `${g.service} ${g.method} ${g.path} [${g.check}] ${g.variant}`;
}

export interface Baseline {
  about: string;
  gaps: string[];
}

/** Parse the committed baseline; a missing or unreadable file is an empty one. */
export function parseBaseline(text: string | null): Set<string> {
  if (!text) return new Set();
  try {
    const b = JSON.parse(text) as Partial<Baseline>;
    return new Set(Array.isArray(b.gaps) ? b.gaps.filter((g) => typeof g === "string") : []);
  } catch {
    return new Set();
  }
}

/**
 * The baseline after a run: the gaps seen, plus the old entries the run did not cover (a service
 * outside `API_SWEEP_SERVICE`, or a write when `API_SWEEP_WRITES=0`), sorted and de-duplicated.
 */
export function mergeBaseline(
  old: Iterable<string>,
  seen: Iterable<string>,
  covered: (key: string) => boolean,
): string[] {
  const out = new Set<string>(seen);
  for (const k of old) if (!covered(k)) out.add(k);
  return [...out].sort();
}

/** Whether a gap key belongs to this run's scope. */
export function inScope(
  key: string,
  scope: { services: readonly string[] | null; writes: boolean },
): boolean {
  const [service, method] = key.split(" ");
  if (scope.services && !scope.services.includes(service ?? "")) return false;
  if (!scope.writes && method !== "GET") return false;
  return true;
}
