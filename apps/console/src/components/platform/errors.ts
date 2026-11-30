/*
 * One error vocabulary for the console (spec 051 D10, plan §84): every failure is one of eight
 * categories, each with its own sentence and its own next step. `ErrorState` (inline) and
 * `notify.apiError` (toast) both read it, so a failure says the same thing wherever it shows.
 * Pure (duck-typed, no imports) so `scripts/*.test.mjs` can run it.
 */

export type ErrorCategory =
  | "validation"
  | "permission"
  | "network"
  | "conflict"
  | "server"
  | "not_found"
  | "expired"
  | "integration"
  | "unavailable";

/** What the person can do about it. */
export type ErrorAction = "retry" | "reload" | "signIn" | "settings" | "none";

const BY_CODE: Readonly<Record<string, ErrorCategory>> = {
  invalid_argument: "validation",
  failed_precondition: "validation",
  permission_denied: "permission",
  unauthenticated: "expired",
  not_found: "not_found",
  aborted: "conflict",
  resource_exhausted: "server",
  unavailable: "network",
};

const BY_STATUS: Readonly<Record<number, ErrorCategory>> = {
  400: "validation",
  401: "expired",
  403: "permission",
  404: "not_found",
  409: "conflict",
  412: "validation",
  422: "validation",
  424: "integration",
  502: "integration",
  503: "network",
};

export const ACTION: Readonly<Record<ErrorCategory, ErrorAction>> = {
  validation: "none",
  permission: "none",
  network: "retry",
  conflict: "reload",
  server: "retry",
  not_found: "none",
  expired: "signIn",
  integration: "settings",
  unavailable: "none",
};

export const ERROR_CATEGORIES = Object.keys(ACTION) as ErrorCategory[];

interface Shape {
  code?: unknown;
  statusCode?: unknown;
  notAvailable?: unknown;
  integration?: unknown;
  name?: unknown;
}

/** Classify anything thrown by the API client, Refine or the browser. */
export function classifyError(e: unknown): ErrorCategory {
  if (typeof e !== "object" || e === null) return "server";
  const x = e as Shape;
  // NotAvailableError (@academorix/api) carries code "unavailable" too: the name tells them apart.
  if (x.notAvailable === true || x.name === "NotAvailableError") return "unavailable";
  if (x.integration === true) return "integration";
  if (typeof x.code === "string" && BY_CODE[x.code]) return BY_CODE[x.code]!;
  if (typeof x.statusCode === "number" && BY_STATUS[x.statusCode]) return BY_STATUS[x.statusCode]!;
  if (x.name === "TypeError" || x.name === "NetworkError") return "network";
  return "server";
}

/**
 * The server's refusal of a money moment for an account without a second factor (row 20.7):
 * `permission_denied` whose message starts with this (services/platform/service-kit/step-up.ts
 * `SECOND_FACTOR_ENROLMENT_REQUIRED`). The console answers with the enrolment prompt
 * (`openSecurityPrompt`), never the generic permission copy.
 */
export const SECOND_FACTOR_REQUIRED_PREFIX = "second factor required";

export function isSecondFactorRequired(e: unknown): boolean {
  if (typeof e !== "object" || e === null) return false;
  const x = e as { code?: unknown; statusCode?: unknown; message?: unknown };
  const denied = x.code === "permission_denied" || x.statusCode === 403;
  return (
    denied && typeof x.message === "string" && x.message.startsWith(SECOND_FACTOR_REQUIRED_PREFIX)
  );
}

/**
 * The error's own message is shown for validation (it names the field or rule), for
 * permission (it says which grant is missing) and for unavailable (NotAvailableError says which
 * service is switched off, and why); every other category uses the catalog copy.
 */
export function serverMessage(e: unknown, category: ErrorCategory): string | null {
  if (category !== "validation" && category !== "permission" && category !== "unavailable")
    return null;
  const m = (e as { message?: unknown } | null)?.message;
  return typeof m === "string" && m.trim() ? m : null;
}

/** The switched-off Encore service a NotAvailableError names (its copy is `console.error.unavailable.<service>`). */
export function unavailableService(e: unknown): string | null {
  const s = (e as { service?: unknown } | null)?.service;
  return classifyError(e) === "unavailable" && typeof s === "string" && s ? s : null;
}

