import type { PlacementOption, RegistrationView } from "@academorix/api";

/*
 * What a reviewer checks before deciding on a registration, worked out from what the server
 * returned (the request, the teams of the programme, a possible duplicate). Nothing here is
 * invented: a check the data cannot answer is left out. `blocked` stops "Accept" until the
 * reviewer overrides it; `review` asks for a look and does not stop anything.
 */
export type ReviewCheckId = "duplicate" | "age" | "place" | "plan" | "medical" | "account";
export type ReviewCheckStatus = "ok" | "review" | "blocked";

export interface ReviewCheck {
  id: ReviewCheckId;
  status: ReviewCheckStatus;
}

export interface ReviewInput {
  registration: Pick<RegistrationView, "guardian" | "child">;
  placements: readonly Pick<PlacementOption, "teamId" | "free" | "eligible" | "plan">[];
  duplicateOf: { id: string; name: string } | null;
}

/** The checks for the team the reviewer has picked (`null` while no team is picked). */
export function reviewChecks(
  input: ReviewInput,
  chosenTeamId: string | null,
  ageOverride: boolean,
): readonly ReviewCheck[] {
  const out: ReviewCheck[] = [];
  out.push({ id: "duplicate", status: input.duplicateOf ? "review" : "ok" });
  const chosen = input.placements.find((p) => p.teamId === chosenTeamId) ?? null;
  if (chosen) {
    out.push({ id: "age", status: chosen.eligible ? "ok" : ageOverride ? "review" : "blocked" });
    out.push({ id: "place", status: chosen.free > 0 ? "ok" : "review" });
    out.push({ id: "plan", status: chosen.plan ? "ok" : "review" });
  }
  out.push({
    id: "medical",
    status: input.registration.child.medicalNotes?.trim() ? "review" : "ok",
  });
  out.push({ id: "account", status: input.registration.guardian.userId ? "ok" : "review" });
  return out;
}

/** How many checks need a look, and whether any stops the accept. */
export function reviewSummary(checks: readonly ReviewCheck[]): {
  review: number;
  blocked: number;
  allClear: boolean;
} {
  const review = checks.filter((c) => c.status === "review").length;
  const blocked = checks.filter((c) => c.status === "blocked").length;
  return { review, blocked, allClear: review === 0 && blocked === 0 };
}
