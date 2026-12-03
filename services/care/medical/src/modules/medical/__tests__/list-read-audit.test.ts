import {
  AUDIT_ACTIONS,
  isAuditAction,
  sealEvent,
  toAccessLogEntry,
  toAuditValue,
  type AuditDraft,
  type AuditEvent,
  type AuditTargetType,
  type FieldClass,
} from "@academorix/audit";
import { describe, expect, it } from "vitest";

import type { AuditInput } from "#lib/audit";
import { LIST_READ_FIELDS, listReadAudit } from "../functions/list-read-audit.function";

/*
 * ACA-3500 f6 (CTO 3 Dec): a medical list read (team status, roster) leaves ONE internal audit
 * entry: caller, team or roster reach, athlete count, time. No names, no per-athlete rows, no id
 * list, and no line in any family's access log.
 */

const athletes = [
  { id: "ath_f6one", name: "Omar Haddad" },
  { id: "ath_f6two", name: "Lina Saleh" },
  { id: "ath_f6three", name: "Yusuf Karim" },
];

const teamEntry = listReadAudit({
  list: "team_status",
  team: { teamId: "team_u10", teamName: "U10 Boys", teamPath: "elite.dubai.u10" },
  reach: "all",
  academyRoot: "elite",
  athleteCount: athletes.length,
});
const rosterEntry = listReadAudit({
  list: "roster",
  team: null,
  reach: "all",
  academyRoot: "elite",
  athleteCount: athletes.length,
});
const coachRoster = listReadAudit({
  list: "roster",
  team: null,
  reach: "coached",
  academyRoot: "elite",
  athleteCount: 0,
});

/** The target types these entries use, narrowed from the wire's plain string. */
const TARGET_TYPES: readonly AuditTargetType[] = ["team", "scope", "medical_card"];
const FIELD_CLASSES: readonly FieldClass[] = ["public", "internal", "pii", "special"];

function targetType(v: string): AuditTargetType {
  const t = TARGET_TYPES.find((x) => x === v);
  if (!t) throw new Error(`unexpected audit target type: ${v}`);
  return t;
}

function fieldClass(v: string): FieldClass {
  const c = FIELD_CLASSES.find((x) => x === v);
  if (!c) throw new Error(`unexpected audit field class: ${v}`);
  return c;
}

/** The entry as the audit chain stores it (sealed), read by a member (the family log's projection). */
function stored(e: AuditInput): AuditEvent {
  if (!isAuditAction(e.action)) throw new Error(`uncatalogued audit action: ${e.action}`);
  const draft: AuditDraft = {
    tenantId: "ten_f6",
    scopePath: e.scopePath,
    actor: {
      userId: "usr_medic",
      personId: null,
      name: "Medic",
      role: "medical",
      onBehalfOf: null,
    },
    action: e.action,
    target: {
      type: targetType(e.target.type),
      id: e.target.id,
      label: e.target.label ?? null,
      athleteId: e.target.athleteId ?? null,
      eventId: e.target.eventId ?? null,
      parent: e.target.parent
        ? { type: targetType(e.target.parent.type), id: e.target.parent.id }
        : null,
    },
    changes: (e.changes ?? []).map((c) => ({
      field: c.field,
      before: toAuditValue(c.before),
      after: toAuditValue(c.after),
      class: fieldClass(c.class),
    })),
    reason: e.reason ?? null,
    requestId: "req_f6",
    idempotencyKey: e.idempotencyKey ?? null,
    ipHash: null,
    uaHash: null,
    occurredAt: "2026-12-03T09:00:00.000Z",
  };
  return sealEvent(draft, null, { id: "aud_f6" });
}

const countOf = (e: AuditInput) => e.changes?.find((c) => c.field === "athletes")?.after;

describe("a medical list read's audit entry (ACA-3500 f6)", () => {
  it("is one catalogued, internal view entry carrying the athlete count", () => {
    for (const e of [teamEntry, rosterEntry, coachRoster]) {
      expect(e.action).toBe("medical_status_list.viewed");
      expect(e.action in AUDIT_ACTIONS).toBe(true);
      expect(e.changes?.map((c) => c.field)).toEqual([...LIST_READ_FIELDS]);
      expect(e.changes?.every((c) => c.class === "internal")).toBe(true);
    }
    const spec = AUDIT_ACTIONS["medical_status_list.viewed"];
    expect(spec.verb).toBe("view");
    expect(spec.retention).toBe("access");
    expect(spec.module).toBe("medical");
    expect(countOf(teamEntry)).toBe(3);
    expect(countOf(rosterEntry)).toBe(3);
    // An empty list is still a read: one entry, count 0.
    expect(countOf(coachRoster)).toBe(0);
  });

  it("names the team (team status) or the roster's reach, on the team's or the academy's node", () => {
    expect(teamEntry.target).toEqual({ type: "team", id: "team_u10", label: "U10 Boys" });
    expect(teamEntry.scopePath).toBe("elite.dubai.u10");
    expect(teamEntry.changes?.find((c) => c.field === "list")?.after).toBe("team_status");
    expect(teamEntry.changes?.find((c) => c.field === "reach")?.after).toBe("team");
    expect(rosterEntry.target.type).toBe("scope");
    expect(rosterEntry.scopePath).toBe("elite");
    expect(rosterEntry.changes?.find((c) => c.field === "reach")?.after).toBe("all");
    expect(coachRoster.changes?.find((c) => c.field === "reach")?.after).toBe("coached");
    // A roster filtered to one team sits on that team; one whose team path is unknown on the root.
    const filtered = listReadAudit({
      list: "roster",
      team: { teamId: "team_u10", teamName: null, teamPath: null },
      reach: "all",
      academyRoot: "elite",
      athleteCount: 0,
    });
    expect(filtered.target).toMatchObject({ type: "team", id: "team_u10" });
    expect(filtered.scopePath).toBe("elite");
  });

  it("carries no athlete: no athlete on the target, no name, no id list", () => {
    for (const e of [teamEntry, rosterEntry, coachRoster]) {
      expect(e.target.athleteId ?? null).toBeNull();
      expect(e.target.type).not.toBe("athlete");
      expect(e.reason ?? null).toBeNull();
      const wire = JSON.stringify(e);
      for (const x of athletes) {
        expect(wire).not.toContain(x.id);
        expect(wire).not.toContain(x.name);
      }
      expect(wire).not.toMatch(/ath_/);
    }
  });

  it("is never a line in a family's access log", () => {
    for (const e of [teamEntry, rosterEntry, coachRoster]) {
      expect(e.action).not.toBe("record.viewed");
      expect(toAccessLogEntry(stored(e))).toBeNull();
    }
    // The same entry written as a record read of an athlete WOULD be a family line (the guard).
    const asRead = stored({
      ...teamEntry,
      action: "record.viewed",
      target: { type: "medical_card", id: "ath_f6one", athleteId: "ath_f6one" },
    });
    expect(toAccessLogEntry(asRead)).not.toBeNull();
  });
});
