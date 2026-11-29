import { APIError } from "encore.dev/api";
import { withCode } from "../../../../../../lib/errors";

import { assertFakesAllowed } from "../../../../../../lib/provider-mode";

/*
 * Instalment plans are a SCHEDULE RECORD only (money audit J-L4): nothing charges an instalment on
 * its date, and dunning chases the invoice's FULL amount due. So a plan must not be offered: a
 * family would be told "pay in three" while reminders and suspension ask for everything. Until
 * instalments are really built (per-instalment due dates in dunning, receipts, autopay), creation is
 * refused, `GET /commerce/admin/settings` answers `can.instalments: false` so clients hide the
 * option, and part payments (staff "record payment", any amount up to the balance) are the way to
 * take money in pieces. Existing plan rows still read.
 */

let available = false;

export const instalmentPlansAvailable = (): boolean => available;

/** Test seam only (refuses outside `encore test` / previews). */
export function overrideInstalmentPlans(on: boolean) {
  assertFakesAllowed("overrideInstalmentPlans");
  available = on;
}

export function assertInstalmentPlansAvailable(): void {
  if (!available)
    throw withCode(
      APIError.failedPrecondition(
        "Instalment plans are not available yet: payment reminders and automatic retries would still ask for the full amount. Record part payments on the invoice instead.",
      ).withDetails({ code: "instalments_unavailable" }),
      "commerce_instalments_unavailable",
    );
}
