import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { FixtureRuntime, type StorageLike } from "../core/fixture/runtime";
import { OVERSIGHT_METHOD_DOMAINS, OVERSIGHT_TEXT_KEYS, OVERSIGHT_WRITES } from "../index";

/*
 * ACADEMIES, the academy page's Inspections and Cases tabs and the note for officials under
 * Activity (design canvas, board CcAcademy), in the style of contract.test.ts: written against
 * `OversightApi`, run for both sample authorities. The tabs list what the page's tab counts say;
 * a note is saved, shows in the academy's activity for officials only, leaves an audit line with
 * no text, refuses what the server can recognise as a person, and is cleared by the demo's reset.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `academy-tabs-test-${(n += 1)}`;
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

const codeOf = (error: unknown) => (error as { code?: string }).code;
const fieldsOf = (error: unknown) =>
  ((error as { details?: { field: string }[] }).details ?? []).map((d) => d.field);

const NOTE = "Asked the owner to send the renewed first aid certificates before the next visit.";

describe.each(AUTHORITIES)("academy tabs and notes (%s)", (authorityId) => {
  const idOf = async (api: ReturnType<typeof make>["api"], re: RegExp) =>
    (await api.listAcademies({ limit: 100 })).items.find((r) => re.test(r.academy.id))!.academy.id;

  it("lists the calls in the registry, the note as a write", () => {
    expect(OVERSIGHT_METHOD_DOMAINS.getAcademyInspections).toBe("academies");
    expect(OVERSIGHT_METHOD_DOMAINS.addAcademyNote).toBe("academies");
    expect(OVERSIGHT_WRITES).toContain("addAcademyNote");
    expect(OVERSIGHT_WRITES).not.toContain("getAcademyInspections");
  });

  it("lists an academy's visits newest first, as many as the page's tab says", async () => {
    const { api, signInAs } = make(authorityId);
    for (const role of ["head_of_licensing", "chairman"]) {
      await signInAs(role);
      for (const re of [/elite/, /karate/, /falcons/, /gymnastics/]) {
        const id = await idOf(api, re);
        const tab = await api.getAcademyInspections({ academyId: id });
        const page = await api.getAcademy({ academyId: id });
        expect(tab.academy.id).toBe(id);
        expect(tab.items.length).toBe(page.counts.inspections);
        expect(tab.items.every((i) => i.academy.id === id)).toBe(true);
        const days = tab.items.map((i) => `${i.date}T${i.time}`);
        expect([...days].sort().reverse()).toEqual(days);
      }
    }
    const head = await signInAs("head_of_licensing");
    expect(head.role).toBe("head_of_licensing");
    const elite = await idOf(api, /elite/);
    expect((await api.getAcademyInspections({ academyId: elite })).items.length).toBeGreaterThan(0);
    expect((await api.getAcademyInspections({ academyId: elite })).canPlan).toBe(true);
    await signInAs("chairman");
    expect((await api.getAcademyInspections({ academyId: elite })).canPlan).toBe(false);
  });

  it("gives an applicant, an added academy and an academy outside reach the answers they get elsewhere", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const rows = (await api.listAcademies({ limit: 100 })).items;
    const applicant = rows.find((r) => r.licence.status === "applicant")!;
    // An applicant is visited through its application: no plan, though a sample visit may be on file.
    const none = await api.getAcademyInspections({ academyId: applicant.academy.id });
    expect(none.items.length).toBe(
      (await api.getAcademy({ academyId: applicant.academy.id })).counts.inspections,
    );
    expect(none.canPlan).toBe(false);
    const area = (await api.getAddAcademyOptions()).areas[0]!;
    const added = await api.addAcademy({
      name: "Sample Tabs Club",
      areaId: area.areaId,
      sports: ["padel"],
      reportsThrough: "portal",
      idempotencyKey: key(),
    });
    const tab = await api.getAcademyInspections({ academyId: added.row.academy.id });
    expect(tab).toMatchObject({ items: [], canPlan: false });
    const cases = await api.listCases({ academyId: added.row.academy.id });
    expect(cases.items).toEqual([]);
    expect(cases.total).toBe(0);

    await signInAs("inspector", 0);
    const mine = new Set((await api.listAcademies({ limit: 100 })).items.map((r) => r.academy.id));
    const outside = rows.find((r) => !mine.has(r.academy.id))!;
    const gone = await failure(() => api.getAcademyInspections({ academyId: outside.academy.id }));
    const nothing = await failure(() => api.getAcademyInspections({ academyId: "aca_nothing" }));
    expect(codeOf(gone)).toBe("not_found");
    expect((gone as Error).message).toBe((nothing as Error).message);
  });

  it("lists an academy's open cases for the Cases tab, as many as the page's count says", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const karate = await idOf(api, /karate/);
    const tab = await api.listCases({ academyId: karate, limit: 100 });
    const page = await api.getAcademy({ academyId: karate });
    expect(page.counts.cases).toBe(tab.items.length);
    expect(tab.total).toBe(tab.items.length);
    expect(tab.items.length).toBeGreaterThan(0);
    expect(tab.items.every((c) => c.academy.id === karate)).toBe(true);
    // An academy with none, and one that does not exist, are empty lists.
    const elite = await idOf(api, /elite/);
    expect((await api.listCases({ academyId: elite })).items).toEqual([]);
    expect((await api.getAcademy({ academyId: elite })).counts.cases).toBe(0);
    expect((await api.listCases({ academyId: "aca_nothing" })).items).toEqual([]);
    // The head's figures follow the academy the list is cut to (contract.casescounts.test.ts).
    expect((await api.listCases({ academyId: karate })).summary.open).toBe(tab.items.length);
    // A case opened here appears in the tab and in the page's count.
    await api.openCase({
      academyId: elite,
      standardKey: "people.first_aid",
      origin: "requirement",
      grounds: "Two coaches have no valid first aid certificate on the coach register.",
      idempotencyKey: key(),
    });
    expect((await api.listCases({ academyId: elite })).items).toHaveLength(1);
    expect((await api.getAcademy({ academyId: elite })).counts.cases).toBe(1);
  });

  it("adds a note to the activity: newest first, with the official and the words as written", async () => {
    const { api, signInAs } = make(authorityId);
    const head = await signInAs("head_of_licensing");
    const elite = await idOf(api, /elite/);
    const before = await api.getAcademy({ academyId: elite });
    expect(before.can.addNote).toBe(true);
    const entry = await api.addAcademyNote({
      academyId: elite,
      note: `  ${NOTE}  `,
      idempotencyKey: key(),
    });
    expect(entry).toMatchObject({ kind: "official_note", note: NOTE, by: { id: head.id } });
    const after = await api.getAcademy({ academyId: elite });
    expect(after.activity[0]).toEqual(entry);
    expect(after.activity.length).toBeGreaterThanOrEqual(before.activity.length);
    const later = await api.addAcademyNote({
      academyId: elite,
      note: "Second note.",
      idempotencyKey: key(),
    });
    const notes = (await api.getAcademy({ academyId: elite })).activity.filter(
      (a) => a.kind === "official_note",
    );
    expect(notes.map((n) => n.id)).toEqual([later.id, entry.id]);
    const stamps = notes.map((n) => n.at);
    expect(stamps).toEqual([...stamps].sort().reverse());
    // Another official in reach reads it, with who wrote it.
    await signInAs("chairman");
    const seen = (await api.getAcademy({ academyId: elite })).activity.find(
      (a) => a.id === entry.id,
    )!;
    expect(seen).toMatchObject({ note: NOTE, by: { id: head.id } });
    expect(JSON.stringify(seen)).not.toMatch(/ATH-/);
  });

  it("answers a repeated key with the first note and keeps one", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const elite = await idOf(api, /elite/);
    const one = key();
    const first = await api.addAcademyNote({ academyId: elite, note: NOTE, idempotencyKey: one });
    const again = await api.addAcademyNote({ academyId: elite, note: NOTE, idempotencyKey: one });
    expect(again.id).toBe(first.id);
    const notes = (await api.getAcademy({ academyId: elite })).activity.filter(
      (a) => a.kind === "official_note",
    );
    expect(notes).toHaveLength(1);
  });

  it("refuses a note that is too short or too long, or that holds a person", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const elite = await idOf(api, /elite/);
    const refused = async (note: string) => {
      const error = await failure(() =>
        api.addAcademyNote({ academyId: elite, note, idempotencyKey: key() }),
      );
      expect(codeOf(error)).toBe("invalid_argument");
      expect(fieldsOf(error)).toEqual(["note"]);
    };
    await refused("Hi");
    await refused("x".repeat(501));
    await refused("The player ATH-•••• 7731 was injured on Tuesday at the pool.");
    await refused("Write to parent@example.test about the certificate.");
    await refused("Call 0501234567 about the visit on Wednesday.");
    await refused("The athlete was born on 3 March 2014, so the age band is wrong.");
    await refused("Date of birth is on the form the coach filled in.");
    // Nothing was kept.
    const page = await api.getAcademy({ academyId: elite });
    expect(page.activity.filter((a) => a.kind === "official_note")).toEqual([]);
  });

  it("is on the academy's activity only for officials: an academy outside reach is not found", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const rows = (await api.listAcademies({ limit: 100 })).items;
    await signInAs("inspector", 0);
    const mine = new Set((await api.listAcademies({ limit: 100 })).items.map((r) => r.academy.id));
    const outside = rows.find((r) => !mine.has(r.academy.id))!;
    const gone = await failure(() =>
      api.addAcademyNote({ academyId: outside.academy.id, note: NOTE, idempotencyKey: key() }),
    );
    const nothing = await failure(() =>
      api.addAcademyNote({ academyId: "aca_nothing", note: NOTE, idempotencyKey: key() }),
    );
    expect(codeOf(gone)).toBe("not_found");
    expect((gone as Error).message).toBe((nothing as Error).message);
    // The auditor has no academies section: no note, no page.
    await signInAs("auditor");
    const denied = await failure(() =>
      api.addAcademyNote({ academyId: outside.academy.id, note: NOTE, idempotencyKey: key() }),
    );
    expect(codeOf(denied)).toBe("permission_denied");
  });

  it("puts a note on an academy added in the demo, too", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const area = (await api.getAddAcademyOptions()).areas[0]!;
    const added = await api.addAcademy({
      name: "Sample Notes Club",
      areaId: area.areaId,
      sports: ["handball"],
      reportsThrough: "import",
      idempotencyKey: key(),
    });
    const id = added.row.academy.id;
    const entry = await api.addAcademyNote({ academyId: id, note: NOTE, idempotencyKey: key() });
    const page = await api.getAcademy({ academyId: id });
    expect(page.can.addNote).toBe(true);
    expect(page.activity.map((a) => a.kind)).toEqual(["official_note", "application_received"]);
    expect(page.activity[0]).toEqual(entry);
  });

  it("leaves a line in the audit log with the licence number and never the note", async () => {
    const { api, signInAs } = make(authorityId);
    const head = await signInAs("head_of_licensing");
    const elite = await idOf(api, /elite/);
    await api.addAcademyNote({ academyId: elite, note: NOTE, idempotencyKey: key() });
    await signInAs("chairman");
    const log = await api.listAuditEntries({ limit: 100 });
    const line = log.items.find((e) => e.what.key === "academy_note_added")!;
    expect(OVERSIGHT_TEXT_KEYS.auditText).toContain(line.what.key);
    expect(line.kind).toBe("decision");
    expect(line.actor).toMatchObject({ kind: "official", official: { id: head.id } });
    expect(line.academy).toMatchObject({ kind: "one", academy: { id: elite } });
    expect(line.reference).toMatch(/^[A-Z]+-[A-Z]+-\d{4}-\d{4}$/);
    expect(JSON.stringify(line)).not.toContain("first aid");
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
    const elite = await idOf(api, /elite/);
    await api.addAcademyNote({ academyId: elite, note: NOTE, idempotencyKey: key() });
    expect([...memory.values()][0]).toContain("academyNotes");
    expect([...memory.values()][0]).toContain("renewed first aid");
    await api.demo!.resetDemoData({ idempotencyKey: key() });
    expect([...memory.values()][0]).toBe(fresh);
    expect(fresh).not.toContain("renewed first aid");
  });
});
