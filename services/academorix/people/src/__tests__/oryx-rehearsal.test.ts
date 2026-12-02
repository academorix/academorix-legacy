// Academorix file contract:
// Purpose: the Oryx import rehearsal: every importer a migrating academy uses, driven in the real order into a fresh fake academy, with Oryx-shaped made-up data (40 players, 60 guardians, 6 teams, 3 coaches, opening balances).
// Boundary: made-up data only (letters-only one-word names, example.test addresses, no gender column in the source, fixed counts); calls the real endpoints with synthetic AuthData; never reads an export and holds no real person.
// Runtime: node (encore test)
// Governing contract: apps/academorix/docs/src/internal/runbooks/oryx-import-rehearsal.md
import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, files, iam, people, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { careFiles } from "../../../../platform/files/src/infra/buckets";
import { onFileUploaded } from "../../../../platform/files/src/modules/files/actions/scan.action";
import { GuardianLinkRow, GuardianRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { seedDslRota } from "../../../../care/safety/src/__tests__/dsl-rota-seed";
import { claimFamilyInvites } from "./testing";

/*
 * The order an owner runs on the day: staff invites, teams (into the current season), athletes with
 * their first guardian, more guardians, opening balances. Each file is the shape the Oryx export
 * has once the owner has put it in our templates: one-word names, no gender, no ID numbers.
 * Where the shape does not fit an importer the test says so and pins the exact message the owner
 * will read (the gap list in apps/academorix/docs/src/internal/runbooks/oryx-import-rehearsal.md). All names are made up.
 */

const PLAYERS = 40;
const FAMILIES = 28;
const SINGLE_FAMILIES = 16;
const TEAMS = [
  "Rehearsal U8",
  "Rehearsal U9",
  "Rehearsal U10",
  "Rehearsal U11",
  "Rehearsal U12",
  "Rehearsal U13",
];
const FIRST = [
  "Aamir",
  "Basma",
  "Cyrus",
  "Dalia",
  "Elias",
  "Farah",
  "Ghazi",
  "Hala",
  "Idris",
  "Jana",
  "Karam",
  "Laith",
  "Maya",
  "Nadim",
  "Omar",
  "Pari",
  "Qais",
  "Rima",
  "Sami",
  "Tala",
  "Umar",
  "Vera",
  "Wael",
  "Xena",
  "Yara",
  "Zaid",
  "Amal",
  "Bilal",
  "Carla",
  "Dani",
  "Emad",
  "Fadi",
  "Gada",
  "Hani",
  "Imad",
  "Jude",
  "Kian",
  "Lina",
  "Moza",
  "Nour",
];
const FAMILY = Array.from(
  { length: FAMILIES },
  (_, i) => `Fam${String.fromCharCode(97 + (i % 26))}${i < 26 ? "" : "z"}x`,
);
const GUARDIAN_FIRST = ["Rania", "Salim", "Huda", "Tamer", "Noura", "Khalid", "Lubna", "Majid"];

/** The family a player belongs to: the first 16 players alone, the other 24 as 12 sibling pairs. */
const familyOf = (i: number) =>
  i < SINGLE_FAMILIES ? i : SINGLE_FAMILIES + Math.floor((i - SINGLE_FAMILIES) / 2);
const email = (f: number, which: "first" | "second" | "third") =>
  `${FAMILY[f]!.toLowerCase()}.${which}@orx-rehearsal.example.test`;
const dob = (i: number) => `201${3 + (i % 5)}-0${1 + (i % 9)}-1${i % 9}`;

const HEAD =
  "first_name,last_name,date_of_birth,gender,guardian_first_name,guardian_last_name,guardian_email,guardian_phone,relationship,team,jersey";

/** One athletes file row; `gender` is the owner's stand-in value (the Oryx export has none). */
function athleteRow(i: number, gender = i % 2 ? "female" : "male") {
  const f = familyOf(i);
  return [
    FIRST[i],
    FAMILY[f],
    dob(i),
    gender,
    GUARDIAN_FIRST[f % GUARDIAN_FIRST.length],
    FAMILY[f],
    email(f, "first"),
    `+971 50 000 ${String(1000 + f)}`,
    f % 2 ? "mother" : "father",
    TEAMS[i % TEAMS.length],
    "",
  ].join(",");
}
const athletesCsv = (rows: string[]) => [HEAD, ...rows].join("\n");

const teamsCsv = [
  "name,branch,sport,age_group,level,capacity,season",
  ...TEAMS.map((n, i) => `${n},Rehearsal Branch,football,U${8 + i},development,20,`),
].join("\n");
const staffCsv = [
  "email,name,role",
  ...[1, 2, 3].map(
    (n) => `coach${n}@orx-rehearsal.example.test,Coach${String.fromCharCode(64 + n)},coach`,
  ),
].join("\n");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** An opening balance's due date must be today or later: a month ahead, never a fixed day that passes. */
const DUE_ON = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
async function until<T>(
  read: () => Promise<T>,
  done: (v: T) => boolean,
  what: string,
  explain?: (v: T) => string,
): Promise<T> {
  let v = await read();
  for (let i = 0; i < 400 && !done(v); i++) {
    await sleep(200);
    v = await read();
  }
  if (!done(v)) throw new Error(`timed out waiting for ${what}${explain ? `: ${explain(v)}` : ""}`);
  return v;
}

interface Academy {
  tenantId: string;
  owner: AuthData;
  branchId: string;
  branchPath: string;
  rootPath: string;
  rootScopeId: string;
}

/** A fresh academy: one branch, football on, and (optionally) the current season active. */
async function academy(
  label: string,
  withSeason: boolean,
  setupMode = false,
  flags: Record<string, boolean> = {},
): Promise<Academy> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags,
    scopeConfig: { enabled: ["academy", "branch", "team"] },
    ...(setupMode ? { setupMode: true } : {}),
  });
  const owner = authAs({
    tenantID: t.tenantId,
    grants: [grant("owner", t.rootPath)],
    name: "Reem Owner",
  });
  const branch = await tenancy.saveScopeNode(
    { idempotencyKey: idem(), type: "branch", parentId: t.rootScopeId, name: "Rehearsal Branch" },
    { authData: owner },
  );
  if (withSeason)
    await tenancy.saveSeason(
      { name: "2026/27", status: "active", startsOn: "2026-09-01", endsOn: "2027-06-30" },
      { authData: owner },
    );
  return {
    tenantId: t.tenantId,
    owner,
    branchId: branch.id,
    branchPath: branch.path,
    rootPath: t.rootPath,
    rootScopeId: t.rootScopeId,
  };
}

