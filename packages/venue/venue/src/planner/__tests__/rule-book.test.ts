import { describe, expect, it } from "vitest";
import { fitOption } from "../fit";
import { RULE_SETS } from "../rules";
import { SAMPLE_RULE_BOOK, loadRuleBook, parseRuleBook, ruleBookFrom, rulesOf } from "../rule-book";

const BOOK = {
  publisher: "Academorix planning rules",
  edition: "2026.2",
  publishedOn: "2026-11-20",
  url: "https://rules.example.org/planner/2026.2.json",
  sets: [
    {
      source: "International Padel Federation",
      readOn: "2026-11-18",
      sizes: { padel: { w: 20, d: 10, note: "court 20 x 10 m inside the walls" } },
    },
    {
      source: "FIBA",
      readOn: "2026-11-18",
      sizes: { basketball: { w: 32, d: 19, note: "court 28 x 15 m with 2 m clear all round" } },
    },
  ],
  runOffs: {
    futsal: { m: 2, source: "National federation youth format", readOn: "2026-11-18", note: "2 m" },
  },
};

const clone = (): Record<string, unknown> => JSON.parse(JSON.stringify(BOOK));

describe("rule book (P2, loaded from a published source)", () => {
  it("keeps the publisher, edition, date and every named set with its source and date", () => {
    const parsed = parseRuleBook(JSON.stringify(BOOK));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.book).toMatchObject({
      publisher: "Academorix planning rules",
      edition: "2026.2",
      publishedOn: "2026-11-20",
      url: "https://rules.example.org/planner/2026.2.json",
    });
    expect(parsed.book.sets.map((s) => [s.source, s.readOn])).toEqual([
      ["International Padel Federation", "2026-11-18"],
      ["FIBA", "2026-11-18"],
    ]);
    expect(parsed.book.runOffs.futsal?.m).toBe(2);
  });

  it("refuses the whole book on any malformed part, with its reason", () => {
    const cases: [string, (b: Record<string, unknown>) => void][] = [
      ["no_publisher", (b) => (b.publisher = " ")],
      ["no_edition", (b) => delete b.edition],
      ["bad_date", (b) => (b.publishedOn = "2026-02-30")],
      ["bad_url", (b) => (b.url = "http://rules.example.org/book.json")],
      ["bad_url", (b) => (b.url = "not a link")],
      ["no_sets", (b) => (b.sets = [])],
      [
        "bad_set",
        (b) => ((b.sets as unknown[])[1] = { source: "FIBA", readOn: "2026-11-18", sizes: {} }),
      ],
      [
        "kind_twice",
        (b) =>
          (b.sets as unknown[]).push({
            source: "Another body",
            readOn: "2026-11-18",
            sizes: { padel: { w: 21, d: 11, note: "x" } },
          }),
      ],
      [
        "bad_run_off",
        (b) => (b.runOffs = { futsal: { m: -1, source: "x", readOn: "2026-11-18", note: "" } }),
      ],
      [
        "bad_run_off",
        (b) =>
          (b.runOffs = JSON.parse(
            '{"__proto__": {"m": 1, "source": "x", "readOn": "2026-11-18", "note": ""}}',
          )),
      ],
    ];
    for (const [code, change] of cases) {
      const book = clone();
      change(book);
      const parsed = ruleBookFrom(book);
      expect(parsed.ok, code).toBe(false);
      if (parsed.ok) throw new Error(`expected the book to be refused with ${code}`);
      expect(parsed.error.code).toBe(code);
      expect(parsed.error.message.length).toBeGreaterThan(0);
    }
    expect(parseRuleBook("{ not json").ok).toBe(false);
    expect(ruleBookFrom([BOOK]).ok).toBe(false);
  });

  it("loads the published text with a SHA-256 fingerprint and hands its figures to the fit check", async () => {
    const source = JSON.stringify(BOOK);
    const loaded = await loadRuleBook(async () => source);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok || loaded.origin !== "published") throw new Error("expected a published book");
    expect(loaded.hash).toMatch(/^[0-9a-f]{64}$/);
    const findings = fitOption(
      { w: 100, d: 60 },
      { key: "A", label: "Option A", spaces: [{ kind: "padel", name: "Padel 1", w: 19, d: 10 }] },
      loaded.rules,
    );
    expect(
      findings.some(
        (f) =>
          f.about === "Padel 1" &&
          f.source === "International Padel Federation" &&
          f.level !== "ok",
      ),
    ).toBe(true);
  });

  it("uses the brief's samples only while nothing is published, and says so", async () => {
    const loaded = await loadRuleBook(async () => null);
    expect(loaded).toMatchObject({ ok: true, origin: "sample", hash: null });
    if (!loaded.ok) throw new Error("expected the sample book");
    expect(loaded.rules.sets).toBe(RULE_SETS);
    expect(rulesOf(SAMPLE_RULE_BOOK).sets).toBe(RULE_SETS);
  });

  it("never puts the samples in place of a refused or unreadable book", async () => {
    const refused = await loadRuleBook(async () => JSON.stringify({ ...BOOK, sets: [] }));
    expect(refused).toMatchObject({ ok: false, error: { code: "no_sets" } });
    const unreadable = await loadRuleBook(async () => {
      throw new Error("network");
    });
    expect(unreadable).toMatchObject({ ok: false, error: { code: "unreadable" } });
  });
});
