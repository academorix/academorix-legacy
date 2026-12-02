import { randomUUID } from "node:crypto";

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { safety } from "~encore/clients";

import { LEGAL_HOLD_CLINICAL, onAccountErased } from "../listeners/member-erasure.listener";
import { getOrm } from "../../../database/orm";
import type * as AuditPublish from "../functions/audit-publish.function";

/*
 * Account erased (ACA-2018), medical's part. A guardian: the child's card, profile, clinical
 * records are kept, only the guardian's own ids on kept rows are anonymised. An adult athlete:
 * their card, profile and prompt are erased, clinical notes / injuries / clearances are kept and
 * the legal hold is audited (ids and counts only). A redelivery changes nothing; a failing step
 * rolls the academy's whole change back.
 */
const audits: {
  action: string;
  dedupeKey?: string;
  reason?: string | null;
  target: unknown;
  changes?: { field: string; after?: unknown }[];
}[] = [];
let failAudit = false;
vi.mock("../functions/audit-publish.function", async (orig) => {
  const m = await orig<typeof AuditPublish>();
  return {
    ...m,
    recordSystemAudit: vi.fn(async (...args: Parameters<typeof m.recordSystemAudit>) => {
      if (failAudit) throw new Error("audit unavailable");
      audits.push(args[2]);
      await m.recordSystemAudit(...args);
    }),
  };
});

const TOMB = "00000000-0000-0000-0000-000000000000";
const u = (id: string) => fromPublicId("user", id);
const a = (id: string) => fromPublicId("athlete", id);

// Academy G: a guardian and their child. Academy A: an adult athlete. Academy L: a guardian
// whose link to the child is gone (found by the rows they wrote). Academy B: someone else's data.
const tG = newPublicId("tenant");
const tA = newPublicId("tenant");
const tL = newPublicId("tenant");
const tB = newPublicId("tenant");
const guardian = newPublicId("user");
const adult = newPublicId("user");
const medic = newPublicId("user");
const bystander = newPublicId("user");
const child = newPublicId("athlete");
const adultAthlete = newPublicId("athlete");
const minorSelf = newPublicId("athlete"); // a minor with their own login: treated as a child
const strangerChild = newPublicId("athlete");
const lapsedChild = newPublicId("athlete");
const bChild = newPublicId("athlete");

const q = async <T>(tenant: string, sql: string, p: unknown[] = []) =>
  withTenant(await getOrm(), { tenantID: tenant }, async (em) => {
    await em.execute("select set_config('app.medical_clinical', 'on', true)");
    return em.execute<T[]>(sql, p);
  });

async function seedAthlete(tenant: string, ath: string, by: string, answeredBy: string) {
  const t = fromPublicId("tenant", tenant);
  const injury = randomUUID();
  await q(
    tenant,
    `INSERT INTO cards (athlete_id, tenant_id, allergies, updated_at, updated_by)
     VALUES (?::uuid, ?::uuid, '[{"name":"Peanuts","severity":"severe","action":"EpiPen"}]', now(), ?::uuid)`,
    [a(ath), t, u(by)],
  );
  await q(
    tenant,
    `INSERT INTO profiles (athlete_id, tenant_id, immunisations, updated_at, updated_by)
     VALUES (?::uuid, ?::uuid, '["MMR"]', now(), ?::uuid)`,
    [a(ath), t, u(by)],
  );
  await q(
    tenant,
    `INSERT INTO card_prompts (athlete_id, tenant_id, state, answered_by, answered_at)
     VALUES (?::uuid, ?::uuid, 'confirmed', ?::uuid, now())`,
    [a(ath), t, u(answeredBy)],
  );
  await q(
    tenant,
    `INSERT INTO clinical_notes (athlete_id, tenant_id, notes, updated_at, updated_by)
     VALUES (?::uuid, ?::uuid, 'sentinel-clinical-note-never-printed', now(), ?::uuid)`,
    [a(ath), t, u(medic)],
  );
  await q(
    tenant,
    `INSERT INTO injuries (id, tenant_id, athlete_id, label, occurred_on, status, recorded_by, recorded_at)
     VALUES (?::uuid, ?::uuid, ?::uuid, 'Ankle', '2026-01-01', 'open', ?::uuid, now())`,
    [injury, t, a(ath), u(medic)],
  );
  await q(
    tenant,
    `INSERT INTO injury_entries (id, tenant_id, injury_id, kind, body, entered_on, recorded_by, recorded_at)
     VALUES (?::uuid, ?::uuid, ?::uuid, 'diagnosis', 'sentinel-diagnosis-never-printed', '2026-01-02', ?::uuid, now())`,
    [randomUUID(), t, injury, u(medic)],
  );
  await q(
    tenant,
    `INSERT INTO clearances (id, tenant_id, athlete_id, kind, outcome, issued_on, issued_by, issued_by_name, recorded_at)
     VALUES (?::uuid, ?::uuid, ?::uuid, 'pre_participation', 'cleared', '2026-01-03', ?::uuid, 'Dr Medic', now())`,
    [randomUUID(), t, a(ath), u(medic)],
  );
}

