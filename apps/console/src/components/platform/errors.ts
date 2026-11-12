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
 * `permission_denied` whose message starts with this (services/lib/step-up.ts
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
