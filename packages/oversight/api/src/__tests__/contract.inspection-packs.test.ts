import { describe, expect, it } from "vitest";

import {
  AUTHORITIES,
  NEXT,
  ON_SITE,
  RENEWAL,
  ROUTINE,
  failure,
  items,
  key,
  make,
} from "../testing/inspection-spine-test-kit";
import {
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_STEP_UP,
  OVERSIGHT_WRITES,
  type ItemAnswer,
} from "../index";

/*
 * The inspection spine, wave 1 (OVERSIGHT-INSPECTION-IMPACT.md section 3.1 to 3.4 and 3.9): checklist packs
 * and their versions, the pack the system proposes and a visit pins, answers by type with their history,
 * evidence, what blocks the close, and the older calls with their additive fields. Written against
 * `OversightApi` and run for both sample authorities.
 */

const NEW_READS = [
  "listChecklistPacks",
  "getChecklistPack",
  "listChecklistModules",
  "getChecklistDiff",
  "getVisitPackProposal",
  "getVisitPack",
  "getVisitClosePreview",
] as const;
const NEW_WRITES = ["drawSample", "submitItemAnswer", "attachEvidence", "amendVisit"] as const;

describe.each(AUTHORITIES)("the checklist packs (%s)", (authorityId) => {
  it("lists the calls in the inspections domain, reads as reads and writes as writes", () => {
    for (const m of [...NEW_READS, ...NEW_WRITES])
      expect(OVERSIGHT_METHOD_DOMAINS[m]).toBe("inspections");
    for (const m of NEW_WRITES) expect(OVERSIGHT_WRITES).toContain(m);
    for (const m of NEW_READS) expect(OVERSIGHT_WRITES).not.toContain(m);
    expect(OVERSIGHT_STEP_UP.amendVisit).toBe("approval");
  });

  it("lists every pack with its versions: eight kinds of visit and two mystery scenarios", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const all = await t.api.listChecklistPacks();
    expect(all).toHaveLength(11);
    expect(
      all.filter((p) => p.packId === "pack_routine").map((p) => [p.version, p.status]),
    ).toEqual([
      [3, "published"],
      [2, "superseded"],
    ]);
    const mystery = await t.api.listChecklistPacks({ kind: "mystery" });
    expect(mystery).toHaveLength(2);
    expect(mystery.every((p) => p.visitKind === null)).toBe(true);
  });

  it("reads a pack with its items, and an earlier version of it", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const v3 = await t.api.getChecklistPack({ packId: "pack_routine" });
    expect(v3.version).toBe(3);
    expect(v3.items).toHaveLength(46);
    expect(v3.counts.items).toBe(46);
    expect(v3.standardsPackVersion).toBe("3");
    expect(v3.contentHash).toMatch(/^[0-9a-f]{16}$/);
    const lifeguard = v3.items.find((i) => i.key === "pool_water_tested")!;
    expect(lifeguard).toMatchObject({
      type: "number",
      severity: "critical",
      range: { min: 1, max: 3, unit: "mg/L" },
    });
    const v2 = await t.api.getChecklistPack({ packId: "pack_routine", version: 2 });
    expect(v2.items).toHaveLength(44);
    expect((await failure(() => t.api.getChecklistPack({ packId: "nope" }))).code).toBe(
      "not_found",
    );
    expect(
      (await failure(() => t.api.getChecklistPack({ packId: "pack_routine", version: 9 }))).code,
    ).toBe("not_found");
  });

  it("lists modules by source", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const facility = await t.api.listChecklistModules({ source: "facility" });
    expect(facility.map((m) => m.key).sort()).toEqual([
      "facility:gym",
      "facility:pool",
      "facility:transport",
    ]);
    expect(facility.every((m) => m.formKey.startsWith("checklist.facility."))).toBe(true);
    expect(
      (await failure(() => t.api.listChecklistModules({ source: "other" as never }))).code,
    ).toBe("invalid_argument");
  });

  it("diffs two versions: what was added, what changed, and that no past visit is re-scored", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const diff = await t.api.getChecklistDiff({ packId: "pack_routine", from: 2, to: 3 });
    expect(diff.added.map((i) => i.key).sort()).toEqual([
      "changing_rooms_rule",
      "emergency_plan_on_display",
    ]);
    expect(diff.removed).toEqual([]);
    expect(diff.changed.find((c) => c.key === "ratio_on_site")?.fields).toContain("severity");
    expect(diff.modules).toContainEqual({ moduleKey: "core", from: 2, to: 3 });
    expect(diff.pastVisitsRescored).toBe(false);
  });
});

