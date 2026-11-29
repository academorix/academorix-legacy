import { fromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { safety } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { tenantCaller } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { idempotent, idempotencyActor } from "../../../../../../lib/idempotency";
import { idempotencyStore } from "../../../infra/cache";
import { CardPromptRow, CardRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { gate } from "../functions/gate";

/*
 * J3 — the first-sign-in medical-card prompt. There is no medical import: special-category data
 * never enters through a spreadsheet, so a guardian of an imported child is asked to enter or
 * confirm the card themselves, once per child. The server keeps only that the prompt was answered
 * and when (`card_prompts`); it never reads or returns a card value here (so there is nothing to
 * access-log), and the prompt never reaches notifications or analytics.
 *
 *   due  = the caller is a guardian of the child, the child has no card yet, and the prompt was
 *          never answered, or was put off ("later") and its reminder date has passed.
 *   Saving the card (`updateMedicalCard`) answers it as "confirmed"; "later" waits a week.
 *
 * The module flag (`medicalRecords`, on from launch since 2026-11-14; it was off in production by owner decision P-2) is applied by the
 * clients, which never ask while it is off.
 */

type Caller = AuthData & { tenantID: string };

export const REMIND_AFTER_DAYS = 7;

export interface MedicalCardPromptWire {
  athleteId: string;
  athleteName: string;
  /** `first` = never asked; `reminder` = put off earlier and now due again. */
  reason: "first" | "reminder";
}

/** Called inside the card save's transaction: saving the card answers the prompt. */
export async function markCardPrompt(
  em: EntityManager,
  a: Caller,
  athleteId: string,
  state: "confirmed" | "later",
  now = new Date(),
): Promise<void> {
  const remindAt =
    state === "later" ? new Date(now.getTime() + REMIND_AFTER_DAYS * 86_400_000) : null;
  const cur = await em.findOne(CardPromptRow, { athleteId: athleteId as never });
  if (cur) Object.assign(cur, { state, answeredBy: a.userID, answeredAt: now, remindAt });
  else
    em.create(CardPromptRow, {
      athleteId: athleteId as never,
      tenantId: a.tenantID as never,
      state,
      answeredBy: a.userID as never,
      answeredAt: now,
      remindAt,
    });
}

/** The caller's children whose card prompt is due. Empty for anyone who is not a guardian. */
export const medicalCardPrompts = api(
  { expose: true, auth: true, method: "GET", path: "/medical/card-prompts" },
  async (): Promise<{ prompts: MedicalCardPromptWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("medical", a.tenantID);
      const { childIds } = await safety.relations();
      if (!childIds.length) return { prompts: [] };
      const ctx = await safety.careContext({ athleteIds: childIds });
      const mine = ctx.athletes.filter((x) => x.guardianUserIds.includes(a.userID));
      if (!mine.length) return { prompts: [] };
      const ids = mine.map((x) => x.id);
      return withTenant(await getOrm(), a, async (em) => {
        const cards = new Set(
          (await em.find(CardRow, { athleteId: { $in: ids as never[] } })).map(
            (c) => c.athleteId as string,
          ),
        );
        const answered = new Map(
          (await em.find(CardPromptRow, { athleteId: { $in: ids as never[] } })).map((r) => [
            r.athleteId as string,
            r,
          ]),
        );
        const now = Date.now();
        const prompts: MedicalCardPromptWire[] = [];
        for (const x of mine) {
          if (cards.has(x.id)) continue;
          const row = answered.get(x.id);
          const name = `${x.firstName} ${x.lastName}`;
          if (!row) prompts.push({ athleteId: x.id, athleteName: name, reason: "first" });
          else if (row.state === "later" && row.remindAt && new Date(row.remindAt).getTime() <= now)
            prompts.push({ athleteId: x.id, athleteName: name, reason: "reminder" });
        }
        return { prompts };
      });
    }),
);

/** "Later": the guardian dismisses the prompt for this child; it comes back in a week. */
export const postponeMedicalCardPrompt = api(
  { expose: true, auth: true, method: "POST", path: "/medical/card-prompts/:athleteId/later" },
  async (req: {
    athleteId: string;
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<{ remindAt: string }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("medical", a.tenantID);
      fromPublicId("athlete", req.athleteId);
      const { childIds } = await safety.relations();
      // Not their child: the same answer as an unknown one, no existence leak.
      if (!childIds.includes(req.athleteId))
        throw coded.notFound("medical_card_athlete_not_found", "athlete not found");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "postponeMedicalCardPrompt",
          key: req.idempotencyKey,
        },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            if (await em.findOne(CardRow, { athleteId: req.athleteId as never }))
              throw coded.failedPrecondition(
                "medical_card_already_filled",
                "This card is already filled in",
              );
            await markCardPrompt(em, a, req.athleteId, "later");
            const row = await em.findOneOrFail(CardPromptRow, {
              athleteId: req.athleteId as never,
            });
            return { remindAt: new Date(row.remindAt!).toISOString() };
          }),
      );
    }),
);