/**
 * The stable machine code of a failed request (backlog K1), or null: `HttpApiError.errorCode`,
 * which @academorix/api reads from the error's details. A 429 that carries none is the shared rate
 * limit (`rate_limited`): a typed endpoint's 429 body does not always survive to the client.
 */
export function stableCodeOf(e: unknown): string | null {
  if (typeof e !== "object" || e === null) return null;
  const x = e as { errorCode?: unknown; status?: unknown; statusCode?: unknown };
  if (typeof x.errorCode === "string" && /^[a-z][a-z0-9_]*$/.test(x.errorCode)) return x.errorCode;
  if (x.status === 429 || x.statusCode === 429) return "rate_limited";
  return null;
}

/** The stable codes of a job refused while another holds its file or scope (V3). */
export const JOB_CONFLICT_CODES = ["job_already_running", "job_scope_locked"] as const;

/**
 * A refusal because another background job runs (V3): its code, and the running job's id when it
 * is the caller's own (the server sends it in `details` as the `jobId` field only then), so the
 * console can open it in the jobs centre. Null for any other error.
 */
export function runningJobOf(
  e: unknown,
): { code: (typeof JOB_CONFLICT_CODES)[number]; jobId: string | null } | null {
  const code = stableCodeOf(e);
  if (!code || !(JOB_CONFLICT_CODES as readonly string[]).includes(code)) return null;
  const details = (e as { details?: unknown }).details;
  const field = Array.isArray(details)
    ? (details as { field?: unknown; message?: unknown }[]).find((d) => d?.field === "jobId")
    : undefined;
  const id = typeof field?.message === "string" ? field.message : "";
  return {
    code: code as (typeof JOB_CONFLICT_CODES)[number],
    jobId: /^bgj_[0-9a-z]+$/.test(id) ? id : null,
  };
}

/** Looks a catalogue key up; answers `fallback` when the current language has no entry. */
export type ErrorTranslate = (key: string, fallback: string) => string;

/**
 * The catalogue sentence for the error's stable code (`error.code.<code>`), or null when the error
 * has no code or the catalogue has no entry for it (the caller then uses the server's words).
 */
export function stableCodeSentence(e: unknown, translate: ErrorTranslate): string | null {
  const code = stableCodeOf(e);
  if (!code) return null;
  const text = translate(`error.code.${code}`, "");
  return text.trim() ? text : null;
}

/** English copy per category, for when the catalogue has no entry. */
export const CATEGORY_FALLBACK: Readonly<Record<ErrorCategory, string>> = {
  validation: "Check the highlighted details and try again.",
  permission: "Your role can't make this change.",
  network: "We couldn't reach the server. Check your connection and try again.",
  conflict: "This record changed while you were working — reload and try again.",
  server: "Something went wrong on our side. Try again in a moment.",
  not_found: "This record no longer exists.",
  expired: "Your session ended. Sign in again to continue.",
  integration: "A connected service didn't respond. Check the integration's settings.",
  unavailable: "This feature is switched off for your academy.",
};

/**
 * Stable codes whose server message is more specific than the catalogue's sentence: the generic
 * `invalid_input` carries the field and rule ("startsAt must be an ISO date-time like …"), and
 * `invalid_id` names the record kind. Their catalogue text is the fallback for an empty message.
 * (`invalid_date`'s server message names no field, so its translated sentence stays first.)
 */
const SERVER_WORDS_FIRST: ReadonlySet<string> = new Set(["invalid_input", "invalid_id"]);

/**
 * One sentence for a failed request, in this order: the catalogue's text for its stable code
 * (`error.code.<code>`; for `SERVER_WORDS_FIRST` codes the server's words come first), a
 * switched-off service's copy, the server's own words (validation, permission, unavailable), else
 * the category's copy.
 */
export function failureSentence(
  e: unknown,
  category: ErrorCategory,
  translate: ErrorTranslate,
): string {
  const own = serverMessage(e, category);
  const code = stableCodeOf(e);
  if (own && code && SERVER_WORDS_FIRST.has(code)) return own;
  const coded = stableCodeSentence(e, translate);
  if (coded) return coded;
  const service = unavailableService(e);
  if (service)
    return translate(`console.error.unavailable.${service}`, own ?? CATEGORY_FALLBACK.unavailable);
  return own ?? translate(`console.error.${category}.body`, CATEGORY_FALLBACK[category]);
}

