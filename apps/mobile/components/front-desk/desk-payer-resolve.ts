import type { Id } from "@academorix/domain";

/*
 * Which payer the desk payment screen shows (M17). The walk-in screen hands the chosen person over as
 * route params (`payerUserId`, plus `name` for the server's search). The id is checked against the
 * server's own payer list (a link cannot put a made-up name on the card), so three things can go wrong
 * and none of them may end as a silent empty picker:
 *   - the list is still loading     -> `loading` (a skeleton, not the picker);
 *   - the list came back without it -> `notice` "not-listed" (an explicit message, picker below);
 *   - the list failed to load       -> `notice` "lookup-failed" (an explicit message, picker below).
 * A payer picked on this screen always wins over the route; "Change payer" (a cleared pick) turns the
 * route off for good. Pure: no hook, no request. The server still decides what a payer may be billed.
 */

export interface PayerChoice {
  id: Id<"user">;
  name: string;
}

export interface PayerRow {
  userId: Id<"user">;
  name: string;
}

export interface PayerLookup {
  data: readonly PayerRow[] | undefined;
  isError: boolean;
}

export type PayerResolution =
  | { state: "picker" }
  | { state: "loading" }
  | { state: "selected"; payer: PayerChoice; from: "pick" | "route" }
  | { state: "notice"; reason: "not-listed" | "lookup-failed" };

/** The first non-empty value of a route param (expo-router can hand over an array). */
export function routeParam(v: string | string[] | undefined): string | undefined {
  const first = Array.isArray(v) ? v[0] : v;
  const trimmed = first?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * `picked`: undefined = nothing picked on this screen yet, null = the staff member cleared it,
 * otherwise their pick.
 */
export function resolveDeskPayer(input: {
  routePayerId: string | undefined;
  picked: PayerChoice | null | undefined;
  lookup: PayerLookup;
}): PayerResolution {
  const { routePayerId, picked, lookup } = input;
  if (picked !== undefined) {
    return picked ? { state: "selected", payer: picked, from: "pick" } : { state: "picker" };
  }
  if (!routePayerId) return { state: "picker" };
  if (lookup.data) {
    const row = lookup.data.find((p) => p.userId === routePayerId);
    return row
      ? { state: "selected", payer: { id: row.userId, name: row.name }, from: "route" }
      : { state: "notice", reason: "not-listed" };
  }
  return lookup.isError ? { state: "notice", reason: "lookup-failed" } : { state: "loading" };
}
