import { describe, expect, it } from "vitest";

import {
  AI_HINT_KIND_KEYS,
  AI_HINT_KINDS,
  canShowHint,
  EMPTY_AI_HINT_STATE,
  hintKindAllowed,
  hintKindLive,
  isDeniedHintSource,
  parseAiHintState,
  pickScreenHint,
  recordHintDismissed,
  recordHintShown,
  recordHintUsed,
  validateAiHintState,
  type AiHintKind,
  type AiHintState,
} from "../ai-hints";

const DAY = "2026-11-12";
const NEXT = "2026-11-13";

const shownTimes = (s: AiHintState, kind: AiHintKind, n: number, day = DAY) => {
  let x = s;
  for (let i = 0; i < n; i++) x = recordHintShown(x, kind, day);
  return x;
};

describe("ai hints (plan ai-full-scope §5)", () => {
  it("stops after 3 showings while unused", () => {
    const k: AiHintKind = "family.billing";
    // Three different days, so the daily cap never interferes.
    let s = recordHintShown(EMPTY_AI_HINT_STATE, k, "2026-11-01");
    s = recordHintShown(s, k, "2026-11-02");
    expect(canShowHint(s, k, "2026-11-03")).toBe(true);
    s = recordHintShown(s, k, "2026-11-03");
    expect(s.kinds[k]).toEqual({ shown: 3, used: 0, off: false });
    expect(hintKindLive(s, k)).toBe(false);
    expect(canShowHint(s, k, "2026-11-04")).toBe(false);
  });

  it("a used hint keeps showing past 3 showings until its second use", () => {
    const k: AiHintKind = "coach.session-notes";
    let s = recordHintUsed(recordHintShown(EMPTY_AI_HINT_STATE, k, "2026-11-01"), k);
    s = recordHintShown(s, k, "2026-11-02");
    s = recordHintShown(s, k, "2026-11-03");
    s = recordHintShown(s, k, "2026-11-04");
    expect(hintKindLive(s, k)).toBe(true);
    s = recordHintUsed(s, k);
    expect(s.kinds[k]?.used).toBe(2);
    expect(hintKindLive(s, k)).toBe(false);
  });

  it("stops for good after Don't suggest this", () => {
    const k: AiHintKind = "family.week";
    const s = recordHintDismissed(EMPTY_AI_HINT_STATE, k);
    expect(canShowHint(s, k, DAY)).toBe(false);
    expect(canShowHint(s, k, NEXT)).toBe(false);
    // Other kinds are untouched.
    expect(canShowHint(s, "family.billing", DAY)).toBe(true);
  });

  it("at most 3 showings per day, across kinds; the next day starts again", () => {
    let s = recordHintShown(EMPTY_AI_HINT_STATE, "family.billing", DAY);
    s = recordHintShown(s, "family.week", DAY);
    s = recordHintShown(s, "family.todo", DAY);
    expect(s.today).toBe(3);
    expect(canShowHint(s, "coach.brief", DAY)).toBe(false);
    expect(canShowHint(s, "coach.brief", NEXT)).toBe(true);
    const next = recordHintShown(s, "coach.brief", NEXT);
    expect(next).toMatchObject({ day: NEXT, today: 1 });
  });

  it("at most 1 hint per screen: the first candidate that may show", () => {
    const off = recordHintDismissed(EMPTY_AI_HINT_STATE, "family.billing");
    const rows = [
      null,
      { id: "a", kind: "family.billing" as const },
      { id: "b", kind: "family.week" as const },
      { id: "c", kind: "family.todo" as const },
    ];
    expect(pickScreenHint(off, rows, DAY)).toEqual({ id: "b", kind: "family.week" });
    expect(pickScreenHint(EMPTY_AI_HINT_STATE, rows, DAY)?.id).toBe("a");
    expect(pickScreenHint(shownTimes(EMPTY_AI_HINT_STATE, "coach.brief", 3), rows, DAY)).toBe(null);
  });

  it("never on safeguarding, medical or emergency items", () => {
    expect(isDeniedHintSource("safeguarding", "pickup_notice")).toBe(true);
    expect(isDeniedHintSource("staff", "incident_reported")).toBe(true);
    expect(isDeniedHintSource("account", "medical_clearance_due")).toBe(true);
    expect(isDeniedHintSource("announcements", "emergency_broadcast")).toBe(true);
    expect(isDeniedHintSource("progress", "injury_logged")).toBe(true);
    expect(isDeniedHintSource("payments", "payment_due")).toBe(false);
    expect(hintKindAllowed("safeguarding.case")).toBe(false);
    expect(hintKindAllowed("medical.note")).toBe(false);
    for (const k of AI_HINT_KIND_KEYS) {
      expect(isDeniedHintSource(null, k)).toBe(false);
      expect(AI_HINT_KINDS[k].capability).not.toMatch(/medical|safeguard|incident/);
    }
  });

  it("validates the stored state and falls back to empty", () => {
    expect(validateAiHintState(EMPTY_AI_HINT_STATE)).toBeNull();
    const s = recordHintUsed(
      recordHintShown(EMPTY_AI_HINT_STATE, "family.todo", DAY),
      "family.todo",
    );
    expect(validateAiHintState(s)).toBeNull();
    expect(validateAiHintState({ ...s, v: 2 })).toMatch(/version/);
    expect(validateAiHintState({ ...s, day: "12/11/2026" })).toMatch(/day/);
    expect(
      validateAiHintState({ ...s, kinds: { "medical.note": { shown: 1, used: 0, off: false } } }),
    ).toMatch(/Unknown/);
    expect(
      validateAiHintState({ ...s, kinds: { "family.todo": { shown: -1, used: 0, off: false } } }),
    ).not.toBeNull();
    expect(
      validateAiHintState({
        ...s,
        kinds: { "family.todo": { shown: 1, used: 0, off: false, name: "Sara" } },
      }),
    ).not.toBeNull();
    expect(validateAiHintState({ ...s, child: "Sara" })).not.toBeNull();
    expect(parseAiHintState("nonsense")).toBe(EMPTY_AI_HINT_STATE);
    expect(parseAiHintState(s)).toBe(s);
  });
});