interface Counts {
  cards: number;
  profiles: number;
  prompts: number;
  notes: number;
  injuries: number;
  entries: number;
  clearances: number;
  cardBy: string[];
  profileBy: string[];
  promptBy: string[];
  clinicalBy: string[];
}

const counts = async (tenant: string, ath: string): Promise<Counts> => {
  const id = a(ath);
  const one = async (sql: string) => (await q<{ n: number }>(tenant, sql, [id]))[0]!.n;
  const col = async (sql: string) => (await q<{ v: string }>(tenant, sql, [id])).map((r) => r.v);
  return {
    cards: await one(`SELECT count(*)::int AS n FROM cards WHERE athlete_id = ?::uuid`),
    profiles: await one(`SELECT count(*)::int AS n FROM profiles WHERE athlete_id = ?::uuid`),
    prompts: await one(`SELECT count(*)::int AS n FROM card_prompts WHERE athlete_id = ?::uuid`),
    notes: await one(`SELECT count(*)::int AS n FROM clinical_notes WHERE athlete_id = ?::uuid`),
    injuries: await one(`SELECT count(*)::int AS n FROM injuries WHERE athlete_id = ?::uuid`),
    entries: await one(
      `SELECT count(*)::int AS n FROM injury_entries WHERE injury_id IN (SELECT id FROM injuries WHERE athlete_id = ?::uuid)`,
    ),
    clearances: await one(`SELECT count(*)::int AS n FROM clearances WHERE athlete_id = ?::uuid`),
    cardBy: await col(`SELECT updated_by::text AS v FROM cards WHERE athlete_id = ?::uuid`),
    profileBy: await col(`SELECT updated_by::text AS v FROM profiles WHERE athlete_id = ?::uuid`),
    promptBy: await col(
      `SELECT answered_by::text AS v FROM card_prompts WHERE athlete_id = ?::uuid`,
    ),
    clinicalBy: await col(
      `SELECT updated_by::text AS v FROM clinical_notes WHERE athlete_id = ?::uuid`,
    ),
  };
};

// What safety's read model says about each user (the handler trusts the user id only).
const linkTable: Record<
  string,
  {
    tenantId: string;
    selfAthletes: { athleteId: string; age: number }[];
    guardedAthleteIds: string[];
  }[]
> = {
  [guardian]: [{ tenantId: tG, selfAthletes: [], guardedAthleteIds: [child] }],
  [adult]: [
    {
      tenantId: tA,
      selfAthletes: [
        { athleteId: adultAthlete, age: 31 },
        { athleteId: minorSelf, age: 15 },
      ],
      guardedAthleteIds: [],
    },
  ],
};

beforeAll(async () => {
  vi.spyOn(safety, "memberErasureLinks").mockImplementation(async ({ userId }) => ({
    tenants: linkTable[userId] ?? [],
  }));
  await seedAthlete(tG, child, guardian, guardian);
  await seedAthlete(tG, strangerChild, bystander, bystander); // someone else's child, same academy
  await seedAthlete(tA, adultAthlete, adult, adult);
  await seedAthlete(tA, minorSelf, bystander, bystander); // the erased adult's login on a minor
  await seedAthlete(tL, lapsedChild, guardian, guardian); // no safety link left
  await seedAthlete(tB, bChild, bystander, bystander);
});

const mine = (tenant: string) =>
  audits.filter((x) => x.action === "medical_member.erased" && x.dedupeKey?.includes(tenant));

describe("medical: account erased, a guardian", () => {
  it("keeps the child's data and anonymises only the guardian's own ids", async () => {
    const r = await onAccountErased({ version: 1, userId: guardian });
    expect(r.tenants).toBe(2); // academy G (linked) and academy L (found by the rows written)
    for (const [tenant, ath] of [
      [tG, child],
      [tL, lapsedChild],
    ] as const) {
      const c = await counts(tenant, ath);
      // The child's card, profile and prompt stay, clinical records untouched.
      expect(c).toMatchObject({
        cards: 1,
        profiles: 1,
        prompts: 1,
        notes: 1,
        injuries: 1,
        entries: 1,
        clearances: 1,
      });
      // The guardian's id is gone from the kept rows; the medic's authorship is not rewritten.
      expect(c.cardBy).toEqual([TOMB]);
      expect(c.profileBy).toEqual([TOMB]);
      expect(c.promptBy).toEqual([TOMB]);
      expect(c.clinicalBy).toEqual([u(medic)]);
    }
    // Another family's child in the same academy, and another academy: untouched.
    expect(await counts(tG, strangerChild)).toMatchObject({
      cards: 1,
      cardBy: [u(bystander)],
      promptBy: [u(bystander)],
    });
    expect(await counts(tB, bChild)).toMatchObject({ cards: 1, cardBy: [u(bystander)] });
  });

  it("audits ids and counts only, with no legal hold", () => {
    const e = mine(tG)[0]!;
    expect(e.target).toEqual({ type: "user", id: guardian, label: null });
    expect(e.changes).toEqual(
      expect.arrayContaining([
        { field: "cardsErased", after: 0, class: "internal" },
        { field: "cardAuthorsAnonymised", after: 1, class: "internal" },
        { field: "promptAnswersAnonymised", after: 1, class: "internal" },
      ]),
    );
    expect(e.changes!.map((x) => x.field)).not.toContain("heldClinicalNotes");
    expect(e.reason).not.toBe(LEGAL_HOLD_CLINICAL);
    expect(JSON.stringify(e)).not.toMatch(/sentinel|Peanuts|MMR|Ankle/);
  });

  it("a repeat delivery changes nothing", async () => {
    const before = await counts(tG, child);
    const r = await onAccountErased({ version: 1, userId: guardian });
    expect(r.rows).toBe(0);
    expect(await counts(tG, child)).toEqual(before);
  });
});

