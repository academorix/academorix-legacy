import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  assemblePack,
  analyseEvents,
  checkItemAnswer,
  contentHashOf,
  countItems,
  distanceBetweenM,
  distanceToOutlineM,
  evidenceMissingFor,
  findingProposalOf,
  inRandomSample,
  isPlannableKind,
  judgeStamp,
  legacyKindOf,
  noticeToAcademyOf,
  reviewFlagsOf,
  severityRaises,
  visitKindOf,
  type JudgeStampInput,
  type ModuleLookup,
} from "..";
import { demoAssertionOf, handshakeCodeMatches, handshakeCodeOf } from "../../fixture/demo-proofs";
import {
  INSPECTION_ASSUMPTIONS,
  PRESENCE_CASES,
  PRESENCE_CASE_CALLS,
  PRESENCE_REASONS,
  VISIT_KINDS,
  VISIT_KIND_RULES,
  type AcademyFacts,
  type ChecklistPackItem,
  type InspectionKind,
} from "../../contracts/index";
import { OVERSIGHT_REASONS } from "../../core/reason-codes";
import {
  BASE_PACKS,
  MODULES,
  basePackOf,
  factsOf,
  itemsOfVersion,
  moduleLookup,
} from "../../fixture/checklist-packs";
import { OVERSIGHT_ROUTES } from "../../http/routes";

/*
 * The inspection spine's pure rules (`src/checklist/`) and the pack data the fixture simulates the
 * platform forms engine with: kinds, assembling a pack from modules, what an answer means, the verdict of
 * a stamp, the handshake code and the reading of a visit's time. Nothing here needs a fixture adapter.
 */

const PLAIN: AcademyFacts = { sports: ["generic"], facilities: [], licence: "licensed" };
const ELITE: AcademyFacts = {
  sports: ["football", "swimming", "tennis", "karate"],
  facilities: ["pool"],
  licence: "licensed",
};
const item = (key: string): ChecklistPackItem =>
  MODULES.flatMap((m) => m.items).find((i) => i.key === key)!;
const routine = () => basePackOf("routine").versions[0]!.slots;
const reason = "The academy trains only in the hall this season.";

const assemble = (kind: Parameters<typeof basePackOf>[0], facts: AcademyFacts, more = {}) =>
  assemblePack({
    packId: basePackOf(kind).packId,
    kind,
    slots: basePackOf(kind).versions[0]!.slots,
    lookup: moduleLookup,
    facts,
    ...more,
  });

describe("the nine kinds of visit", () => {
  it("are the nine of the documents, each with a rule for notice", () => {
    expect(VISIT_KINDS).toHaveLength(9);
    for (const kind of VISIT_KINDS) expect(VISIT_KIND_RULES[kind].kind).toBe(kind);
    expect(noticeToAcademyOf("routine")).toBe(true);
    expect(noticeToAcademyOf("complaint")).toBe(false);
    expect(noticeToAcademyOf("closure_day")).toBe(false);
    expect(noticeToAcademyOf("mystery")).toBe(false);
  });

  it("read the older kinds, and never plan a mystery visit with planInspection", () => {
    expect(visitKindOf("planned")).toBe("routine");
    expect(visitKindOf("unannounced")).toBe("routine");
    expect(visitKindOf("renewal")).toBe("renewal");
    const older: readonly InspectionKind[] = [
      "planned",
      "unannounced",
      "follow_up",
      "renewal",
      "thematic",
    ];
    for (const kind of VISIT_KINDS) expect(older).toContain(legacyKindOf(kind));
    expect(isPlannableKind("mystery")).toBe(false);
    expect(isPlannableKind("routine")).toBe(true);
    expect(VISIT_KIND_RULES.mystery.restricted).toBe(true);
  });
});

describe("the ten assumed answers", () => {
  it("are all written down, each as a value that can be flipped", () => {
    expect(INSPECTION_ASSUMPTIONS.visitKinds).toBe(VISIT_KINDS);
    expect(INSPECTION_ASSUMPTIONS.presenceLockDefault).toBe(false);
    expect(INSPECTION_ASSUMPTIONS.severity).toBe("raise_only");
    expect(INSPECTION_ASSUMPTIONS.immediateMeasure.secondPersonWithinHours).toBe(24);
    expect(INSPECTION_ASSUMPTIONS.reviewSamplePct).toBe(10);
    expect(INSPECTION_ASSUMPTIONS.maxVisitsPerInspectorInARow).toBe(2);
    expect(INSPECTION_ASSUMPTIONS.timeAccountingMonths).toBe(12);
  });
});