/** A clean `requirement_document` upload of the owner's (a photo of the licence or the ID), scanned as the worker does. */
async function requirementDocument(A: Academy, name: string): Promise<string> {
  const up = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "requirement_document",
      name,
      mime: "image/jpeg",
      sizeBytes: 5,
    },
    { authData: A.owner },
  );
  const key = `${fromPublicId("tenant", A.tenantId)}/${fromPublicId("file", up.file.id)}`;
  await careFiles.upload(key, Buffer.from("12345"), { contentType: "image/jpeg" });
  await files.completeUpload({ idempotencyKey: idem(), fileId: up.file.id }, { authData: A.owner });
  await onFileUploaded({
    version: 1,
    dedupeKey: `orx:${up.file.id}`,
    tenantId: A.tenantId,
    fileId: up.file.id,
    purpose: "requirement_document",
    ownerId: null,
    mime: "image/jpeg",
    sizeBytes: 5,
    occurredAt: new Date().toISOString(),
  });
  return up.file.id;
}

/**
 * What Go live also waits for since the requirements gate (ACA-2165, 69374d582d): the owner accepts the
 * agreements in the app, sends the trade licence and their own ID for review and Academorix approves both,
 * and someone holds the safeguarding lead role (iam's `dsl` grant feeds safety's rota).
 */
