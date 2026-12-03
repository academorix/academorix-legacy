import { warn } from "encore.dev/log";
import { config } from "~encore/clients";

import { readReasonRequiredFrom } from "../functions/read-reason.function";

/*
 * ACA-3500 (HIGH: medical data): medical reads `care.medicalReadReason`. With it on, a medical staff
 * read of someone else's child is refused with `medical_read_reason_required` until the reader picks
 * a listed reason (`@academorix/domain` read-reason.ts); the phone and the console (ACA-3465) ask on
 * that refusal. An access gate (ACA-4005): ON by default in every environment, so no stored row asks;
 * a store that cannot be read FAILS CLOSED too (CTO 3 Dec, `readReasonRequiredFrom`). Only a stored
 * global OFF (the kill switch) answers a read without a reason as before; a picked reason is still
 * logged.
 */

/** The platform flag that turns the requirement on. */
export const MEDICAL_READ_REASON_FLAG = "care.medicalReadReason";

/** Where the flag is read; a test switches it in its own process by replacing `flag`. */
export const medicalReadReasonGate: { flag: () => Promise<boolean> } = {
  flag: async () => {
    try {
      const answer = await config.platformCapabilityFlag({ key: MEDICAL_READ_REASON_FLAG });
      if (answer.source !== "store")
        warn("medical read reason: flag store unreadable; asking for the reason (fail closed)");
      return readReasonRequiredFrom(answer);
    } catch (e) {
      warn("medical read reason: flag unreadable; asking for the reason (fail closed)", {
        error: e instanceof Error ? e.name : "error",
      });
      return readReasonRequiredFrom("unreadable");
    }
  },
};
