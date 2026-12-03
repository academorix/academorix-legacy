import type { CredentialBoard } from "@academorix/api";

/*
 * ACA-3192 wave f5 (CTO 3 Dec): the Staff credentials board tells a branch or team reader that
 * the list is narrowed ("Showing staff of your branch's teams"). Whether it is narrowed is the
 * server's answer (`CredentialBoard.scoped`, from the same root test that narrows the rows), never
 * worked out here from a role or a grant (AGENTS.md rule 5). The level words come from the
 * academy's scope tree in the reader's language (`useScopeLabel`), never hard-coded (rule 10).
 * The words live in the console's `care.safety` locale namespace, never the flat catalogue.
 */

/** The line's key, under the `care.safety` namespace's `movedFrom` prefix. */
export const CREDENTIAL_SCOPE_LINE = "console.care.safetyMap.credentials.scoped" as const;

/** The part of `t` the line needs. */
export type ScopeLineTranslate = (
  key: typeof CREDENTIAL_SCOPE_LINE,
  vars: { branch: string; teams: string },
) => string;

/** The academy's word for a scope level (`useScopeLabel()`'s callback). */
export type LevelWord = (level: string, opts?: { plural?: boolean }) => string;

/**
 * The narrowed-board line, or null when the server says the reader sees every staff member (or
 * the board has not loaded).
 */
export function credentialScopeLine(
  board: Pick<CredentialBoard, "scoped"> | undefined,
  t: ScopeLineTranslate,
  level: LevelWord,
): string | null {
  if (board?.scoped !== true) return null;
  return t(CREDENTIAL_SCOPE_LINE, {
    branch: level("branch").toLocaleLowerCase(),
    teams: level("team", { plural: true }).toLocaleLowerCase(),
  });
}
