import { sport } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { people, org_structure as structure } from "~encore/clients";

import { idem } from "#lib/testing";
import { onCardUpdated } from "../../athletes/listeners/subscriptions.listener";
import { buildTestWorld, draft, type TestWorld } from "../../../__tests__/testing";

/*
 * Row 2.52b round-trip: the academy's custom fields (defined in structure) are validated by
 * people on enroll and edit, stored in the enrollment's `attributes`, kept by a PlayerCard
 * update, and invisible across tenants.
 */

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
  );

let W: TestWorld;
const coded = sport("football").attributeSet.attributes[0]!.key;

beforeAll(async () => {
  W = await buildTestWorld("cfd");
  await structure.createCustomAttribute(
    {
      idempotencyKey: idem(),
      key: "kit_size",
      entityType: "enrollment",
      sportKey: null,
      type: "select",
      label: { en: "Kit size" },
      validation: { options: ["S", "M", "L"] },
    },
    { authData: W.owner },
  );
  await structure.createCustomAttribute(
    {
      idempotencyKey: idem(),
      key: "school",
      entityType: "enrollment",
      sportKey: "swimming",
      type: "text",
      label: { en: "School" },
      validation: { required: true, maxLength: 40 },
    },
    { authData: W.owner },
  );
});

async function athlete() {
  return (await people.createAthlete(draft(null) as never, { authData: W.owner })).athlete.id;
}

const enroll = (athleteId: string, teamId: string, customAttributes?: Record<string, string>) =>
  people.enrollAthlete(
    {
      idempotencyKey: idem(),
      athleteId,
      teamId,
      ...(customAttributes ? { customAttributes } : {}),
    },
    { authData: W.owner },
  );

describe("custom fields on enrollments", () => {
  it("enroll stores valid answers and refuses bad ones", async () => {
    const id = await athlete();
    expect(await code(enroll(id, W.teams.u10.id, { kit_size: "XXL" }))).toBe("invalid_argument");
    expect(await code(enroll(id, W.teams.u10.id, { nickname: "x" }))).toBe("invalid_argument");
    // `school` belongs to swimming only, so a football enrollment can't carry it.
    expect(await code(enroll(id, W.teams.u10.id, { kit_size: "M", school: "A" }))).toBe(
      "invalid_argument",
    );
    const e = await enroll(id, W.teams.u10.id, { kit_size: "M" });
    expect(e.attributes).toEqual({ kit_size: "M" });
    const detail = await people.getAthlete({ id }, { authData: W.owner });
    expect(detail.enrollments.find((x) => x.id === e.id)?.attributes).toEqual({ kit_size: "M" });
  });

  it("required fields are enforced when the form sends answers, not on bulk paths", async () => {
    const id = await athlete();
    expect(await code(enroll(id, W.teams.swim.id, { kit_size: "S" }))).toBe("invalid_argument");
    const e = await enroll(id, W.teams.swim.id, { kit_size: "S", school: "Al Noor" });
    expect(e.attributes).toEqual({ kit_size: "S", school: "Al Noor" });
    const other = await athlete();
    expect((await enroll(other, W.teams.swim.id)).attributes).toEqual({});
  });

  it("edit sets and clears answers and keeps coded sport values; a card update keeps answers", async () => {
    const id = await athlete();
    const e = await enroll(id, W.teams.u10.id, { kit_size: "M" });
    await onCardUpdated({
      version: 1,
      dedupeKey: `card-${e.id}`,
      tenantId: W.tenantId,
      enrollmentId: e.id,
      athleteId: id,
      teamId: W.teams.u10.id,
      sportKey: "football",
      seasonId: W.seasonId,
      values: { [coded]: 70 },
      changed: [coded],
      evolvedTo: null,
      assessmentId: "asm_cf",
      occurredAt: new Date().toISOString(),
    });
    const after = await people.getAthlete({ id }, { authData: W.owner });
    expect(after.enrollments.find((x) => x.id === e.id)?.attributes).toEqual({
      [coded]: 70,
      kit_size: "M",
    });

    const set = (values: Record<string, string>) =>
      people.setEnrollmentCustomAttributes(
        { enrollmentId: e.id, idempotencyKey: idem(), values },
        { authData: W.owner },
      );
    expect((await set({ kit_size: "L" })).attributes).toEqual({ [coded]: 70, kit_size: "L" });
    expect((await set({})).attributes).toEqual({ [coded]: 70 });
    expect(await code(set({ [coded]: "99" }))).toBe("invalid_argument");
  });

  it("only staff who may enroll on the team can edit answers", async () => {
    const id = await athlete();
    const e = await enroll(id, W.teams.u10.id, { kit_size: "M" });
    const r = await code(
      people.setEnrollmentCustomAttributes(
        { enrollmentId: e.id, idempotencyKey: idem(), values: { kit_size: "S" } },
        { authData: W.finance },
      ),
    );
    expect(["permission_denied", "not_found"]).toContain(r);
  });

  it("another academy can't see or edit the enrollment", async () => {
    const id = await athlete();
    const e = await enroll(id, W.teams.u10.id, { kit_size: "M" });
    const X = await buildTestWorld("cfx");
    expect(
      await code(
        people.setEnrollmentCustomAttributes(
          { enrollmentId: e.id, idempotencyKey: idem(), values: { kit_size: "S" } },
          { authData: X.owner },
        ),
      ),
    ).toBe("not_found");
    // Fields are per academy: the other academy has no `kit_size`.
    const theirs = await structure.listCustomAttributes(
      { entityType: "enrollment" },
      { authData: X.owner },
    );
    expect(theirs.items).toEqual([]);
  });
});
