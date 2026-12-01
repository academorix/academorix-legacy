import { describe, expect, it } from "vitest";

import {
  STATUS_TONE_DRIFT,
  fromWebTone,
  statusTone,
  statusTones,
  toWebTone,
  type StatusKind,
  type StatusTone,
} from "../status-tone";

const TONES: readonly StatusTone[] = ["neutral", "info", "success", "warning", "danger"];

describe("statusTone", () => {
  it("answers the tone the apps agreed on", () => {
    expect(statusTone("invoice", "paid")).toBe("success");
    expect(statusTone("invoice", "overdue")).toBe("danger");
    expect(statusTone("rsvp", "pending")).toBe("warning");
    expect(statusTone("incident", "disputed")).toBe("danger");
    expect(statusTone("medicalClearance", "unknown")).toBe("warning");
    expect(statusTone("arrival", "checked_in")).toBe("success");
  });

  it("is neutral for a status the table does not know yet", () => {
    expect(statusTone("invoice", "written_off" as never)).toBe("neutral");
    expect(statusTone("order", "constructor" as never)).toBe("neutral");
  });

  it("holds only the five tone words in every table", () => {
    const kinds = [
      "invoice",
      "membership",
      "rsvp",
      "attendance",
      "order",
      "refund",
      "return",
      "dispute",
      "supportCase",
      "registration",
      "offer",
      "waitlist",
      "leadStage",
      "incident",
      "injury",
      "medicalClearance",
      "documentReview",
      "signature",
      "credential",
      "concernSeverity",
      "safeguardingCase",
      "arrival",
      "gradingOutcome",
      "gradingSession",
      "ladderChallenge",
      "expense",
      "payRun",
    ] satisfies StatusKind[];
    for (const kind of kinds) {
      const table: Record<string, StatusTone> = statusTones(kind);
      expect(Object.keys(table).length).toBeGreaterThan(0);
      for (const tone of Object.values(table)) expect(TONES).toContain(tone);
    }
  });

  it("never gives a failed or at-risk state a calm tone", () => {
    expect(statusTone("credential", "missing")).toBe("danger");
    expect(statusTone("concernSeverity", "immediate_risk")).toBe("danger");
    expect(statusTone("refund", "failed")).toBe("danger");
    expect(statusTone("injury", "injured")).toBe("danger");
  });
});

describe("STATUS_TONE_DRIFT", () => {
  it("lists only real disagreements, and the table holds the chosen value", () => {
    for (const d of STATUS_TONE_DRIFT) {
      expect(d.console).not.toBe(d.mobile);
      expect([d.console, d.mobile]).toContain(d.chosen);
      expect(statusTone(d.kind, d.value as never)).toBe(d.chosen);
    }
  });

  it("names each status once", () => {
    const keys = STATUS_TONE_DRIFT.map((d) => `${d.kind}.${d.value}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("web tone words", () => {
  it("maps info to the accent and neutral to the default, and back", () => {
    expect(toWebTone("info")).toBe("accent");
    expect(toWebTone("neutral")).toBe("default");
    for (const tone of TONES) expect(fromWebTone(toWebTone(tone))).toBe(tone);
  });
});
