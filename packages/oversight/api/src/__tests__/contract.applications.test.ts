import { describe, expect, it } from "vitest";

import { AUTHORITIES, failure, key, makeAuth, reasonOf } from "../testing/auth-test-kit";
import {
  isApiError,
  isReauthRequired,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_STEP_UP,
  OVERSIGHT_WRITES,
  type AddAcademyInput,
  type StartRegistrationInput,
} from "../index";

/*
 * APPLICATIONS (apps/academorix/docs/src/internal/specs/oversight-api.md, ACADEMIES): "Start a registration" is an intake with
 * a status and a timeline on the clock; an approved application becomes a register entry that is
 * counted in the register, the overview, the map and the national figures.
 */

type T = ReturnType<typeof makeAuth>;
const SECOND = 1000;
const REASON = "The premises and the coaching staff were checked against the pack and meet it.";

describe.each(AUTHORITIES)("applications (%s)", (authorityId) => {
  async function ready() {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const options = await t.api.getRegistrationOptions();
    return { t, area: options.areas[0]! };
  }
  const input = (
    areaId: string,
    over: Partial<StartRegistrationInput> = {},
  ): StartRegistrationInput => ({
    academyName: "Sample Harbour Rowing Club",
    sports: ["athletics"],
    areaId,
    contactRole: "director",
    idempotencyKey: key(),
    ...over,
  });
  const figures = async (t: T, officeId: string) => ({
    register: await t.api.getRegisterSummary(),
    office: await t.api.getRegisterSummary({ scope: officeId }),
    overview: (await t.api.getOverview()).kpis.academies,
    map: (await t.api.getMapAcademies()).total,
    national: (await t.api.getNational()).total.academies,
    nationalOffice: (await t.api.getNational()).offices.find((o) => o.officeId === officeId)!
      .academies,
    list: (await t.api.listAcademies({ limit: 100 })).total,
  });

  it("is in the registry; addAcademy stays beside it", () => {
    for (const m of [
      "getRegistrationOptions",
      "startRegistration",
      "listApplications",
      "getApplication",
      "decideApplication",
      "requestMoreInformation",
      "addAcademy",
    ] as const)
      expect(OVERSIGHT_METHOD_DOMAINS[m]).toBe("academies");
    for (const m of ["startRegistration", "decideApplication", "requestMoreInformation"] as const)
      expect(OVERSIGHT_WRITES).toContain(m);
    expect(OVERSIGHT_WRITES).not.toContain("listApplications");
    expect(OVERSIGHT_WRITES).not.toContain("getRegistrationOptions");
    expect(OVERSIGHT_STEP_UP.decideApplication).toBe("approval");
  });

  it("starts a registration: a reference, a status, a timeline, and an applicant on the register", async () => {
    const { t, area } = await ready();
    const k = key();
    const app = await t.api.startRegistration(
      input(area.areaId, { idempotencyKey: k, academyName: "  Sample   Harbour Rowing Club " }),
    );
    expect(app.reference).toMatch(/^[A-Z]+-2026-0208$/);
    expect(app).toMatchObject({
      academyName: "Sample Harbour Rowing Club",
      status: "received",
      contactRole: "director",
      areaId: area.areaId,
      officeId: area.officeId,
      sports: ["athletics"],
    });
    expect(app.timeline.map((e) => e.kind)).toEqual(["received"]);
    expect(app.can).toEqual({ decide: true, requestInformation: true });
    // A replay answers the same application and makes no second.
    expect(
      (await t.api.startRegistration(input(area.areaId, { idempotencyKey: k }))).reference,
    ).toBe(app.reference);
    const list = await t.api.listApplications();
    expect(list.items.map((r) => r.reference)).toEqual([app.reference]);
    expect(await t.api.getApplication({ applicationId: app.reference })).toMatchObject({
      status: "received",
    });
    // The register lists the academy as an applicant, as before.
    const row = (await t.api.listAcademies({ q: "Harbour Rowing", limit: 10 })).items[0]!;
    expect(row.licence).toMatchObject({ status: "applicant", number: app.reference });
    await t.signInAs("auditor");
    expect((await t.api.listAuditEntries({ limit: 3 })).items.map((i) => i.what.key)).toContain(
      "started_registration",
    );
  });

  it("offers the areas in reach, the sports, how an academy reports and the name's length", async () => {
    const { t } = await ready();
    const options = await t.api.getRegistrationOptions();
    const session = await t.api.getSession();
    expect(options.areas.length).toBeGreaterThan(3);
    for (const area of options.areas)
      expect(session.profile.areas.map((a) => a.id)).toContain(area.areaId);
    expect(options.sports).toContain("athletics");
    expect(options.sports).not.toContain("generic");
    expect(options.routes).toEqual(["academorix", "portal", "import"]);
    expect(options.nameLength).toEqual({ min: 3, max: 80 });
    // The deprecated read answers the same areas and sports, so nothing differs by which is used.
    const old = await t.api.getAddAcademyOptions();
    expect(options.areas).toEqual(old.areas);
    expect(options.sports).toEqual(old.sports);
    // A role that cannot register has none.
    await t.signInAs("inspector", 0);
    expect(await failure(() => t.api.getRegistrationOptions())).toMatchObject({
      code: "permission_denied",
    });
  });

  it("keeps how the academy reports: the portal when none is given, the register shows it", async () => {
    const { t, area } = await ready();
    const none = await t.api.startRegistration(input(area.areaId));
    expect(none.reportsThrough).toBe("portal");
    const imp = await t.api.startRegistration(
      input(area.areaId, { academyName: "Sample Dune Archery Club", reportsThrough: "import" }),
    );
    expect(imp.reportsThrough).toBe("import");
    expect((await t.api.getApplication({ applicationId: imp.reference })).reportsThrough).toBe(
      "import",
    );
    const row = (await t.api.listAcademies({ q: "Dune Archery", limit: 10 })).items[0]!;
    expect(row.reportsThrough).toBe("import");
    const error = await failure(() =>
      t.api.startRegistration(
        input(area.areaId, {
          academyName: "Sample Bay Cycling Club",
          reportsThrough: "fax" as never,
        }),
      ),
    );
    expect(isApiError(error) && error.details.map((d) => d.field)).toEqual(["reportsThrough"]);
  });

  it("moves with the clock: in review a little after it was received", async () => {
    const { t, area } = await ready();
    const app = await t.api.startRegistration(input(area.areaId));
    t.advance(21 * SECOND);
    const read = await t.api.getApplication({ applicationId: app.reference });
    expect(read.status).toBe("in_review");
    expect(read.timeline.map((e) => e.kind)).toEqual(["received", "review_started"]);
    expect((await t.api.listApplications({ status: "in_review" })).total).toBe(1);
    expect((await t.api.listApplications({ status: "received" })).total).toBe(0);
    expect((await t.api.listApplications({ q: "harbour" })).total).toBe(1);
    expect((await t.api.listApplications({ q: "nothing-like-it" })).total).toBe(0);
  });

  it("refuses a bad name, area, sport or role, a person in the name, and an academy that exists", async () => {
    const { t, area } = await ready();
    const fields = async (over: Partial<StartRegistrationInput>) => {
      const e = await failure(() => t.api.startRegistration(input(area.areaId, over)));
      expect(isApiError(e, "invalid_argument")).toBe(true);
      return (e as { details: { field: string }[] }).details.map((d) => d.field);
    };
    expect(await fields({ academyName: "ab" })).toContain("academyName");
    expect(await fields({ areaId: "area_nowhere" })).toContain("areaId");
    expect(await fields({ sports: [] })).toContain("sports");
    expect(await fields({ sports: ["quidditch" as never] })).toContain("sports");
    expect(await fields({ contactRole: "wizard" as never })).toContain("contactRole");
    expect(
      reasonOf(
        await failure(() =>
          t.api.startRegistration(input(area.areaId, { academyName: "Club of ATH-•••• 7731" })),
        ),
      ),
    ).toBe("person_in_text");
    await t.api.startRegistration(input(area.areaId));
    expect(reasonOf(await failure(() => t.api.startRegistration(input(area.areaId))))).toBe(
      "academy_exists",
    );
    const existing = (await t.api.listAcademies({ limit: 1 })).items[0]!.academy.name.en;
    expect(
      reasonOf(
        await failure(() => t.api.startRegistration(input(area.areaId, { academyName: existing }))),
      ),
    ).toBe("academy_exists");
  });

  it("asks for more information, answers it on the clock, and does not approve while it waits", async () => {
    const { t, area } = await ready();
    const app = await t.api.startRegistration(input(area.areaId));
    const asked = await t.api.requestMoreInformation({
      applicationId: app.reference,
      message: "Please send the lease of the training ground and the first aid certificate.",
      revision: app.revision,
      idempotencyKey: key(),
    });
    expect(asked.status).toBe("needs_information");
    expect(asked.asked?.message).toContain("lease");
    expect(asked.can).toEqual({ decide: true, requestInformation: false });
    expect(
      reasonOf(
        await failure(() =>
          t.api.decideApplication({
            applicationId: app.reference,
            decision: "approve",
            reason: REASON,
            idempotencyKey: key(),
          }),
        ),
      ),
    ).toBe("waiting_for_information");
    expect(
      reasonOf(
        await failure(() =>
          t.api.requestMoreInformation({
            applicationId: app.reference,
            message: "Please send the lease of the training ground again, thank you.",
            idempotencyKey: key(),
          }),
        ),
      ),
    ).toBe("waiting_for_information");
    const stale = await failure(() =>
      t.api.requestMoreInformation({
        applicationId: app.reference,
        message: "Please send the lease of the training ground again, thank you.",
        revision: app.revision,
        idempotencyKey: key(),
      }),
    );
    expect(reasonOf(stale)).toBe("stale_revision");
    t.advance(61 * SECOND);
    const back = await t.api.getApplication({ applicationId: app.reference });
    expect(back.status).toBe("in_review");
    // In the order it happened: asked at once, review began after twenty seconds, the reply after sixty.
    expect(back.timeline.map((e) => e.kind)).toEqual([
      "received",
      "information_requested",
      "review_started",
      "information_received",
    ]);
  });

  it("approves: the academy is licensed and counted in the register, overview, map and national figures", async () => {
    const { t, area } = await ready();
    const before = await figures(t, area.officeId);
    const app = await t.api.startRegistration(input(area.areaId));
    const applicant = await figures(t, area.officeId);
    expect(applicant.register.applicants).toBe(before.register.applicants + 1);
    expect(applicant.register.total).toBe(before.register.total + 1);

    const approved = await t.api.decideApplication({
      applicationId: app.reference,
      decision: "approve",
      reason: REASON,
      revision: app.revision,
      idempotencyKey: key(),
    });
    expect(approved.status).toBe("approved");
    expect(approved.licenceNumber).toMatch(/^[A-Z]+-[A-Z]+-2026-0208$/);
    expect(approved.academy?.name.en).toBe("Sample Harbour Rowing Club");
    expect(approved.timeline[approved.timeline.length - 1]).toMatchObject({
      kind: "approved",
      note: REASON,
    });
    expect(approved.can).toEqual({ decide: false, requestInformation: false });
    expect(
      reasonOf(
        await failure(() =>
          t.api.decideApplication({
            applicationId: app.reference,
            decision: "decline",
            reason: REASON,
            idempotencyKey: key(),
          }),
        ),
      ),
    ).toBe("already_decided");

    // Counted like every other academy, once.
    const after = await figures(t, area.officeId);
    expect(after.register.total).toBe(before.register.total + 1);
    expect(after.register.licensed).toBe(before.register.licensed + 1);
    expect(after.register.applicants).toBe(before.register.applicants);
    expect(after.register.figures.find((f) => f.key === "licensed")!.count).toBe(
      before.register.figures.find((f) => f.key === "licensed")!.count + 1,
    );
    expect(after.office.total).toBe(before.office.total + 1);
    expect(after.overview).toEqual({
      total: before.overview.total + 1,
      licensed: before.overview.licensed + 1,
      applicants: before.overview.applicants,
    });
    expect(after.map).toBe(before.map + 1);
    expect(after.national).toBe(before.national + 1);
    expect(after.nationalOffice).toBe(before.nationalOffice + 1);
    expect(after.list).toBe(before.list + 1);
    // The sample world's own figures come back unchanged for a reader of nothing added.
    const row = (await t.api.listAcademies({ q: "Harbour Rowing", limit: 10 })).items[0]!;
    expect(row.licence).toMatchObject({ status: "licensed", number: approved.licenceNumber });
    expect(row.band).toBe("provisional");
    const page = await t.api.getAcademy({ academyId: approved.academy!.id });
    expect(page.licence.status).toBe("licensed");
    // No figure moves for the other authority's world, and a reset forgets it.
    await t.api.demo!.resetDemoData({ idempotencyKey: key() });
    await t.signInAs("head_of_licensing");
    expect((await figures(t, area.officeId)).national).toBe(before.national);
  });

  it("declines: the applicant leaves the register's list and nothing is counted", async () => {
    const { t, area } = await ready();
    const before = await figures(t, area.officeId);
    const app = await t.api.startRegistration(input(area.areaId));
    const declined = await t.api.decideApplication({
      applicationId: app.reference,
      decision: "decline",
      reason: REASON,
      idempotencyKey: key(),
    });
    expect(declined.status).toBe("declined");
    expect(declined.licenceNumber).toBeUndefined();
    const after = await figures(t, area.officeId);
    expect(after.register.total).toBe(before.register.total);
    expect(after.national).toBe(before.national);
    expect((await t.api.listAcademies({ q: "Harbour Rowing", limit: 10 })).items).toEqual([]);
    // The name is free again.
    const again = await t.api.startRegistration(input(area.areaId));
    expect(again.reference).toMatch(/-0209$/);
    expect((await t.api.listApplications({ status: "declined" })).total).toBe(1);
  });

  it("validates a decision: its words, a person in them and a step-up that is stale", async () => {
    const { t, area } = await ready();
    const app = await t.api.startRegistration(input(area.areaId));
    const bad = await failure(() =>
      t.api.decideApplication({
        applicationId: app.reference,
        decision: "approve",
        reason: "too short",
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(bad, "invalid_argument")).toBe(true);
    expect(
      reasonOf(
        await failure(() =>
          t.api.decideApplication({
            applicationId: app.reference,
            decision: "approve",
            reason: "Approved because of ATH-•••• 7731 and the coach on the roster list.",
            idempotencyKey: key(),
          }),
        ),
      ),
    ).toBe("person_in_text");
    expect(
      isApiError(
        await failure(() =>
          t.api.decideApplication({
            applicationId: app.reference,
            decision: "maybe" as never,
            reason: REASON,
            idempotencyKey: key(),
          }),
        ),
        "invalid_argument",
      ),
    ).toBe(true);
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    const needs = await failure(() =>
      t.api.decideApplication({
        applicationId: app.reference,
        decision: "approve",
        reason: REASON,
        idempotencyKey: key(),
      }),
    );
    expect(isReauthRequired(needs)).toBe(true);
    expect(
      isApiError(
        await failure(() => t.api.getApplication({ applicationId: "APP-2026-9999" })),
        "not_found",
      ),
    ).toBe(true);
  });

  it("keeps addAcademy working as a thin wrapper that starts a registration", async () => {
    const { t, area } = await ready();
    const added = await t.api.addAcademy({
      name: "Sample Harbour Rowing Club",
      areaId: area.areaId,
      sports: ["athletics"],
      reportsThrough: "import",
      idempotencyKey: key(),
    } satisfies AddAcademyInput);
    expect(added.row.licence.status).toBe("applicant");
    const list = await t.api.listApplications();
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({ reference: added.applicationNumber, status: "received" });
    await t.signInAs("auditor");
    expect((await t.api.listAuditEntries({ limit: 3 })).items.map((i) => i.what.key)).toContain(
      "academy_added",
    );
  });

  it("is for those who plan licences, and read for those who open the register", async () => {
    const { t, area } = await ready();
    const app = await t.api.startRegistration(input(area.areaId));
    await t.signInAs("inspector");
    // Whoever may read the register reads applications; writing is for the licensing roles.
    const e = await failure(() =>
      t.api.startRegistration(input(area.areaId, { academyName: "Another Club" })),
    );
    expect(isApiError(e, "permission_denied")).toBe(true);
    // Reading follows the caller's reach (an inspector of one office does not see another's); deciding is for the licensing roles.
    expect(typeof (await t.api.listApplications()).total).toBe("number");
    const d = await failure(() =>
      t.api.decideApplication({
        applicationId: app.reference,
        decision: "approve",
        reason: REASON,
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(d, "permission_denied")).toBe(true);
  });
});