describe("the sixteen presence cases", () => {
  it("are sixteen, each naming calls the route table has", () => {
    expect(PRESENCE_CASES).toHaveLength(16);
    for (const c of PRESENCE_CASES) {
      expect(PRESENCE_CASE_CALLS[c].length, c).toBeGreaterThan(0);
      for (const call of PRESENCE_CASE_CALLS[c])
        expect(OVERSIGHT_ROUTES, call).toHaveProperty(call);
    }
  });

  it("have refusals that are reasons of the platform's catalogue", () => {
    for (const r of PRESENCE_REASONS) expect(OVERSIGHT_REASONS, r).toContain(r);
  });
});

describe("the modules and the packs", () => {
  it("have core at 32 items in version 3 and 30 in version 2", () => {
    expect(moduleLookup("core", 3)!.items).toHaveLength(32);
    expect(moduleLookup("core", 2)!.items).toHaveLength(30);
    expect(moduleLookup("core")!.version).toBe(3);
  });

  it("give every kind of visit but a mystery one a pack, and every module a form key", () => {
    for (const kind of VISIT_KINDS.filter(isPlannableKind))
      expect(basePackOf(kind).visitKind, kind).toBe(kind);
    for (const m of MODULES) expect(m.formKey).toMatch(/^checklist\.[a-z_.]+$/);
  });

  it("hold no item that could be about a child: counts are of adults and sampling is of files", () => {
    const items = MODULES.flatMap((m) => m.items);
    const counted = items.flatMap((i) => (i.countOf ? [i.countOf] : []));
    const sampled = items.flatMap((i) => (i.sample ? [i.sample.source] : []));
    expect(counted.length).toBeGreaterThan(0);
    expect(sampled.length).toBeGreaterThan(0);
    for (const c of counted)
      expect(["coaches", "first_aiders", "equipment", "exits", "adults_on_duty"]).toContain(c);
    for (const s of sampled)
      expect(["staff_files", "equipment_checks", "session_registers"]).toContain(s);
  });

  it("have wording in English and Arabic for every item that is not of the app's catalogue", () => {
    for (const i of MODULES.flatMap((m) => m.items)) {
      if (i.textKey) continue;
      expect(i.text?.en, i.key).toBeTruthy();
      expect(i.text?.["ar"], i.key).toBeTruthy();
    }
  });

  it("reproduce the older checklist: 32 items, 18 on file, for an academy with no extra module", () => {
    const result = assemble("routine", PLAIN);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(countItems(result.assembly.items)).toEqual({ items: 32, onFile: 18, onSite: 14 });
  });

  it("add a sport's and a facility's items from the academy's facts", () => {
    const result = assemble("routine", ELITE);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // core 32, football 2, swimming 1, tennis 1, karate 1, pool 4.
    expect(result.assembly.items).toHaveLength(41);
    expect(result.assembly.modules.find((m) => m.key === "facility:pool")?.why).toEqual({
      key: "facility",
    });
  });

  it("build a follow-up from the 13 sampled items", () => {
    const result = assemble("follow_up", PLAIN);
    expect(result.ok && result.assembly.items).toHaveLength(13);
  });

  it("derive facts from the academy's sports", () => {
    expect(factsOf({ sports: ["swimming"], licence: { status: "licensed" } }).facilities).toEqual([
      "pool",
    ]);
    expect(factsOf({ sports: ["gymnastics"], licence: { status: "paused" } })).toMatchObject({
      facilities: ["gym"],
      licence: "other",
    });
  });

  it("give the same pack the same id and hash, and another pack another", () => {
    const a = assemble("routine", ELITE);
    const b = assemble("routine", ELITE);
    const c = assemble("routine", PLAIN);
    if (!a.ok || !b.ok || !c.ok) throw new Error("expected packs");
    expect(a.assembly.ref).toEqual(b.assembly.ref);
    expect(a.assembly.ref.packVersionId).not.toBe(c.assembly.ref.packVersionId);
    expect(a.assembly.ref.packVersionId).toMatch(/^pv_routine_[0-9a-f]{12}$/);
    expect(a.assembly.ref.formVersions).toContainEqual({ formKey: "checklist.core", version: 3 });
  });

  it("leave a pinned pack alone when a module is republished", () => {
    const pinned = assemble("routine", PLAIN);
    if (!pinned.ok) throw new Error("expected a pack");
    const changed: ModuleLookup = (key, version) => {
      const m = moduleLookup(key, version);
      if (!m || m.key !== "core") return m;
      return {
        ...m,
        items: m.items.map((i, n) => (n === 0 ? { ...i, severity: "minor" as const } : i)),
      };
    };
    const republished = assemblePack({
      packId: basePackOf("routine").packId,
      kind: "routine",
      slots: routine(),
      lookup: changed,
      facts: PLAIN,
    });
    if (!republished.ok) throw new Error("expected a pack");
    expect(republished.assembly.ref.packVersionId).not.toBe(pinned.assembly.ref.packVersionId);
    expect(republished.assembly.ref.contentHash).not.toBe(pinned.assembly.ref.contentHash);
    // The visit's own snapshot is found again from its refs, unchanged.
    expect(moduleLookup("core", 3)!.items[0]!.severity).not.toBe("minor");
  });

  it("let a supervisor remove a module with a reason, and keep who and why", () => {
    const base = assemble("routine", ELITE);
    const changed = assemble("routine", ELITE, {
      remove: [{ moduleKey: "sport:football", reason }],
      by: "ofc_head",
    });
    if (!base.ok || !changed.ok) throw new Error("expected packs");
    expect(changed.assembly.items).toHaveLength(base.assembly.items.length - 2);
    expect(changed.assembly.ref.modules).toContainEqual({
      moduleKey: "sport:football",
      version: 1,
      removedBy: "ofc_head",
      reason,
    });
    expect(changed.assembly.ref.packVersionId).not.toBe(base.assembly.ref.packVersionId);
  });

  it("let a supervisor add a module with a reason", () => {
    const changed = assemble("routine", PLAIN, {
      add: [
        { moduleKey: "facility:gym", reason: "The academy runs a gymnastics class on Fridays." },
      ],
      by: "ofc_head",
    });
    expect(changed.ok && changed.assembly.items).toHaveLength(35);
  });

  it("refuse a change that cannot be made, and say which module and why", () => {
    const refusal = (more: object, facts = PLAIN) => {
      const r = assemble("routine", facts, more);
      return r.ok ? null : r;
    };
    expect(refusal({ remove: [{ moduleKey: "core", reason }] })?.refusal).toBe(
      "module_not_removable",
    );
    expect(refusal({ remove: [{ moduleKey: "sport:nothing", reason }] })?.refusal).toBe(
      "module_unknown",
    );
    expect(refusal({ remove: [{ moduleKey: "facility:pool", reason }] })?.refusal).toBe(
      "module_not_in_pack",
    );
    expect(refusal({ add: [{ moduleKey: "core", reason }] })?.refusal).toBe("module_already_in");
    expect(refusal({ add: [{ moduleKey: "kind:mystery_parent_trial", reason }] })?.refusal).toBe(
      "module_not_addable",
    );
    expect(refusal({ add: [{ moduleKey: "kind:follow_up", reason }] })?.refusal).toBe(
      "module_not_addable",
    );
  });

  it("refuse a reason that is too short, too long or names a person", () => {
    for (const bad of ["short", "x".repeat(501), "Ask maryam@example.org about it."]) {
      const r = assemble("routine", ELITE, {
        remove: [{ moduleKey: "sport:football", reason: bad }],
      });
      expect(r.ok, bad.slice(0, 8)).toBe(false);
      expect(r.ok ? "reason" : r.field).toBe("reason");
    }
  });

  it("diff two versions of the routine pack: two items added, one made stricter", () => {
    const pack = BASE_PACKS.find((p) => p.packId === "pack_routine")!;
    const v2 = itemsOfVersion(pack.versions.find((v) => v.version === 2)!);
    const v3 = itemsOfVersion(pack.versions.find((v) => v.version === 3)!);
    expect(v3.length - v2.length).toBe(2);
    expect(v2.find((i) => i.key === "ratio_on_site")!.severity).toBe("major");
    expect(v3.find((i) => i.key === "ratio_on_site")!.severity).toBe("critical");
  });

  it("hash the same content to the same sixteen characters whatever the key order", () => {
    expect(contentHashOf({ a: 1, b: [1, 2] })).toBe(contentHashOf({ b: [1, 2], a: 1 }));
    expect(contentHashOf({ a: 1 })).toMatch(/^[0-9a-f]{16}$/);
    expect(contentHashOf({ a: 1 })).not.toBe(contentHashOf({ a: 2 }));
  });
});

