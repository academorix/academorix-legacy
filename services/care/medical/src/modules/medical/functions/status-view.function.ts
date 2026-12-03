/**
 * ACA-3992 (CTO 3 Dec, special category): no diagnosis on any status-only wire. An injury's label
 * ("Hamstring strain") is a diagnosis. Coaches and console staff (status scope), the on-duty coach
 * (emergency scope) and every service that reads medical's status words (the
 * `medical-status-changed` event, `statusFor`: Studio, rosters, scheduling, commerce) get the
 * status words and the coach-safe restriction text only. Medical staff and the family (full scope)
 * keep the label; the profile read that shows it is reason-gated and audited as before (ACA-3500).
 *
 * A `media` entry's scan / photo (`medical_media`) is signed by medical itself inside that same
 * read, for the clinical reader the timeline already shows it to; the files service no longer
 * signs an attached one through its generic route (`functions/owner-signed.function.ts` there).
 */
import { listStatus } from "./roster.function";
import type { ClearanceViewWire, InjuryEntryWire, InjuryWire, StatusWire } from "./wire.function";

/** What a status-only reader reads instead of an injury's label. */
export const STATUS_ONLY_INJURY_LABEL = "Injury";

/**
 * Whether a profile reader sees a diagnosis: only the full scope (medical staff, the child's
 * guardians, an adult athlete). The status scope (coaches, console staff) and the emergency scope
 * (the on-duty coach) never do.
 */
export function seesDiagnosis(scope: "full" | "emergency" | "status" | "none"): boolean {
  return scope === "full";
}

/**
 * The status words a wire that leaves medical carries (the `medical-status-changed` event,
 * `statusFor`): never an injury's label; a return-to-play restriction stays (coach-safe).
 */
export function publishedStatus(st: StatusWire): StatusWire {
  return listStatus(st, false);
}

/** The parts of a profile answer that can name a diagnosis. */
export interface DiagnosisParts {
  status: StatusWire;
  injuries: InjuryWire[];
  clearances: ClearanceViewWire[];
}

/**
 * A profile answer's diagnosis parts for its reader: as they are for one who sees a diagnosis;
 * otherwise the status words, each injury under a neutral label (its dates and state stay, so the
 * coach-safe timeline still reads), and no clearance naming the injury it clears.
 */
export function diagnosisPartsFor<T extends DiagnosisParts>(parts: T, sees: boolean): T {
  if (sees) return parts;
  return {
    ...parts,
    status: listStatus(parts.status, false),
    injuries: parts.injuries.map((i) => ({ ...i, label: STATUS_ONLY_INJURY_LABEL })),
    clearances: parts.clearances.map((c) => ({ ...c, injuryLabel: null })),
  };
}

/** A timeline entry as the profile answers it, before its media link is signed. */
export type UnsignedEntry = Omit<InjuryEntryWire, "mediaUrl">;

/**
 * The timeline entries with their media links: a `media` entry with a file gets the URL `sign`
 * answers (null when it can't: not clean yet, removed) only for a clinical reader; every other
 * entry, and every entry for anyone else, carries null. `sign` is called once per signed entry.
 *
 * @param entries - the entries the reader may see (`injuryTimeline` already filtered them).
 * @param clinical - whether the reader is the clinical reader the timeline's media is for.
 * @param sign - medical's signer: files' `ownedFileUrl` for the entry's `medical_media` file.
 */
export async function entriesWithMedia(
  entries: readonly UnsignedEntry[],
  clinical: boolean,
  sign: (file: { fileId: string; entryId: string }) => Promise<string | null>,
): Promise<InjuryEntryWire[]> {
  return Promise.all(
    entries.map(async (e) => ({
      ...e,
      mediaUrl:
        clinical && e.kind === "media" && e.fileId
          ? await sign({ fileId: e.fileId, entryId: e.id }).catch(() => null)
          : null,
    })),
  );
}
