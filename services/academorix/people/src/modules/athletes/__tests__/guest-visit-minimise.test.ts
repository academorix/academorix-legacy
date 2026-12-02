import { fromPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { consentDataMinimumGate, minimiseGuestVisits } from "../actions/guest-visit-minimise";
import { getOrm } from "../../../database/orm";
import { buildTestWorld, idem, type TestWorld } from "../../../__tests__/testing";

/*
 * ACA-3017 (flag `care.consentDataMinimum`): a guest visit keeps only the visit window and the
 * visitor-terms acceptance. The desk ticks an academy stored before ACA-2584 (the guardian's photo
 * and emergency-treatment answers, for a guest of any age) are cleared once the academy's hand-over
 * to the Consent Centre is marked done, and only for the guests that hand-over carried. Flag off,
 * or the hand-over not marked, nothing is cleared. A re-run changes nothing. Another academy's
 * guest visits are never touched (RLS).
 */
describe("guest-visit ticks after the hand-over (ACA-3017)", () => {
  let A: TestWorld;
  let B: TestWorld;
  const wasFlag = consentDataMinimumGate.flag;

  beforeAll(async () => {
    A = await buildTestWorld("gvm-a");
    B = await buildTestWorld("gvm-b");
  });
  afterEach(() => {
    consentDataMinimumGate.flag = wasFlag;
  });

  const guest = async (w: TestWorld, dateOfBirth = "2016-04-02") => {
    const r = await people.registerGuestAthlete(
      {
        idempotencyKey: idem(),
        athlete: {
          firstName: "Noor",
          lastName: `Visitor ${Math.random().toString(36).slice(2, 8)}`,
          dateOfBirth,
          gender: "female",
        },
        guardian: { email: `gvm-${Math.random().toString(16).slice(2)}@example.com` },
        consent: { version: "guest-2026-11", terms: true, photo: false, medical: false },
      },
      { authData: w.frontDesk },
    );
    return r.athlete.id;
  };

  /** A visit stored before the ruling, with the desk's photo and medical ticks. */
  const tick = async (w: TestWorld, id: string) =>
    withTenant(await getOrm(), w.owner, (em) =>
      em.execute(
        `UPDATE guest_visits SET consent_photo = true, consent_medical = true
          WHERE athlete_id = ?::uuid`,
        [fromPublicId("athlete", id)],
      ),
    );

  const ticks = async (w: TestWorld, id: string) =>
    (
      await withTenant(await getOrm(), w.owner, (em) =>
        em.execute<{ consent_photo: boolean; consent_medical: boolean; terms: boolean }[]>(
          `SELECT consent_photo, consent_medical, consent_terms AS terms FROM guest_visits
            WHERE athlete_id = ?::uuid`,
          [fromPublicId("athlete", id)],
        ),
      )
    )[0];

  const markExported = async (w: TestWorld) =>
    withTenant(await getOrm(), w.owner, (em) =>
      em.execute(
        `INSERT INTO consent_legacy_exports (tenant_id, exported_at, row_count)
         VALUES (?, now(), 1) ON CONFLICT (tenant_id) DO NOTHING`,
        [fromPublicId("tenant", w.tenantId)],
      ),
    );

  it("registering stores no guardian answer, for a child or an adult guest", async () => {
    for (const dob of ["2016-04-02", "1990-01-15"]) {
      const id = await guest(A, dob);
      expect(await ticks(A, id)).toMatchObject({
        consent_photo: false,
        consent_medical: false,
        terms: true,
      });
    }
  });

  it("flag off: nothing is cleared", async () => {
    consentDataMinimumGate.flag = async () => false;
    const id = await guest(A);
    await tick(A, id);
    await markExported(A);
    expect(await minimiseGuestVisits(A.tenantId, [id])).toBe(0);
    expect(await ticks(A, id)).toMatchObject({ consent_photo: true, consent_medical: true });
  });

  it("flag on, hand-over not marked: nothing is cleared (a tick is never dropped before safety took it)", async () => {
    consentDataMinimumGate.flag = async () => true;
    const id = await guest(B);
    await tick(B, id);
    expect(await minimiseGuestVisits(B.tenantId, [id])).toBe(0);
    expect(await ticks(B, id)).toMatchObject({ consent_photo: true, consent_medical: true });
  });

  it("flag on, hand-over marked: the listed guests' ticks are cleared, the terms stay, a re-run changes 0", async () => {
    consentDataMinimumGate.flag = async () => true;
    const handed = await guest(A);
    const notListed = await guest(A);
    await tick(A, handed);
    await tick(A, notListed);
    await markExported(A);
    expect(await minimiseGuestVisits(A.tenantId, [handed])).toBe(1);
    expect(await ticks(A, handed)).toMatchObject({
      consent_photo: false,
      consent_medical: false,
      terms: true,
    });
    // A guest the hand-over did not carry keeps its tick (it is handed over on a later run).
    expect(await ticks(A, notListed)).toMatchObject({ consent_photo: true, consent_medical: true });
    expect(await minimiseGuestVisits(A.tenantId, [handed])).toBe(0);
    expect(await minimiseGuestVisits(A.tenantId, [])).toBe(0);
  });

  it("isolation: another academy's guest visit is never touched", async () => {
    consentDataMinimumGate.flag = async () => true;
    const id = await guest(B);
    await tick(B, id);
    await markExported(A);
    await markExported(B);
    // Asked in academy A's context about academy B's guest: RLS hides it, 0 cleared.
    expect(await minimiseGuestVisits(A.tenantId, [id])).toBe(0);
    expect(await ticks(B, id)).toMatchObject({ consent_photo: true, consent_medical: true });
  });
});
