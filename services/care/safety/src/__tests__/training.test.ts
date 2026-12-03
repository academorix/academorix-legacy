import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { config, safety, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { authAs, gateTestOperator, grant, idem } from "../../../../platform/service-kit/testing";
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
 *
 * ACA-3192 wave f7: safety.manage counts by node, as on the Staff credentials board. A branch
 * manager reads, logs and sets targets for their branch's staff only (another branch's and office
 * staff answer not_found and store nothing); a root holder (the owner) reaches every staff member;
 * staff on no team are the root's only.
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
    const first = await log(A.headCoach, headCred, { key, minutes: 30 });
    // ACA-3998: the replay answers the stored response (it used to throw on the entities' dates).
    const again = await log(A.headCoach, headCred, { key, minutes: 30 });
    expect(again).toEqual(first);
    expect((await entriesOf(A, headCred)).length).toBe(before + 1);
  });

  it("a replayed target answers the same response", async () => {
    const key = idem();
    const set = () =>
      safety.setTrainingTarget(
        { idempotencyKey: key, credentialId: headCred, minutesRequired: 300 },
        { authData: A.owner },
      );
    const first = await set();
    expect(await set()).toEqual(first);
    expect(first.credential.progress.minutesRequired).toBe(300);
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

describe("reach by node (ACA-3192 wave f7: the credential board's rule)", () => {
  /** Northside: a second branch with one team (U14) and one staff member on it. */
  let northCred = "";
  /** Office staff on no team. */
  let officeCred = "";
  let downtownManager: AuthData;
  let northManager: AuthData;
  const notFound = { status: "not_found", code: "safety_training_credential_not_found" };
  const target = (who: AuthData, credentialId: string, minutesRequired: number | null) =>
    safety.setTrainingTarget(
      { idempotencyKey: idem(), credentialId, minutesRequired },
      { authData: who },
    );
  const boardIds = async (who: AuthData) =>
    (await safety.trainingHoursBoard({ authData: who })).rows.map((r) => r.credentialId);
  const required = async (credentialId: string) =>
    (await safety.credentialTraining({ credentialId }, { authData: A.owner })).credential.progress
      .minutesRequired;

  beforeAll(async () => {
    const o = { authData: A.owner };
    const branch = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "branch", parentId: A.rootScopeId, name: "Northside" },
      o,
    );
    const team = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "team", parentId: branch.id, name: "U14 Boys" },
      o,
    );
    const u14 = { id: toPublicId("team", fromPublicId("scope", team.id)), path: team.path };
    // Safety learns a team's node from the roster sync: one athlete on U14.
    await safety.syncAthlete(
      {
        athleteId: newPublicId("athlete"),
        scopePath: u14.path,
        firstName: "North",
        lastName: "Kid",
        dateOfBirth: `${new Date().getUTCFullYear() - 13}-01-15`,
        guardians: [],
        teams: [{ teamId: u14.id, teamName: "U14 Boys", teamPath: u14.path }],
      },
      o,
    );
    const northStaff = newPublicId("staff");
    await safety.syncStaff(
      { staffId: northStaff, name: "Nabil North", title: "coach", teamIds: [u14.id] },
      o,
    );
    const officeStaff = newPublicId("staff");
    await safety.syncStaff({ staffId: officeStaff, name: "Hala Office", title: "registrar" }, o);
    northCred = await credential(A, northStaff, "first_aid", day(-30), inYears(2));
    officeCred = await credential(A, officeStaff, "first_aid", day(-30), inYears(2));
    const manager = (path: string) =>
      authAs({ tenantID: A.tenantId, grants: [grant("branch_manager", path)], name: path });
    downtownManager = manager(A.branch.path);
    northManager = manager(branch.path);
  });

  it("the hours board: a branch manager sees their branch's staff; the owner everyone", async () => {
    const downtown = await boardIds(downtownManager);
    expect(downtown).toEqual(expect.arrayContaining([headCred, assistantCred]));
    expect(downtown).not.toContain(northCred);
    expect(downtown).not.toContain(officeCred);
    const north = await boardIds(northManager);
    expect(north).toContain(northCred);
    expect(north).not.toContain(headCred);
    expect(north).not.toContain(assistantCred);
    expect(north).not.toContain(officeCred);
    expect(await boardIds(A.owner)).toEqual(
      expect.arrayContaining([headCred, assistantCred, northCred, officeCred]),
    );
    // The counts are over the narrowed rows, never the academy's.
    const b = await safety.trainingHoursBoard({ authData: northManager });
    expect(b.counts.done + b.counts.toGo + b.counts.noTarget).toBe(b.rows.length);
  });

  it("one credential's training: read in reach, not_found outside it", async () => {
    const own = await safety.credentialTraining(
      { credentialId: headCred },
      { authData: downtownManager },
    );
    expect(own.canSetTarget).toBe(true);
    for (const credentialId of [northCred, officeCred])
      expect(
        await outcome(safety.credentialTraining({ credentialId }, { authData: downtownManager })),
        credentialId,
      ).toEqual(notFound);
    expect(
      await outcome(
        safety.credentialTraining({ credentialId: headCred }, { authData: northManager }),
      ),
    ).toEqual(notFound);
    const office = await safety.credentialTraining(
      { credentialId: officeCred },
      { authData: A.owner },
    );
    expect(office.canSetTarget).toBe(true);
  });

  it("logging: a branch manager logs for their branch's staff only, and nothing is stored outside", async () => {
    const r = await log(downtownManager, assistantCred, { minutes: 30 });
    expect(r.canSetTarget).toBe(true);
    const northBefore = (await entriesOf(A, northCred)).length;
    const officeBefore = (await entriesOf(A, officeCred)).length;
    expect(await outcome(log(downtownManager, northCred))).toEqual(notFound);
    expect(await outcome(log(downtownManager, officeCred))).toEqual(notFound);
    expect(await outcome(log(northManager, headCred))).toEqual(notFound);
    expect((await entriesOf(A, northCred)).length).toBe(northBefore);
    expect((await entriesOf(A, officeCred)).length).toBe(officeBefore);
    expect((await log(northManager, northCred)).entries).toHaveLength(northBefore + 1);
    expect((await log(A.owner, officeCred)).entries).toHaveLength(officeBefore + 1);
  });

  it("the target: set in reach only; office staff's is the root's", async () => {
    expect((await target(downtownManager, headCred, 120)).credential.progress.minutesRequired).toBe(
      120,
    );
    expect(await outcome(target(downtownManager, northCred, 60))).toEqual(notFound);
    expect(await outcome(target(downtownManager, officeCred, 60))).toEqual(notFound);
    expect(await outcome(target(northManager, headCred, 60))).toEqual(notFound);
    expect(await required(northCred)).toBeNull();
    expect(await required(officeCred)).toBeNull();
    expect((await target(A.owner, officeCred, 90)).credential.progress.minutesRequired).toBe(90);
    expect((await target(northManager, northCred, 45)).credential.progress.minutesRequired).toBe(
      45,
    );
  });
});
