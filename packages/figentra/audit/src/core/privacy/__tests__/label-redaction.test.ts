/**
 * ACA-4003: a medical record's audit label is special category. An injury's label used to be its
 * diagnosis, so a reader with `audit.view` but without `audit.reveal_special` must neither see it
 * nor find it by a text search; with the reveal permission it is visible again. Old events (a
 * diagnosis still in `target.label`) are masked on read like new ones.
 */
import { describe, expect, it } from "vitest";

import {
  createAuditLog,
  labelClass,
  MASK,
  queryAudit,
  redactEvent,
  REVEAL_NONE,
  revealFromPermissions,
  specialLabelTargets,
  verifyChain,
  viewAsEvent,
  type AuditDraft,
} from "../../../index";

const base: AuditDraft = {
  tenantId: "ten_falcons",
  scopePath: "falcons.dubai",
  actor: { userId: "usr_medic", personId: null, name: "Mona Medic", role: "staff" },
  action: "injury.recorded",
  // An old row: the diagnosis was written as the label.
  target: { type: "injury", id: "inj_1", label: "Grade 2 ACL tear", athleteId: "ath_adam" },
  changes: [],
  reason: null,
  requestId: "req_1",
  idempotencyKey: null,
  ipHash: null,
  uaHash: null,
  occurredAt: "2026-12-01T10:00:00.000Z",
};

const viewer = revealFromPermissions(["audit.view"]);
const piiOnly = revealFromPermissions(["audit.view", "audit.reveal_pii"]);
const special = revealFromPermissions(["audit.view", "audit.reveal_special"]);

describe("medical target labels (ACA-4003)", () => {
  const log = createAuditLog();
  const old = log.append(base);
  const clearance = log.append({
    ...base,
    action: "clearance.recorded",
    target: { type: "clearance", id: "clr_1", label: "return_to_play", athleteId: "ath_adam" },
  });
  const card = log.append({
    ...base,
    action: "record.viewed",
    target: { type: "medical_card", id: "ath_adam", label: "Adam", athleteId: "ath_adam" },
  });
  const invoice = log.append({
    ...base,
    action: "invoice.paid",
    target: { type: "invoice", id: "inv_1", label: "INV-1042", athleteId: "ath_adam" },
  });

  it("classifies every medical target's label as special, others stay public", () => {
    for (const t of ["injury", "clearance", "medical_card", "medical_profile", "incident"] as const)
      expect(labelClass(t)).toBe("special");
    expect(labelClass("invoice")).toBe("public");
    expect(labelClass("athlete")).toBe("public");
    expect(specialLabelTargets().sort()).toEqual(
      // ACA-4009: an incident's label is its kind ("injury", "illness", ...).
      ["clearance", "incident", "injury", "medical_card", "medical_profile"].sort(),
    );
  });

  it("audit.view without reveal_special never sees an old row's diagnosis", () => {
    for (const grant of [REVEAL_NONE, viewer, piiOnly]) {
      const v = redactEvent(old, grant);
      expect(v.target.label).toBe(MASK);
      expect(v.labelMasked).toBe(true);
      expect(v.redacted).toBe(true);
      expect(v.revealable).toBe("special");
      expect(JSON.stringify(v)).not.toContain("ACL");
    }
    expect(redactEvent(clearance, viewer).target.label).toBe(MASK);
    expect(redactEvent(card, viewer).target.label).toBe(MASK);
    // The id and the type stay: the reader sees that an injury record was written, not what.
    expect(redactEvent(old, viewer).target).toMatchObject({ type: "injury", id: "inj_1" });
  });

  it("a non-medical label is untouched", () => {
    const v = redactEvent(invoice, viewer);
    expect(v.target.label).toBe("INV-1042");
    expect(v.labelMasked).toBe(false);
    expect(v.redacted).toBe(false);
  });

  it("with reveal_special the label is visible", () => {
    const v = redactEvent(old, special);
    expect(v.target.label).toBe("Grade 2 ACL tear");
    expect(v.labelMasked).toBe(false);
    expect(v.redacted).toBe(false);
  });

  it("search never matches a masked label (no oracle), only a reader who may see it", () => {
    expect(queryAudit(log.all(), { q: "ACL" }).items).toEqual([]);
    expect(queryAudit(log.all(), { q: "return_to_play" }).items).toEqual([]);
    expect(queryAudit(log.all(), { q: "Adam" }).items).toEqual([]);
    // The actor name and the action label still match.
    expect(queryAudit(log.all(), { q: "Mona" }).items).toHaveLength(4);
    expect(queryAudit(log.all(), { q: "injury recorded" }).items.map((e) => e.id)).toEqual([
      old.id,
    ]);
    expect(queryAudit(log.all(), { q: "INV-1042" }).items.map((e) => e.id)).toEqual([invoice.id]);
    expect(
      queryAudit(log.all(), { q: "ACL" }, { revealSpecial: true }).items.map((e) => e.id),
    ).toEqual([old.id]);
  });

  it("a label-masked copy still verifies link by link", () => {
    const views = log.all().map((e) => redactEvent(e, viewer));
    const events = views.map(viewAsEvent);
    expect(verifyChain(events).ok).toBe(false);
    const r = verifyChain(events, {
      isRedacted: (e) => views.find((v) => v.id === e.id)!.redacted,
      isHeaderRedacted: (e) => !!views.find((v) => v.id === e.id)!.labelMasked,
    });
    expect(r.ok).toBe(true);
    // A removed event is still caught.
    const gap = events.filter((e) => e.id !== clearance.id);
    expect(verifyChain(gap, { isHeaderRedacted: () => true, isRedacted: () => true }).ok).toBe(
      false,
    );
  });
});
