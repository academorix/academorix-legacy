import { newPublicId, withTenant } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { config, safety } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { gateTestOperator, idem } from "../../../../platform/service-kit/testing";
import { CredentialRow, TrainingRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { careWorld, inYears, type CareWorld } from "./test-world";
import * as trainingApi from "../modules/safety/actions/training";
import { TRAINING_FLAG } from "../modules/safety/actions/training";

/*
 * ACA-1507, training hours against a staff credential (HIGH: staff credentials, auth). Threat
 * model: a colleague, a family or another academy reading or logging against someone's credential,
 * a request naming a holder, a superseded credential, a certificate someone else uploaded, a replay,
 * the flag off. Pinned: off refuses every endpoint and stores nothing; the holder (workforce.self)
 * logs and reads their own, safety.manage anyone's, everyone else gets not_found or
 * permission_denied; only the newest credential of its kind takes hours, on a day from its issue
 * date to today; minutes, titles and targets are bounded; a replay stores one entry; another academy
 * sees nothing; the wires carry the last 4 of a reference only.
 */

interface Outcome {
  status: string;
  code: string | undefined;
}
const outcome = async (p: Promise<unknown>): Promise<Outcome> => {
  try {
    await p;
    return { status: "ok", code: undefined };
  } catch (e) {
    const status =
      e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : String(e);
    const details = e instanceof Error && "details" in e ? e.details : undefined;
    return { status, code: stableCodeIn(details) };
  }
};

const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

async function setTraining(tenantId: string, value: boolean | null): Promise<void> {
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId,
      key: TRAINING_FLAG,
      value,
      reason: "test",
    },
    { authData: gateTestOperator },
  );
}

/** Save a credential for a staff record (safety.manage) and answer its id (the newest of the kind). */
async function credential(
  w: CareWorld,
  staffId: string,
  kind: string,
  issuedOn: string,
  expiresOn: string,
): Promise<string> {
  await safety.saveCredential(
    {
      idempotencyKey: idem(),
      staffId,
      kind,
      issuer: "Academy",
      referenceLast4: "4821",
      issuedOn,
      expiresOn,
    },
    { authData: w.owner },
  );
  const row = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.findOne(CredentialRow, { staffId, kind, issuedOn }, { orderBy: { recordedAt: "desc" } }),
  );
  return row?.id ?? "";
}

const log = (
  who: AuthData,
  credentialId: string,
  over: {
    minutes?: number;
    title?: string;
    doneOn?: string;
    file?: string | null;
    key?: string;
  } = {},
) =>
  safety.logTraining(
    {
      idempotencyKey: over.key ?? idem(),
      credentialId,
      minutes: over.minutes ?? 120,
      title: over.title ?? "Online course: Safer recruitment",
      doneOn: over.doneOn ?? day(-1),
      certificateFileId: over.file ?? null,
    },
    { authData: who },
  );

const entriesOf = async (w: CareWorld, credentialId: string) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.find(TrainingRow, { credentialId }),
  );

let A: CareWorld;
let B: CareWorld;
let headCred = "";
let assistantCred = "";

beforeAll(async () => {
  A = await careWorld("trna");
  B = await careWorld("trnb");
  headCred = await credential(A, A.staff.head, "safeguarding_training", day(-200), inYears(1));
  assistantCred = await credential(A, A.staff.assistant, "first_aid", day(-30), inYears(2));
  await setTraining(B.tenantId, true);
});

