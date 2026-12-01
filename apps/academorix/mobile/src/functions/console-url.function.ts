import { APP_ENV } from "./config.function";

/*
 * The web console's origin, for "Continue in the console" (spec 045 criterion 4.7). Build-time
 * `EXPO_PUBLIC_CONSOLE_URL` wins; otherwise production is console.academorix.com (app. was retired on 25 Nov and only 301s there), staging
 * staging.console.academorix.com (apps/academorix/help/src/internal/runbooks/staging.md), development the local Vite server.
 */
const ORIGIN =
  process.env.EXPO_PUBLIC_CONSOLE_URL ??
  (APP_ENV === "production"
    ? "https://console.academorix.com"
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
 * Console path per target, from `apps/academorix/console/src/app/router.tsx`.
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

/** The console path for a record, `:id` filled and encoded. */
export const consolePath = (target: ConsoleTarget): string =>
  CONSOLE_PATHS[target.kind].replace(":id", encodeURIComponent(target.id));

/**
 * The console's `/handoff` page for a one-time token (spec 054 OD-4, row 4.39). Token and
 * destination ride in the fragment: a browser never sends it to a server, a log or a Referer.
 */
export function handoffLink(target: ConsoleTarget, token: string): string | null {
  const url = consoleUrl("/handoff");
  if (!url) return null;
  const hash = new URLSearchParams({ token, to: consolePath(target) });
  return `${url}#${hash.toString()}`;
}

/**
 * The console URL for a record plus `?workspace=<slug>`, so the console opens the same academy.
 * The workspace is only a hint: the console checks it against the person's memberships.
 */
export function consoleLink(target: ConsoleTarget, workspaceSlug: string): string | null {
  const url = consoleUrl(consolePath(target));
  if (!url) return null;
  const u = new URL(url);
  u.searchParams.set("workspace", workspaceSlug);
  return u.toString();
}

/**
 * The console's self-serve sign-up (`apps/academorix/console/src/app/router.tsx`, path `sign-up`): "Create
 * your academy" on the welcome and sign-in screens opens it in the in-app browser until a native
 * onboarding exists. Built from the same origin as every other console link, never a fixed host.
 */
export const CONSOLE_SIGNUP_PATH = "/sign-up";

export function consoleSignupUrl(): string | null {
  return consoleUrl(CONSOLE_SIGNUP_PATH);
}
