/**
 * ACA-4009: a redacted view never carries `hash`, `prevHash` or `contentDigest`. Each is a SHA-256
 * over content the view withholds (the diff and reason, or the header with the label), so a reader
 * could test a guess at a masked diagnosis against it; an unredacted neighbour's `prevHash` is the
 * masked event's `hash`, so no view carries them. The chain is still verified on the server,
 * over the stored events, and that check is unchanged. An incident's label (its kind) is special
 * category like a medical label, and an injury's diagnosis stays in its (masked) change entry.
 */
import { describe, expect, it } from "vitest";

import {
  AUDIT_CHAIN_FIELDS,
  AUDIT_DEVICE_HASH_FIELDS,
  computeHash,
  contentDigest,
  createAuditLog,
  MASK,
  queryAudit,
  redactEvent,
  revealFromPermissions,
  toWireView,
  verifyChain,
  withoutChain,
  type AuditDraft,
} from "../../../index";

const DIAGNOSIS = "Grade 2 ACL tear";

const base: AuditDraft = {
  tenantId: "ten_falcons",
  scopePath: "falcons.dubai",
  actor: { userId: "usr_medic", personId: null, name: "Mona Medic", role: "staff" },
  action: "injury.recorded",
  // What the medical service writes (ACA-4003): a neutral label, the diagnosis in the diff.
  target: { type: "injury", id: "inj_1", label: "Injury record", athleteId: "ath_adam" },
  changes: [{ field: "label", before: undefined, after: DIAGNOSIS, class: "special" }],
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

const hasChainField = (v: object) => AUDIT_CHAIN_FIELDS.some((f) => Object.hasOwn(v, f));

describe("redacted views carry no chain hashes (ACA-4009)", () => {
  const log = createAuditLog();
  const injury = log.append(base);
  const incident = log.append({
    ...base,
    action: "incident.reported",
    target: { type: "incident", id: "inc_1", label: "illness", athleteId: "ath_adam" },
    changes: [
      { field: "kind", before: undefined, after: "illness", class: "internal" },
      { field: "suspectedConcussion", before: undefined, after: false, class: "special" },
    ],
  });
  const phone = log.append({
    ...base,
    action: "athlete.updated",
    target: { type: "athlete", id: "ath_adam", label: "Adam Haddad", athleteId: "ath_adam" },
    changes: [{ field: "phone", before: "+971500000001", after: "+971500000002", class: "pii" }],
  });
  const invoice = log.append({
    ...base,
    action: "invoice.paid",
    target: { type: "invoice", id: "inv_1", label: "INV-1042", athleteId: "ath_adam" },
    changes: [{ field: "status", before: "open", after: "paid", class: "internal" }],
  });

  it("a masked event's wire has none of hash, prevHash, contentDigest", () => {
    for (const e of [injury, incident, phone]) {
      const v = toWireView(redactEvent(e, viewer));
      expect(v.redacted).toBe(true);
      expect(hasChainField(v)).toBe(false);
      expect(Object.hasOwn(v, "labelMasked")).toBe(false);
      const json = JSON.stringify(v);
      expect(json).not.toContain(e.hash);
      expect(json).not.toContain(e.contentDigest);
      expect(json).not.toContain(e.prevHash);
    }
  });

  it("no view carries them, whatever the grant (a neighbour's would leak the masked one's)", () => {
    // An unredacted event's prevHash IS the previous event's hash: the phone's (masked for a
    // plain viewer) would sit on the invoice's view, and the injury's on the incident's.
    expect(invoice.prevHash).toBe(phone.hash);
    expect(incident.prevHash).toBe(injury.hash);
    for (const grant of [viewer, piiOnly, special])
      for (const e of log.all())
        expect(hasChainField(toWireView(redactEvent(e, grant)))).toBe(false);
    // reveal_pii does not reveal the injury: still redacted.
    expect(toWireView(redactEvent(injury, piiOnly)).redacted).toBe(true);
    // The audited reveal (reveal_special) shows the diagnosis, still without the chain fields.
    const revealed = toWireView(redactEvent(injury, special));
    expect(revealed.redacted).toBe(false);
    expect(JSON.stringify(revealed)).toContain(DIAGNOSIS);
    // A public event for a plain viewer: its values, no hashes.
    const plain = toWireView(redactEvent(invoice, viewer));
    expect(plain.redacted).toBe(false);
    expect(JSON.stringify(plain)).not.toContain(phone.hash);
  });

  it("the server's chain check over the stored events is unchanged and still passes", () => {
    const r = verifyChain(log.all());
    expect(r).toMatchObject({ ok: true, count: 4, contentChecked: 4 });
    for (const e of log.all()) {
      expect(computeHash(e)).toBe(e.hash);
      expect(contentDigest(e)).toBe(e.contentDigest);
    }
    // Tampering is still caught on the server.
    const tampered = log.all().map((e) => (e.id === incident.id ? { ...e, seq: e.seq + 7 } : e));
    expect(verifyChain(tampered).ok).toBe(false);
  });

  it("an incident's label (its kind) is masked without reveal_special, search never finds it", () => {
    for (const grant of [viewer, piiOnly]) {
      const v = toWireView(redactEvent(incident, grant));
      expect(v.target.label).toBe(MASK);
      expect(v.revealable).toBe("special");
      // The kind in the diff is masked too (the incident record is special end to end).
      expect(v.changes.every((c) => c.masked)).toBe(true);
      expect(JSON.stringify(v)).not.toContain("illness");
      expect(v.target).toMatchObject({ type: "incident", id: "inc_1" });
    }
    expect(toWireView(redactEvent(incident, special)).target.label).toBe("illness");
    expect(queryAudit(log.all(), { q: "illness" }).items).toEqual([]);
    expect(
      queryAudit(log.all(), { q: "illness" }, { revealSpecial: true }).items.map((e) => e.id),
    ).toEqual([incident.id]);
  });

  it("injury.recorded keeps the diagnosis in its change entry, masked in the view and search", () => {
    // The stored event keeps it (designed: reveal only with reveal_special and a logged reason).
    expect(injury.changes).toEqual([
      { field: "label", before: undefined, after: DIAGNOSIS, class: "special" },
    ]);
    const v = toWireView(redactEvent(injury, viewer));
    expect(v.changes).toEqual([
      { field: "label", before: undefined, after: MASK, class: "special", masked: true },
    ]);
    expect(JSON.stringify(v)).not.toContain("ACL");
    // The search reads the actor, the label and the action, never a diff value.
    expect(queryAudit(log.all(), { q: "ACL" }).items).toEqual([]);
    expect(queryAudit(log.all(), { q: "ACL" }, { revealSpecial: true }).items).toEqual([]);
  });

  it("an export of masked events carries no hashes and no diagnosis", () => {
    // What leaves the server for a list, a history or a search page, as one exported document.
    const exported = log.all().map((e) => toWireView(redactEvent(e, viewer)));
    const masked = exported.filter((v) => v.redacted);
    expect(masked.map((v) => v.id).sort()).toEqual([injury.id, incident.id, phone.id].sort());
    for (const v of exported) expect(hasChainField(v)).toBe(false);
    const file = JSON.stringify(exported);
    expect(file).not.toContain(DIAGNOSIS);
    expect(file).not.toContain("illness");
    expect(file).not.toContain("+97150000000");
    for (const e of log.all()) {
      expect(file).not.toContain(e.hash);
      expect(file).not.toContain(e.contentDigest);
    }
  });

  it("no view carries the device hashes; the stored event keeps them (wave h3)", () => {
    const device = createAuditLog();
    const stored = device.append({ ...base, ipHash: "ip_keyed_1", uaHash: "ua_keyed_1" });
    expect([stored.ipHash, stored.uaHash]).toEqual(["ip_keyed_1", "ua_keyed_1"]);
    for (const grant of [viewer, piiOnly, special]) {
      const v = toWireView(redactEvent(stored, grant));
      for (const f of AUDIT_DEVICE_HASH_FIELDS) expect(Object.hasOwn(v, f)).toBe(false);
      expect(JSON.stringify(v)).not.toMatch(/ip_keyed_1|ua_keyed_1/);
    }
    // The server's chain check over the stored events is unchanged.
    expect(verifyChain(device.all()).ok).toBe(true);
  });

  it("withoutChain drops exactly the three chain fields", () => {
    const { changes: _c, ...rest } = invoice;
    expect(Object.keys(withoutChain(rest)).sort()).toEqual(
      Object.keys(rest)
        .filter((k) => !["hash", "prevHash", "contentDigest"].includes(k))
        .sort(),
    );
  });
});
