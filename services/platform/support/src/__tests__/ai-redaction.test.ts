import { PEOPLE_PLACEHOLDER_NOTE, peopleDataLeft } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  parseTriage,
  TRIAGE_SYSTEM,
  triagePrompt,
} from "../modules/support/functions/ai-assist-rule.function";
import {
  redactionChanges,
  redactionLog,
  redactThread,
  supportRedactor,
  systemWithNote,
} from "../modules/support/actions/ai-redaction";
import { assistantPrompt } from "../modules/ops/functions/ops-assistant-rule.function";

/*
 * ACA-2896 (HIGH, flag `support.ai.redaction`): what support sends to a model with the flag on,
 * and what comes back to the operator. Pure: the Encore side is in ai-assist.test.ts and
 * ops-assistant.test.ts. Every person here is invented.
 */

const THREAD = [
  {
    authorKind: "member",
    authorName: "",
    body: "Hello, my son Zayd Al Nuaimi (ath_01jd3k9x7q2m5n8p4r6t0v1w2y) can't log in. Call me on 050 123 4567 or hessa.n@example.ae. Thanks, Hessa Al Nuaimi",
  },
  {
    authorKind: "operator",
    authorName: "Ops Agent Lindqvist",
    body: "Hi Hessa, is Zayd using the same e-mail? Lindqvist",
  },
  {
    authorKind: "member",
    authorName: "Hessa Al Nuaimi",
    body: "نعم، ابني زايد يستخدم نفس البريد. رقمي الآخر \u200E+971 4 321 9876\u200E",
  },
];
const SECRETS = [
  "Zayd",
  "Nuaimi",
  "Hessa",
  "Lindqvist",
  "زايد",
  "ath_01jd3k9x7q2m5n8p4r6t0v1w2y",
  "050 123 4567",
  "hessa.n@example.ae",
  "321 9876",
];

describe("ticket triage with redaction on", () => {
  it("the prompt the model reads holds no name, e-mail, phone or person id", () => {
    const r = supportRedactor({
      knownNames: ["Hessa Al Nuaimi", ...THREAD.map((m) => m.authorName)],
    });
    const prompt = triagePrompt(redactThread(THREAD, r));
    for (const s of SECRETS) expect(prompt, s).not.toContain(s);
    expect(peopleDataLeft(prompt)).toEqual([]);
    expect(prompt).toContain("can't log in");
    expect(prompt).toContain("[name 1]");
    const c = r.counts();
    expect(c.id).toBe(1);
    expect(c.email).toBe(1);
    expect(c.phone).toBe(2);
    expect(c.name).toBeGreaterThanOrEqual(6);
  });

  /** The placeholder a value got in this request (found by restoring each one). */
  const placeholderOf = (r: ReturnType<typeof supportRedactor>, texts: string[], value: string) =>
    texts
      .flatMap((t) => [...t.matchAll(/\[(?:name|email|phone|id) \d+\]/g)].map((m) => m[0]))
      .find((p) => r.restore(p) === value);

  it("one person keeps one placeholder across the whole thread", () => {
    const r = supportRedactor({ knownNames: ["Hessa Al Nuaimi"] });
    const [first, second] = redactThread(THREAD, r);
    const zayd = placeholderOf(r, [second!.body], "Zayd");
    expect(zayd).toBeDefined();
    expect(first!.body).toContain(zayd!);
    expect(r.restore(first!.body)).toBe(THREAD[0]!.body);
    expect(r.restore(second!.body)).toBe(THREAD[1]!.body);
  });

  it("the draft reply comes back with the names for the operator, on the server only", () => {
    const r = supportRedactor({ knownNames: ["Hessa Al Nuaimi"] });
    const bodies = redactThread(THREAD, r).map((m) => m.body);
    const hessa = placeholderOf(r, bodies, "Hessa")!;
    const phone = placeholderOf(r, bodies, "050 123 4567")!;
    const zayd = placeholderOf(r, bodies, "Zayd")!;
    const model = `{"category":"access","priority":"high","reply":"Hi ${hessa}, we reset the login for ${zayd} and will call ${phone}."}`;
    const out = parseTriage(model);
    expect(out.parsed).toBe(true);
    expect(r.restore(out.reply)).toBe(
      "Hi Hessa, we reset the login for Zayd and will call 050 123 4567.",
    );
  });

  it("the system text gains the placeholder note only when redacting", () => {
    expect(systemWithNote(TRIAGE_SYSTEM, false)).toBe(TRIAGE_SYSTEM);
    expect(systemWithNote(TRIAGE_SYSTEM, true)).toBe(
      `${TRIAGE_SYSTEM}\n${PEOPLE_PLACEHOLDER_NOTE}`,
    );
  });
});

describe("the operator assistant's question with redaction on", () => {
  const academy = {
    id: "ten_01jd3k9x7q2m5n8p4r6t0v1w2y",
    name: "Desert Falcons Academy",
    status: "active",
    plan: "pro",
    planStatus: "active",
    trialEndsAt: null,
  };

  it("removes the people and keeps the academy's own name", () => {
    const r = supportRedactor({ knownNames: ["Ops Agent Lindqvist"], keep: [academy.name] });
    const q = r.redact(
      "Desert Falcons Academy: the owner Kwame Mensah (kwame@example.com, +44 20 7946 0958) wants a longer trial for usr_01jd3k9x7q",
    );
    const prompt = assistantPrompt(q, academy);
    for (const s of ["Kwame", "Mensah", "kwame@example.com", "7946 0958", "usr_01jd3k9x7q"])
      expect(prompt, s).not.toContain(s);
    expect(prompt).toContain("Desert Falcons Academy: the owner [name 1]");
    expect(r.restore("Extend [name 1]'s trial")).toBe("Extend Kwame Mensah's trial");
  });
});

describe("what the audit and the log may say", () => {
  it("counts by kind, never a value", () => {
    const r = supportRedactor({});
    r.redact("my son Zayd, zayd@example.com, 050 123 4567, ath_01jd3k9x7q");
    const changes = redactionChanges(r.counts());
    expect(changes).toEqual([
      { field: "redacted_names", after: 1, class: "public" },
      { field: "redacted_emails", after: 1, class: "public" },
      { field: "redacted_phones", after: 1, class: "public" },
      { field: "redacted_ids", after: 1, class: "public" },
    ]);
    expect(JSON.stringify(changes)).not.toMatch(/zayd|050|ath_/i);
    expect(redactionLog(r.counts())).toEqual({
      redacted: true,
      names: 1,
      emails: 1,
      phones: 1,
      ids: 1,
    });
    expect(redactionLog(null)).toEqual({ redacted: false });
  });
});