describe("what an answer means", () => {
  const today = "2026-11-14";
  const ok = (
    key: string,
    value: Parameters<typeof checkItemAnswer>[1],
    register?: "valid" | "expired" | "revoked" | "unknown",
  ) => {
    const r = checkItemAnswer(item(key), value, { today, ...(register ? { register } : {}) });
    return r.ok ? r.outcome : `invalid: ${r.message}`;
  };

  it("takes the four classic answers, with a reason for not seen and not applicable", () => {
    expect(ok("water_and_shade", { kind: "outcome", answer: "met" })).toBe("met");
    expect(ok("water_and_shade", { kind: "outcome", answer: "not_seen" })).toMatch(/^invalid/);
    expect(
      ok("water_and_shade", {
        kind: "outcome",
        answer: "not_seen",
        reason: "The pitch was in use.",
      }),
    ).toBe("not_seen");
    expect(
      ok("water_and_shade", {
        kind: "outcome",
        answer: "not_applicable",
        reason: "No outdoor pitch here.",
      }),
    ).toBe("not_applicable");
  });

  it("derives not met from yes or no, a choice, several choices, a number, a date, a count and a time", () => {
    expect(ok("permit_on_display", { kind: "yes_no", yes: true })).toBe("met");
    expect(ok("permit_on_display", { kind: "yes_no", yes: false })).toBe("not_met");
    expect(ok("stranger_reach_pitches", { kind: "yes_no", yes: true })).toBe("not_met");
    expect(ok("first_aid_kit", { kind: "choice", optionId: "complete" })).toBe("met");
    expect(ok("first_aid_kit", { kind: "choice", optionId: "absent" })).toBe("not_met");
    expect(ok("first_aid_kit", { kind: "choice", optionId: "nothing" })).toMatch(/^invalid/);
    expect(ok("pool_rescue_kit", { kind: "multi_choice", optionIds: ["ring", "pole"] })).toBe(
      "met",
    );
    expect(ok("pool_rescue_kit", { kind: "multi_choice", optionIds: ["none"] })).toBe("not_met");
    expect(ok("pool_rescue_kit", { kind: "multi_choice", optionIds: [] })).toMatch(/^invalid/);
    expect(ok("pool_water_tested", { kind: "number", n: 2, unit: "mg/L" })).toBe("met");
    expect(ok("pool_water_tested", { kind: "number", n: 5, unit: "mg/L" })).toBe("not_met");
    expect(ok("pool_water_tested", { kind: "number", n: 2, unit: "ppm" })).toMatch(/^invalid/);
    expect(ok("apparatus_checked_on", { kind: "date", date: "2026-11-01" })).toBe("not_met");
    expect(ok("apparatus_checked_on", { kind: "date", date: "2027-01-01" })).toBe("met");
    expect(ok("apparatus_checked_on", { kind: "date", date: "01/01/2027" })).toMatch(/^invalid/);
    expect(ok("staff_on_site_match", { kind: "count", n: 0 })).toBe("not_met");
    expect(ok("staff_on_site_match", { kind: "count", n: 3 })).toBe("met");
    expect(ok("emergency_drill", { kind: "stopwatch", ms: 200_000, laps: [] })).toBe("not_met");
    expect(ok("emergency_drill", { kind: "stopwatch", ms: 90_000, laps: [45_000] })).toBe("met");
  });

  it("takes a sample whole and adds it up", () => {
    const checks = ["a", "b", "c", "d", "e"].map((ref) => ({ ref, outcome: "met" as const }));
    expect(ok("staff_file_sample", { kind: "sample", sampleId: "s", checks })).toBe("met");
    expect(
      ok("staff_file_sample", {
        kind: "sample",
        sampleId: "s",
        checks: [...checks.slice(1), { ref: "a", outcome: "not_met" }],
      }),
    ).toBe("not_met");
    expect(
      ok("staff_file_sample", { kind: "sample", sampleId: "s", checks: checks.slice(1) }),
    ).toMatch(/^invalid/);
  });

  it("takes a record on file, confirmed or disputed with a reason", () => {
    expect(ok("trade_licence", { kind: "on_file", state: "confirmed" })).toBe("met");
    expect(ok("trade_licence", { kind: "on_file", state: "disputed" })).toMatch(/^invalid/);
    expect(
      ok("trade_licence", {
        kind: "on_file",
        state: "disputed",
        reason: "The register shows another date.",
      }),
    ).toBe("not_met");
  });

  it("reads a scan from the register, never from the device", () => {
    const scan = { kind: "scan" as const, code: "LIC-2026-0412" };
    expect(ok("insurance_certificate_scan", scan, "valid")).toBe("met");
    expect(ok("insurance_certificate_scan", scan, "expired")).toBe("not_met");
    expect(ok("insurance_certificate_scan", scan, "revoked")).toBe("not_met");
    expect(ok("insurance_certificate_scan", scan, "unknown")).toBe("not_seen");
    expect(ok("insurance_certificate_scan", { kind: "scan", code: "no" })).toMatch(/^invalid/);
  });

  it("gives a note or a text no outcome, and refuses a person in it", () => {
    expect(
      ok("complaint_witness_note", { kind: "note", text: "The gate was open during the session." }),
    ).toBeNull();
    expect(
      ok("complaint_witness_note", { kind: "note", text: "Call parent@example.org." }),
    ).toMatch(/^invalid/);
    expect(ok("changes_since_licence", { kind: "text", text: "A new hall opened." })).toBeNull();
    expect(ok("changes_since_licence", { kind: "text", text: "  " })).toMatch(/^invalid/);
  });

  it("takes a picture with the file's id and its SHA-256, and no more than the item allows", () => {
    const sha = "a".repeat(64);
    expect(
      ok("complaint_place_photo", { kind: "photo", evidence: [{ fileId: "f1", sha256: sha }] }),
    ).toBe("met");
    expect(
      ok("complaint_place_photo", { kind: "photo", evidence: [{ fileId: "f1", sha256: "nope" }] }),
    ).toMatch(/^invalid/);
    expect(ok("complaint_place_photo", { kind: "photo", evidence: [] })).toMatch(/^invalid/);
    expect(
      ok("complaint_place_photo", {
        kind: "photo",
        evidence: [1, 2, 3, 4].map((n) => ({ fileId: `f${n}`, sha256: sha })),
      }),
    ).toMatch(/^invalid/);
  });

  it("refuses an answer of another type, and a signature from the inspector", () => {
    expect(ok("water_and_shade", { kind: "yes_no", yes: true })).toMatch(/^invalid/);
    expect(ok("water_and_shade", { kind: "signature", received: true })).toMatch(/^invalid/);
  });

  it("says when evidence is still missing", () => {
    expect(evidenceMissingFor(item("fence_no_gap"), "not_met", 0)).toBe(true);
    expect(evidenceMissingFor(item("fence_no_gap"), "not_met", 1)).toBe(false);
    expect(evidenceMissingFor(item("fence_no_gap"), "met", 0)).toBe(false);
    expect(evidenceMissingFor(item("complaint_place_photo"), "met", 0)).toBe(true);
    expect(evidenceMissingFor(item("trade_licence"), "not_met", 0)).toBe(false);
  });

  it("proposes the pack's severity and reply time, which can only be raised", () => {
    const critical = findingProposalOf(item("lead_met_on_site"));
    expect(critical).toMatchObject({ severity: "critical", replyHours: 48 });
    expect(findingProposalOf(item("water_and_shade"))).toMatchObject({
      severity: "minor",
      replyDays: 30,
    });
    expect(severityRaises("major", "critical")).toBe(true);
    expect(severityRaises("major", "major")).toBe(true);
    expect(severityRaises("major", "minor")).toBe(false);
  });
});

