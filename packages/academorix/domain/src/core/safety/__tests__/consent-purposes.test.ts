import { describe, expect, it } from "vitest";

import { parseId } from "../../ids";
import {
  AI_CONSENT_TEXT_VERSION,
  CONSENT_CENTER_KINDS,
  type ConsentCenterKind,
  type ConsentEntry,
  aiConsentGranted,
  consentTextVersion,
  leaderboardNameGranted,
  skillsChallengesGranted,
  videoAnalysisGranted,
} from "../consent";
import {
  CONSENT_PURPOSES,
  CONSENT_PURPOSE_ENFORCEMENT_FLAG,
  CONSENT_PURPOSE_KEYS,
  LEDGER_CONSENT_PURPOSES,
  type ConsentPurposeInput,
  type LedgerConsentPurposeKey,
  consentDecisionEffect,
  consentProof,
  consentProofCanonical,
  consentProofDigest,
  consentProofFromEntry,
  consentProofFromFamilyEntry,
  consentPurposeForKind,
  consentPurposeResult,
  consentPurposeResults,
  consentPurposeVersion,
  consentPurposesByTier,
  consentPurposesEnforced,
  consentWithdrawalEffects,
  isConsentPurposeKey,
  isLedgerConsentPurpose,
} from "../consent-purposes";
import {
  FAMILY_CONSENT_FEATURES,
  FAMILY_CONSENT_KIND,
  FAMILY_CONSENT_VERSION,
  type FamilyConsentEntry,
} from "../family-consent";

/*
 * Legal v2.2 T05 (ACA-2551): the purpose register, per purpose: grant, withdraw, effect, version.
 * The register decides nothing new, so every answer is also held against the gate it mirrors.
 */

const ATH = "ath_adam";
const athlete = parseId("athlete", ATH);
const T0 = "2026-11-20T10:00:00.000Z";
const T1 = "2026-11-21T10:00:00.000Z";
const T2 = "2026-11-22T10:00:00.000Z";
const NOW = new Date("2026-11-30T12:00:00.000Z");

const entry = (
  kind: ConsentCenterKind,
  granted: boolean,
  at: string,
  textVersion: string | null = consentTextVersion(kind),
): ConsentEntry => ({
  id: `cns_${kind}_${at}`,
  athleteId: athlete,
  kind,
  granted,
  by: parseId("user", "usr_sara"),
  byName: "Sara",
  at,
  note: null,
  textVersion,
});

const family = (
  granted: boolean,
  at: string,
  textVersion: string | null = FAMILY_CONSENT_VERSION,
): FamilyConsentEntry => ({
  athleteId: ATH,
  by: "usr_sara",
  at,
  granted,
  textVersion,
  channel: "mobile",
});

const input = (
  entries: ConsentEntry[],
  familyEntries: FamilyConsentEntry[],
  adult = false,
): ConsentPurposeInput => ({ entries, familyEntries, athleteId: ATH, adult, now: NOW });

/** A world where everything a purpose needs, except its own decision, stands. */
const prerequisites = (p: LedgerConsentPurposeKey): ConsentEntry[] => {
  const out: ConsentEntry[] = [];
  const need = [...CONSENT_PURPOSES[p].requires, ...CONSENT_PURPOSES[p].requiresForChild];
  for (const r of need) {
    const kind = CONSENT_PURPOSES[r].kind;
    if (kind !== null && kind !== FAMILY_CONSENT_KIND) out.push(entry(kind, true, T0));
  }
  return out;
};
const needsFamily = (p: LedgerConsentPurposeKey): boolean =>
  p === "registration_processing" ||
  CONSENT_PURPOSES[p].requires.includes("registration_processing");
const ownKind = (p: LedgerConsentPurposeKey): ConsentCenterKind =>
  CONSENT_PURPOSES[p].kind as ConsentCenterKind;

