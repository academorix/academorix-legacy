import { readFileSync } from "node:fs";

import { fromPublicId } from "@academorix/db";
import { TRIAL_VIDEO_CONSENT_TEXT_VERSION, trialVideoConsentState } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { getOrm } from "../../../database/orm";
import { buildTestWorld, idem, letters, type TestWorld } from "../../../__tests__/testing";

/*
 * Migration 22's backfill (ACA-2584, CTO ruling FIG-88): a trial video yes staff recorded as the
 * guardian's (or the trialist's) is migrated honestly as a legacy paper form with no scan and no
 * form, the recorder as the attester; it reads "ask again" (blur, keep, never delete) until the
 * family confirms. A recorded no stays a no. The block runs here the way the migrator runs it (no
 * tenant set, RLS FORCEd, its own `app.bypass_rls`), and everything is rolled back after.
 */

const block = () => {
  const sql = readFileSync(
    new URL("../../../database/migrations/22_consent_centre_mirror.up.sql", import.meta.url),
    "utf8",
  );
  const body = sql.split("-- backfill:begin")[1]?.split("-- backfill:end")[0] ?? "";
  return body
    .split(";")
    .map((s) => s.replace(/--.*$/gm, "").trim())
    .filter(Boolean);
};

const ROLLBACK = new Error("rollback: the test asserts inside and leaves nothing behind");

let W: TestWorld;
let yes = "";
let no = "";
beforeAll(async () => {
  W = await buildTestWorld("cmback");
  const slot = await people.createTrialSlot(
    {
      idempotencyKey: idem(),
      teamId: W.teams.u10.id,
      startsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
      durationMinutes: 60,
      capacity: 4,
    },
    { authData: W.frontDesk },
  );
  const invite = async () =>
    (
      await people.inviteTrialCandidate(
        {
          idempotencyKey: idem(),
          slotId: slot.id,
          child: {
            firstName: "Omar",
            lastName: `Back${letters()}`,
            dateOfBirth: "2016-01-15",
            gender: "male",
          },
          guardian: {
            firstName: "Mona",
            lastName: "Back",
            email: `mona.${letters()}@example.com`,
            phone: null,
          },
        },
        { authData: W.frontDesk },
      )
    ).id;
  yes = await invite();
  no = await invite();
});

describe("migration 22 backfill", () => {
  it("turns a staff-recorded trial video yes into a legacy paper form; a no stays a no", async () => {
    const orm = await getOrm();
    const recorded = (granted: boolean) =>
      JSON.stringify({
        granted,
        givenBy: "guardian",
        recordedByUserId: W.frontDesk.userID,
        recordedAt: "2026-11-01T10:00:00.000Z",
        textVersion: TRIAL_VIDEO_CONSENT_TEXT_VERSION,
      });
    let rows: { id: string; v: Record<string, unknown> }[] = [];
    await orm.em
      .fork({ disableContextResolution: true })
      .transactional(async (em) => {
        await em.execute("SELECT set_config('app.bypass_rls', 'on', true)");
        const cases: [string, boolean][] = [
          [yes, true],
          [no, false],
        ];
        for (const [id, granted] of cases)
          await em.execute(`UPDATE trial_candidates SET video_consent = ?::jsonb WHERE id = ?`, [
            recorded(granted),
            fromPublicId("trialCandidate", id),
          ]);
        await em.execute("SELECT set_config('app.bypass_rls', '', true)");
        await em.execute("SELECT set_config('app.tenant_id', '', true)");
        for (const statement of block()) await em.execute(statement);
        await em.execute("SELECT set_config('app.bypass_rls', 'on', true)");
        rows = await em.execute<{ id: string; v: Record<string, unknown> }[]>(
          `SELECT id::text AS id, video_consent AS v FROM trial_candidates WHERE id = ANY(?::uuid[])`,
          [`{${fromPublicId("trialCandidate", yes)},${fromPublicId("trialCandidate", no)}}`],
        );
        throw ROLLBACK;
      })
      .catch((e: unknown) => {
        if (e !== ROLLBACK) throw e;
      });
    const byId = new Map(rows.map((r) => [r.id, r.v]));
    const migrated = byId.get(fromPublicId("trialCandidate", yes));
    expect(migrated).toMatchObject({
      granted: true,
      givenBy: "paper_form",
      legacyGivenBy: "guardian",
      paperForm: {
        fileId: null,
        formTemplateId: null,
        formVersion: null,
        attestedByUserId: W.frontDesk.userID,
        attestationVersion: "legacy",
        legacy: true,
      },
    });
    // Never the guardian's: asked again (blur, keep), never valid and never a purge.
    expect(
      trialVideoConsentState(
        {
          granted: true,
          givenBy: "paper_form",
          recordedByUserId: W.frontDesk.userID,
          recordedAt: "2026-11-01T10:00:00.000Z",
          textVersion: TRIAL_VIDEO_CONSENT_TEXT_VERSION,
          paperForm: {
            fileId: null,
            formTemplateId: null,
            formVersion: null,
            attestedByUserId: W.frontDesk.userID,
            attestedAt: "2026-11-01T10:00:00.000Z",
            attestationVersion: "legacy",
            legacy: true,
          },
        },
        9,
      ),
    ).toBe("ask_again");
    expect(byId.get(fromPublicId("trialCandidate", no))).toMatchObject({
      granted: false,
      givenBy: "guardian",
    });
  });
});
