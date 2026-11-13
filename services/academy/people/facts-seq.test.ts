import { fromPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { people } from "~encore/clients";

import { publishAthleteUpdated } from "./core";
import { athleteUpdated, type AthleteUpdatedV1 } from "./events";
import { getOrm } from "./orm";
import { buildTestWorld, draft, idem, type TestWorld } from "./testing";

/*
 * `athletes.facts_seq` (migration 16): every write to the athlete row or one of its guardian
 * links raises it in the writer's own transaction, under the athlete's row lock, and the
 * `athlete-updated` snapshot carries it (`sourceSeq`) read together with the data. Subscribers
 * order by it, so a late older `photoConsent: true` can't undo a withdrawal.
 */

let W: TestWorld;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let spy: any;
beforeAll(async () => {
  W = await buildTestWorld("seq");
  spy = vi.spyOn(athleteUpdated, "publish").mockResolvedValue("msg");
});
afterAll(() => spy.mockRestore());

const seqOf = async (athleteId: string): Promise<number> => {
  const rows = (await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.execute(`SELECT facts_seq::text AS seq FROM athletes WHERE id = ?`, [
      fromPublicId("athlete", athleteId),
    ]),
  )) as { seq: string }[];
  return Number(rows[0]!.seq);
};
const lastEvent = (): AthleteUpdatedV1 => spy.mock.calls.at(-1)![0];

async function child() {
  const r = await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
  for (const g of r.guardians) await W.claim(g.userId);
  return r;
}

describe("athletes.facts_seq", () => {
  it("rises on every consent and link write, and each is published with its seq", async () => {
    const r = await child();
    const id = r.athlete.id;
    const mona = r.guardians[0]!.userId;
    let seq = await seqOf(id);
    const step = async (what: string, run: () => Promise<unknown>) => {
      const published = spy.mock.calls.length;
      await run();
      const next = await seqOf(id);
      expect(next, `${what} raises the seq`).toBeGreaterThan(seq);
      seq = next;
      expect(spy.mock.calls.length, `${what} publishes athlete-updated`).toBeGreaterThan(published);
      expect(lastEvent(), `${what}: the event carries the committed seq`).toMatchObject({
        athleteId: id,
        sourceSeq: seq,
      });
    };

    await step("consent withdrawal", () =>
      people.setConsents(
        { idempotencyKey: idem(), athleteId: id, consents: { photo: false } },
        { authData: W.guardianAuth(mona, "Mona Nasser") },
      ),
    );
    expect(lastEvent().photoConsent).toBe(false);

    let khalid = "";
    await step("a guardian added (photo not granted)", async () => {
      khalid = (
        await people.upsertGuardianLink(
          {
            idempotencyKey: idem(),
            athleteId: id,
            guardian: { firstName: "Khalid", lastName: "Nasser", email: `k.${idem()}@example.com` },
            relationship: "father",
          },
          { authData: W.owner },
        )
      ).userId;
    });
    await W.claim(khalid); // an invited guardian is pending until they claim; only active links suspend
    await step("a guardian suspended", () =>
      people.suspendGuardianLink(
        { idempotencyKey: idem(), athleteId: id, userId: khalid, reason: "dispute" },
        { authData: W.owner },
      ),
    );
    await step("a guardian reactivated", () =>
      people.reactivateGuardianLink(
        { idempotencyKey: idem(), athleteId: id, userId: khalid },
        { authData: W.owner },
      ),
    );
    await step("a guardian removed", () =>
      people.removeGuardianLink(
        { idempotencyKey: idem(), athleteId: id, userId: khalid },
        { authData: W.owner },
      ),
    );
  });

  it("rises on a plain write to the athlete row too (a trigger, so no writer can forget)", async () => {
    const r = await child();
    const before = await seqOf(r.athlete.id);
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(`UPDATE athletes SET medical_notes = 'x' WHERE id = ?`, [
        fromPublicId("athlete", r.athlete.id),
      ]),
    );
    expect(await seqOf(r.athlete.id)).toBe(before + 1);
  });

  it("follows commit order: a publisher waits for an open writer and reads one committed state", async () => {
    const r = await child();
    const id = r.athlete.id;
    const uuid = fromPublicId("athlete", id);
    const before = await seqOf(id);
    spy.mockClear();

    let opened!: () => void;
    const open = new Promise<void>((res) => (opened = res));
    let release!: () => void;
    const gate = new Promise<void>((res) => (release = res));
    const orm = await getOrm();
    // Writer: withdraw the consent in a transaction that stays open.
    const writer = withTenant(orm, { tenantID: W.tenantId }, async (em) => {
      await em.execute(
        `UPDATE guardian_links SET consents = consents || '{"photo": false}'::jsonb WHERE athlete_id = ?`,
        [uuid],
      );
      opened();
      await gate;
    });
    await open;
    // Publisher starts while the writer is open: it must not read the old data with a new seq
    // (or the reverse), so it waits for the writer's row lock.
    const publisher = publishAthleteUpdated(W.tenantId, id);
    await new Promise((res) => setTimeout(res, 400));
    expect(spy).not.toHaveBeenCalled();
    release();
    await Promise.all([writer, publisher]);
    expect(lastEvent()).toMatchObject({ sourceSeq: before + 1, photoConsent: false });

    // Two writers on the same athlete serialise: both seqs are taken, in commit order.
    const second = withTenant(orm, { tenantID: W.tenantId }, (em) =>
      em.execute(`UPDATE guardian_links SET custody_note = 'a' WHERE athlete_id = ?`, [uuid]),
    );
    const third = withTenant(orm, { tenantID: W.tenantId }, (em) =>
      em.execute(`UPDATE guardian_links SET custody_note = 'b' WHERE athlete_id = ?`, [uuid]),
    );
    await Promise.all([second, third]);
    expect(await seqOf(id)).toBe(before + 3);
  });
});
