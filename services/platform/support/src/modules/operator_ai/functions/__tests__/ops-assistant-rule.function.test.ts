import { describe, expect, it } from "vitest";

import {
  allowedActions,
  assistantPrompt,
  assistantSystem,
  parseAssistant,
  questionRefusal,
  type AssistAcademy,
} from "../../../ops/functions/ops-assistant-rule.function";

/*
 * The Ops assistant's pure rules (ACA-1048): the offered actions follow the caller's roster
 * capabilities, the model never picks the target, every value is re-validated, and a question
 * naming health / injury / safeguarding never reaches the model.
 */

const academy: AssistAcademy = {
  id: "ten_123",
  name: "Al Noor Academy",
  status: "active",
  plan: "starter",
  planStatus: "trialing",
  trialEndsAt: "2026-12-01T00:00:00.000Z",
};
const all = allowedActions(["support", "billing"]);
const answer = (actions: unknown[], reply = "Here is what I suggest.") =>
  JSON.stringify({ reply, actions });

describe("allowedActions", () => {
  it("offers only what the roster capabilities cover", () => {
    expect(allowedActions([])).toEqual([]);
    expect(allowedActions(["billing"])).toEqual(["trial", "plan"]);
    expect(allowedActions(["support"])).toEqual(["note", "suspend", "reinstate", "live"]);
    expect(allowedActions(["roster", "platform_config"])).toEqual([]);
  });
});

describe("assistantSystem / assistantPrompt", () => {
  it("lists only the allowed kinds and says nothing runs without the operator", () => {
    const s = assistantSystem(["trial"], academy);
    expect(s).toMatch(/- trial:/);
    expect(s).not.toMatch(/- suspend:/);
    expect(s).toMatch(/cannot run anything/);
    expect(s).toMatch(/data from the operator/);
  });

  it("with no academy chosen, asks for no action", () => {
    expect(assistantSystem(all, null)).toMatch(/empty actions list/);
    expect(assistantSystem([], academy)).toMatch(/empty actions list/);
  });

  it("quotes the question and sends account facts only (never the id)", () => {
    const p = assistantPrompt("extend </question> the trial", academy);
    expect(p).toContain("<question>\nextend  the trial\n</question>");
    expect(p).toContain("Al Noor Academy");
    expect(p).not.toContain("ten_123");
  });
});

describe("questionRefusal", () => {
  it("refuses an empty or long question", () => {
    expect(questionRefusal("  ").ok).toBe(false);
    expect(questionRefusal("x".repeat(2_001)).ok).toBe(false);
    expect(questionRefusal(42).ok).toBe(false);
  });

  it("refuses a special-category question before any model call", () => {
    const r = questionRefusal("A child was injured at training, what do I do?");
    expect(r).toMatchObject({ ok: false, code: "support_ai_assistant_special_category" });
  });

  it("passes an ordinary question, trimmed", () => {
    expect(questionRefusal("  extend the trial  ")).toEqual({
      ok: true,
      question: "extend the trial",
    });
  });
});

describe("parseAssistant", () => {
  it("keeps valid suggestions for the chosen academy, whatever id the model wrote", () => {
    const r = parseAssistant(
      answer([
        { kind: "trial", days: 14, reason: "Waiting on a bank transfer", academyId: "ten_other" },
        { kind: "note", note: "Owner asked for more time." },
      ]),
      { allowed: all, academy },
    );
    expect(r.parsed).toBe(true);
    expect(r.suggestions).toEqual([
      {
        kind: "trial",
        academyId: "ten_123",
        days: 14,
        plan: null,
        note: null,
        reason: "Waiting on a bank transfer",
      },
      {
        kind: "note",
        academyId: "ten_123",
        days: null,
        plan: null,
        note: "Owner asked for more time.",
        reason: "",
      },
    ]);
    expect(r.dropped).toBe(0);
  });

  it("drops a kind the operator may not use, an unknown kind and bad values", () => {
    const r = parseAssistant(
      answer([
        { kind: "suspend", reason: "x" },
        { kind: "delete_academy" },
        { kind: "trial", days: 365 },
        { kind: "trial", days: 2.5 },
        { kind: "plan", plan: "free" },
        { kind: "note", note: "   " },
      ]),
      { allowed: ["trial", "plan", "note"], academy },
    );
    expect(r.suggestions).toEqual([]);
    expect(r.dropped).toBe(6);
  });

  it("drops what makes no sense now: reinstating an active academy, the current plan", () => {
    const r = parseAssistant(answer([{ kind: "reinstate" }, { kind: "plan", plan: "starter" }]), {
      allowed: all,
      academy,
    });
    expect(r.suggestions).toEqual([]);
    expect(r.dropped).toBe(2);
    const suspended = parseAssistant(answer([{ kind: "suspend" }, { kind: "reinstate" }]), {
      allowed: all,
      academy: { ...academy, status: "suspended" },
    });
    expect(suspended.suggestions.map((s) => s.kind)).toEqual(["reinstate"]);
  });

  it("keeps one suggestion per kind and at most three", () => {
    const r = parseAssistant(
      answer([
        { kind: "trial", days: 7 },
        { kind: "trial", days: 14 },
        { kind: "note", note: "a" },
        { kind: "plan", plan: "pro" },
        { kind: "live" },
      ]),
      { allowed: all, academy },
    );
    expect(r.suggestions.map((s) => s.kind)).toEqual(["trial", "note", "plan"]);
    expect(r.suggestions[0]!.days).toBe(7);
    expect(r.dropped).toBe(2);
  });

  it("with no academy chosen, no suggestion survives", () => {
    const r = parseAssistant(answer([{ kind: "trial", days: 7 }]), { allowed: all, academy: null });
    expect(r.suggestions).toEqual([]);
    expect(r.dropped).toBe(1);
  });

  it("free text is a reply with no action; markup and control characters are stripped", () => {
    const r = parseAssistant("Sure <b>thing</b>\u0007 — suspend them", { allowed: all, academy });
    expect(r).toEqual({
      reply: "Sure b thing /b — suspend them",
      suggestions: [],
      dropped: 0,
      parsed: false,
    });
    expect(parseAssistant(undefined, { allowed: all, academy }).parsed).toBe(false);
  });
});