async function meetRequirements(A: Academy): Promise<void> {
  const page = await tenancy.getRequirements({ authData: A.owner });
  for (const ag of page.agreements) {
    const doc = ag.documents.find((d) => d.locale === "en")!;
    await tenancy.acceptAgreement(
      {
        idempotencyKey: idem(),
        kind: ag.kind,
        version: ag.version!,
        locale: doc.locale,
        documentSha256: doc.sha256,
        signerName: "Reem Owner",
      },
      { authData: A.owner },
    );
  }
  const reviewer = authAs({ tenantID: null, name: "Academorix Reviewer", operator: true });
  for (const key of ["trade_licence", "owner_identity"] as const) {
    const sent = await tenancy.submitRequirement(
      {
        idempotencyKey: idem(),
        key,
        fileIds: [await requirementDocument(A, `${key}.jpg`)],
        ...(key === "owner_identity" ? { numberLast4: "4821" } : {}),
      },
      { authData: A.owner },
    );
    expect(sent.items.find((i) => i.key === key)?.status).toBe("in_review");
    let itemId: string | undefined;
    let cursor: string | undefined;
    do {
      const q = await tenancy.opsRequirementsQueue(
        { key, limit: 100, ...(cursor ? { cursor } : {}) },
        { authData: reviewer },
      );
      itemId = q.items.find((i) => i.tenantId === A.tenantId)?.itemId;
      cursor = q.nextCursor ?? undefined;
    } while (!itemId && cursor);
    await tenancy.opsDecideRequirement(
      { itemId: itemId!, decision: "approve" },
      { authData: reviewer },
    );
  }
  const lead = authAs({
    tenantID: A.tenantId,
    grants: [grant("dsl", A.rootPath)],
    name: "Dana Lead",
  });
  await seedDslRota(A.tenantId, [{ userId: lead.userID, name: "Dana Lead" }]);
}

/**
 * People learns a team from tenancy's `team-changed` event. In this test runtime the event did not
 * arrive within 80 s, so the test hands people the teams the way the dev seed and `testing.ts` do
 * (`people.syncTeam`, an idempotent upsert); on a deployed environment the event does it.
 */
async function syncTeamsToPeople(a: Academy) {
  const [{ teams }, { seasons }] = await Promise.all([
    tenancy.adminTeams({ authData: a.owner }),
    tenancy.adminSeasons({ authData: a.owner }),
  ]);
  for (const { team } of teams) {
    const season = seasons.find((x) => x.season.id === team.seasonId)?.season;
    if (!season) continue;
    await people.syncTeam({
      tenantId: a.tenantId,
      team: {
        id: team.id,
        scopeId: team.scopeId,
        scopePath: team.scopePath,
        branchScopeId: team.branchScopeId,
        branchPath: a.branchPath,
        branchName: "Rehearsal Branch",
        seasonId: season.id,
        seasonName: season.name,
        seasonStatus: season.status,
        name: team.name,
        sportKey: team.sportKey,
        ageGroup: team.ageGroup,
        level: team.level,
        capacity: team.capacity,
        status: team.status,
        ageRule: null,
        coachUserIds: [],
        plan: null,
        registrationWindow: null,
      },
    });
  }
}

/**
 * A file above 25 rows is a background job; people's worker is a subscription that this test
 * runtime does not deliver, so the test calls the worker's endpoint as the starter does
 * (`import-jobs.test.ts` does the same).
 */
async function runQueued(result: { queued: boolean; jobId: string | null }) {
  if (result.queued && result.jobId)
    await people.runPeopleJob({ jobId: result.jobId }, { authData: A.owner });
}

const countRows = async (tenantId: string) =>
  withTenant(await getOrm(), { tenantID: tenantId }, async (em) => ({
    guardians: await em.count(GuardianRow, {}),
    links: await em.count(GuardianLinkRow, {}),
  }));

let A: Academy; // the academy with a current season (the path the owner takes)
let B: Academy; // a second academy: isolation, and the 871 case (teams imported with no season)
let ids: string[] = [];

beforeAll(async () => {
  A = await academy("orxa", true);
  B = await academy("orxb", false);
});