describe("medical: account erased, an adult athlete", () => {
  it("erases their card, profile and prompt, keeps the clinical records under hold", async () => {
    const r = await onAccountErased({ version: 1, userId: adult });
    expect(r.tenants).toBe(1);
    expect(await counts(tA, adultAthlete)).toMatchObject({
      cards: 0,
      profiles: 0,
      prompts: 0,
      // Kept: notes, injuries (+ timeline) and clearances, authorship untouched.
      notes: 1,
      injuries: 1,
      entries: 1,
      clearances: 1,
      clinicalBy: [u(medic)],
    });
    // A minor with their own login is a child: the card stays (and is not the adult's to erase).
    expect(await counts(tA, minorSelf)).toMatchObject({
      cards: 1,
      profiles: 1,
      prompts: 1,
      notes: 1,
    });
  });

  it("audits the hold with its reason, ids and counts, never a value", () => {
    const e = mine(tA)[0]!;
    expect(e.reason).toBe(LEGAL_HOLD_CLINICAL);
    expect(e.changes).toEqual(
      expect.arrayContaining([
        { field: "cardsErased", after: 1, class: "internal" },
        { field: "profilesErased", after: 1, class: "internal" },
        { field: "cardPromptsErased", after: 1, class: "internal" },
        { field: "heldAthleteIds", after: [adultAthlete], class: "internal" },
        { field: "heldClinicalNotes", after: 1, class: "internal" },
        { field: "heldInjuries", after: 1, class: "internal" },
        { field: "heldInjuryEntries", after: 1, class: "internal" },
        { field: "heldClearances", after: 1, class: "internal" },
      ]),
    );
    expect(JSON.stringify(e)).not.toMatch(/sentinel|Peanuts|MMR|Ankle|Dr Medic/);
  });

  it("a repeat delivery erases nothing more and the hold stands", async () => {
    const before = await counts(tA, adultAthlete);
    expect((await onAccountErased({ version: 1, userId: adult })).rows).toBe(0);
    expect(await counts(tA, adultAthlete)).toEqual(before);
  });

  it("the clinical notes policy is still restrictive", async () => {
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ permissive: string }[]>(
        "SELECT permissive FROM pg_policies WHERE policyname = 'clinical_notes_medical_only'",
      );
    expect(rows.map((x) => x.permissive)).toEqual(["RESTRICTIVE"]);
    // Without the clinical setting the notes stay hidden.
    const hidden = await withTenant(orm, { tenantID: tA }, (em) =>
      em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM clinical_notes`),
    );
    expect(hidden[0]!.n).toBe(0);
  });
});

describe("medical: account erased, a step fails", () => {
  const tR = newPublicId("tenant");
  const user = newPublicId("user");
  const ath = newPublicId("athlete");

  it("rolls the academy's change back, and the redelivery completes it", async () => {
    await seedAthlete(tR, ath, user, user);
    linkTable[user] = [
      { tenantId: tR, selfAthletes: [{ athleteId: ath, age: 40 }], guardedAthleteIds: [] },
    ];
    failAudit = true;
    await expect(onAccountErased({ version: 1, userId: user })).rejects.toThrow(
      "audit unavailable",
    );
    failAudit = false;
    // Nothing was deleted or anonymised.
    expect(await counts(tR, ath)).toMatchObject({
      cards: 1,
      profiles: 1,
      prompts: 1,
      cardBy: [u(user)],
      profileBy: [u(user)],
      promptBy: [u(user)],
    });
    const r = await onAccountErased({ version: 1, userId: user });
    expect(r.rows).toBeGreaterThan(0);
    expect(await counts(tR, ath)).toMatchObject({ cards: 0, profiles: 0, prompts: 0, notes: 1 });
  });
});
