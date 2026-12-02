import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { safety } from "~encore/clients";

import { applyAthleteRegistered, applyPerson } from "../../read_models/actions/internal.action";
import { ERASED_NAME, onAccountErased } from "../listeners/member-erasure.listener";
import { getOrm } from "../../../database/orm";
import type * as AuditPublish from "../functions/audit-publish.function";

/*
 * Account erased (ACA-2104), reports' part: in every academy that holds the member, their
 * directory row (name + e-mail), the owner name on their saved reports and, when they are an
 * adult athlete's own login, that athlete's row (name + photo) are masked; no name or e-mail of
 * theirs is left. A guardian's child, a minor's own row and another member stay. A redelivery
 * changes nothing, and a late owner event never writes the name back.
 */
const audits: {
  action: string;
  dedupeKey?: string;
  changes?: { field: string; after?: unknown }[];
}[] = [];
vi.mock("../functions/audit-publish.function", async (orig) => {
  const m = await orig<typeof AuditPublish>();
  return {
    ...m,
    recordSystemAudit: vi.fn(async (...args: Parameters<typeof m.recordSystemAudit>) => {
      audits.push(args[2]);
      await m.recordSystemAudit(...args);
    }),
  };
});

let orm: MikroORM;
const [tA, tB, tC] = [newPublicId("tenant"), newPublicId("tenant"), newPublicId("tenant")];
const member = newPublicId("user");
const other = newPublicId("user");
const adultSelf = newPublicId("athlete"); // the member's own login, 24
// The same member's own adult row in academy C: athlete ids are minted per academy (people's
// `athletes.id` and reports' `rpt_athletes.id` are primary keys on their own), never shared.
const adultSelfC = newPublicId("athlete");
const minorSelf = newPublicId("athlete"); // the member's own login, 15: the guardians' child
const child = newPublicId("athlete"); // the member is a guardian: not the member
const NAME = "Rania Haddad";
const EMAIL = "rania.haddad@example.test";

const linkTable: Record<string, Awaited<ReturnType<typeof safety.memberErasureLinks>>["tenants"]> =
  {
    [member]: [
      {
        tenantId: tA,
        selfAthletes: [
          { athleteId: adultSelf, age: 24 },
          { athleteId: minorSelf, age: 15 },
        ],
        guardedAthleteIds: [child],
      },
      // Only safety knows the member here: reports holds nothing of them but the athlete row.
      { tenantId: tC, selfAthletes: [{ athleteId: adultSelfC, age: 24 }], guardedAthleteIds: [] },
    ],
  };

const athlete = (tenantId: string, athleteId: string, first: string, last: string) =>
  withTenant(orm, { tenantID: tenantId }, (em) =>
    applyAthleteRegistered(em, {
      version: 1,
      dedupeKey: `reg:${athleteId}:${tenantId}`,
      tenantId,
      scopeId: newPublicId("scope"),
      scopePath: "root",
      athleteId,
      athlete: { firstName: first, lastName: last, dateOfBirth: "2001-01-01" },
      guardians: [],
      enrollment: null,
      membership: null,
      source: "create",
    } as never),
  );

const person = (tenantId: string, userId: string, name: string, email: string) =>
  withTenant(orm, { tenantID: tenantId }, (em) =>
    applyPerson(em, tenantId, { userId, name, email }),
  );

