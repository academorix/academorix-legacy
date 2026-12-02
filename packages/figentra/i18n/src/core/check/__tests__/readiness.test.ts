import { describe, expect, it } from "vitest";

import config from "../../../../readiness.config.json";
import { badgeViolations, readiness, RTL, type ReadinessConfig } from "../readiness";
import type { Row } from "../tracker";

const row = (key: string, status: Row["status"]): Row => ({
  key,
  srcHash: "x",
  status,
  updated: "2026-11-25T18:00:00.000Z",
});
const approved = (n: number): Row[] =>
  Array.from({ length: n }, (_, i) => row(`k${i}`, "approved"));
const base: ReadinessConfig = { beta: ["ur", "fr"], readers: {}, rtlChecked: [], fontsChecked: [] };

describe("readiness", () => {
  it("is not ready while a key is not approved, even with everything else done", () => {
    const rows = [...approved(2), row("k2", "reviewed")];
    const r = readiness("fr", rows, 3, { ...base, readers: { fr: "Camille" } });
    expect(r.gates).toMatchObject({ allApproved: false, reader: true });
    expect(r.ready).toBe(false);
  });

  it("needs every key of the English tracked, not just the tracked ones approved", () => {
    expect(
      readiness("fr", approved(2), 3, { ...base, readers: { fr: "C" } }).gates.allApproved,
    ).toBe(false);
  });

  it("asks for an RTL check on Urdu and a font check on Urdu, and not on French", () => {
    const rows = approved(3);
    const done = { ...base, readers: { ur: "Sana", fr: "Camille" } };
    expect(readiness("fr", rows, 3, done).ready).toBe(true);
    expect(readiness("ur", rows, 3, done).gates).toMatchObject({ rtl: false, fonts: false });
    const checked = { ...done, rtlChecked: ["ur"], fontsChecked: ["ur"] };
    expect(readiness("ur", rows, 3, checked).ready).toBe(true);
  });

  it("lets the badge go only from a ready language", () => {
    const rows = approved(3);
    const cfg = { ...base, beta: ["ur"], readers: {} };
    const all = [readiness("fr", rows, 3, cfg), readiness("ur", rows, 3, cfg)];
    expect(badgeViolations(all)).toEqual(["fr"]);
  });

  it("ships a Beta list of the thirteen languages the footer badges", () => {
    expect(config.beta).toHaveLength(13);
    expect(config.beta).not.toContain("en");
    expect(config.beta).not.toContain("ar");
  });

  it("queues Persian for the next RTL visual sweep, dated, and only right-to-left languages not yet checked", () => {
    const queue = config.rtlSweepNext;
    expect(queue.map((s) => s.lang)).toContain("fa");
    for (const s of queue) {
      expect(RTL, s.lang).toContain(s.lang);
      expect(config.rtlChecked, s.lang).not.toContain(s.lang);
      expect(s.added, s.lang).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(s.note.length, s.lang).toBeGreaterThan(20);
    }
    expect(queue.find((s) => s.lang === "fa")?.added).toBe("2026-11-29");
  });
});
