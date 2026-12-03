/**
 * @file status-view.test.ts
 * @description Purpose: ACA-3992, no diagnosis on a status-only wire. The words medical publishes
 * (`medical-status-changed`, `statusFor`) never name the injury; a profile answer for a
 * status-only reader (status / emergency scope) carries no injury label, in the status words, the
 * injury rows or a clearance; medical staff and the family (full scope) keep it; a timeline media
 * link is signed for the clinical reader only.
 * Boundary: plain Vitest, no Encore runtime and no database.
 * Runtime: node (services).
 * Governing contract: Linear ACA-3992; functions/status-view.function.ts.
 */
import { describe, expect, it } from "vitest";

import {
  diagnosisPartsFor,
  entriesWithMedia,
  publishedStatus,
  seesDiagnosis,
  STATUS_ONLY_INJURY_LABEL,
  type DiagnosisParts,
  type UnsignedEntry,
} from "../functions/status-view.function";

const injured = { status: "injured", note: "Hamstring strain — not cleared to play" };

const parts: DiagnosisParts = {
  status: injured,
  injuries: [
    {
      id: "inj_1",
      athleteId: "ath_1",
      label: "Hamstring strain",
      occurredOn: "2026-11-30",
      incidentId: null,
      status: "open",
      resolvedBy: null,
      resolvedOn: null,
      recordedBy: "usr_medic",
    },
  ],
  clearances: [
    {
      id: "clr_1",
      athleteId: "ath_1",
      kind: "return_to_play",
      outcome: "cleared_with_restrictions",
      restrictions: "No contact drills",
      issuedOn: "2026-12-01",
      expiresOn: null,
      issuedBy: "usr_medic",
      reference: null,
      injuryId: "inj_1",
      recordedAt: "2026-12-01T09:00:00.000Z",
      issuedByName: "Noor Medic",
      injuryLabel: "Hamstring strain",
      expired: false,
      replacedBy: null,
      inForce: true,
    },
  ],
};

describe("the words that leave medical (event, statusFor)", () => {
  it("never name the injury", () => {
    expect(publishedStatus(injured)).toEqual({ status: "injured", note: "Not cleared to play" });
  });

  it("keep a return-to-play restriction and the plain words", () => {
    const cleared = { status: "cleared", note: "No contact drills" };
    expect(publishedStatus(cleared)).toEqual(cleared);
    expect(publishedStatus({ status: "available", note: null })).toEqual({
      status: "available",
      note: null,
    });
  });
});

describe("a profile answer for a status-only reader", () => {
  it("only the full scope sees a diagnosis", () => {
    expect(seesDiagnosis("full")).toBe(true);
    for (const scope of ["status", "emergency", "none"] as const)
      expect(seesDiagnosis(scope)).toBe(false);
  });

  it("carries no injury label anywhere (status, injuries, clearances)", () => {
    for (const scope of ["status", "emergency"] as const) {
      const out = diagnosisPartsFor(parts, seesDiagnosis(scope));
      expect(JSON.stringify(out)).not.toMatch(/hamstring/i);
      expect(out.status).toEqual({ status: "injured", note: "Not cleared to play" });
      expect(out.injuries[0]?.label).toBe(STATUS_ONLY_INJURY_LABEL);
      expect(out.clearances[0]?.injuryLabel).toBeNull();
    }
  });

  it("keeps the coach-safe parts: the injury's state and dates, the restriction", () => {
    const out = diagnosisPartsFor(parts, false);
    expect(out.injuries[0]).toMatchObject({
      id: "inj_1",
      status: "open",
      occurredOn: "2026-11-30",
    });
    expect(out.clearances[0]).toMatchObject({
      injuryId: "inj_1",
      restrictions: "No contact drills",
      inForce: true,
    });
  });

  it("is unchanged for medical staff and the family", () => {
    expect(diagnosisPartsFor(parts, seesDiagnosis("full"))).toBe(parts);
  });
});

describe("timeline media links", () => {
  const entries: UnsignedEntry[] = [
    {
      id: "ent_scan",
      injuryId: "inj_1",
      kind: "media",
      body: "",
      fileId: "fil_scan",
      enteredOn: "2026-12-01",
      recordedBy: "usr_medic",
      recordedAt: "2026-12-01T09:00:00.000Z",
    },
    {
      id: "ent_note",
      injuryId: "inj_1",
      kind: "restriction",
      body: "No contact drills",
      fileId: null,
      enteredOn: "2026-12-01",
      recordedBy: "usr_medic",
      recordedAt: "2026-12-01T09:05:00.000Z",
    },
  ];

  it("signs a media entry's file for the clinical reader, through its entry", async () => {
    const asked: { fileId: string; entryId: string }[] = [];
    const out = await entriesWithMedia(entries, true, async (f) => {
      asked.push(f);
      return "https://signed.example/scan";
    });
    expect(asked).toEqual([{ fileId: "fil_scan", entryId: "ent_scan" }]);
    expect(out.map((e) => e.mediaUrl)).toEqual(["https://signed.example/scan", null]);
  });

  it("signs nothing for anyone else", async () => {
    let calls = 0;
    const out = await entriesWithMedia(entries, false, async () => {
      calls += 1;
      return "https://signed.example/scan";
    });
    expect(calls).toBe(0);
    expect(out.every((e) => e.mediaUrl === null)).toBe(true);
  });

  it("answers null when the file can't be signed (not clean, removed)", async () => {
    const out = await entriesWithMedia(entries, true, () => Promise.reject(new Error("not ready")));
    expect(out[0]?.mediaUrl).toBeNull();
  });
});
