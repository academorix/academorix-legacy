import { describe, expect, it } from "vitest";

import {
  canonicalJson,
  checklistContentHash,
  checklistItemCount,
  CHECKLIST_LOCALE,
  prepareChecklist,
} from "./checklist";

/* The checklist kind of the forms engine (IN-10): the authoring rules, pure. */

const item = (over: Record<string, unknown> = {}) => ({
  key: "dsl_named",
  section: "safeguarding",
  text: {
    en: "A safeguarding lead is named",
    ar: "يوجد مسؤول حماية معيّن",
    ru: "Назначен ответственный за защиту",
  },
  standardKey: "safeguarding.dsl",
  type: "outcome",
  evidence: { when: "when_not_met", types: ["photo"], max: 3 },
  severity: "major",
  replyDays: 14,
  gate: true,
  pillar: "safeguarding",
  weight: 10,
  onFile: false,
  ...over,
});

const doc = (items: unknown[] = [item()], over: Record<string, unknown> = {}) => ({
  format: 1,
  kind: "checklist",
  key: "ignored",
  version: 99,
  title: { en: "Core", ar: "الأساسي", ru: "Основной" },
  source: "core",
  items,
  ...over,
});

const issuesOf = (input: unknown) => {
  const r = prepareChecklist(input, "core", 1);
  return r.ok ? [] : r.issues;
};

describe("checklist documents", () => {
  it("takes the URL key and the server's version over the client's", () => {
    const r = prepareChecklist(doc(), "core", 3);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.document.key).toBe("core");
      expect(r.document.version).toBe(3);
      expect(checklistItemCount(r.document)).toBe(1);
    }
  });

  it("accepts the locale keys of every language the engine serves (A10)", () => {
    for (const l of ["en", "ar", "ru", "fil", "zh-Hans", "pt-BR"])
      expect(CHECKLIST_LOCALE.test(l)).toBe(true);
    for (const l of ["EN", "english", "pt_br", "zh-hans"])
      expect(CHECKLIST_LOCALE.test(l)).toBe(false);
    expect(
      issuesOf(doc([item({ text: { fil: "Mayroong", "zh-Hans": "有", "pt-BR": "Há" } })])),
    ).toEqual([]);
  });

  it("refuses an empty module and a duplicate item key", () => {
    expect(issuesOf(doc([])).map((i) => i.path)).toContain("items");
    expect(issuesOf(doc([item(), item()])).map((i) => i.path)).toContain("items.1.key");
  });

  it("asks a choice item for two distinct choices and nobody else for any", () => {
    const one = [{ id: "a", label: { en: "A" } }];
    expect(issuesOf(doc([item({ type: "choice", options: one })])).map((i) => i.path)).toContain(
      "items.0.options",
    );
    const two = [...one, { id: "b", label: { en: "B" }, countsAsNotMet: true }];
    expect(issuesOf(doc([item({ type: "choice", options: two })]))).toEqual([]);
    expect(issuesOf(doc([item({ options: two })])).map((i) => i.path)).toContain("items.0.options");
  });

  it("asks each typed item for what its answer is read against", () => {
    expect(issuesOf(doc([item({ type: "number" })])).map((i) => i.path)).toContain("items.0.range");
    expect(issuesOf(doc([item({ type: "count" })])).map((i) => i.path)).toContain(
      "items.0.countOf",
    );
    expect(issuesOf(doc([item({ type: "sample" })])).map((i) => i.path)).toContain(
      "items.0.sample",
    );
    expect(
      issuesOf(doc([item({ type: "number", range: { min: 5, max: 1, unit: "m" } })])).map(
        (i) => i.path,
      ),
    ).toContain("items.0.range");
    expect(issuesOf(doc([item({ type: "count", countOf: "coaches" })]))).toEqual([]);
    expect(
      issuesOf(doc([item({ type: "sample", sample: { source: "staff_files", size: 5 } })])),
    ).toEqual([]);
  });

  it("never counts or samples children", () => {
    expect(issuesOf(doc([item({ type: "count", countOf: "children" })])).length).toBeGreaterThan(0);
    expect(
      issuesOf(doc([item({ type: "sample", sample: { source: "athlete_files", size: 5 } })]))
        .length,
    ).toBeGreaterThan(0);
  });

  it("keeps the evidence rule coherent", () => {
    expect(
      issuesOf(doc([item({ evidence: { when: "never", types: ["photo"], max: 1 } })])).map(
        (i) => i.path,
      ),
    ).toContain("items.0.evidence");
    expect(
      issuesOf(doc([item({ evidence: { when: "always", types: [], max: 0 } })])).map((i) => i.path),
    ).toContain("items.0.evidence");
    expect(issuesOf(doc([item({ evidence: { when: "never", types: [], max: 0 } })]))).toEqual([]);
  });

  it("ties the pillar to the standard and an on-file item to its record", () => {
    expect(issuesOf(doc([item({ pillar: "people" })])).map((i) => i.path)).toContain(
      "items.0.pillar",
    );
    expect(issuesOf(doc([item({ type: "on_file", onFile: true })])).map((i) => i.path)).toContain(
      "items.0.onFileKey",
    );
    expect(
      issuesOf(doc([item({ type: "on_file", onFile: true, onFileKey: "first_aid_cover" })])),
    ).toEqual([]);
    expect(issuesOf(doc([item({ replyHours: 24 })])).map((i) => i.path)).toContain(
      "items.0.replyHours",
    );
  });

  it("names what a sport, facility or kind module is for", () => {
    expect(issuesOf(doc(undefined, { source: "sport" })).map((i) => i.path)).toContain("sport");
    expect(issuesOf(doc(undefined, { source: "sport", sport: "generic" }))).toEqual([]);
    expect(
      issuesOf(
        doc(undefined, {
          source: "facility",
          facility: "pool",
          appliesWhen: { fact: "facility", facility: "pool", present: true },
        }),
      ),
    ).toEqual([]);
    expect(issuesOf(doc(undefined, { source: "kind" })).map((i) => i.path)).toContain("visitKind");
  });

  it("refuses fields it does not know and a document of another kind", () => {
    expect(issuesOf(doc([item({ childName: "x" })])).length).toBeGreaterThan(0);
    expect(issuesOf(doc(undefined, { kind: "form" })).length).toBeGreaterThan(0);
  });

  it("gives the same content the same hash, whatever the key order", () => {
    const a = prepareChecklist(doc(), "core", 1);
    const b = prepareChecklist(
      { ...doc(), title: { ru: "Основной", ar: "الأساسي", en: "Core" } },
      "core",
      1,
    );
    const c = prepareChecklist(doc(), "core", 2);
    if (!a.ok || !b.ok || !c.ok) throw new Error("expected valid documents");
    expect(checklistContentHash(a.document)).toMatch(/^[0-9a-f]{64}$/);
    expect(checklistContentHash(a.document)).toBe(checklistContentHash(b.document));
    expect(checklistContentHash(a.document)).not.toBe(checklistContentHash(c.document));
    expect(canonicalJson({ b: 1, a: [1, { d: 2, c: undefined }] })).toBe('{"a":[1,{"d":2}],"b":1}');
  });
});
