/**
 * The internal audit entry of a medical list read (ACA-3500 f6, CTO 3 Dec ~08:30Z).
 *
 * `teamMedicalStatus` and `medicalRoster` show status words only (CTO ruling R1), so a list is not
 * a read of a child's record: no `record.viewed` per athlete and no family line (f4). It still
 * leaves ONE internal entry per read (`recordAudit` with `medical_status_list.viewed`): who read
 * (the actor, from AuthData), which list, the team or the roster's reach, how many athletes it
 * showed, and when (the event's own time). Nothing else: no athlete on the target, no name, no id
 * list, no search text (the roster's `q` can be a child's name). The family access log projects
 * only record reads, exports and edits that name an athlete, so this entry never reaches it.
 */
import type { AuditInput } from "#lib/audit";

/** The two medical lists. */
export type MedicalList = "team_status" | "roster";

/**
 * Whose athletes the list covered: one team, every athlete in the caller's academy (console
 * staff), or the teams the caller coaches.
 */
export type ListReach = "team" | "all" | "coached";

/** What the entry is built from. Athletes are counted, never carried. */
export interface ListReadInput {
  list: MedicalList;
  /** The team the list was read for (team status, or a roster filtered to one team); else null. */
  team: { teamId: string; teamName: string | null; teamPath: string | null } | null;
  /** Only read when `team` is null: the roster's reach. */
  reach: Exclude<ListReach, "team">;
  /** The node of an entry with no team: the caller's academy root. */
  academyRoot: string;
  /** The rows the reader got back. */
  athleteCount: number;
}

/** The fields an entry's `changes` carries; a test holds the entry to exactly these. */
export const LIST_READ_FIELDS = ["list", "reach", "athletes"] as const;

/** One `medical_status_list.viewed` entry for one list read. */
export function listReadAudit(r: ListReadInput): AuditInput {
  const reach: ListReach = r.team ? "team" : r.reach;
  const changes: AuditInput["changes"] = [
    { field: "list", after: r.list, class: "internal" },
    { field: "reach", after: reach, class: "internal" },
    { field: "athletes", after: Math.max(0, Math.trunc(r.athleteCount)), class: "internal" },
  ];
  if (r.team)
    return {
      action: "medical_status_list.viewed",
      scopePath: r.team.teamPath ?? r.academyRoot,
      target: { type: "team", id: r.team.teamId, label: r.team.teamName },
      changes,
    };
  return {
    action: "medical_status_list.viewed",
    scopePath: r.academyRoot,
    target: {
      type: "scope",
      id: r.academyRoot || "academy",
      label: reach === "all" ? "All athletes" : "Coached teams",
    },
    changes,
  };
}
