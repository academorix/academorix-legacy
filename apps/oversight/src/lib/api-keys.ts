import type { ApiKey, ApiKeyScope, ApiKeysView } from "@academorix/oversight-api";

/*
 * The rules of the API keys screen, with no React (the node test runs this file as it is): what a new key
 * may be called and given, the lifetimes offered, what a row allows and how its end and last use read.
 * The server decides; this keeps a form from asking what the contract refuses. A secret is never here:
 * it lives only in the one-time dialog (`one-time-secret.ts`).
 */

export const DAY_MS = 86_400_000;
export const NAME_MIN = 3;
export const NAME_MAX = 60;

/** A key that ends within this many days is said to end soon. */
export const SOON_DAYS = 7;

const USUAL_DAYS = [30, 90, 180, 365] as const;

/** The lifetimes offered, in days: the usual ones inside what the server allows, and never more than that. */
export function expiryChoices(maxLifetimeDays: number): number[] {
  const inside = USUAL_DAYS.filter((d) => d <= maxLifetimeDays);
  return inside.length > 0
    ? [...inside]
    : maxLifetimeDays >= 1
      ? [Math.floor(maxLifetimeDays)]
      : [];
}

/** The instant a key ends, from the server's clock (`session.now`) and a number of days; `undefined` for none. */
export function expiresAtOf(now: string, days: number | null): string | undefined {
  if (days === null) return undefined;
  return new Date(Date.parse(now) + days * DAY_MS).toISOString();
}

export type KeyProblem = "name" | "scopes" | "expires";

export function validateKey(
  input: { name: string; scopes: readonly ApiKeyScope[]; days: number | null },
  limits: { maxLifetimeDays: number },
): KeyProblem[] {
  const out: KeyProblem[] = [];
  const name = input.name.trim();
  if (name.length < NAME_MIN || name.length > NAME_MAX) out.push("name");
  if (input.scopes.length === 0) out.push("scopes");
  if (
    input.days !== null &&
    (!Number.isFinite(input.days) || input.days < 1 || input.days > limits.maxLifetimeDays)
  )
    out.push("expires");
  return out;
}

export const activeCount = (keys: readonly ApiKey[]): number =>
  keys.filter((k) => k.state === "active").length;

/** Whether the person may make a key now: they may manage keys and the active ones are below the limit. */
export function createState(view: ApiKeysView): "ok" | "limit" | "readonly" {
  if (!view.can.manage) return "readonly";
  return activeCount(view.keys) >= view.limits.maxActive ? "limit" : "ok";
}

/** What a row's menu offers: only an active key is replaced or revoked, and only by someone who manages keys. */
export function rowActions(key: ApiKey, manage: boolean): { rotate: boolean; revoke: boolean } {
  const live = manage && key.state === "active";
  return { rotate: live, revoke: live };
}

/** How a key's end reads: it never ends, ends soon, ends on a day, or has ended. */
export function endOf(key: ApiKey, now: string): "never" | "soon" | "ends" | "ended" {
  if (key.expiresAt === null) return "never";
  const left = Date.parse(key.expiresAt) - Date.parse(now);
  if (left <= 0) return "ended";
  return left <= SOON_DAYS * DAY_MS ? "soon" : "ends";
}

/** A scope as it may be ticked: only the ones the contract offers, in the contract's order. */
export function scopesIn(
  chosen: ReadonlySet<ApiKeyScope>,
  offered: readonly ApiKeyScope[],
): ApiKeyScope[] {
  return offered.filter((s) => chosen.has(s));
}