describe.each(AUTHORITIES)("proposing and pinning a pack (%s)", (authorityId) => {
  it("proposes the pack from the academy's facts: its sports and its pool", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const p = await t.api.getVisitPackProposal({
      academyId: "aca_elite",
      branchId: "br_elite_1",
      kind: "routine",
    });
    expect(p.facts.facilities).toContain("pool");
    expect(p.items).toHaveLength(41);
    expect(p.onFile + p.onSite).toBe(41);
    expect(p.notice).toBe("announced");
    expect(p.modules.find((m) => m.key === "core")).toMatchObject({
      removable: false,
      why: { key: "core" },
    });
    expect(p.modules.find((m) => m.key === "facility:pool")).toMatchObject({
      removable: true,
      items: 4,
    });
    expect(p.addable.map((m) => m.key)).toContain("facility:gym");
    expect(p.estMinutes).toBeGreaterThan(0);
    const plain = await t.api.getVisitPackProposal({
      academyId: "aca_ace_tennis",
      branchId: "br_ace_tennis_1",
      kind: "routine",
    });
    expect(plain.items).toHaveLength(33);
    expect(plain.packRef.packVersionId).not.toBe(p.packRef.packVersionId);
  });

  it("previews a change, and refuses what cannot be proposed", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const base = { academyId: "aca_elite", branchId: "br_elite_1" };
    const less = await t.api.getVisitPackProposal({
      ...base,
      kind: "routine",
      removeModules: ["sport:football"],
    });
    expect(less.items).toHaveLength(39);
    const mystery = await failure(() => t.api.getVisitPackProposal({ ...base, kind: "mystery" }));
    expect(mystery.code).toBe("invalid_argument");
    const core = await failure(() =>
      t.api.getVisitPackProposal({ ...base, kind: "routine", removeModules: ["core"] }),
    );
    expect(core.reason).toBe("module_not_removable");
    await t.official("call_centre");
    expect(
      (await failure(() => t.api.getVisitPackProposal({ ...base, kind: "routine" }))).code,
    ).toBe("permission_denied");
  });

  it("plans a visit by its kind, pins the proposal and keeps a supervisor's change with who and why", async () => {
    const t = make(authorityId);
    const head = await t.official("head_of_licensing");
    const options = await t.api.getInspectionPlanOptions({ academyId: "aca_elite" });
    expect(options.visitKinds).toHaveLength(8);
    expect(options.visitKinds!.some((k) => k.kind === ("mystery" as never))).toBe(false);
    expect(options.visitKinds!.find((k) => k.kind === "complaint")).toMatchObject({
      noticeToAcademy: false,
    });
    const inspector = options.inspectors[0]!;
    expect(typeof inspector.inARow).toBe("number");
    const planned = await t.api.planInspection({
      academyId: "aca_elite",
      branchId: "br_elite_1",
      visitKind: "routine",
      modules: {
        remove: [
          { moduleKey: "sport:football", reason: "The academy has no football this season." },
        ],
      },
      date: "2026-12-02",
      time: "09:00",
      inspectorId: inspector.inspector.id,
      revision: options.revision,
      idempotencyKey: key(),
    });
    expect(planned.visitKind).toBe("routine");
    expect(planned.inspection.visitKind).toBe("routine");
    expect(planned.inspection.kind).toBe("planned");
    expect(planned.pack!.packId).toBe("pack_routine");
    expect(planned.pack!.packVersionId).not.toBe(planned.proposedPack!.packVersionId);
    expect(planned.changedModules).toEqual([
      {
        moduleKey: "sport:football",
        version: 1,
        removedBy: head.id,
        reason: "The academy has no football this season.",
      },
    ]);
    // The inspector's own inspection history is five in a row at Elite: the planner is warned.
    expect(planned.warnings).toContain("same_inspector_in_a_row");
    await t.official("inspector");
    const pack = await t.api.getVisitPack({ inspectionId: planned.inspection.id });
    expect(pack.packRef).toEqual(planned.pack);
    expect(pack.items).toHaveLength(39);
    expect(pack.challenges).toHaveLength(12);
    const byPurpose = (p: string) => pack.challenges.filter((c) => c.purpose === p).length;
    expect([byPurpose("start"), byPurpose("evidence"), byPurpose("close")]).toEqual([5, 5, 2]);
    expect(pack.place.outline).toHaveLength(4);
    expect(pack.place.marginM).toBe(150);
    expect(pack.place.kind).toBe("fixed");
    const again = await t.api.getVisitPack({ inspectionId: planned.inspection.id });
    expect(again.etag).toBe(pack.etag);
    expect(again.challenges).toEqual(pack.challenges);
  });

  it("refuses a change with no reason, a module that is unknown, and a kind that is a mystery", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const options = await t.api.getInspectionPlanOptions({ academyId: "aca_elite" });
    const base = {
      academyId: "aca_elite",
      branchId: "br_elite_1",
      date: "2026-12-02",
      time: "09:00",
      inspectorId: options.inspectors[0]!.inspector.id,
    };
    const plan = (over: object) =>
      t.api.planInspection({
        ...base,
        revision: options.revision,
        idempotencyKey: key(),
        ...over,
      } as never);
    expect((await failure(() => plan({ visitKind: "mystery" }))).code).toBe("invalid_argument");
    expect(
      (
        await failure(() =>
          plan({
            visitKind: "routine",
            modules: { add: [{ moduleKey: "nope", reason: "A reason that is long enough." }] },
          }),
        )
      ).reason,
    ).toBe("module_unknown");
    expect(
      (
        await failure(() =>
          plan({
            visitKind: "routine",
            modules: { remove: [{ moduleKey: "sport:football", reason: "short" }] },
          }),
        )
      ).code,
    ).toBe("invalid_argument");
    expect(
      (
        await failure(() =>
          plan({
            visitKind: "routine",
            modules: {
              remove: [
                { moduleKey: "sport:football", reason: "Ask parent@example.org to confirm." },
              ],
            },
          }),
        )
      ).reason,
    ).toBe("person_in_text");
    expect((await failure(() => plan({}))).code).toBe("invalid_argument");
  });

  it("still plans with the older kind, which reads as one of the nine", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const options = await t.api.getInspectionPlanOptions({ academyId: "aca_elite" });
    const planned = await t.api.planInspection({
      academyId: "aca_elite",
      branchId: "br_elite_1",
      kind: "unannounced",
      date: "2026-12-02",
      time: "09:00",
      inspectorId: options.inspectors[0]!.inspector.id,
      revision: options.revision,
      idempotencyKey: key(),
    });
    expect(planned.inspection.visitKind).toBe("routine");
    expect(planned.noticeToAcademy).toBe(false);
    expect(planned.pack).toBeUndefined();
  });

  it("pins the pack in force on a visit's date: an old visit keeps version 2", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const old = await t.api.getVisitPack({ inspectionId: ROUTINE });
    expect(old.kind).toBe("routine");
    expect(old.packRef.modules.find((m) => m.moduleKey === "core")?.version).toBe(2);
    expect(old.items).toHaveLength(39);
    const checklist = await t.api.getVisitChecklist({ inspectionId: ON_SITE });
    const pack = await t.api.getVisitPack({ inspectionId: ON_SITE });
    expect(checklist.pack).toEqual(pack.packRef);
    expect(checklist.visitKind).toBe("follow_up");
    expect(pack.items).toHaveLength(15);
    expect(pack.items.filter((i) => i.recheckOf)).toHaveLength(2);
    expect(checklist.presence).toMatchObject({
      lock: "off",
      startAllowed: true,
      placeKind: "fixed",
    });
    expect(checklist.mode).toBe("active");
  });

  it("lets only the visit's inspector or the office read its pack", async () => {
    const t = make(authorityId);
    await t.official("inspector", 1);
    expect((await failure(() => t.api.getVisitPack({ inspectionId: ON_SITE }))).code).toMatch(
      /not_found|permission_denied/,
    );
    await t.official("call_centre");
    expect((await failure(() => t.api.getVisitPack({ inspectionId: ON_SITE }))).code).toBe(
      "permission_denied",
    );
  });

  it("draws the same sample every time, of adults' files only", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const a = await t.api.drawSample({
      inspectionId: RENEWAL,
      itemKey: "staff_file_sample",
      idempotencyKey: key(),
    });
    const b = await t.api.drawSample({
      inspectionId: RENEWAL,
      itemKey: "staff_file_sample",
      idempotencyKey: key(),
    });
    expect(a.refs).toHaveLength(5);
    expect(new Set(a.refs).size).toBe(5);
    expect(a.source).toBe("staff_files");
    expect(b).toEqual(a);
    expect(a.refs.every((r) => /^SF-••\d{2}-\d$/.test(r))).toBe(true);
    const wrong = await failure(() =>
      t.api.drawSample({ inspectionId: RENEWAL, itemKey: "trade_licence", idempotencyKey: key() }),
    );
    expect(wrong.code).toBe("invalid_argument");
  });
});

