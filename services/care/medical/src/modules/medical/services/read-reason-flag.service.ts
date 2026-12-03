import { warn } from "encore.dev/log";
import { config } from "~encore/clients";

/*
 * ACA-3500 (HIGH: medical data): medical reads `care.medicalReadReason`. With it on, a medical staff
 * read of someone else's child is refused with `medical_read_reason_required` until the reader picks
 * a listed reason (`@academorix/domain` read-reason.ts); the phone asks on that refusal. Off, or a
 * store that cannot be read, reads as off: a read without a reason is answered as before, and a
 * picked reason is still logged. Off everywhere until the console sends a reason code (ACA-3465).
 */

/** The platform flag that turns the requirement on. */
export const MEDICAL_READ_REASON_FLAG = "care.medicalReadReason";

/** Where the flag is read; a test switches it in its own process by replacing `flag`. */
export const medicalReadReasonGate: { flag: () => Promise<boolean> } = {
  flag: async () => {
    try {
      const answer = await config.platformCapabilityFlag({ key: MEDICAL_READ_REASON_FLAG });
      return answer.source === "store" && answer.on;
    } catch (e) {
      warn("medical read reason: flag unreadable; a read without a reason is answered", {
        error: e instanceof Error ? e.name : "error",
      });
      return false;
    }
  },
};
