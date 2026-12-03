import { createAuditLog, MASK, verifyChain, type AuditDraft } from "@academorix/audit";
import { describe, expect, it } from "vitest";

import { eventView, LIST_GRANT, listView } from "../functions/event-view.function";

/*
 * ACA-4009, the read path's one shaping function (pure; no database). No view the API sends
 * carries `hash`, `prevHash` or `contentDigest`: each is a hash over what a redacted view
 * withholds, and an unredacted neighbour's `prevHash` is a masked event's `hash`. That holds for a
 * masked medical / incident event, a safeguarding case event, a reporter's event and a plain one,
 * for a reader with or without the reveal permissions. The stored chain still verifies. Wave h3: no
 * view carries the device hashes `ipHash` / `uaHash` either (the stored event keeps them).
 */

const DIAGNOSIS = "Grade 2 ACL tear";
const CHAIN = ["hash", "prevHash", "contentDigest"] as const;
const DEVICE = ["ipHash", "uaHash"] as const;

const base: AuditDraft = {
  tenantId: "ten_falcons",
  scopePath: "falcons.dubai",
  actor: { userId: "usr_medic", personId: null, name: "Mona Medic", role: "staff" },
  action: "injury.recorded",
  target: { type: "injury", id: "inj_1", label: "Injury record", athleteId: "ath_adam" },
  changes: [{ field: "label", before: undefined, after: DIAGNOSIS, class: "special" }],
  reason: null,
  requestId: "req_1",
  idempotencyKey: null,
  ipHash: "iphash",
  uaHash: "uahash",
  occurredAt: "2026-12-01T10:00:00.000Z",
};

const log = createAuditLog();
const injury = log.append(base);
const incident = log.append({
  ...base,
  action: "incident.reported",
  target: { type: "incident", id: "inc_1", label: "injury", athleteId: "ath_adam" },
  changes: [
    { field: "kind", before: undefined, after: "injury", class: "internal" },
    { field: "suspectedConcussion", before: undefined, after: true, class: "special" },
  ],
});
const raised = log.append({
  ...base,
  action: "safeguarding_case.raised",
  target: { type: "safeguarding_case", id: "sgc_1", label: "SG-0001", athleteId: "ath_adam" },
  changes: [{ field: "summary", before: undefined, after: "a concern", class: "special" }],
});
const invoice = log.append({
  ...base,
  action: "invoice.paid",
  target: { type: "invoice", id: "inv_1", label: "INV-1042", athleteId: "ath_adam" },
  changes: [{ field: "status", before: "open", after: "paid", class: "internal" }],
});

const none = { pii: false, special: false };
const all = { pii: true, special: true };

describe("audit views carry no chain hashes (ACA-4009)", () => {
  it("no event's view has hash, prevHash or contentDigest, for any grant", () => {
    for (const grant of [none, { pii: true, special: false }, all])
      for (const e of log.all()) {
        const v = eventView(e, grant);
        for (const f of CHAIN) expect(Object.hasOwn(v, f), `${e.action} ${f}`).toBe(false);
        expect(Object.hasOwn(v, "labelMasked")).toBe(false);
      }
  });

  it("a masked page leaks neither a hash nor the diagnosis nor the incident kind", () => {
    const page = JSON.stringify(log.all().map((e) => eventView(e, none)));
    for (const e of log.all()) {
      expect(page).not.toContain(e.hash);
      expect(page).not.toContain(e.contentDigest);
    }
    expect(page).not.toContain("ACL");
    expect(page).not.toContain("a concern");
    const inc = eventView(incident, none);
    expect(inc.target.label).toBe(MASK);
    expect(inc.redacted).toBe(true);
    expect(inc.revealable).toBe("special");
    expect(inc.changes.every((c) => c.masked)).toBe(true);
    expect(eventView(injury, none).changes[0]).toMatchObject({ after: MASK, masked: true });
  });

  it("reveal_special shows the incident kind and the diagnosis, still without the hashes", () => {
    expect(eventView(incident, all).target.label).toBe("injury");
    const shown = eventView(injury, all);
    expect(shown.changes[0]?.after).toBe(DIAGNOSIS);
    expect(shown.redacted).toBe(false);
    expect(JSON.stringify(shown)).not.toContain(injury.hash);
  });

  it("a case event and a plain event keep their other fields", () => {
    const c = eventView(raised, all);
    expect(c.target).toMatchObject({ type: "safeguarding_case", id: "sgc_1" });
    expect(c.actor.name).toBe("Reporter withheld");
    const p = eventView(invoice, none);
    expect(p.target.label).toBe("INV-1042");
    expect(p.redacted).toBe(false);
  });

  it("no view carries ipHash or uaHash, for any grant; the stored events keep them (h3)", () => {
    for (const e of log.all()) expect([e.ipHash, e.uaHash]).toEqual(["iphash", "uahash"]);
    for (const grant of [none, { pii: true, special: false }, all])
      for (const e of log.all()) {
        const v = eventView(e, grant);
        for (const f of DEVICE) expect(Object.hasOwn(v, f), `${e.action} ${f}`).toBe(false);
        const json = JSON.stringify(v);
        expect(json).not.toContain("iphash");
        expect(json).not.toContain("uahash");
      }
  });

  it("the chain over the stored events still verifies (the server's check is unchanged)", () => {
    expect(verifyChain(log.all())).toMatchObject({ ok: true, count: 4, contentChecked: 4 });
  });
});