describe.each(AUTHORITIES)("answers by type (%s)", (authorityId) => {
  const outcome = (answer: "met" | "not_met" | "not_seen", reason?: string): ItemAnswer => ({
    kind: "outcome",
    answer,
    ...(reason ? { reason } : {}),
  });
  async function onSite(t: ReturnType<typeof make>) {
    await t.official("inspector");
    const pack = await t.api.getVisitPack({ inspectionId: ON_SITE });
    const submit = (itemKey: string, value: ItemAnswer, over: object = {}) =>
      t.api.submitItemAnswer({
        inspectionId: ON_SITE,
        itemKey,
        packVersionId: pack.packRef.packVersionId,
        value,
        seq: 1,
        capturedAt: t.iso(),
        idempotencyKey: key(),
        ...over,
      });
    return { pack, submit };
  }

  it("derives the outcome, keeps every change and shows it on the older checklist", async () => {
    const t = make(authorityId);
    const { submit } = await onSite(t);
    const first = await submit("fence_no_gap", outcome("met"), { seq: 5 });
    expect(first).toMatchObject({
      status: "accepted",
      outcome: "met",
      changes: 1,
      itemKey: "fence_no_gap",
    });
    const same = await submit("fence_no_gap", outcome("met"), { seq: 5 });
    expect(same.status).toBe("duplicate");
    const older = await submit("fence_no_gap", outcome("not_met"), { seq: 3 });
    expect(older).toMatchObject({
      status: "rejected",
      reason: "older_than_stored",
      outcome: "met",
    });
    const changed = await submit("fence_no_gap", outcome("not_met"), { seq: 6 });
    expect(changed).toMatchObject({ status: "accepted", outcome: "not_met", changes: 2 });
    const checklist = await t.api.getVisitChecklist({ inspectionId: ON_SITE });
    expect(items(checklist).find((i) => i.id === "fence_no_gap")?.answer).toBe("not_met");
  });

  it("proposes the pack's severity and reply time for a not met, and asks for its evidence", async () => {
    const t = make(authorityId);
    const { submit } = await onSite(t);
    const r = await submit("fence_no_gap", outcome("not_met"));
    expect(r.findingProposed).toMatchObject({
      severity: "major",
      replyDays: 14,
      itemKey: "fence_no_gap",
    });
    expect(r.evidenceMissing).toBe(true);
    const lead = await submit("lead_met_on_site", outcome("not_met"));
    expect(lead.findingProposed).toMatchObject({ severity: "critical", replyHours: 48 });
  });

  it("takes a yes or no, a stopwatch and a note by their types", async () => {
    const t = make(authorityId);
    const { submit } = await onSite(t);
    expect((await submit("policy_on_display", { kind: "yes_no", yes: false })).outcome).toBe(
      "not_met",
    );
    expect(
      (await submit("emergency_drill", { kind: "stopwatch", ms: 90_000, laps: [] })).outcome,
    ).toBe("met");
    expect(
      (await submit("emergency_drill", { kind: "stopwatch", ms: 240_000, laps: [] }, { seq: 2 }))
        .outcome,
    ).toBe("not_met");
    expect((await submit("trade_licence", { kind: "on_file", state: "confirmed" })).outcome).toBe(
      "met",
    );
  });

  it("refuses an answer of the wrong type, a person in a note, a video and another version of the pack", async () => {
    const t = make(authorityId);
    const { submit } = await onSite(t);
    expect((await failure(() => submit("fence_no_gap", { kind: "yes_no", yes: true }))).code).toBe(
      "invalid_argument",
    );
    const person = await failure(() =>
      submit("fence_no_gap", outcome("met"), { note: "Ask parent@example.org." }),
    );
    expect(person.reason).toBe("person_in_text");
    const video = await failure(() =>
      submit("fence_no_gap", {
        kind: "video",
        evidence: [{ fileId: "f", sha256: "a".repeat(64) }],
      }),
    );
    expect(video.reason).toBe("unsupported_type");
    const stale = await failure(() =>
      submit("fence_no_gap", outcome("met"), { packVersionId: "pv_other" }),
    );
    expect(stale.reason).toBe("pack_version_mismatch");
    const unknown = await failure(() => submit("not_an_item", outcome("met")));
    expect(unknown.code).toBe("invalid_argument");
    const notSeen = await failure(() => submit("fence_no_gap", outcome("not_seen")));
    expect(notSeen.code).toBe("invalid_argument");
  });

  it("lets only the visit's own inspector answer, and only a started visit that is not closed", async () => {
    const t = make(authorityId);
    const { pack } = await onSite(t);
    await t.official("inspector", 1);
    const other = await failure(() =>
      t.api.submitItemAnswer({
        inspectionId: ON_SITE,
        itemKey: "fence_no_gap",
        packVersionId: pack.packRef.packVersionId,
        value: outcome("met"),
        seq: 1,
        capturedAt: t.iso(),
        idempotencyKey: key(),
      }),
    );
    expect(other.code).toMatch(/permission_denied|not_found/);
    const next = await t.api.getVisitPack({ inspectionId: NEXT });
    const early = await failure(() =>
      t.api.submitItemAnswer({
        inspectionId: NEXT,
        itemKey: next.items[0]!.key,
        packVersionId: next.packRef.packVersionId,
        value: outcome("met"),
        seq: 1,
        capturedAt: t.iso(),
        idempotencyKey: key(),
      }),
    );
    expect(early.reason).toBe("not_started");
  });

  it("attaches evidence with its fingerprint, once, and clears what was missing", async () => {
    const t = make(authorityId);
    const { submit } = await onSite(t);
    await submit("fence_no_gap", outcome("not_met"));
    const file = await t.photo("fence.jpg");
    const record = await t.api.attachEvidence({
      inspectionId: ON_SITE,
      itemKey: "fence_no_gap",
      fileId: file.fileId,
      sha256: file.sha256,
      capturedAt: t.iso(),
      idempotencyKey: key(),
    });
    expect(record).toMatchObject({
      itemKey: "fence_no_gap",
      fromGallery: false,
      fileId: file.fileId,
    });
    const preview = await t.api.getVisitClosePreview({ inspectionId: ON_SITE });
    expect(
      preview.missing.some((m) => m.itemKey === "fence_no_gap" && m.kind === "evidence_missing"),
    ).toBe(false);
    const twice = await failure(() =>
      t.api.attachEvidence({
        inspectionId: ON_SITE,
        fileId: file.fileId,
        sha256: file.sha256,
        capturedAt: t.iso(),
        idempotencyKey: key(),
      }),
    );
    expect(twice.reason).toBe("already_recorded");
    const unknown = await failure(() =>
      t.api.attachEvidence({
        inspectionId: ON_SITE,
        itemKey: "nope",
        fileId: file.fileId,
        sha256: file.sha256,
        capturedAt: t.iso(),
        idempotencyKey: key(),
      }),
    );
    expect(unknown.code).toBe("invalid_argument");
  });
});