describe("the register", () => {
  it("lists every purpose once, each keyed by its own name", () => {
    expect(new Set(CONSENT_PURPOSE_KEYS).size).toBe(CONSENT_PURPOSE_KEYS.length);
    for (const k of CONSENT_PURPOSE_KEYS) expect(CONSENT_PURPOSES[k].key).toBe(k);
    expect(Object.keys(CONSENT_PURPOSES).sort()).toEqual([...CONSENT_PURPOSE_KEYS].sort());
  });

  it("covers every Consent Centre kind, and the family ledger's kind, exactly once", () => {
    for (const kind of CONSENT_CENTER_KINDS)
      expect(CONSENT_PURPOSES[consentPurposeForKind(kind)!].kind).toBe(kind);
    expect(consentPurposeForKind(FAMILY_CONSENT_KIND)).toBe("registration_processing");
    expect(consentPurposeForKind("nonsense")).toBeNull();
    const kinds = CONSENT_PURPOSE_KEYS.map((k) => CONSENT_PURPOSES[k].kind).filter(
      (k) => k !== null,
    );
    expect(new Set(kinds).size).toBe(kinds.length);
  });

  it("puts the first-use family consent alone in the registration tier", () => {
    expect(consentPurposesByTier("registration").map((p) => p.key)).toEqual([
      "registration_processing",
    ]);
    expect(consentPurposesByTier("separate_permission")).toHaveLength(
      CONSENT_PURPOSE_KEYS.length - 1,
    );
  });

  it("makes every feature the family consent gates rest on registration", () => {
    for (const f of FAMILY_CONSENT_FEATURES)
      expect(CONSENT_PURPOSES[f].requires).toContain("registration_processing");
  });

  it("has no purpose that requires itself, or one the register does not know", () => {
    for (const k of CONSENT_PURPOSE_KEYS) {
      const p = CONSENT_PURPOSES[k];
      for (const r of [...p.requires, ...p.requiresForChild]) {
        expect(r).not.toBe(k);
        expect(isConsentPurposeKey(r)).toBe(true);
      }
    }
  });

  it("keeps wearables and analytics outside the ledgers this package reads", () => {
    expect(isLedgerConsentPurpose("wearables")).toBe(false);
    expect(isLedgerConsentPurpose("analytics")).toBe(false);
    expect(LEDGER_CONSENT_PURPOSES).toHaveLength(CONSENT_PURPOSE_KEYS.length - 2);
    expect(CONSENT_PURPOSES.analytics.decider).toBe("member");
  });
});