describe("Oryx rehearsal: the four imports end to end", { timeout: 300_000 }, () => {
  it("1. staff invites: a dry run reports, the commit invites three coaches, the same key replays", async () => {
    const dry = await iam.importStaffInvites(
      { idempotencyKey: idem(), csv: staffCsv, dryRun: true },
      { authData: A.owner },
    );
    expect(dry).toMatchObject({ dryRun: true, total: 3, valid: 3, invalid: 0 });
    const key = idem();
    const first = await iam.importStaffInvites(
      { idempotencyKey: key, csv: staffCsv, dryRun: false },
      { authData: A.owner },
    );
    expect(first.created).toHaveLength(3);
    expect(first.failed).toEqual([]);
    const again = await iam.importStaffInvites(
      { idempotencyKey: key, csv: staffCsv, dryRun: false },
      { authData: A.owner },
    );
    expect(again.created).toEqual(first.created);
  });

  it("2. teams: six teams land in the current season, so athletes can be imported into them (PR 871)", async () => {
    const key = idem();
    const dry = await tenancy.importTeams(
      { idempotencyKey: idem(), csv: teamsCsv, dryRun: true },
      { authData: A.owner },
    );
    expect(dry).toMatchObject({ valid: 6, invalid: 0 });
    const done = await tenancy.importTeams(
      { idempotencyKey: key, csv: teamsCsv, dryRun: false },
      { authData: A.owner },
    );
    expect(done.created).toHaveLength(6);
    expect(done.failed).toEqual([]);
    // The same file again: nothing more is created (rows already there read as duplicates).
    const second = await tenancy.importTeams(
      { idempotencyKey: idem(), csv: teamsCsv, dryRun: true },
      { authData: A.owner },
    );
    expect(second).toMatchObject({ valid: 0, invalid: 6 });
    // The same key replays the first answer.
    const replay = await tenancy.importTeams(
      { idempotencyKey: key, csv: teamsCsv, dryRun: false },
      { authData: A.owner },
    );
    expect(replay.created).toEqual(done.created);
    // Exactly one active season, holding the six teams (two active seasons would leave the teams without one).
    const seasons = await tenancy.adminSeasons({ authData: A.owner });
    expect(seasons.seasons.map((x) => [x.season.name, x.season.status, x.teamCount])).toEqual([
      ["2026/27", "active", 6],
    ]);
  });

  it("2b. a team imported when the academy has no season cannot take athletes, and the message says what to do (PR 871)", async () => {
    const made = await tenancy.importTeams(
      { idempotencyKey: idem(), csv: teamsCsv, dryRun: false },
      { authData: B.owner },
    );
    expect(made.created).toHaveLength(6);
    const dry = await people.importAthletes(
      { idempotencyKey: idem(), csv: athletesCsv([athleteRow(0)]), dryRun: true },
      { authData: B.owner },
    );
    expect(dry.report).toMatchObject({ valid: 0, invalid: 1 });
    expect(dry.report.rows[0]!.errors).toEqual([
      expect.objectContaining({
        field: "team",
        message: expect.stringContaining("give it a season first"),
      }),
    ]);
  });

  it("3. the Oryx shape as it is: no gender and a one-word name are refused, row by row, with the field named", async () => {
    const noGender = athleteRow(0, "").replace(`,${FAMILY[0]},`, `,,`);
    const dry = await people.importAthletes(
      { idempotencyKey: idem(), csv: athletesCsv([noGender]), dryRun: true },
      { authData: A.owner },
    );
    expect(dry.report.valid).toBe(0);
    const fields = dry.report.rows[0]!.errors.map((e) => e.field);
    expect(fields).toEqual(expect.arrayContaining(["gender"]));
  });

  it("4. athletes: 40 players with their first guardian in 28 families, into their teams", async () => {
    const rows = Array.from({ length: PLAYERS }, (_, i) => athleteRow(i));
    const csv = athletesCsv(rows);
    await syncTeamsToPeople(A);
    // People now has the teams: the dry run reads them.
    const dry = await until(
      () =>
        people.importAthletes({ idempotencyKey: idem(), csv, dryRun: true }, { authData: A.owner }),
      (r) =>
        r.report.valid === PLAYERS ||
        !r.report.rows.some((x) => x.errors.some((e) => e.field === "team")),
      "people to know the six teams",
      (r) => JSON.stringify(r.report.rows.slice(0, 3).map((x) => x.errors)),
    );
    console.log(
      "ORYX-REHEARSAL athletes dry run:",
      JSON.stringify(dry.report.rows.slice(0, 3).map((r) => r.errors)),
    );
    expect(dry.report.rows.flatMap((r) => r.errors).slice(0, 3)).toEqual([]);
    expect(dry.report).toMatchObject({ total: 40, valid: 40, invalid: 0 });
    const key = idem();
    const run = await people.importAthletes(
      { idempotencyKey: key, csv, dryRun: false },
      { authData: A.owner },
    );
    await runQueued(run);
    // 40 rows are a background job: wait for the athletes to appear.
    const list = await until(
      () => people.listAthletes({ status: "all" }, { authData: A.owner }),
      (l) => l.total >= PLAYERS,
      "40 athletes",
    );
    expect(list.total).toBe(PLAYERS);
    ids = list.items.map((x) => x.athlete.id);
    expect(ids).toHaveLength(PLAYERS);
    // 28 guardians (siblings share one) and 40 links; every link waits for the family to accept.
    const c = await until(
      () => countRows(A.tenantId),
      (v) => v.links >= PLAYERS,
      "40 guardian links",
    );
    expect(c).toEqual({ guardians: FAMILIES, links: PLAYERS });
    // The same key replays (nothing more is created).
    const replay = await people.importAthletes(
      { idempotencyKey: key, csv, dryRun: false },
      { authData: A.owner },
    );
    expect(replay.jobId).toBe(run.jobId);
    expect((await people.listAthletes({ status: "all" }, { authData: A.owner })).total).toBe(
      PLAYERS,
    );
    // A second run of the same file is all duplicates.
    const second = await people.importAthletes(
      { idempotencyKey: idem(), csv, dryRun: true },
      { authData: A.owner },
    );
    expect(second.report).toMatchObject({ valid: 0, invalid: PLAYERS });
  });

  it("5. guardians: 32 more people (second and third guardians) are linked to their children", async () => {
    // 28 second guardians (one row per child) and 4 third guardians: 60 guardians in all.
    const rows: string[] = [
      "athlete,first_name,last_name,email,phone,relationship,primary,can_pick_up",
    ];
    const players = await people.listAthletes({ status: "all" }, { authData: A.owner });
    const byName = new Map(players.items.map((p) => [p.athlete.firstName, p.athlete.id]));
    for (let i = 0; i < PLAYERS; i++)
      rows.push(
        `${byName.get(FIRST[i]!)},Second${i},${FAMILY[familyOf(i)]},${email(familyOf(i), "second")},,grandparent,no,yes`,
      );
    for (const f of [0, 1, 2, 3]) {
      const i = f; // families 0..3 are single-child families
      rows.push(
        `${byName.get(FIRST[i]!)},Third${f},${FAMILY[f]},${email(f, "third")},,other,no,no`,
      );
    }
    const csv = rows.join("\n");
    const dry = await people.importGuardians(
      { idempotencyKey: idem(), csv, dryRun: true },
      { authData: A.owner },
    );
    expect(dry).toMatchObject({ total: 44, valid: 44, invalid: 0 });
    await runQueued(
      await people.importGuardians(
        { idempotencyKey: idem(), csv, dryRun: false },
        { authData: A.owner },
      ),
    );
    const c = await until(
      () => countRows(A.tenantId),
      (v) => v.links >= PLAYERS + 44,
      "44 more links",
    );
    expect(c.guardians).toBe(60);
    expect(c.links).toBe(PLAYERS + 44);
    const second = await people.importGuardians(
      { idempotencyKey: idem(), csv, dryRun: true },
      { authData: A.owner },
    );
    expect(second.valid).toBe(0);
  });

  it("6. one bad row loses nothing: the good rows import and the report names the line and the field", async () => {
    const good1 = athleteRow(0).replace(FIRST[0]!, "Extraone").replace(dob(0), "2015-05-05");
    const bad = athleteRow(1)
      .replace(FIRST[1]!, "Extratwo")
      .replace(/,[^,]*@[^,]*,/, ",not-an-email,");
    const good2 = athleteRow(2).replace(FIRST[2]!, "Extrathree").replace(dob(2), "2015-06-06");
    const csv = athletesCsv([good1, bad, good2]);
    const dry = await people.importAthletes(
      { idempotencyKey: idem(), csv, dryRun: true },
      { authData: A.owner },
    );
    expect(dry.report).toMatchObject({ total: 3, valid: 2, invalid: 1 });
    const badRow = dry.report.rows.find((r) => r.errors.length)!;
    expect(badRow.line).toBe(3);
    expect(badRow.errors.map((e) => e.field)).toEqual(["guardian_email"]);
    const run = await people.importAthletes(
      { idempotencyKey: idem(), csv, dryRun: false },
      { authData: A.owner },
    );
    await runQueued(run);
    expect(run.created).toHaveLength(2);
    expect((await people.listAthletes({ status: "all" }, { authData: A.owner })).total).toBe(
      PLAYERS + 2,
    );
  });

  it("7. no minor's photo without consent: every imported child has no photo and every guardian link has no photo consent", async () => {
    const players = await people.listAthletes({ status: "all" }, { authData: A.owner });
    expect(players.items.every((p) => p.athlete.photoUrl === null)).toBe(true);
    const links = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.find(GuardianLinkRow, {}),
    );
    expect(links.length).toBeGreaterThan(0);
    expect(links.every((l) => (l.consents as Record<string, boolean>).photo !== true)).toBe(true);
  });

  it("8. tenant isolation: the other academy sees none of it", async () => {
    expect((await people.listAthletes({ status: "all" }, { authData: B.owner })).total).toBe(0);
    expect(await countRows(B.tenantId)).toEqual({ guardians: 0, links: 0 });
    const id = ids[0]!;
    // The other academy has no athlete to link a guardian to: the call is refused and never names ours.
    await expect(
      people.importGuardians(
        {
          idempotencyKey: idem(),
          csv: `athlete,first_name,last_name,email\n${id},Spy,Person,spy@orx-rehearsal.example.test`,
          dryRun: true,
        },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("9. opening balances: amounts are integer minor units, a bad amount is named, a row without a payer says so", async () => {
    const rows = [
      "athlete,amount,due_on,note",
      `${ids[0]},450.00,${DUE_ON},Term 1`,
      `${ids[1]},1200.5,,`,
      `${ids[2]},-75.25,,credit`,
      `${ids[3]},10.005,,too many decimals`,
    ];
    const csv = rows.join("\n");
    const dry = await commerce.importOpeningBalances(
      { idempotencyKey: idem(), csv, dryRun: true },
      { authData: A.owner },
    );
    // Whatever the posting says, the amounts it parsed are whole minor units and the bad one is named.
    const minors = dry.rows.flatMap((r) => (r.amount ? [r.amount.amountMinor] : []));
    expect(minors.every((m) => Number.isInteger(m))).toBe(true);
    const bad = dry.rows.find((r) => r.raw.amount === "10.005")!;
    expect(bad.errors.map((e) => e.code)).toContain("import.amount");
    // What the owner reads per row (gap G3): the amounts are right, but no row can post yet, because
    // no family has accepted its invite yet, so there is no guardian to fall back to as payer.
    expect(
      dry.rows.map((r) => ({
        line: r.line,
        kind: r.kind,
        minor: r.amount?.amountMinor ?? null,
        errors: r.errors.map((e) => e.code),
      })),
    ).toEqual([
      { line: 2, kind: "invoice", minor: 45000, errors: ["import.payer"] },
      { line: 3, kind: "invoice", minor: 120050, errors: ["import.payer"] },
      { line: 4, kind: "credit", minor: -7525, errors: ["import.payer"] },
      { line: 5, kind: null, minor: null, errors: ["import.payer", "import.amount"] },
    ]);
    expect(dry.valid).toBe(0);
  });
  it("10. once a family has accepted its invite its imported athlete's opening balance can post (G3)", async () => {
    const page = await people.listAthletes({ status: "all" }, { authData: A.owner });
    const row = page.items.find((x) => x.athlete.id === ids[0])!;
    const guardian = row.guardians.find((g) => g.isPrimary) ?? row.guardians[0]!;
    await claimFamilyInvites(A.tenantId, A.rootPath, guardian.userId);
    const csv = `athlete,amount,due_on,note\n${ids[0]},450.00,${DUE_ON},Term 1`;
    const dry = await commerce.importOpeningBalances(
      { idempotencyKey: idem(), csv, dryRun: true },
      { authData: A.owner },
    );
    expect(
      dry.rows.map((r) => ({
        kind: r.kind,
        minor: r.amount?.amountMinor ?? null,
        errors: r.errors.map((e) => e.code),
      })),
    ).toEqual([{ kind: "invoice", minor: 45000, errors: [] }]);
    // The athletes import still creates every athlete with no payer (people/athletes.ts, `payerUserId: null`), so
    // a file's guardian never becomes a permanent payer. The opening balance falls back to the first guardian
    // whose link is active, that is a family that has accepted its invite (commerce api-opening-balances.ts).
    expect(dry.valid).toBe(1);
    // Finance reads who is charged before pressing Import: the guardian who accepted the invite, by name.
    expect(dry.rows[0]!.payerName).toBe(guardian.name);
  });
});

describe(
  "Oryx rehearsal: the whole path on one fresh academy in setup mode",
  { timeout: 300_000 },
  () => {
    it("staff, season, teams, athletes, guardians, a membership, an opening balance, then Mark live is refused until the settings are done", async () => {
      const C = await academy("orxc", true, true);
      const seen: Record<string, unknown> = {};
      // 1. staff
      const staff = await iam.importStaffInvites(
        { idempotencyKey: idem(), csv: staffCsv, dryRun: false },
        { authData: C.owner },
      );
      seen.staffCreated = staff.created.length;
      // 2. season is active (academy()); 3. teams
      const teams = await tenancy.importTeams(
        { idempotencyKey: idem(), csv: teamsCsv, dryRun: false },
        { authData: C.owner },
      );
      seen.teamsCreated = teams.created.length;
      await syncTeamsToPeople(C);
      // 4. athletes with their first guardian (eight rows: a request, not a background job)
      const csv = athletesCsv(Array.from({ length: 8 }, (_, i) => athleteRow(i)));
      const ath = await people.importAthletes(
        { idempotencyKey: idem(), csv, dryRun: false },
        { authData: C.owner },
      );
      seen.athletesCreated = ath.created.length;
      seen.athleteFailed = ath.failed;
      const page = await people.listAthletes({ status: "all" }, { authData: C.owner });
      seen.athleteTotal = page.total;
      // 5. a second guardian, the athlete named by full name
      const first = page.items[0]!;
      const full = `${first.athlete.firstName} ${first.athlete.lastName}`;
      const g = await people.importGuardians(
        {
          idempotencyKey: idem(),
          csv: `athlete,first_name,last_name,email\n${full},Second,Person,second.person@orx-rehearsal.example.test`,
          dryRun: false,
        },
        { authData: C.owner },
      );
      seen.guardianCreated = g.created.length;
      seen.guardianFailed = g.failed;
      // 6. a membership for the first child, paid by the first guardian (what the create flow does)
      const payer = first.guardians.find((x) => x.isPrimary) ?? first.guardians[0]!;
      const plan = await commerce.upsertPlan(
        {
          idempotencyKey: idem(),
          name: "Rehearsal monthly",
          cadence: "monthly",
          priceMinor: 45_000,
          currency: "AED",
          description: "",
          active: true,
        },
        { authData: C.owner },
      );
      const startsOn = new Date().toISOString().slice(0, 10);
      const membership = await commerce.startMembership(
        {
          athleteId: first.athlete.id,
          payerUserId: payer.userId,
          scopeId: C.rootScopeId,
          planId: plan.id,
          planName: "Rehearsal monthly",
          priceMinor: 45_000,
          cadence: "monthly",
          startsOn,
          sourceKey: `rehearsal:${first.athlete.id}`,
        },
        { authData: C.owner },
      );
      seen.membership = { status: membership.status, priceMinor: membership.price.amountMinor };
      // 7. the opening balance of that child: now it has a payer
      const balance = await commerce.importOpeningBalances(
        {
          idempotencyKey: idem(),
          csv: `athlete,amount,due_on,note\n${first.athlete.id},450.00,${DUE_ON},Term 1`,
          dryRun: true,
        },
        { authData: C.owner },
      );
      seen.balance = {
        valid: balance.valid,
        rows: balance.rows.map((r) => ({ kind: r.kind, errors: r.errors.map((e) => e.code) })),
      };
      // 8. readiness and Mark live
      const ready = await tenancy.getReadiness({ authData: C.owner });
      seen.readiness = {
        live: ready.live,
        canGoLive: ready.canGoLive,
        blockedReason: ready.blockedReason,
        open: ready.steps
          .filter((x) => x.required && x.state !== "done")
          .map((x) => `${x.id}:${x.state}`),
      };
      // What the owner meets, step by step (pinned: if any answer changes, this test says so).
      expect(seen).toEqual({
        staffCreated: 3,
        teamsCreated: 6,
        athletesCreated: 8,
        athleteFailed: [],
        athleteTotal: 8,
        guardianCreated: 1,
        guardianFailed: [],
        // A membership (the create flow's payer) is what gives an imported athlete a payer: the balance now posts (G3).
        membership: { status: "active", priceMinor: 45_000 },
        balance: { valid: 1, rows: [{ kind: "invoice", errors: [] }] },
        // Mark live stays blocked until the owner has finished seven steps (not part of any import): four
        // settings steps and, since the requirements gate (ACA-2165), verification, agreements and a safeguarding lead.
        readiness: {
          live: false,
          canGoLive: false,
          blockedReason: expect.stringContaining("7 required steps left"),
          open: [
            "companyInfo:not_started",
            "profile:in_progress",
            "verification:not_started",
            "agreements:not_started",
            "safeguardingLead:not_started",
            "payments:not_started",
            "payouts:blocked",
          ],
        },
      });
      await expect(
        tenancy.goLive({ idempotencyKey: idem() }, { authData: C.owner }),
      ).rejects.toMatchObject({
        code: "failed_precondition",
      });
    });
  },
);

describe(
  "Oryx rehearsal: Mark live, once the settings steps are done",
  { timeout: 300_000 },
  () => {
    it("an academy that does not take online payments goes live after company info, a logo/theme and the requirements, with its teams in place", async () => {
      // Whether Oryx takes online payments on day one is an owner decision; without them there are no Stripe steps.
      const D = await academy("orxd", true, true, { onlinePayments: false });
      await tenancy.importTeams(
        { idempotencyKey: idem(), csv: teamsCsv, dryRun: false },
        { authData: D.owner },
      );
      const before = await tenancy.getReadiness({ authData: D.owner });
      expect(before.live).toBe(false);
      expect(
        before.steps
          .filter((x) => x.required && x.state !== "done")
          .map((x) => `${x.id}:${x.state}`),
      ).toEqual([
        "companyInfo:not_started",
        "profile:in_progress",
        "verification:not_started",
        "agreements:not_started",
        "safeguardingLead:not_started",
      ]);
      await tenancy.createBusinessEntity(
        {
          idempotencyKey: idem(),
          legalName: "Rehearsal Sports LLC",
          country: "AE",
          type: "company",
          vatNumber: null,
          crNumber: "CN-1234567",
          address: "Rehearsal Street, Dubai",
        },
        { authData: D.owner },
      );
      await tenancy.saveTenantTheme(
        {
          idempotencyKey: idem(),
          theme: {
            logo: { light: null, dark: null },
            favicon: null,
            primary: "#1D4ED8",
            accent: null,
            radius: "lg",
            fontId: "geist",
            defaultMode: "system",
            allowUserMode: true,
          },
        },
        { authData: D.owner },
      );
      await meetRequirements(D);
      const ready = await tenancy.getReadiness({ authData: D.owner });
      expect({ canGoLive: ready.canGoLive, blockedReason: ready.blockedReason }).toEqual({
        canGoLive: true,
        blockedReason: null,
      });
      const live = await tenancy.goLive({ idempotencyKey: idem() }, { authData: D.owner });
      expect(live).toMatchObject({ live: true, canGoLive: false });
    });
  },
);
