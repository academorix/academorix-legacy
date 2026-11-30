import { Topic } from "encore.dev/pubsub";

/*
 * `workforce.workforce-rota-published` v1: the duty rota told the people on it. Ids and counts
 * only: no name, no role, no venue, no note. Notifications is the intended consumer (it tells each
 * person in `staffIds` that their rota changed); that subscription is a later row, nothing consumes
 * the topic yet.
 *
 *   published   a manager published draft shifts: `staffIds` are the people holding those shifts
 *               and `shiftCount` how many shifts were newly published, `fromDate` / `toDate` the
 *               period asked for (academy-local dates, YYYY-MM-DD)
 *   changed     a published shift was reassigned or cancelled: `staffIds` are ONLY the people the
 *               change touches (the one who left and the one who arrived, or whoever held a
 *               cancelled shift), `shiftCount` 1, both dates the shift's local day
 *
 * `dedupeKey` makes a redelivery safe.
 */
export interface WorkforceRotaPublishedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  kind: "published" | "changed";
  staffIds: string[];
  fromDate: string;
  toDate: string;
  shiftCount: number;
  occurredAt: string;
}

export const workforceRotaPublished = new Topic<WorkforceRotaPublishedV1>(
  "workforce-rota-published",
  { deliveryGuarantee: "at-least-once" },
);
