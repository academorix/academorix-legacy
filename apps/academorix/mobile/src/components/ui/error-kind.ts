import { isApiError } from "@academorix/api";

/**
 * apps/academorix/docs/src/internal/standards/ui.md section 5 (what, why, action): a failed load says what did not load (the
 * screen's own title), then ONE of three shared descriptions chosen by the kind of failure, then the
 * action. Pure, so the choice is unit-tested.
 *
 * - `network`: no connection, or the request never reached the server. Description + Try again.
 * - `server`: the server failed or timed out (everything else). Description + Try again.
 * - `forbidden`: not allowed. Description, no Try again (it would fail again), a way back.
 * - `notFound`: gone or never shared. Description, no Try again, a way back.
 */
export type ErrorKind = "network" | "server" | "forbidden" | "notFound";

/** A request that never got an answer: the fetch itself failed (React Native and web wordings). */
const NETWORK_FAILURE = /network request failed|failed to fetch|network error|load failed/i;

export function errorKind(error: unknown, online: boolean): ErrorKind {
  if (!online) return "network";
  if (isApiError(error, "permission_denied") || isApiError(error, "unauthenticated"))
    return "forbidden";
  if (isApiError(error, "not_found")) return "notFound";
  if (!isApiError(error) && error instanceof Error && NETWORK_FAILURE.test(error.message))
    return "network";
  return "server";
}

export interface ErrorCopy {
  /** The shared description (catalogue key). */
  descriptionKey:
    | "mobile.queryState.error.network"
    | "mobile.queryState.error.server"
    | "mobile.queryState.error.forbidden"
    | "mobile.queryState.error.gone";
  /** `retry`: the "Try again" button; `back`: the way back (never both). */
  action: "retry" | "back";
}

export const ERROR_COPY: Record<ErrorKind, ErrorCopy> = {
  network: { descriptionKey: "mobile.queryState.error.network", action: "retry" },
  server: { descriptionKey: "mobile.queryState.error.server", action: "retry" },
  forbidden: { descriptionKey: "mobile.queryState.error.forbidden", action: "back" },
  notFound: { descriptionKey: "mobile.queryState.error.gone", action: "back" },
};