describe.each(AUTHORITIES)("what blocks the close, and the close (%s)", (authorityId) => {
  const representative = { role: "manager", displayName: "Khalid" } as const;
  async function typedVisit(t: ReturnType<typeof make>) {
    await t.official("inspector");
    const pack = await t.api.getVisitPack({ inspectionId: ON_SITE });
    const submit = (itemKey: string, value: ItemAnswer, seq = 1) =>
      t.api.submitItemAnswer({
        inspectionId: ON_SITE,
        itemKey,
        packVersionId: pack.packRef.packVersionId,
        value,
        seq,
        capturedAt: t.iso(),
        idempotencyKey: key(),
      });
    return { submit };
  }

  it("lists what is missing for the older checklist: only an unanswered item blocks it", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const preview = await t.api.getVisitClosePreview({ inspectionId: ON_SITE });
    expect(preview.totals).toEqual({ items: 15, answered: 14 });
    expect(preview.missing).toEqual([{ itemKey: "fence_no_gap", kind: "unanswered" }]);
    expect(preview.canClose).toBe(false);
    expect(preview.integrityRequired).toBe(true);
    expect(preview.handshake).toBe("not_started");
  });

  it("holds an item that is not met to its finding, on a visit answered either way", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    await t.api.answerChecklistItem({
      inspectionId: ON_SITE,
      itemId: "fence_no_gap",
      answer: "not_met",
      idempotencyKey: key(),
    });
    const before = await t.api.getVisitClosePreview({ inspectionId: ON_SITE });
    // A new answer through the older call is held to the evidence rule too (ACA-865).
    expect(before.missing).toEqual([
      { itemKey: "fence_no_gap", kind: "finding_missing" },
      { itemKey: "fence_no_gap", kind: "evidence_missing" },
    ]);
    expect(before.canClose).toBe(false);
    const refused = await failure(() =>
      t.api.closeVisit({ inspectionId: ON_SITE, receipt: "declined", idempotencyKey: key() }),
    );
    expect(["finding_missing", "evidence_missing"]).toContain(refused.reason);
    await t.api.recordFinding({
      inspectionId: ON_SITE,
      itemId: "fence_no_gap",
      severity: "critical",
      what: "A gap under the fence.",
      idempotencyKey: key(),
    });
    // The answer is new, so it is held to the evidence rule too (ACA-865): a "not met" needs its photo.
    const noPhoto = await t.api.getVisitClosePreview({ inspectionId: ON_SITE });
    expect(noPhoto.missing).toEqual([{ itemKey: "fence_no_gap", kind: "evidence_missing" }]);
    await t.api.answerChecklistItem({
      inspectionId: ON_SITE,
      itemId: "fence_no_gap",
      answer: "not_met",
      photos: ["fence-gap.jpg"],
      idempotencyKey: key(),
    });
    const after = await t.api.getVisitClosePreview({ inspectionId: ON_SITE });
    expect(after.missing).toEqual([]);
    expect(after.canClose).toBe(true);
    const closed = await t.api.closeVisit({
      inspectionId: ON_SITE,
      receipt: "declined",
      idempotencyKey: key(),
    });
    expect(closed.state).toBe("closed");
  });

  it("holds a visit answered by type to its evidence and its reasons", async () => {
    const t = make(authorityId);
    const { submit } = await typedVisit(t);
    await submit("fence_no_gap", { kind: "outcome", answer: "not_met" });
    const preview = await t.api.getVisitClosePreview({ inspectionId: ON_SITE });
    const kinds = preview.missing.map((m) => `${m.itemKey}:${m.kind}`).sort();
    expect(kinds).toEqual([
      "emergency_drill:reason_missing",
      "fence_no_gap:evidence_missing",
      "fence_no_gap:finding_missing",
      "lead_met_on_site:reason_missing",
    ]);
    const refused = await failure(() =>
      t.api.closeVisit({ inspectionId: ON_SITE, receipt: "received", idempotencyKey: key() }),
    );
    expect(refused.code).toBe("failed_precondition");
    expect(["evidence_missing", "reason_missing"]).toContain(refused.reason);
  });

  it("closes once everything is answered, with the receipt, who stood for the academy and the integrity line", async () => {
    const t = make(authorityId);
    const { submit } = await typedVisit(t);
    await submit("fence_no_gap", { kind: "outcome", answer: "met" });
    await submit("lead_met_on_site", {
      kind: "outcome",
      answer: "not_seen",
      reason: "The lead was away that day.",
    });
    await submit("emergency_drill", { kind: "stopwatch", ms: 90_000, laps: [] });
    expect((await t.api.getVisitClosePreview({ inspectionId: ON_SITE })).canClose).toBe(true);
    const bad = await failure(() =>
      t.api.closeVisit({ inspectionId: ON_SITE, idempotencyKey: key() }),
    );
    expect(bad.code).toBe("invalid_argument");
    // A visit made with a pack needs the integrity line: the preview says so, the close refuses without it.
    const noLine = await failure(() =>
      t.api.closeVisit({ inspectionId: ON_SITE, receipt: "received", idempotencyKey: key() }),
    );
    expect(noLine.reason).toBe("integrity_missing");
    const declared = await failure(() =>
      t.api.closeVisit({
        inspectionId: ON_SITE,
        receipt: "received",
        integrity: { offered: "declared" },
        idempotencyKey: key(),
      }),
    );
    expect(declared.code).toBe("invalid_argument");
    const closed = await t.api.closeVisit({
      inspectionId: ON_SITE,
      receipt: "received",
      representative,
      handPhone: true,
      integrity: { offered: "none" },
      idempotencyKey: key(),
    });
    expect(closed.state).toBe("closed");
    expect(closed.mode).toBe("closed");
    expect(closed.report).toMatchObject({
      signature: "signed",
      receipt: "received",
      assurance: "hand_phone",
      representative,
      integrity: { offered: "none" },
    });
    const again = await failure(() =>
      t.api.closeVisit({ inspectionId: ON_SITE, receipt: "received", idempotencyKey: key() }),
    );
    expect(again.reason).toBe("visit_closed");
  });

  it("records a refusal to sign as a refusal and still closes", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    await t.answerAll(ON_SITE);
    const closed = await t.api.closeVisit({
      inspectionId: ON_SITE,
      receipt: "refused",
      idempotencyKey: key(),
    });
    expect(closed.report).toMatchObject({ receipt: "refused", signature: "declined" });
  });

  it("still closes with the older signature", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    await t.answerAll(ON_SITE);
    const closed = await t.api.closeVisit({
      inspectionId: ON_SITE,
      signature: "signed",
      idempotencyKey: key(),
    });
    expect(closed.report).toMatchObject({ signature: "signed", receipt: "received" });
  });

  it("amends only a closed visit, with a reason and an author, and keeps the old and the new outcome", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const open = await failure(() =>
      t.api.amendVisit({
        inspectionId: ON_SITE,
        itemKey: "fence_no_gap",
        newValue: { kind: "outcome", answer: "met" },
        reason: "The fence was repaired the next morning.",
        idempotencyKey: key(),
      }),
    );
    expect(open.reason).toBe("not_closed");
    const amendment = await t.api.amendVisit({
      inspectionId: ROUTINE,
      itemKey: "trade_licence",
      newValue: {
        kind: "on_file",
        state: "disputed",
        reason: "The register shows another expiry date.",
      },
      reason: "The register was read again after the visit.",
      idempotencyKey: key(),
    });
    expect(amendment).toMatchObject({ itemKey: "trade_licence", from: "met", to: "not_met" });
    const short = await failure(() =>
      t.api.amendVisit({
        inspectionId: ROUTINE,
        itemKey: "trade_licence",
        newValue: { kind: "on_file", state: "confirmed" },
        reason: "short",
        idempotencyKey: key(),
      }),
    );
    expect(short.code).toBe("invalid_argument");
  });
});

