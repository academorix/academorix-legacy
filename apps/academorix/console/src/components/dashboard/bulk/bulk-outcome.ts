/*
 * Bulk outcomes, the pure half: a bulk team edit answers per team (changed, already that value,
 * not found, refused), and a confirm dialog names a few of the people a message reaches. Kept free
 * of React and the API client so `bulk-outcome.test.ts` pins it.
 */

export type TeamEditOutcome = "updated" | "unchanged" | "not_found" | "refused";

/** One team's answer from `PUT /tenancy/teams/bulk-edit`. */
export interface TeamEditResult {
  teamId: string;
  outcome: TeamEditOutcome;
  /** The server's reason for a refusal, safe to show. */
  reason: string | null;
}

export interface TeamEditFailure {
  teamId: string;
  /** The team's name, or null when the list does not know it (never the raw id). */
  name: string | null;
  kind: "notFound" | "refused";
}

export interface TeamEditSummary {
  updated: number;
  /** Teams that already had that value: nothing to change, nothing wrong. */
  unchanged: number;
  failed: TeamEditFailure[];
}

/** The answer as counts and the teams not changed, named from `nameOf` (null when unknown). */
export function summariseTeamEdit(
  results: readonly TeamEditResult[],
  nameOf: (teamId: string) => string | undefined,
): TeamEditSummary {
  const failed: TeamEditFailure[] = [];
  let updated = 0;
  let unchanged = 0;
  for (const r of results) {
    if (r.outcome === "updated") updated++;
    else if (r.outcome === "unchanged") unchanged++;
    else
      failed.push({
        teamId: r.teamId,
        name: nameOf(r.teamId) ?? null,
        kind: r.outcome === "not_found" ? "notFound" : "refused",
      });
  }
  return { updated, unchanged, failed };
}

/**
 * One line per team not changed, in translated words only. The server's `reason` is English text
 * and is not shown until the answer carries a reason code the catalogue words; the outcome decides
 * the sentence. `line` joins the team and the reason (the locale owns the punctuation) and
 * `unknownTeam` stands in for a team the list does not know.
 */
export function failureLines(
  failed: readonly TeamEditFailure[],
  say: {
    notFound: string;
    refused: string;
    unknownTeam: string;
    line: (team: string, reason: string) => string;
  },
): string[] {
  return failed.map((f) =>
    say.line(f.name ?? say.unknownTeam, f.kind === "notFound" ? say.notFound : say.refused),
  );
}

/** How many names a confirm dialog lists before "and N more": a short line, not the whole list. */
export const NAMES_SHOWN = 3;

/** The first few labels and how many are left out. */
export function nameList(labels: readonly string[], shown = NAMES_SHOWN) {
  return { names: labels.slice(0, shown), more: Math.max(labels.length - shown, 0) };
}