/** Passthrough for a single field detail (future server message codes will translate here). */
export function fieldMessage(detail: { field: string; message: string }): string {
  return detail.message;
}

/** The backend's field-level problems (`ApiError.details`) as `{ field: message }`; first one per field wins. */
export function fieldErrorsOf(e: unknown): Record<string, string> {
  const details = (e as { details?: unknown } | null)?.details;
  const out: Record<string, string> = {};
  if (!Array.isArray(details)) return out;
  for (const d of details as { field?: unknown; message?: unknown }[]) {
    if (
      typeof d?.field === "string" &&
      d.field &&
      typeof d.message === "string" &&
      !(d.field in out)
    )
      out[d.field] = fieldMessage({ field: d.field, message: d.message });
  }
  return out;
}

/** Whether a server field path ("guardians.0.email", "athlete.firstName") names the form field `name`. */
export const fieldMatches = (path: string, name: string): boolean =>
  path === name || path.endsWith(`.${name}`);

/** Split server field errors into those a form can show on `names` and those it cannot. */
export function mapFieldErrors(
  all: Readonly<Record<string, string>>,
  names: readonly string[],
): { mapped: Record<string, string>; rest: string[] } {
  const mapped: Record<string, string> = {};
  const rest: string[] = [];
  for (const [path, message] of Object.entries(all)) {
    const name = names.find((n) => fieldMatches(path, n));
    if (name && !(name in mapped)) mapped[name] = message;
    else rest.push(message);
  }
  return { mapped, rest };
}

// The failure of the write a form just submitted, handed from the `useResource` wrappers (which
// toast and resolve false) to the form that must mark its fields. Read once, right after submit.
let lastFieldErrors: Record<string, string> = {};
export const rememberFieldErrors = (e: unknown): void => {
  lastFieldErrors = fieldErrorsOf(e);
};
export const takeFieldErrors = (): Record<string, string> => {
  const out = lastFieldErrors;
  lastFieldErrors = {};
  return out;
};

/**
 * The money refusals that carry a service's own stable code in their details (commerce /
 * tenancy `withDetails({ code })`). The console words each one itself (`console.money.error.*`)
 * instead of the server's English sentence.
 */
export const MONEY_ERROR_CODES = [
  "refund_destination_exceeds_paid",
  "connect_account_already_linked",
  "connect_country_unavailable",
  "invoicing_entity_incomplete",
  "instalments_unavailable",
  "payment_settled_order",
  "payment_already_refunded",
  "payment_unconfirmed",
] as const;
export type MoneyErrorCode = (typeof MONEY_ERROR_CODES)[number];

/** The stable money code on an error from the API client, or null. Duck-typed (pure). */
export function moneyErrorCode(e: unknown): MoneyErrorCode | null {
  const extra = (e as { extra?: unknown } | null)?.extra;
  const code = extra && typeof extra === "object" ? (extra as { code?: unknown }).code : undefined;
  return typeof code === "string" && (MONEY_ERROR_CODES as readonly string[]).includes(code)
    ? (code as MoneyErrorCode)
    : null;
}

/**
 * What an `invoicing_entity_incomplete` refusal says is missing, as stable ids. The server sends
 * the ids (`legalName`, `address`, `taxNumber`); older servers sent English words, still read.
 */
export function entityMissing(e: unknown): ("legalName" | "address" | "taxNumber")[] {
  const extra = (e as { extra?: unknown } | null)?.extra;
  const list = extra && typeof extra === "object" ? (extra as { missing?: unknown }).missing : null;
  if (!Array.isArray(list)) return [];
  const out: ("legalName" | "address" | "taxNumber")[] = [];
  for (const m of list) {
    if (typeof m !== "string") continue;
    if (m === "legalName" || m === "address" || m === "taxNumber") out.push(m);
    else if (m.includes("legal name")) out.push("legalName");
    else if (m.includes("address")) out.push("address");
    else if (m.includes("tax number")) out.push("taxNumber");
  }
  return out;
}
