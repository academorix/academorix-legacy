/*
 * Season rollover (R1-81): what the server's preview says, as counts the confirmation names.
 * Pure: the server decides which teams are created and why one is skipped; this only totals.
 * Athletes on a team being created move onto the new team when eligible; athletes on a skipped
 * team stay where they are.
 */

export interface RolloverPreviewItem {
  sourceTeamId: string;
  action: "create" | "skip";
  reason: string | null;
  athletes: number;
}

export interface RolloverSummary {
  creating: number;
  skipped: number;
  /** Athletes on the teams being created (those who are eligible get a place on the new team). */
  athletesMoving: number;
  /** Athletes on skipped teams, who stay where they are. */
  athletesStaying: number;
  /** Skipped teams grouped by the server's reason, largest first. */
  skippedByReason: readonly { reason: string; teams: number; athletes: number }[];
}

export function summariseRollover(items: readonly RolloverPreviewItem[]): RolloverSummary {
  let creating = 0;
  let skipped = 0;
  let athletesMoving = 0;
  let athletesStaying = 0;
  const byReason = new Map<string, { teams: number; athletes: number }>();
  for (const i of items) {
    if (i.action === "create") {
      creating += 1;
      athletesMoving += i.athletes;
      continue;
    }
    skipped += 1;
    athletesStaying += i.athletes;
    const key = i.reason ?? "";
    const row = byReason.get(key) ?? { teams: 0, athletes: 0 };
    row.teams += 1;
    row.athletes += i.athletes;
    byReason.set(key, row);
  }
  const skippedByReason = [...byReason.entries()]
    .map(([reason, v]) => ({ reason, ...v }))
    .sort((a, b) => b.teams - a.teams || a.reason.localeCompare(b.reason));
  return { creating, skipped, athletesMoving, athletesStaying, skippedByReason };
}