describe.each(LEDGER_CONSENT_PURPOSES)("purpose %s", (p) => {
  const familyYes = needsFamily(p) ? [family(true, T0)] : [];
  const mine = (granted: boolean, at: string, v?: string | null) =>
    p === "registration_processing" ? [] : [entry(ownKind(p), granted, at, v)];
  const world = (granted: boolean, at: string, v?: string | null) =>
    input([...prerequisites(p), ...mine(granted, at, v)], familyYes);

  it("grant: no decision is not given; a current yes is given and effective", () => {
    expect(consentPurposeResult(p, input([], [])).standing).toBe("not_given");
    const yes = p === "registration_processing" ? input([], [family(true, T0)]) : world(true, T1);
    expect(consentPurposeResult(p, yes)).toEqual({
      purpose: p,
      standing: "given",
      effective: true,
      blockedBy: [],
    });
  });

  it("withdraw: the later no stands, and the decision runs the purpose's withdrawal effects", () => {
    const after =
      p === "registration_processing"
        ? input([], [family(true, T0), family(false, T2)])
        : input(
            [...prerequisites(p), entry(ownKind(p), true, T1), entry(ownKind(p), false, T2)],
            familyYes,
          );
    expect(consentPurposeResult(p, after).standing).toBe("not_given");
    expect(consentPurposeResult(p, after).effective).toBe(false);
    const effect = consentDecisionEffect(
      p,
      { granted: true, textVersion: consentPurposeVersion(p) },
      { granted: false, textVersion: consentPurposeVersion(p) },
    );
    expect(effect).toBe("withdraw");
    expect(consentWithdrawalEffects(p, effect)).toEqual(CONSENT_PURPOSES[p].onWithdraw);
  });

  it("effect: a first yes is a grant, a repeat no withdraws nothing, a wording change is no withdrawal", () => {
    const v = consentPurposeVersion(p);
    expect(consentDecisionEffect(p, null, { granted: true, textVersion: v })).toBe("grant");
    expect(consentDecisionEffect(p, null, { granted: false, textVersion: v })).toBe("repeat_no");
    expect(
      consentDecisionEffect(
        p,
        { granted: false, textVersion: v },
        { granted: false, textVersion: v },
      ),
    ).toBe("repeat_no");
    expect(
      consentDecisionEffect(
        p,
        { granted: false, textVersion: v },
        { granted: true, textVersion: v },
      ),
    ).toBe("grant");
    expect(consentWithdrawalEffects(p, "repeat_no")).toEqual([]);
    expect(consentWithdrawalEffects(p, "grant")).toEqual([]);
    expect(consentWithdrawalEffects(p, "renew")).toEqual([]);
  });

  it.runIf(consentPurposeVersion(p) === null)(
    "version: with no versioned wording the yes alone counts, whatever version is recorded",
    () => {
      expect(consentPurposeResult(p, world(true, T1, null)).standing).toBe("given");
      expect(consentPurposeResult(p, world(true, T1, "2026-01-01.1")).standing).toBe("given");
      expect(
        consentDecisionEffect(
          p,
          { granted: true, textVersion: null },
          { granted: true, textVersion: null },
        ),
      ).toBe("reaffirm");
    },
  );

  it.runIf(consentPurposeVersion(p) !== null)(
    "version: a yes to older words asks again (never a withdrawal); a yes to the current words counts",
    () => {
      const current = consentPurposeVersion(p);
      const old = "2026-01-01.1";
      const stale =
        p === "registration_processing" ? input([], [family(true, T0, old)]) : world(true, T1, old);
      const r = consentPurposeResult(p, stale);
      expect(r.standing).toBe("ask_again");
      expect(r.effective).toBe(false);
      expect(
        consentDecisionEffect(
          p,
          { granted: true, textVersion: old },
          { granted: true, textVersion: current },
        ),
      ).toBe("renew");
      expect(
        consentDecisionEffect(
          p,
          { granted: true, textVersion: current },
          { granted: true, textVersion: current },
        ),
      ).toBe("reaffirm");
      // The words come from the same constants the gates read.
      expect(current).toBe(
        p === "registration_processing" ? FAMILY_CONSENT_VERSION : consentTextVersion(ownKind(p)),
      );
    },
  );
});

describe("dependencies", () => {
  it("a yes to AI without the family consent is blocked by registration, not given", () => {
    const r = consentPurposeResult("ai", input([entry("ai", true, T1)], []));
    expect(r).toEqual({
      purpose: "ai",
      standing: "blocked",
      effective: false,
      blockedBy: ["registration_processing"],
    });
    expect(aiConsentGranted([entry("ai", true, T1)], ATH)).toBe(true);
  });

  it("withdrawing the family consent blocks AI and video analysis again, deleting no decision", () => {
    const entries = [
      entry("ai", true, T1),
      entry("video_analysis", true, T1),
      entry("video", true, T1),
    ];
    const withFamily = input(entries, [family(true, T0)]);
    expect(consentPurposeResult("ai", withFamily).effective).toBe(true);
    expect(consentPurposeResult("video_analysis", withFamily).effective).toBe(true);
    const withdrawn = input(entries, [family(true, T0), family(false, T2)]);
    expect(consentPurposeResult("ai", withdrawn).blockedBy).toEqual(["registration_processing"]);
    expect(consentPurposeResult("video_analysis", withdrawn).standing).toBe("blocked");
  });

  it("a child's video analysis and skills challenges also need the video yes; an adult's do not", () => {
    const va = [entry("video_analysis", true, T1)];
    const sc = [entry("skills_challenges", true, T1)];
    expect(consentPurposeResult("video_analysis", input(va, [family(true, T0)])).blockedBy).toEqual(
      ["video"],
    );
    expect(consentPurposeResult("skills_challenges", input(sc, [])).blockedBy).toEqual(["video"]);
    expect(consentPurposeResult("video_analysis", input(va, [], true)).effective).toBe(true);
    expect(consentPurposeResult("skills_challenges", input(sc, [], true)).effective).toBe(true);
  });

  it("an adult athlete decides for themselves: registration stands without a family consent", () => {
    expect(consentPurposeResult("registration_processing", input([], [], true)).effective).toBe(
      true,
    );
    expect(consentPurposeResult("ai", input([entry("ai", true, T1)], [], true)).effective).toBe(
      true,
    );
  });

  it("another athlete's decisions never count", () => {
    const other: ConsentEntry = {
      ...entry("ai", true, T1),
      athleteId: parseId("athlete", "ath_noor"),
    };
    expect(consentPurposeResult("ai", input([other], [family(true, T0)])).standing).toBe(
      "not_given",
    );
  });
});

