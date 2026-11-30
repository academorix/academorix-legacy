import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { FixtureRuntime, type StorageLike } from "../core/fixture/runtime";
import {
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_TEXT_KEYS,
  OVERSIGHT_WRITES,
  type AddAcademyInput,
} from "../index";

/*
 * ACADEMIES, adding an academy (design canvas, board CcRegister "Add an academy"), in the style of
 * contract.test.ts: written against `OversightApi`, run for both sample authorities. The academy
 * joins the register as an applicant (licence pending, no score, no figures) for the session; it
 * is saved, shows in the list, the head, its own page and drawer and the audit log, and the
 * demo's reset clears it. It is never a real academy and holds no child.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `register-add-test-${(n += 1)}`;
})();

function make(authorityId: string, storage: StorageLike | null = null) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId, storage });
  return {
    api,
    async signInAs(role: string, nth = 0) {
      const official = (await api.demo!.listDemoOfficials()).filter((o) => o.role === role)[nth];
      if (!official) throw new Error(`no sample official ${nth} with role ${role}`);
      await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
      return official;
    },
  };
}

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

const reasonOf = (error: unknown) => (error as { reason?: string }).reason;
const codeOf = (error: unknown) => (error as { code?: string }).code;
const fieldsOf = (error: unknown) =>
  ((error as { details?: { field: string }[] }).details ?? []).map((d) => d.field);

const NAME = "Sample Harbour Rowing Club";

describe.each(AUTHORITIES)("adding an academy (%s)", (authorityId) => {
  const input = (over: Partial<AddAcademyInput> = {}, areaId = ""): AddAcademyInput => ({
    name: NAME,
    areaId,
    sports: ["athletics"],
    reportsThrough: "portal",
    idempotencyKey: key(),
    ...over,
  });

  it("is in the registry as a read and a write of the academies domain", () => {
    expect(OVERSIGHT_METHOD_DOMAINS.getAddAcademyOptions).toBe("academies");
    expect(OVERSIGHT_METHOD_DOMAINS.addAcademy).toBe("academies");
    expect(OVERSIGHT_WRITES).toContain("addAcademy");
    expect(OVERSIGHT_WRITES).not.toContain("getAddAcademyOptions");
  });

  it("offers the areas in reach, the sports, the routes and the next application number", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const options = await api.getAddAcademyOptions();
    const session = await api.getSession();
    expect(options.areas.length).toBeGreaterThan(3);
    for (const area of options.areas)
      expect(session.profile.areas.map((a) => a.id)).toContain(area.areaId);
    expect(options.sports).toContain("athletics");
    expect(options.sports).not.toContain("generic");
    expect(options.routes).toEqual(["academorix", "portal", "import"]);
    expect(options.nameLength).toEqual({ min: 3, max: 80 });
    expect(options.nextApplicationNumber).toMatch(/^[A-Z]+-2026-0208$/);
    expect((await api.getRegisterSummary()).canAdd).toBe(true);
  });

  it("adds an applicant: no score, no athletes, licence pending under an application number", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const options = await api.getAddAcademyOptions();
    const area = options.areas[0]!;
    const before = await api.getRegisterSummary();
    const beforeOffice = await api.getRegisterSummary({ scope: area.officeId });
    const beforeList = await api.listAcademies({ limit: 100 });

    const added = await api.addAcademy(
      input({ name: `  ${NAME}  `, sports: ["athletics", "swimming"] }, area.areaId),
    );
    expect(added.applicationNumber).toBe(options.nextApplicationNumber);
    const row = added.row;
    expect(row).toMatchObject({
      areaId: area.areaId,
      officeId: area.officeId,
      athletes: null,
      band: "none",
      score: null,
      gateFailed: false,
      lastInspection: null,
      openFindings: 0,
      canPlanInspection: false,
      canOpen: true,
      reportsThrough: "portal",
    });
    expect(row.academy.name.en).toBe(NAME);
    expect(row.licence).toMatchObject({ number: added.applicationNumber, status: "applicant" });
    expect(row.sports).toEqual(["athletics", "swimming"]);
    expect(JSON.stringify(added)).not.toMatch(/ATH-/);

    // The head of the register counts it once, as an applicant.
    const after = await api.getRegisterSummary();
    expect(after.total).toBe(before.total + 1);
    expect(after.applicants).toBe(before.applicants + 1);
    expect(after.reportsThrough.portal).toBe(before.reportsThrough.portal + 1);
    expect(after.licensed).toBe(before.licensed);
    const count = (s: typeof after, k: string) => s.figures.find((f) => f.key === k)!.count;
    expect(count(after, "all")).toBe(count(before, "all") + 1);
    expect(count(after, "applicants")).toBe(count(before, "applicants") + 1);
    expect(count(after, "licensed")).toBe(count(before, "licensed"));
    // Narrowed to its office the head counts it there only.
    expect((await api.getRegisterSummary({ scope: area.officeId })).total).toBe(
      beforeOffice.total + 1,
    );

    // In the list, by name, by licence status, by band, sport and route, and in its office.
    const list = await api.listAcademies({ limit: 100 });
    expect(list.total).toBe(beforeList.total + 1);
    expect(list.items.map((r) => r.academy.id)).toContain(row.academy.id);
    expect(
      (await api.listAcademies({ q: "harbour rowing" })).items.map((r) => r.academy.id),
    ).toEqual([row.academy.id]);
    expect((await api.listAcademies({ q: added.applicationNumber })).total).toBe(1);
    const applicants = await api.listAcademies({ licenceStatus: "applicant", limit: 100 });
    expect(applicants.items.map((r) => r.academy.id)).toContain(row.academy.id);
    expect(
      (await api.listAcademies({ licenceStatus: "licensed", limit: 100 })).items.map(
        (r) => r.academy.id,
      ),
    ).not.toContain(row.academy.id);
    expect(
      (await api.listAcademies({ band: "none", limit: 100 })).items.map((r) => r.academy.id),
    ).toContain(row.academy.id);
    expect(
      (await api.listAcademies({ sport: "swimming", limit: 100 })).items.map((r) => r.academy.id),
    ).toContain(row.academy.id);
    expect(
      (await api.listAcademies({ sport: "football", limit: 100 })).items.map((r) => r.academy.id),
    ).not.toContain(row.academy.id);
    expect(
      (await api.listAcademies({ reportsThrough: "import", limit: 100 })).items.map(
        (r) => r.academy.id,
      ),
    ).not.toContain(row.academy.id);
    expect(
      (await api.listAcademies({ scope: area.officeId, limit: 100 })).items.map(
        (r) => r.academy.id,
      ),
    ).toContain(row.academy.id);
    // Ordering by name finds it where its letters put it.
    const byName = (await api.listAcademies({ sort: "name", limit: 100 })).items.map(
      (r) => r.academy.id,
    );
    expect(byName).toContain(row.academy.id);

    // It has a page and a drawer of its own.
    const page = await api.getAcademy({ academyId: row.academy.id });
    expect(page).toMatchObject({
      addedHere: true,
      band: "none",
      score: null,
      pillars: null,
      staff: null,
      athletes: null,
      branches: [],
      can: { planInspection: false, requestRecords: false, openCase: false },
    });
    expect(page.licence.status).toBe("applicant");
    expect(page.counts).toEqual({ inspections: 0, openFindings: 0, cases: 0 });
    expect(page.requirements.approved).toBe(0);
    expect(page.requirements.notYet).toBe(page.requirements.total);
    expect(page.activity).toHaveLength(1);
    expect(page.activity[0]!.kind).toBe("application_received");
    const entity = await api.getEntity({ kind: "academy", id: row.academy.id });
    expect(entity).toMatchObject({ kind: "academy", athletes: null, pillars: null, staff: null });
    expect(JSON.stringify(page) + JSON.stringify(entity)).not.toMatch(/ATH-/);
    // What needs the sample world's tables answers as an academy that does not exist.
    const nothing = await failure(() => api.getScorecard({ academyId: row.academy.id }));
    expect(codeOf(nothing)).toBe("not_found");
  });

  it("leaves a line in the audit log with the application number and no more", async () => {
    const { api, signInAs } = make(authorityId);
    const licensing = await signInAs("head_of_licensing");
    const area = (await api.getAddAcademyOptions()).areas[0]!;
    const added = await api.addAcademy(input({}, area.areaId));
    await signInAs("chairman");
    const log = await api.listAuditEntries({ limit: 100 });
    const line = log.items.find((e) => e.reference === added.applicationNumber)!;
    expect(line.what.key).toBe("academy_added");
    expect(OVERSIGHT_TEXT_KEYS.auditText).toContain(line.what.key);
    expect(line.actor).toMatchObject({ kind: "official", official: { id: licensing.id } });
    expect(JSON.stringify(line)).not.toContain(NAME);
  });

  it("numbers academies one after the other and answers a repeated key with the first", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const area = (await api.getAddAcademyOptions()).areas[1]!;
    const one = key();
    const first = await api.addAcademy({ ...input({}, area.areaId), idempotencyKey: one });
    const again = await api.addAcademy({ ...input({}, area.areaId), idempotencyKey: one });
    expect(again.row.academy.id).toBe(first.row.academy.id);
    const second = await api.addAcademy(input({ name: "Sample Dune Archery Club" }, area.areaId));
    expect(second.row.academy.id).not.toBe(first.row.academy.id);
    const serial = (n: string) => Number(n.split("-").pop());
    expect(serial(second.applicationNumber)).toBe(serial(first.applicationNumber) + 1);
    const summary = await api.getRegisterSummary();
    const fresh = make(authorityId);
    await fresh.signInAs("head_of_licensing");
    expect(summary.total).toBe((await fresh.api.getRegisterSummary()).total + 2);
  });

  it("checks the name, the area, the sports and the route field by field", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const before = await api.getRegisterSummary();
    const error = await failure(() =>
      api.addAcademy(
        input(
          {
            name: "Hi",
            sports: [],
            reportsThrough: "fax" as AddAcademyInput["reportsThrough"],
          },
          "area_nowhere",
        ),
      ),
    );
    expect(codeOf(error)).toBe("invalid_argument");
    expect(fieldsOf(error).sort()).toEqual(["areaId", "name", "reportsThrough", "sports"]);
    const area = (await api.getAddAcademyOptions()).areas[0]!;
    const sport = await failure(() =>
      api.addAcademy(input({ sports: ["quidditch" as never] }, area.areaId)),
    );
    expect(fieldsOf(sport)).toEqual(["sports"]);
    const long = await failure(() => api.addAcademy(input({ name: "x".repeat(81) }, area.areaId)));
    expect(fieldsOf(long)).toEqual(["name"]);
    // Nothing was added by any of the refusals.
    expect((await api.getRegisterSummary()).total).toBe(before.total);
  });

  it("refuses a name the register already has, in any case, and counts nothing for it", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const area = (await api.getAddAcademyOptions()).areas[0]!;
    const before = await api.getRegisterSummary();
    const existing = (await api.listAcademies({ limit: 100 })).items[0]!.academy.name.en;
    const sample = await failure(() =>
      api.addAcademy(input({ name: existing.toUpperCase() }, area.areaId)),
    );
    expect(codeOf(sample)).toBe("failed_precondition");
    expect(reasonOf(sample)).toBe("academy_exists");
    await api.addAcademy(input({}, area.areaId));
    const again = await failure(() =>
      api.addAcademy(input({ name: NAME.toLowerCase() }, area.areaId)),
    );
    expect(reasonOf(again)).toBe("academy_exists");
    expect((await api.getRegisterSummary()).total).toBe(before.total + 1);
  });

  it("is for the head of licensing: an inspector cannot add, and sees only their own office's", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const areas = (await api.getAddAcademyOptions()).areas;
    // The offices of the two inspectors are not the same one.
    await signInAs("inspector", 0);
    const mineOffice = (await api.listAcademies({ limit: 1 })).items[0]!.officeId;
    await signInAs("inspector", 1);
    const otherOffice = (await api.listAcademies({ limit: 1 })).items[0]!.officeId;
    expect(otherOffice).not.toBe(mineOffice);

    await signInAs("head_of_licensing");
    const area = areas.find((a) => a.officeId === mineOffice)!;
    const added = await api.addAcademy(input({}, area.areaId));
    const id = added.row.academy.id;

    await signInAs("inspector", 0);
    expect((await api.getRegisterSummary()).canAdd).toBe(false);
    expect(codeOf(await failure(() => api.getAddAcademyOptions()))).toBe("permission_denied");
    expect(codeOf(await failure(() => api.addAcademy(input({}, area.areaId))))).toBe(
      "permission_denied",
    );
    expect((await api.listAcademies({ limit: 100 })).items.map((r) => r.academy.id)).toContain(id);
    expect((await api.getAcademy({ academyId: id })).addedHere).toBe(true);

    // The inspector of another office gets the answer an id that does not exist gets.
    await signInAs("inspector", 1);
    expect((await api.listAcademies({ limit: 100 })).items.map((r) => r.academy.id)).not.toContain(
      id,
    );
    const page = await failure(() => api.getAcademy({ academyId: id }));
    const entity = await failure(() => api.getEntity({ kind: "academy", id }));
    const nothing = await failure(() => api.getAcademy({ academyId: "aca_new_2026_9999" }));
    expect(codeOf(page)).toBe("not_found");
    expect(codeOf(entity)).toBe("not_found");
    expect((page as Error).message).toBe((nothing as Error).message);
  });

  it("is forgotten by the demo's reset, like every other write", async () => {
    const memory = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (k) => memory.get(k) ?? null,
      setItem: (k, v) => void memory.set(k, v),
      removeItem: (k) => void memory.delete(k),
    };
    const { api, signInAs } = make(authorityId, storage);
    const fresh = JSON.stringify(
      new FixtureRuntime({ latencyMs: 0, authorityId, storage: null }).state,
    );
    await signInAs("head_of_licensing");
    const area = (await api.getAddAcademyOptions()).areas[0]!;
    await api.addAcademy(input({}, area.areaId));
    expect([...memory.values()][0]).toContain("addedAcademies");
    expect([...memory.values()][0]).toContain(NAME);
    await api.demo!.resetDemoData({ idempotencyKey: key() });
    expect([...memory.values()][0]).toBe(fresh);
    expect(fresh).not.toContain(NAME);
  });
});
