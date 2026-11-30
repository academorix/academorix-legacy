import type { EvidenceQuery } from "../../contracts/evidence";
import { useOversightRead, useOversightWrite } from "./hooks";

/** Whether evidence reviews are the caller's, and whose they are. */
export const useEvidenceAccess = () => useOversightRead("evidence", "getEvidenceAccess");

/** The queue: waiting, escalated or decided, with the figures of the head. */
export const useEvidence = (query: EvidenceQuery = {}, enabled = true) =>
  useOversightRead("evidence", "listEvidence", query, { enabled, keepPrevious: true });

/** One item. The document is not part of it: see `useOpenEvidenceDocument`. */
export const useEvidenceItem = (itemId: string | null) =>
  useOversightRead(
    "evidence",
    "getEvidenceItem",
    { itemId: itemId ?? "" },
    { enabled: itemId !== null },
  );

/** Opens the document through a signed link. The opening is recorded: the queue lists it. */
export const useOpenEvidenceDocument = () =>
  useOversightWrite("openEvidenceDocument", ["evidence"]);

/**
 * A decision moves the academy's requirement and the rail's badge, so the academy's page, its
 * drawer, the session and the overview are asked again.
 */
const DECIDED = ["evidence", "session", "academies", "entities", "overview"] as const;

export const useDecideEvidence = () => useOversightWrite("decideEvidence", DECIDED);

export const useReturnEvidenceUnread = () => useOversightWrite("returnEvidenceUnread", DECIDED);