describe("the register agrees with the gates it mirrors", () => {
  const worlds: {
    name: string;
    adult: boolean;
    entries: ConsentEntry[];
    fam: FamilyConsentEntry[];
  }[] = [
    { name: "nothing", adult: false, entries: [], fam: [] },
    {
      name: "all yes, family yes",
      adult: false,
      entries: ["ai", "video", "video_analysis", "skills_challenges", "leaderboard_name"].map((k) =>
        entry(k as ConsentCenterKind, true, T1),
      ),
      fam: [family(true, T0)],
    },
    {
      name: "all yes, no family consent",
      adult: false,
      entries: ["ai", "video", "video_analysis", "skills_challenges", "leaderboard_name"].map((k) =>
        entry(k as ConsentCenterKind, true, T1),
      ),
      fam: [],
    },
    {
      name: "video analysis without video",
      adult: false,
      entries: [entry("video_analysis", true, T1), entry("skills_challenges", true, T1)],
      fam: [family(true, T0)],
    },
    {
      name: "adult, own yes only",
      adult: true,
      entries: [
        entry("video_analysis", true, T1),
        entry("skills_challenges", true, T1),
        entry("ai", true, T1),
      ],
      fam: [],
    },
    {
      name: "older words",
      adult: false,
      entries: [
        entry("ai", true, T1, "2026-01-01.1"),
        entry("video", true, T1),
        entry("video_analysis", true, T1, "2026-01-01.1"),
      ],
      fam: [family(true, T0, "2026-01-01.1")],
    },
    {
      name: "withdrawn",
      adult: false,
      entries: [
        entry("ai", true, T0),
        entry("ai", false, T1),
        entry("video", true, T0),
        entry("video", false, T1),
      ],
      fam: [family(true, T0)],
    },
  ];
  it.each(worlds)("$name", ({ entries, fam, adult }) => {
    const i = input(entries, fam, adult);
    const familyOk = adult || consentPurposeResult("registration_processing", i).effective;
    const e = (p: LedgerConsentPurposeKey) => consentPurposeResult(p, i).effective;
    expect(e("ai")).toBe(aiConsentGranted(entries, ATH) && familyOk);
    expect(e("video_analysis")).toBe(videoAnalysisGranted(entries, ATH, adult) && familyOk);
    expect(e("skills_challenges")).toBe(skillsChallengesGranted(entries, ATH, adult));
    expect(e("leaderboard_name")).toBe(leaderboardNameGranted(entries, ATH));
  });

  it("returns one result per ledger purpose, in register order", () => {
    expect(consentPurposeResults(input([], [])).map((r) => r.purpose)).toEqual([
      ...LEDGER_CONSENT_PURPOSES,
    ]);
  });
});

