/**
 * @file safeguarding-lead-drawer-model.ts
 * @description The safeguarding lead drawer's rules (ACA-2886, board requirements.html section C),
 * kept apart from the screen so each is tested on its own: whether the drawer names a lead or
 * changes one, which requests a Save sends (the lead, the deputy, or both), who the deputy picker
 * offers, the training filter's counts and words, and who a Change replaces once accepted.
 *
 * Purpose: pure helpers over the server's `GET /iam/safeguarding-lead` answer.
 * Boundary: never works out who may ask or who may be asked: `canNominate`, `candidates` (already
 * filtered to in-date safeguarding training) and `excluded` are the server's answers, shown as they
 * are. No React, no client: plain data in, plain data out.
 * Runtime: console (and node:test).
 * Governing contract: Linear ACA-2886; board requirements.html section C (C3, C6); ui.md 5g.4–5g.6.
 */
import type {
  SafeguardingLeadCandidate,
  SafeguardingLeadNomination,
  SafeguardingLeadPosition,
  SafeguardingLeadState,
  SafeguardingTrainingExclusion,
} from "@academorix/api";

/** "name": nobody holds the role yet. "change": someone does; a Save asks for a replacement. */
export type DrawerMode = "name" | "change";

/** Change once anyone holds the role (named here, or in Users and roles before), else Name. */
export function drawerMode(s: Pick<SafeguardingLeadState, "current" | "holderCount">): DrawerMode {
  return s.current.lead !== null || s.current.deputy !== null || s.holderCount > 0
    ? "change"
    : "name";
}

/** The academy's open requests, the lead's first (each waits for its own answer). */
export function openRequests(
  s: Pick<SafeguardingLeadState, "open" | "openDeputy">,
): SafeguardingLeadNomination[] {
  return [s.open, s.openDeputy].flatMap((r) => (r ? [r] : []));
}

/** What the person chose in the drawer (user ids), nothing chosen being null. */
export interface DrawerChoice {
  lead: string | null;
  deputy: string | null;
}

/** One request a Save sends. */
export interface DrawerSend {
  position: SafeguardingLeadPosition;
  userId: string;
}

/**
 * What Save does. Naming: the lead is required, the deputy optional. Changing: a new lead, a new
 * deputy, or both; with neither chosen the lead field is marked. The same person is never sent for
 * both seats (the deputy picker leaves the lead out; this guards a stale choice too). The lead is
 * always sent first.
 */
export type SavePlan =
  | { kind: "invalid"; error: "lead_required" | "choose_someone" }
  | { kind: "send"; sends: DrawerSend[] };

export function planSave(mode: DrawerMode, c: DrawerChoice): SavePlan {
  if (mode === "name" && !c.lead) return { kind: "invalid", error: "lead_required" };
  if (!c.lead && !c.deputy) return { kind: "invalid", error: "choose_someone" };
  const sends: DrawerSend[] = [];
  if (c.lead) sends.push({ position: "lead", userId: c.lead });
  if (c.deputy && c.deputy !== c.lead) sends.push({ position: "deputy", userId: c.deputy });
  return { kind: "send", sends };
}

/** The deputy picker offers everyone the lead picker does, except the person chosen as lead. */
export function deputyOptions(
  candidates: readonly SafeguardingLeadCandidate[],
  lead: string | null,
): SafeguardingLeadCandidate[] {
  return candidates.filter((c) => c.userId !== lead);
}

/** The training filter's counts ("3 of 9"): offered, and everyone who could otherwise be asked. */
export function trainingCounts(s: Pick<SafeguardingLeadState, "candidates" | "excluded">): {
  shown: number;
  total: number;
} {
  return { shown: s.candidates.length, total: s.candidates.length + s.excluded.length };
}

/** The catalogue key of why someone is not listed. */
export const EXCLUSION_KEYS: Readonly<Record<SafeguardingTrainingExclusion, string>> = {
  training_missing: "console.setup.requirements.lead.excluded.training_missing",
  training_expired: "console.setup.requirements.lead.excluded.training_expired",
  training_unverified: "console.setup.requirements.lead.excluded.training_unverified",
};

/**
 * Who a Change replaces once the new person accepts: the current holder of that seat, unless it is
 * the same person. Null when the seat is empty (a first deputy replaces nobody).
 */
export function replaces(
  current: SafeguardingLeadState["current"],
  position: SafeguardingLeadPosition,
  chosen: string | null,
): string | null {
  const holder = position === "lead" ? current.lead : current.deputy;
  if (!holder || !chosen || holder.userId === chosen) return null;
  return holder.name;
}