/*
 * ACA-4003 / ACA-4009 wave h4: the log page's builder (`listView`, also the history's) over an OLD
 * medical row, written before the neutral label, whose target label IS the diagnosis. The mask
 * reaches every field: the label (masked, never null), the special changes, the reason. The ids
 * stay (the reader filters and links by them), so the check looks for the diagnosis token, not for
 * text the ids share.
 */
describe("the log page masks an old injury row's diagnosis in every field (ACA-4003)", () => {
  const TOKEN = "dxq7k2m9";
  const OLD_DX = `Diagnosis-${TOKEN} ACL tear`;
  const old = createAuditLog().append({
    ...base,
    target: { type: "injury", id: "inj_old", label: OLD_DX, athleteId: "ath_adam" },
    changes: [{ field: "label", before: undefined, after: OLD_DX, class: "special" }],
    reason: `Seen by physio: ${OLD_DX}`,
  });

  /** Every string anywhere in the value, keys included. */
  const strings = (v: unknown): string[] =>
    typeof v === "string"
      ? [v]
      : Array.isArray(v)
        ? v.flatMap(strings)
        : v && typeof v === "object"
          ? Object.entries(v).flatMap(([k, x]) => [k, ...strings(x)])
          : [];

  it("the list grant reveals nothing, whoever reads the list", () => {
    expect(LIST_GRANT).toEqual({ pii: false, special: false });
    expect(Object.isFrozen(LIST_GRANT)).toBe(true);
  });

  it("no field of the row carries the diagnosis; the label is the mask, not null", () => {
    const v = listView(old);
    for (const s of strings(v)) {
      expect(s).not.toContain(TOKEN);
      expect(s).not.toContain("ACL");
    }
    expect(JSON.stringify(v)).not.toContain(TOKEN);
    expect(v.target.label).not.toBeNull();
    expect(v.target.label).toBe(MASK);
    expect(v.changes).toEqual([
      { field: "label", before: undefined, after: MASK, class: "special", masked: true },
    ]);
    expect(v.reason).toBe(MASK);
    expect(v.reasonMasked).toBe(true);
    expect(v.redacted).toBe(true);
    expect(v.revealable).toBe("special");
    expect(v.target).toMatchObject({ type: "injury", id: "inj_old", athleteId: "ath_adam" });
    for (const f of [...CHAIN, ...DEVICE, "labelMasked"])
      expect(Object.hasOwn(v, f), f).toBe(false);
  });

  it("a page of rows (old injury, new injury, incident) is the same list builder throughout", () => {
    const page = JSON.stringify([old, injury, incident].map(listView));
    expect(page).not.toContain(TOKEN);
    expect(page).not.toContain("ACL");
    expect([old, injury, incident].map((e) => listView(e))).toEqual(
      [old, injury, incident].map((e) => eventView(e, LIST_GRANT)),
    );
  });

  it("only a reveal with reveal_special shows it (one event, not the list)", () => {
    const shown = eventView(old, all);
    expect(shown.target.label).toBe(OLD_DX);
    expect(shown.redacted).toBe(false);
  });
});