describe("the versioned audit proof", () => {
  it("records ids, codes and versions, never a name or a note", () => {
    const proof = consentProofFromEntry(entry("ai", true, T1))!;
    expect(proof).toEqual({
      v: 1,
      purpose: "ai",
      tier: "separate_permission",
      athleteId: athlete,
      decision: "granted",
      decidedBy: "usr_sara",
      decidedAt: T1,
      textVersion: AI_CONSENT_TEXT_VERSION,
      currentVersion: AI_CONSENT_TEXT_VERSION,
      wording: "current",
      basis: "person",
      channel: null,
    });
    expect(JSON.stringify(proof)).not.toContain("Sara");
  });

  it("says how the words compare with today's: current, older, none recorded, not versioned", () => {
    const w = (kind: ConsentCenterKind, v: string | null) =>
      consentProofFromEntry(entry(kind, true, T1, v))!.wording;
    expect(w("ai", AI_CONSENT_TEXT_VERSION)).toBe("current");
    expect(w("ai", "2026-01-01.1")).toBe("older");
    expect(w("ai", null)).toBe("none_recorded");
    expect(w("transport", null)).toBe("not_versioned");
  });

  it("marks a withdrawal as withdrawn and keeps the paper basis", () => {
    const paper = { ...entry("photo", false, T2), basis: "paper" as const };
    const proof = consentProofFromEntry(paper)!;
    expect(proof.decision).toBe("withdrawn");
    expect(proof.basis).toBe("paper");
  });

  it("proves a family consent row with its channel and the family version", () => {
    const proof = consentProofFromFamilyEntry(family(true, T0));
    expect(proof.purpose).toBe("registration_processing");
    expect(proof.tier).toBe("registration");
    expect(proof.channel).toBe("mobile");
    expect(proof.wording).toBe("current");
    expect(proof.currentVersion).toBe(FAMILY_CONSENT_VERSION);
    expect(consentProofFromFamilyEntry(family(true, T0, "x")).wording).toBe("older");
  });

  it("gives no proof for a kind the register does not know", () => {
    const odd = { ...entry("ai", true, T1), kind: "mystery" as unknown as ConsentCenterKind };
    expect(consentProofFromEntry(odd)).toBeNull();
  });

  it("has one canonical text per decision, and a digest over exactly that", () => {
    const a = consentProof({
      purpose: "photo",
      athleteId: ATH,
      granted: true,
      decidedBy: "usr_sara",
      decidedAt: T1,
      textVersion: consentTextVersion("photo"),
    });
    const b = JSON.parse(JSON.stringify(a)) as typeof a;
    expect(consentProofCanonical(a)).toBe(consentProofCanonical(b));
    const seen: string[] = [];
    const digest = consentProofDigest(a, (t) => (seen.push(t), `h(${t.length})`));
    expect(seen).toEqual([consentProofCanonical(a)]);
    expect(digest).toMatch(/^h\(\d+\)$/);
    // Any change of version, decision or time changes the text the digest covers.
    for (const change of [
      { textVersion: "2026-01-01.1" },
      { decision: "withdrawn" as const },
      { decidedAt: T2 },
      { wording: "older" as const },
    ])
      expect(consentProofCanonical({ ...a, ...change })).not.toBe(consentProofCanonical(a));
  });
});

describe("the enforcement flag", () => {
  it("is named, and follows the environment like a legal gate: off in production by default", () => {
    expect(CONSENT_PURPOSE_ENFORCEMENT_FLAG).toBe("consent.purposes.enforce");
    expect(consentPurposesEnforced("default", "production-gcp")).toBe(false);
    expect(consentPurposesEnforced(undefined, "production")).toBe(false);
    expect(consentPurposesEnforced("default", "staging")).toBe(true);
    expect(consentPurposesEnforced("default", "")).toBe(true);
  });

  it("an operator's on opens it in production, off closes it anywhere, a garbled value never opens it", () => {
    expect(consentPurposesEnforced("on", "production")).toBe(true);
    expect(consentPurposesEnforced("off", "staging")).toBe(false);
    for (const v of ["yes", "true", true, 1, "ON ", {}])
      expect(consentPurposesEnforced(v, "production")).toBe(false);
  });
});
