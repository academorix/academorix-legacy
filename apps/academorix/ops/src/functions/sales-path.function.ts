import type { OperatorLead } from "@academorix/api";

import { NAV_ITEMS } from "./nav.function.ts";

/*
 * The Ops sales path (R1-32a, board OpsSalesMap), pure: the nine steps from a lead to a live
 * academy, where each one lives in Ops and what moves by itself. A step names the navigation item
 * that holds it; while that page has not shipped (the sales board, the calculator, proposals and
 * demos are their own rows of R1-32), the step says so instead of linking nowhere, and it links
 * by itself the day the item joins `lib/nav.ts`. Capability gating is presentation only: a step
 * whose page needs a roster capability the operator lacks shows the page's name without a link.
 */

export type SalesPhase = "selling" | "starting";

export type SalesStepId =
  | "leadForm"
  | "qualify"
  | "calculator"
  | "proposal"
  | "demo"
  | "won"
  | "createAcademy"
  | "onboarding"
  | "support";

export interface SalesStep {
  id: SalesStepId;
  /** 1 to 9, as the board numbers them. */
  n: number;
  phase: SalesPhase;
  /** The navigation item (`lib/nav.ts` id) whose page holds the step. */
  navId: string;
}

/** The nine steps in order. Selling is 1 to 5; starting is 6 to 9. */
export const SALES_PATH: readonly SalesStep[] = [
  { id: "leadForm", n: 1, phase: "selling", navId: "leads" },
  { id: "qualify", n: 2, phase: "selling", navId: "pipeline" },
  { id: "calculator", n: 3, phase: "selling", navId: "calculator" },
  { id: "proposal", n: 4, phase: "selling", navId: "proposals" },
  { id: "demo", n: 5, phase: "selling", navId: "demos" },
  { id: "won", n: 6, phase: "starting", navId: "pipeline" },
  { id: "createAcademy", n: 7, phase: "starting", navId: "invites" },
  { id: "onboarding", n: 8, phase: "starting", navId: "tenants" },
  { id: "support", n: 9, phase: "starting", navId: "tickets" },
];

/** The steps of one phase, in order. */
export const stepsOf = (phase: SalesPhase): readonly SalesStep[] =>
  SALES_PATH.filter((s) => s.phase === phase);

/**
 * Where a step's page is for this operator: `open` with its address; `locked` when the page needs
 * a roster capability the operator lacks (the name is still shown); `notYet` while the page has
 * not shipped in Ops.
 */
export type StepPlace =
  | { state: "open"; to: string }
  | { state: "locked"; cap: string }
  | { state: "notYet" };

export function stepPlace(step: SalesStep, caps: readonly string[] | undefined): StepPlace {
  const item = NAV_ITEMS.find((i) => i.id === step.navId);
  if (!item) return { state: "notYet" };
  if (item.cap && !(caps ?? []).includes(item.cap)) return { state: "locked", cap: item.cap };
  return { state: "open", to: item.to };
}

/**
 * The live figure a step can show from the leads Ops already reads: the open leads on the lead
 * form, and the academies still setting up on onboarding. Other steps have no figure yet (their
 * records arrive with their pages). Counts only.
 */
export function stepFigure(
  step: SalesStep,
  leads: readonly OperatorLead[] | undefined,
): number | null {
  if (!leads) return null;
  if (step.id === "leadForm") return leads.length;
  if (step.id === "onboarding") return leads.filter((l) => l.stage === "setup").length;
  return null;
}
