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
 * The server's own message is shown for validation (it names the field or rule) and for
 * permission (it says which grant is missing); every other category uses the catalog copy.
 */
export function serverMessage(e: unknown, category: ErrorCategory): string | null {
  if (category !== "validation" && category !== "permission") return null;
  const m = (e as { message?: unknown } | null)?.message;
  return typeof m === "string" && m.trim() ? m : null;
}
