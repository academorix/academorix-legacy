import type {
  AppealAgainst,
  AppealDocumentKind,
  AppealOutcome,
  AppealStatus,
} from "../../contracts/appeals";
import type { TextRef } from "../../contracts/common";
import type { OfficialKey } from "./base";
import type { CaseSeed } from "./cases-data";

/*
 * What the demo keeps about an appeal, and the appeal of a case as it stands now: the sample
 * world's (cases-data.ts), moved by what was done in the demo. Nothing here edits a seed.
 */

/** Three officials sit; two of the three must agree. */
export const COMMITTEE_SIZE = 3;
export const AGREEMENTS_NEEDED = 2;

export interface AppealDocumentSeed {
  kind: AppealDocumentKind;
  pages?: number;
  maskedReference?: string;
  /** The uploaded file of an appeal filed in the demo with `documentFileIds`. */
  fileId?: string;
  fileName?: string;
  /** The day it was sent. */
  on: string;
  note?: TextRef;
}

export interface StoredAppealDecision {
  outcome: AppealOutcome;
  newEnd?: string;
  reasons: string;
  by: OfficialKey;
  /** Local time of the sample world. */
  at: string;
  confirmations: { by: OfficialKey; at: string; method: "passkey" | "sign_in" }[];
  /** Set when the second agreement made it final. */
  decidedAt?: string;
}

/** What the demo keeps for one case's appeal, by the case's serial. */
export interface StoredAppeal {
  /** An appeal filed in the demo (a seed's own appeal is in its `CaseSeed`). */
  filed?: {
    serial: string;
    on: string;
    /** `HH:MM`. */
    at: string;
    grounds: string;
    documents: number;
    /** The uploaded files, when the appeal was filed with `documentFileIds`. */
    files?: { fileId: string; name: string }[];
    against: AppealAgainst;
    late: boolean;
  };
  lateRuling?: {
    by: OfficialKey;
    at: string;
    outcome: "accepted" | "declined";
    reason: string;
  };
  hearing?: { date: string; time: string };
  decision?: StoredAppealDecision;
}

export type StoredAppeals = Record<string, StoredAppeal>;

export interface AppealStanding {
  /** `2026-004`: the appeal's serial (the authority's prefix is added). */
  serial: string;
  against: AppealAgainst;
  status: AppealStatus;
  filedOn: string;
  filedAt: string;
  late: boolean;
  grounds: { text?: string; ref?: TextRef };
  documents: readonly AppealDocumentSeed[];
  hearing?: { date: string; time: string };
  lateRuling?: StoredAppeal["lateRuling"];
  decision?: StoredAppealDecision;
}

/** The appeal of a case as it stands, or `undefined` when the case has none. */
export function appealOf(
  state: { appeals?: StoredAppeals },
  seed: CaseSeed,
): AppealStanding | undefined {
  const stored = state.appeals?.[seed.serial];
  const base = seed.appeal
    ? {
        serial: seed.appeal.serial,
        against: seed.appeal.against,
        filedOn: seed.appeal.filedOn,
        filedAt: seed.appeal.filedAt,
        late: seed.appeal.status === "late",
        grounds: { ref: seed.appeal.grounds } as AppealStanding["grounds"],
        documents: seed.appeal.documents,
        hearing: seed.appeal.hearing
          ? { date: seed.appeal.hearing.date, time: seed.appeal.hearing.time }
          : undefined,
      }
    : stored?.filed
      ? {
          serial: stored.filed.serial,
          against: stored.filed.against,
          filedOn: stored.filed.on,
          filedAt: stored.filed.at,
          late: stored.filed.late,
          grounds: { text: stored.filed.grounds } as AppealStanding["grounds"],
          documents: Array.from({ length: stored.filed.documents }, (_, i) => ({
            kind: (i === 0 ? "appeal_grounds" : "session_counts") as AppealDocumentKind,
            on: stored.filed!.on,
            ...(stored.filed!.files?.[i]
              ? { fileId: stored.filed!.files[i]!.fileId, fileName: stored.filed!.files[i]!.name }
              : {}),
          })),
          hearing: undefined,
        }
      : undefined;
  if (!base) return undefined;
  let status: AppealStatus = base.late ? "late_waiting" : "in_progress";
  if (stored?.lateRuling)
    status = stored.lateRuling.outcome === "accepted" ? "in_progress" : "declined_late";
  if (stored?.decision) status = stored.decision.decidedAt ? "decided" : "decision_proposed";
  return {
    ...base,
    status,
    hearing: stored?.hearing ?? base.hearing,
    lateRuling: stored?.lateRuling,
    decision: stored?.decision,
  };
}

/** Whether an appeal still has to be decided (it is on the case's page and in its counts). */
export const appealPending = (a: AppealStanding | undefined) =>
  a !== undefined && (a.status === "in_progress" || a.status === "decision_proposed");
