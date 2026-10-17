import { APP_ENV } from "./config";

/*
 * The web console's origin, for "Continue in the console" (spec 045 criterion 4.7). Build-time
 * `EXPO_PUBLIC_CONSOLE_URL` wins; otherwise production is app.academorix.com (ADR 0014), staging
 * staging.console.academorix.com (docs/staging.md), development the local Vite server.
 */
const ORIGIN =
  process.env.EXPO_PUBLIC_CONSOLE_URL ??
  (APP_ENV === "production"
    ? "https://app.academorix.com"
    : APP_ENV === "staging"
      ? "https://staging.console.academorix.com"
      : "http://localhost:3200");

export function consoleUrl(path: string): string | null {
  try {
    return new URL(path, ORIGIN).toString();
  } catch {
    return null;
  }
}

/** A console record the phone hands off to (spec 054 D12). */
export type ConsoleTargetKind =
  | "athlete"
  | "family"
  | "invoice"
  | "order"
  | "refund"
  | "expense"
  | "incident"
  | "medical"
  | "registration"
  | "approval"
  | "transfer"
  | "event";

export interface ConsoleTarget {
  kind: ConsoleTargetKind;
  /** Public prefixed id; replaces `:id` in the path. */
  id: string;
}

/**
 * Console path per target, from `apps/console/src/app/router.tsx`.
 * `scripts/check-console-paths.mjs` fails when a path stops resolving; move both in one PR.
 */
export const CONSOLE_PATHS: Record<ConsoleTargetKind, string> = {
  athlete: "/people/athletes/:id",
  family: "/people/guardians/:id",
  invoice: "/finance/invoices?invoice=:id",
  order: "/commerce/orders/:id",
  refund: "/commerce/refunds?refund=:id",
  expense: "/finance/expenses/:id",
  incident: "/health/incidents/:id",
  medical: "/health/medical?athlete=:id",
  registration: "/enrollment/registrations/:id",
  approval: "/front-desk/approvals?id=:id",
  transfer: "/people/athletes/:id/transfer",
  event: "/schedule/events/:id",
};

/**
 * The console URL for a record plus `?workspace=<slug>`, so the console opens the same academy.
 * The workspace is only a hint: the console checks it against the person's memberships.
 */
export function consoleLink(target: ConsoleTarget, workspaceSlug: string): string | null {
  const url = consoleUrl(CONSOLE_PATHS[target.kind].replace(":id", encodeURIComponent(target.id)));
  if (!url) return null;
  const u = new URL(url);
  u.searchParams.set("workspace", workspaceSlug);
  return u.toString();
}
