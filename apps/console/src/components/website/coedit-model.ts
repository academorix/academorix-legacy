/*
 * The shared live draft's pure rules for the Website editor (plan sites-builder-2026-11-12 §18):
 * where this member's work stands, who else is on a section, and the per-editor id tag. No imports
 * at runtime: `scripts/__tests__/website-coedit.test.mjs` runs this file directly.
 */

/** What the editor needs of the live session's state (`DocSessionState`). */
export interface SharedSessionView {
  status: "connecting" | "live" | "reconnecting" | "unavailable";
  synced: boolean;
  error: string | null;
  refused: { code: string; problem: string | null } | null;
}

export type SharedStatus =
  | { kind: "connecting" }
  /** The connection dropped: editing is paused until a fresh copy is joined. */
  | { kind: "reconnecting" }
  /** The server closed the shared draft (permission or a flag gone): reload. */
  | { kind: "closed" }
  | { kind: "tooLarge"; bytes: number }
  /** This copy fails the safety check (a half-typed path): saved once fixed. */
  | { kind: "invalid"; problem: string }
  /** The last snapshot was refused by the server (the draft is the last good one). */
  | { kind: "refused"; code: string; problem: string | null }
  /** This member's edits are not in the stored draft yet. */
  | { kind: "saving" }
  | { kind: "saved" };

/**
 * Where this member's work stands. `ownClock` is this copy's own Yjs clock; `savedClock` is the
 * same client's clock in the state vector of the last stored snapshot: equal or above means every
 * edit made here is in the draft Publish sends.
 */
export function sharedStatus(i: {
  state: SharedSessionView | null;
  ownClock: number;
  savedClock: number;
  localProblem: string | null;
  bytes: number;
  maxBytes: number;
}): SharedStatus {
  const s = i.state;
  if (s && (s.status === "unavailable" || s.error === "not_found")) return { kind: "closed" };
  if (s?.status === "reconnecting") return { kind: "reconnecting" };
  if (!s || !s.synced) return { kind: "connecting" };
  if (i.bytes > i.maxBytes) return { kind: "tooLarge", bytes: i.bytes };
  if (i.localProblem) return { kind: "invalid", problem: i.localProblem };
  if (s.refused) return { kind: "refused", code: s.refused.code, problem: s.refused.problem };
  return i.ownClock > i.savedClock ? { kind: "saving" } : { kind: "saved" };
}

/** Edits are taken only while the shared copy is live (no offline editing, §18.6). */
export const canEditShared = (s: SharedStatus): boolean =>
  s.kind !== "connecting" && s.kind !== "reconnecting" && s.kind !== "closed";

export interface SectionPeer {
  key: string;
  userId: string;
  name: string;
  colour: number;
  selection: readonly string[];
}

/** The other members on a section, one per person (two tabs of one person count once). */
export function sectionEditors<P extends SectionPeer>(peers: readonly P[], sectionId: string): P[] {
  const seen = new Set<string>();
  return peers.filter((p) => {
    if (!p.selection.includes(sectionId) || seen.has(p.userId)) return false;
    seen.add(p.userId);
    return true;
  });
}

/** Four lowercase letters or digits: this editor's mark in the ids it makes (§18.2). */
export function newIdTag(random: () => number = Math.random): string {
  const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
  let out = "";
  for (let i = 0; i < 4; i++) out += ALPHABET[Math.floor(random() * ALPHABET.length)] ?? "x";
  return out;
}