describe("the proof of a stamp", () => {
  const centre: [number, number] = [55.3, 25.2];
  const ring: [number, number][] = [
    [centre[0] - 0.0004, centre[1] - 0.00035],
    [centre[0] + 0.0004, centre[1] - 0.00035],
    [centre[0] + 0.0004, centre[1] + 0.00035],
    [centre[0] - 0.0004, centre[1] + 0.00035],
  ];
  const base = (over: Partial<JudgeStampInput> = {}): JudgeStampInput => ({
    method: "position",
    position: { at: centre, accuracyM: 8 },
    declined: false,
    outline: ring,
    marginM: 150,
    proven: false,
    deviceKind: "native",
    deviceTimeMs: 1_000_000,
    serverTimeMs: 1_000_000,
    lock: "on",
    ...over,
  });

  it("measures metres", () => {
    expect(distanceBetweenM([55.3, 25.2], [55.3, 25.21])).toBeGreaterThan(1100);
    expect(distanceBetweenM([55.3, 25.2], [55.3, 25.21])).toBeLessThan(1125);
    expect(distanceToOutlineM(centre, ring)).toBe(0);
    // 0.003 degrees of longitude past the edge is about 300 metres at this latitude.
    const far = distanceToOutlineM([centre[0] + 0.0034, centre[1]], ring);
    expect(far).toBeGreaterThan(290);
    expect(far).toBeLessThan(312);
  });

  it("puts a position inside the outline plus the margin at the place, and one beyond it off site", () => {
    expect(judgeStamp(base()).place).toBe("at_place");
    expect(
      judgeStamp(base({ position: { at: [centre[0] + 0.001, centre[1]], accuracyM: 8 } })).place,
    ).toBe("at_place");
    const off = judgeStamp(
      base({ position: { at: [centre[0] + 0.0034, centre[1]], accuracyM: 8 } }),
    );
    expect(off).toMatchObject({ place: "off_site", startAllowed: false });
    expect(off.flags).toContain("off_site");
  });

  it("allows a start off site while the lock is off, flagged", () => {
    const j = judgeStamp(
      base({ lock: "off", position: { at: [centre[0] + 0.0034, centre[1]], accuracyM: 8 } }),
    );
    expect(j.startAllowed).toBe(true);
    expect(j.flags).toContain("off_site");
  });

  it("starts by a proven code, a photo of the entrance or a supervisor's code even off site", () => {
    const j = judgeStamp(base({ method: "licence_code", proven: true, position: undefined }));
    expect(j).toMatchObject({ place: "by_code", startAllowed: true, distanceM: null });
  });

  it("says declined when no place was given and flags it", () => {
    const j = judgeStamp(base({ position: undefined, declined: true }));
    expect(j).toMatchObject({ place: "declined", startAllowed: false });
    expect(j.flags).toContain("place_declined");
  });

  it("flags what looks wrong and never blocks on it", () => {
    const j = judgeStamp(
      base({
        position: { at: centre, accuracyM: 400 },
        signals: {
          mockLocation: true,
          attestation: "failed",
          passcodeFallback: true,
          fromGallery: true,
          biometricsChanged: true,
        },
        deviceTimeMs: 1_000_000 + 600_000,
      }),
    );
    expect(j.startAllowed).toBe(true);
    for (const flag of [
      "weak_accuracy",
      "mock_location",
      "attestation_failed",
      "passcode_fallback",
      "gallery_picture",
      "biometrics_changed",
      "clock_off",
    ] as const)
      expect(j.flags, flag).toContain(flag);
    expect(j.assurance).toBe("passcode");
  });

  it("gives a browser the weaker assurance and a phone the attested one", () => {
    expect(judgeStamp(base({ deviceKind: "web" })).assurance).toBe("web_passkey");
    expect(judgeStamp(base({ deviceKind: "web" })).flags).toContain("web_assurance");
    expect(judgeStamp(base()).assurance).toBe("native_attested");
  });

  it("does not flag the clock of an offline signature", () => {
    const j = judgeStamp(base({ signals: { offline: true }, deviceTimeMs: 1_000_000 - 3_600_000 }));
    expect(j.flags).toContain("offline");
    expect(j.flags).not.toContain("clock_off");
  });

  it("signs a challenge as the demo's passkey: the device and the challenge", () => {
    expect(demoAssertionOf("ch_1", "dev_1")).toBe("demo-assertion:dev_1:ch_1");
  });
});

