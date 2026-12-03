import type { CredentialBoard } from "@academorix/api";

/*
 * ACA-3192 (CTO 3 Dec): the Staff credentials board tells a narrowed reader whose staff they see.
 * The level is the server's answer (`CredentialBoard.scope`, from the caller's own grants and the
 * same root test that narrows the rows), never worked out here from a role or a grant (AGENTS.md
 * rule 5):
 * - `node` (a branch manager or front desk on a branch): "Showing staff of your {level} teams",
 *   the level named from the server's `scopePath` node in the academy's own words;
 * - `team` (a head coach): "Showing staff of your teams";
 * - `academy` (a root reader): no line.
 * Level words come from the academy's scope tree in the reader's language (`useScopeLabel`), never
 * hard-coded (rule 10). The words live in the console's `care.safety` locale namespace, never the
 * flat catalogue.
 */

/** The lines' keys, under the `care.safety` namespace's `movedFrom` prefix. */
export const CREDENTIAL_SCOPE_LINES = {
  node: "console.care.safetyMap.credentials.scopedNode",
  team: "console.care.safetyMap.credentials.scopedTeam",
} as const;

/** One of the lines' keys. */
export type CredentialScopeLineKey =
  (typeof CREDENTIAL_SCOPE_LINES)[keyof typeof CREDENTIAL_SCOPE_LINES];

/** The part of `t` the lines need (`level` is unused by the team line). */
export type ScopeLineTranslate = (
  key: CredentialScopeLineKey,
  vars: { level: string; teams: string },
) => string;

/** The academy's word for a scope level (`useScopeLabel()`'s callback). */
export type LevelWord = (level: string, opts?: { plural?: boolean }) => string;

/** The level key (scope type) of one of the academy's nodes by path, or null when not known. */
export type LevelOfPath = (path: string) => string | null;

/**
 * The narrowed-board line, or null when the server says the reader sees every staff member (or
 * the board has not loaded). A node whose level the tenancy tree does not know reads the team
 * line: still true (the reader sees their teams' staff) and never a guessed level word.
 */
export function credentialScopeLine(
  board: Pick<CredentialBoard, "scope" | "scopePath"> | undefined,
  t: ScopeLineTranslate,
  word: LevelWord,
  levelOf: LevelOfPath,
): string | null {
  if (!board || board.scope === "academy") return null;
  const teams = word("team", { plural: true }).toLocaleLowerCase();
  const level = board.scope === "node" && board.scopePath ? levelOf(board.scopePath) : null;
  if (level)
    return t(CREDENTIAL_SCOPE_LINES.node, { level: word(level).toLocaleLowerCase(), teams });
  return t(CREDENTIAL_SCOPE_LINES.team, { level: "", teams });
}
