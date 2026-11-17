import type { Id, ScoutingSubject } from "@academorix/domain";
import { useMutation, useQuery } from "@tanstack/react-query";

import type { AcademorixClient } from "../../client";
import { useApi } from "../api-context";

/*
 * Development hooks (performance tests, pathways, scouting, awards, gradings). Every key sits
 * under "development", so a development write refreshes exactly these screens (plus "admin" /
 * "athlete" roots where a write moves the card or opens a transfer).
 *
 * Generated (F15): 17 reads and the 19 writes come from `generated/hooks/development.ts`
 * (`pnpm gen:hooks`); the file next to this one (`../development.tsx`) re-exports them under the
 * names screens import. What stays here is hand-written and moved unchanged:
 * `useTestSessions` (takes a team id, the client takes an object), `useScoutingNotes` (takes a
 * union subject, and null, not undefined), `useShareAward` and `useExportCertificatesPdf` (one-shot
 * calls, not cached; the second has no idempotency key) and `developmentKeys`, a public helper.
 * The generated reads keep their old `[root, name]` and add their input as the third part.
 */

export const developmentKeys = {
  battery: (teamId: string) => ["development", "battery", teamId] as const,
  sessions: (teamId?: string) => ["development", "sessions", teamId ?? "all"] as const,
  session: (id: string) => ["development", "session", id] as const,
  board: (teamId: string) => ["development", "board", teamId] as const,
  athlete: (athleteId: string) => ["development", "athlete", athleteId] as const,
  /** Under "athlete" too, so saving a card (`useUpdateAttributes`) refreshes it. */
  assessments: (athleteId: string) => ["athlete", athleteId, "assessments"] as const,
  /** Under "athlete" too, so saving any assessment refreshes it. */
  overview: ["athlete", "development-overview"] as const,
  norms: (testKey: string) => ["development", "norms", testKey] as const,
  pbSuggestions: (q?: object) => ["development", "pbSuggestions", q ?? {}] as const,
  pathways: ["development", "pathways"] as const,
  pathway: (id: string) => ["development", "pathway", id] as const,
  scouting: ["development", "scouting"] as const,
  scoutingNotes: (subject: ScoutingSubject) => ["development", "scoutingNotes", subject] as const,
  templates: ["development", "awardTemplates"] as const,
  awards: (q?: object) => ["development", "awards", q ?? {}] as const,
  gradings: (q?: object) => ["development", "gradings", q ?? {}] as const,
  grading: (id: string) => ["development", "grading", id] as const,
  readiness: (teamId: string) => ["development", "gradingReadiness", teamId] as const,
  /** Under "athlete" too, so a passed grading refreshes the athlete page. */
  athleteGradings: (athleteId: string) => ["athlete", athleteId, "gradings"] as const,
};

export const useTestSessions = (teamId?: Id<"team">) => {
  const api = useApi();
  return useQuery({
    queryKey: developmentKeys.sessions(teamId),
    queryFn: () => api.testSessions(teamId ? { teamId } : {}),
  });
};

export const useScoutingNotes = (subject: ScoutingSubject | null) => {
  const api = useApi();
  return useQuery({
    queryKey: developmentKeys.scoutingNotes(subject ?? { kind: "athlete", athleteId: "ath_none" }),
    queryFn: () => api.scoutingNotes(subject!),
    enabled: !!subject,
  });
};

/** A one-shot read (not cached): the share text is built when the person taps Share. */
export const useShareAward = () => {
  const api = useApi();
  return useMutation({ mutationFn: (awardId: Id<"award">) => api.shareAward(awardId) });
};

/** Certificates as one printable PDF (staff); the screen saves or opens the file. */
export const useExportCertificatesPdf = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (q: Parameters<AcademorixClient["exportCertificatesPdf"]>[0]) =>
      api.exportCertificatesPdf(q),
  });
};