describe("the switch", () => {
  it("off: every endpoint refuses and nothing is stored", async () => {
    await setTraining(A.tenantId, false);
    const calls = [
      safety.myTraining({ authData: A.headCoach }),
      safety.trainingHoursBoard({ authData: A.owner }),
      safety.credentialTraining({ credentialId: headCred }, { authData: A.headCoach }),
      log(A.headCoach, headCred),
      safety.setTrainingTarget(
        { idempotencyKey: idem(), credentialId: headCred, minutesRequired: 360 },
        { authData: A.owner },
      ),
    ];
    for (const c of calls)
      expect(await outcome(c)).toEqual({
        status: "failed_precondition",
        code: "safety_training_hours_off",
      });
    expect(await entriesOf(A, headCred)).toHaveLength(0);
    await setTraining(A.tenantId, true);
  });

  it("the file exposes these five endpoints and no delete", () => {
    const endpoints = Object.keys(trainingApi).filter((k) => k !== "TRAINING_FLAG");
    expect(endpoints.sort()).toEqual([
      "credentialTraining",
      "logTraining",
      "myTraining",
      "setTrainingTarget",
      "trainingHoursBoard",
    ]);
  });
});

describe("the holder", () => {
  it("logs hours against their own credential and sees the cycle's total", async () => {
    const r = await log(A.headCoach, headCred, { minutes: 120 });
    expect(r.entries).toHaveLength(1);
    expect(r.entries[0]).toMatchObject({ minutes: 120, title: "Online course: Safer recruitment" });
    expect(r.credential).toMatchObject({
      credentialId: headCred,
      kind: "safeguarding_training",
      referenceLast4: "4821",
      current: true,
      progress: { minutesLogged: 120, minutesRequired: null, state: "no_target" },
    });
    expect(r.canSetTarget).toBe(false);
    expect(JSON.stringify(r)).not.toMatch(/reference"|certificateNumber/);
  });

  it("reads their own current credentials, and nobody else's", async () => {
    const mine = await safety.myTraining({ authData: A.headCoach });
    expect(mine.credentials.map((c) => c.credentialId)).toEqual([headCred]);
    const theirs = await safety.myTraining({ authData: A.coach });
    expect(theirs.credentials.map((c) => c.credentialId)).toEqual([assistantCred]);
  });

  it("a replay of the same request stores one entry", async () => {
    const key = idem();
    const before = (await entriesOf(A, headCred)).length;
    await log(A.headCoach, headCred, { key, minutes: 30 });
    await log(A.headCoach, headCred, { key, minutes: 30 });
    expect((await entriesOf(A, headCred)).length).toBe(before + 1);
  });

  it("minutes, the title and the day are checked, and nothing is stored when they fail", async () => {
    const before = (await entriesOf(A, headCred)).length;
    expect(await outcome(log(A.headCoach, headCred, { minutes: 0 }))).toEqual({
      status: "invalid_argument",
      code: "safety_training_invalid",
    });
    expect(await outcome(log(A.headCoach, headCred, { minutes: 6001 }))).toEqual({
      status: "invalid_argument",
      code: "safety_training_invalid",
    });
    expect(await outcome(log(A.headCoach, headCred, { title: " " }))).toEqual({
      status: "invalid_argument",
      code: "safety_training_invalid",
    });
    expect(await outcome(log(A.headCoach, headCred, { doneOn: day(1) }))).toEqual({
      status: "failed_precondition",
      code: "safety_training_outside_cycle",
    });
    expect(await outcome(log(A.headCoach, headCred, { doneOn: day(-400) }))).toEqual({
      status: "failed_precondition",
      code: "safety_training_outside_cycle",
    });
    expect((await entriesOf(A, headCred)).length).toBe(before);
  });

  it("a certificate must be a file the caller uploaded for a credential", async () => {
    expect(await outcome(log(A.headCoach, headCred, { file: newPublicId("file") }))).toEqual({
      status: "invalid_argument",
      code: "safety_training_file_invalid",
    });
    expect(await outcome(log(A.headCoach, headCred, { file: "not-a-file" }))).toEqual({
      status: "invalid_argument",
      code: "safety_training_file_invalid",
    });
  });
});

describe("everyone else", () => {
  it("a colleague neither reads nor logs against someone's credential", async () => {
    expect(
      await outcome(safety.credentialTraining({ credentialId: headCred }, { authData: A.coach })),
    ).toEqual({ status: "not_found", code: "safety_training_credential_not_found" });
    expect(await outcome(log(A.coach, headCred))).toEqual({
      status: "not_found",
      code: "safety_training_credential_not_found",
    });
  });

  it("a family member is refused, and the board and the target need safety.manage", async () => {
    expect((await outcome(log(A.guardian, headCred))).status).toBe("permission_denied");
    expect((await outcome(safety.myTraining({ authData: A.guardian }))).status).toBe(
      "permission_denied",
    );
    expect((await outcome(safety.trainingHoursBoard({ authData: A.headCoach }))).status).toBe(
      "permission_denied",
    );
    expect(
      (
        await outcome(
          safety.setTrainingTarget(
            { idempotencyKey: idem(), credentialId: headCred, minutesRequired: 60 },
            { authData: A.headCoach },
          ),
        )
      ).status,
    ).toBe("permission_denied");
  });

  it("safety.manage sets the target, logs for anyone and sees the board", async () => {
    const t = await safety.setTrainingTarget(
      { idempotencyKey: idem(), credentialId: assistantCred, minutesRequired: 240 },
      { authData: A.owner },
    );
    expect(t.credential.progress).toEqual({
      minutesLogged: 0,
      minutesRequired: 240,
      minutesToGo: 240,
      state: "to_go",
    });
    const r = await log(A.owner, assistantCred, { minutes: 240 });
    expect(r.credential.progress.state).toBe("done");
    expect(r.entries[0]?.loggedBy).toBe(A.owner.userID);
    const board = await safety.trainingHoursBoard({ authData: A.owner });
    const ids = board.rows.map((x) => x.credentialId);
    expect(ids).toEqual(expect.arrayContaining([headCred, assistantCred]));
    expect(board.counts.done).toBeGreaterThanOrEqual(1);
  });

  it("a target outside 0 to 60,000 minutes is refused", async () => {
    for (const minutesRequired of [-1, 60001, 2.5])
      expect(
        await outcome(
          safety.setTrainingTarget(
            { idempotencyKey: idem(), credentialId: assistantCred, minutesRequired },
            { authData: A.owner },
          ),
        ),
      ).toEqual({ status: "invalid_argument", code: "safety_training_target_invalid" });
  });
});

describe("cycles and isolation", () => {
  it("a superseded credential takes no more hours", async () => {
    const old = await credential(A, A.staff.head, "licence", day(-700), day(-10));
    await credential(A, A.staff.head, "licence", day(-9), inYears(3));
    expect(await outcome(log(A.headCoach, old, { doneOn: day(-20) }))).toEqual({
      status: "failed_precondition",
      code: "safety_training_outside_cycle",
    });
    const read = await safety.credentialTraining({ credentialId: old }, { authData: A.headCoach });
    expect(read.canLog).toBe(false);
    expect(read.credential.current).toBe(false);
  });

  it("another academy reads and logs nothing of A's", async () => {
    expect(
      await outcome(safety.credentialTraining({ credentialId: headCred }, { authData: B.owner })),
    ).toEqual({ status: "not_found", code: "safety_training_credential_not_found" });
    expect(await outcome(log(B.owner, headCred))).toEqual({
      status: "not_found",
      code: "safety_training_credential_not_found",
    });
    const board = await safety.trainingHoursBoard({ authData: B.owner });
    expect(board.rows.map((x) => x.credentialId)).not.toContain(headCred);
    await withTenant(await getOrm(), { tenantID: B.tenantId }, async (em) => {
      expect(await em.find(TrainingRow, { credentialId: headCred })).toEqual([]);
    });
  });

  it("an unknown or malformed credential is not found", async () => {
    expect(
      await outcome(
        safety.credentialTraining(
          { credentialId: newPublicId("credential") },
          { authData: A.owner },
        ),
      ),
    ).toEqual({ status: "not_found", code: "safety_training_credential_not_found" });
    expect(
      await outcome(safety.credentialTraining({ credentialId: "nope" }, { authData: A.owner })),
    ).toEqual({ status: "not_found", code: "safety_training_credential_not_found" });
  });
});