const savedReport = (tenantId: string, ownerUserId: string, ownerName: string) =>
  withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO saved_reports (id, tenant_id, name, report_key, filters, group_by, owner_user_id, owner_name, shared, created_at)
       VALUES (?::uuid, ?::uuid, 'Weekly', 'attendance', '{}', NULL, ?::uuid, ?, false, now())`,
      [
        fromPublicId("savedReport", newPublicId("savedReport")),
        fromPublicId("tenant", tenantId),
        fromPublicId("user", ownerUserId),
        ownerName,
      ],
    ),
  );

/** Every name / e-mail / photo reports holds in one academy. */
const snapshot = (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => ({
    people: await em.execute<{ user_id: string; name: string; email: string; erased: boolean }[]>(
      `SELECT user_id::text, name, email, erased_at IS NOT NULL AS erased FROM rpt_people`,
    ),
    athletes: await em.execute<{ id: string; name: string; photo_url: string | null }[]>(
      `SELECT id::text, name, photo_url FROM rpt_athletes`,
    ),
    owners: await em.execute<{ owner_user_id: string; owner_name: string }[]>(
      `SELECT owner_user_id::text, owner_name FROM saved_reports`,
    ),
  }));

const leaks = (s: Awaited<ReturnType<typeof snapshot>>) =>
  JSON.stringify(s).includes("Rania") || JSON.stringify(s).includes(EMAIL);

beforeAll(async () => {
  orm = await getOrm();
  vi.spyOn(safety, "memberErasureLinks").mockImplementation(async ({ userId }) => ({
    tenants: linkTable[userId] ?? [],
  }));
  // Academy A: staff directory row, a saved report, their own adult row, a minor self row,
  // their child, and another member.
  await person(tA, member, NAME, EMAIL);
  await person(tA, other, "Omar Saleh", "omar@example.test");
  await savedReport(tA, member, NAME);
  await savedReport(tA, other, "Omar Saleh");
  await athlete(tA, adultSelf, "Rania", "Haddad");
  await athlete(tA, minorSelf, "Lina", "Haddad");
  await athlete(tA, child, "Yousef", "Haddad");
  await withTenant(orm, { tenantID: tA }, (em) =>
    em.execute(`UPDATE rpt_athletes SET photo_url = 'https://img.test/r.jpg' WHERE id = ?::uuid`, [
      fromPublicId("athlete", adultSelf),
    ]),
  );
  // Academy B: only the directory row (a payer). Academy C: only the athlete row.
  await person(tB, member, NAME, EMAIL);
  await athlete(tC, adultSelfC, "Rania", "Haddad");
});

describe("reports member erasure", () => {
  it("leaves no name or e-mail of the erased member in any academy", async () => {
    const r = await onAccountErased({ version: 1, userId: member });
    expect(r.tenants).toBe(3);

    for (const t of [tA, tB, tC]) expect(leaks(await snapshot(t))).toBe(false);

    const a = await snapshot(tA);
    const me = a.people.find((p) => p.user_id === fromPublicId("user", member))!;
    expect(me).toMatchObject({ name: ERASED_NAME, email: "", erased: true });
    expect(a.owners.find((o) => o.owner_user_id === fromPublicId("user", member))!.owner_name).toBe(
      ERASED_NAME,
    );
    const own = a.athletes.find((x) => x.id === fromPublicId("athlete", adultSelf))!;
    expect(own).toMatchObject({ name: ERASED_NAME, photo_url: null });
  });

  it("keeps the child, the minor's own row and the other member", async () => {
    const a = await snapshot(tA);
    const byId = new Map(a.athletes.map((x) => [x.id, x.name]));
    expect(byId.get(fromPublicId("athlete", child))).toBe("Yousef Haddad");
    expect(byId.get(fromPublicId("athlete", minorSelf))).toBe("Lina Haddad");
    expect(a.people.find((p) => p.user_id === fromPublicId("user", other))).toMatchObject({
      name: "Omar Saleh",
      email: "omar@example.test",
      erased: false,
    });
    expect(a.owners.some((o) => o.owner_name === "Omar Saleh")).toBe(true);
  });

  it("audits counts only, once per academy, and a redelivery changes nothing", async () => {
    const mine = audits.filter((x) => x.action === "reports_member.erased");
    expect(mine).toHaveLength(3);
    expect(JSON.stringify(mine)).not.toContain("Rania");
    const a = mine.find((x) => x.dedupeKey === `reports.erased:${tA}:${member}`)!;
    expect(Object.fromEntries(a.changes!.map((c) => [c.field, c.after]))).toEqual({
      directoryRowsMasked: 1,
      savedReportOwnersMasked: 1,
      athleteRowsMasked: 1,
    });

    const again = await onAccountErased({ version: 1, userId: member });
    expect(again).toEqual({ tenants: 0, rows: 0 });
    expect(audits.filter((x) => x.action === "reports_member.erased")).toHaveLength(3);
  });

  it("a late owner event never writes the name, e-mail or photo back", async () => {
    await person(tA, member, NAME, EMAIL);
    await person(tB, member, NAME, EMAIL);
    await athlete(tA, adultSelf, "Rania", "Haddad");
    await athlete(tC, adultSelfC, "Rania", "Haddad");
    for (const t of [tA, tB, tC]) expect(leaks(await snapshot(t))).toBe(false);
  });
});