describe("the handshake's changing code", () => {
  const seed = "hs_demo_seed";
  const window = 30_000;
  const t0 = 1_700_000_000_000 - (1_700_000_000_000 % window);

  it("is six digits, the same within a window and another in the next", () => {
    const a = handshakeCodeOf(seed, t0);
    expect(a).toMatch(/^\d{6}$/);
    expect(handshakeCodeOf(seed, t0 + 29_000)).toBe(a);
    expect(handshakeCodeOf(seed, t0 + window)).not.toBe(a);
    expect(handshakeCodeOf("another_seed", t0)).not.toBe(a);
  });

  it("matches this window and the one before, not older", () => {
    const code = handshakeCodeOf(seed, t0);
    expect(handshakeCodeMatches(seed, code, t0 + 1_000)).toBe(true);
    expect(handshakeCodeMatches(seed, code, t0 + window + 1_000)).toBe(true);
    expect(handshakeCodeMatches(seed, code, t0 + 2 * window + 1_000)).toBe(false);
    expect(handshakeCodeMatches(seed, "12345", t0)).toBe(false);
  });

  it("reads spaces, a dash and Arabic digits", () => {
    const code = handshakeCodeOf(seed, t0);
    expect(handshakeCodeMatches(seed, `${code.slice(0, 3)} ${code.slice(3)}`, t0)).toBe(true);
    expect(handshakeCodeMatches(seed, `${code.slice(0, 3)}-${code.slice(3)}`, t0)).toBe(true);
    const arabic = code.replace(/\d/g, (d) => String.fromCharCode(0x660 + Number(d)));
    expect(handshakeCodeMatches(seed, arabic, t0)).toBe(true);
  });
});