describe.each(AUTHORITIES)("findings with the pack's severity (%s)", (authorityId) => {
  async function onSite(t: ReturnType<typeof make>) {
    await t.official("inspector");
    const pack = await t.api.getVisitPack({ inspectionId: ON_SITE });
    return pack.packRef.packVersionId;
  }

  it("records a finding outside the checklist, or one for the supervisor to place", async () => {
    const t = make(authorityId);
    await onSite(t);
    const one = await t.api.recordFinding({
      inspectionId: ON_SITE,
      standardKey: "people.first_aid",
      severity: "major",
      what: "The first aid box in the car park was locked.",
      fixedWhileThere: true,
      academyTold: true,
      space: { x: 0.4, y: 0.7 },
      idempotencyKey: key(),
    });
    const f = one.findings.find((x) => x.outsideChecklist)!;
    expect(f).toMatchObject({
      itemId: "extra_1",
      standardKey: "people.first_aid",
      fixedWhileThere: true,
      academyTold: true,
      space: { x: 0.4, y: 0.7 },
    });
    const other = await t.api.recordFinding({
      inspectionId: ON_SITE,
      standardKey: "other",
      severity: "minor",
      what: "A sign in the hall needs a second look.",
      idempotencyKey: key(),
    });
    expect(other.findings.find((x) => x.itemId === "extra_2")?.needsPlacing).toBe(true);
    const bad = await failure(() =>
      t.api.recordFinding({
        inspectionId: ON_SITE,
        standardKey: "nope",
        severity: "minor",
        what: "A thing.",
        idempotencyKey: key(),
      }),
    );
    expect(bad.code).toBe("invalid_argument");
    const pin = await failure(() =>
      t.api.recordFinding({
        inspectionId: ON_SITE,
        standardKey: "other",
        severity: "minor",
        what: "A thing.",
        space: { x: 2, y: 0 },
        idempotencyKey: key(),
      }),
    );
    expect(pin.code).toBe("invalid_argument");
  });

  it("takes the pack's severity by default and lets the inspector only raise it", async () => {
    const t = make(authorityId);
    const packVersionId = await onSite(t);
    const byPack = await t.api.recordFinding({
      inspectionId: ON_SITE,
      itemId: "lead_met_on_site",
      what: "The lead was not on site.",
      packVersionId,
      idempotencyKey: key(),
    });
    expect(byPack.findings.find((x) => x.itemId === "lead_met_on_site")).toMatchObject({
      severity: "critical",
      severitySource: "pack",
    });
    const lower = await failure(() =>
      t.api.recordFinding({
        inspectionId: ON_SITE,
        itemId: "lead_met_on_site",
        severity: "minor",
        what: "A thing.",
        packVersionId,
        idempotencyKey: key(),
      }),
    );
    expect(lower.reason).toBe("severity_below_pack");
    // Leaving the pack's version out of the call does not lift its floor.
    const legacyLower = await failure(() =>
      t.api.recordFinding({
        inspectionId: ON_SITE,
        itemId: "lead_met_on_site",
        severity: "minor",
        what: "A thing.",
        idempotencyKey: key(),
      }),
    );
    expect(legacyLower.reason).toBe("severity_below_pack");
    const raised = await t.api.recordFinding({
      inspectionId: ON_SITE,
      itemId: "water_and_shade",
      severity: "major",
      what: "There was no shade at all.",
      packVersionId,
      idempotencyKey: key(),
    });
    expect(raised.findings.find((x) => x.itemId === "water_and_shade")?.severitySource).toBe(
      "raised",
    );
    const mismatch = await failure(() =>
      t.api.recordFinding({
        inspectionId: ON_SITE,
        itemId: "water_and_shade",
        what: "A thing.",
        packVersionId: "pv_other",
        idempotencyKey: key(),
      }),
    );
    expect(mismatch.reason).toBe("pack_version_mismatch");
  });

  it("keeps the older call without the pack's version: the inspector chooses, and must, but never below the pack's floor", async () => {
    const t = make(authorityId);
    await onSite(t);
    const low = await failure(() =>
      t.api.recordFinding({
        inspectionId: ON_SITE,
        itemId: "lead_met_on_site",
        severity: "minor",
        what: "The lead came late.",
        idempotencyKey: key(),
      }),
    );
    expect(low.reason).toBe("severity_below_pack");
    const high = await t.api.recordFinding({
      inspectionId: ON_SITE,
      itemId: "lead_met_on_site",
      severity: "critical",
      what: "The lead came late.",
      idempotencyKey: key(),
    });
    expect(high.findings.find((x) => x.itemId === "lead_met_on_site")?.severity).toBe("critical");
    const none = await failure(() =>
      t.api.recordFinding({
        inspectionId: ON_SITE,
        itemId: "lead_met_on_site",
        what: "A thing.",
        idempotencyKey: key(),
      }),
    );
    expect(none.code).toBe("invalid_argument");
  });
});