describe("the reading of a visit's time", () => {
  const at = (s: number) => 1_000_000 + s * 1000;
  const events = (rows: [number, number, Parameters<typeof analyseEvents>[0][number]["kind"]][]) =>
    rows.map(([seq, s, kind]) => ({ seq, atMs: at(s), kind }));

  it("counts answers given too fast, the median gap, time out of the app and a pause", () => {
    const a = analyseEvents(
      events([
        [1, 0, "answer_given"],
        [2, 1, "answer_given"],
        [3, 2, "answer_given"],
        [4, 60, "answer_given"],
        [5, 100, "app_left"],
        [6, 160, "app_returned"],
        [7, 200, "pause"],
        [8, 260, "resume"],
      ]),
      at(0),
      at(300),
    );
    expect(a.answers).toBe(4);
    expect(a.fastAnswers).toBe(2);
    expect(a.medianSecondsPerAnswer).toBe(1);
    expect(a.outOfAppSeconds).toBe(60);
    expect(a.pauses).toHaveLength(1);
    // 300 seconds on site, less the minute's pause.
    expect(a.onSiteSeconds).toBe(240);
  });

  it("flags a start off site, missing evidence, a tamper signal and long time out of the app", () => {
    const quiet = { answers: 0, fastAnswers: 0, outOfAppSeconds: 0 };
    expect(
      reviewFlagsOf({
        analysis: quiet,
        offSiteStart: false,
        evidenceMissing: false,
        tamperSignal: false,
      }),
    ).toEqual([]);
    expect(
      reviewFlagsOf({
        analysis: { answers: 10, fastAnswers: 8, outOfAppSeconds: 400 },
        offSiteStart: true,
        evidenceMissing: true,
        tamperSignal: true,
      }),
    ).toEqual([
      "off_site_start",
      "fast_answers",
      "evidence_missing",
      "tamper_signal",
      "long_out_of_app",
    ]);
  });

  it("picks the random share by the visit's id, so asking twice gives the same answer", () => {
    expect(inRandomSample("ins_1", 0)).toBe(false);
    expect(inRandomSample("ins_1", 100)).toBe(true);
    expect(inRandomSample("ins_2026_0142", 10)).toBe(inRandomSample("ins_2026_0142", 10));
    const share = Array.from({ length: 400 }, (_, n) => inRandomSample(`ins_${n}`, 10)).filter(
      Boolean,
    ).length;
    expect(share).toBeGreaterThan(10);
    expect(share).toBeLessThan(90);
  });
});

describe("the checklist module", () => {
  const dir = new URL("./checklist/", import.meta.url).pathname;
  const code = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));

  it("imports only its own files, the privacy module and the contract", () => {
    for (const file of code) {
      const text = readFileSync(join(dir, file), "utf8");
      for (const m of text.matchAll(/^(?:import|export)\s[^;]*?from\s+"([^"]+)"/gm)) {
        const from = m[1]!;
        expect(
          from.startsWith("./") ||
            from.startsWith("../contracts/") ||
            from.startsWith("../privacy/"),
          `${file} imports ${from}`,
        ).toBe(true);
      }
    }
  });

  it("reads no clock and no random", () => {
    for (const file of code) {
      const text = readFileSync(join(dir, file), "utf8");
      expect(text, file).not.toMatch(/Date\.now|new Date\(\)|Math\.random|process\.env/);
    }
  });
});
