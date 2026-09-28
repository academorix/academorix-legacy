import type { AcademorixGrant } from "@academorix/iam";
import type { ScopeNode } from "@academorix/domain";
import { useSyncExternalStore } from "react";

import type { StaffRecord } from "../refine";

/*
 * Fixture-backed grants for Settings → Users & access. In-memory for the session (like the
 * other fixture settings); the backend `iam` service replaces it with a grants store behind
 * `@academorix/api` hooks. Decisions always go through `@academorix/iam` — this file only
 * holds rows.
 */

export interface AccessPerson {
  userId: string;
  name: string;
  email: string | null;
}

/** Console users who aren't coaching staff rows in the fixture world. */
const CONSOLE_PEOPLE: readonly AccessPerson[] = [
  { userId: "usr_reem", name: "Reem Aziz", email: "reem@elite.academy" },
  { userId: "usr_hessa", name: "Hessa Al Suwaidi", email: "hessa@elite.academy" },
];

let grants: AcademorixGrant[] | null = null;
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function seed(staff: readonly StaffRecord[], scopes: readonly ScopeNode[], root: string) {
  const teamPath = (name: string) =>
    scopes.find((n) => n.type === "team" && n.name === name)?.path ?? root;
  const out: AcademorixGrant[] = [
    {
      id: "grt_owner",
      subjectId: "usr_reem",
      role: "owner",
      scopePath: root,
      note: "Academy owner",
    },
    { id: "grt_dsl", subjectId: "usr_reem", role: "dsl", scopePath: root, note: "DSL rota" },
    { id: "grt_desk", subjectId: "usr_hessa", role: "front_desk", scopePath: root },
  ];
  for (const s of staff)
    for (const t of s.teams)
      out.push({
        id: `grt_${s.id}_${t.id}`,
        subjectId: s.staff.userId,
        role: t.role === "head_coach" ? "head_coach" : "coach",
        scopePath: teamPath(t.name),
        conditions: [],
      });
  return out;
}

export function ensureAccessSeed(
  staff: readonly StaffRecord[] | undefined,
  scopes: readonly ScopeNode[],
  root: string | null,
) {
  if (grants || !staff || !root) return;
  grants = seed(staff, scopes, root);
}

export function accessPeople(staff: readonly StaffRecord[] | undefined): AccessPerson[] {
  const rows = (staff ?? []).map((s) => ({
    userId: s.staff.userId as string,
    name: s.staff.displayName,
    email: s.email,
  }));
  return [...CONSOLE_PEOPLE.filter((p) => !rows.some((r) => r.userId === p.userId)), ...rows];
}

const snapshot = () => grants;
export function useAccessGrants(): readonly AcademorixGrant[] {
  return (
    useSyncExternalStore(
      (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      snapshot,
      snapshot,
    ) ?? []
  );
}

export const accessStore = {
  add(grant: Omit<AcademorixGrant, "id">): AcademorixGrant {
    const g = { ...grant, id: `grt_new_${++seq}` } as AcademorixGrant;
    grants = [...(grants ?? []), g];
    emit();
    return g;
  },
  update(id: string, grant: Omit<AcademorixGrant, "id">) {
    grants = (grants ?? []).map((g) => (g.id === id ? ({ ...grant, id } as AcademorixGrant) : g));
    emit();
  },
  revoke(id: string) {
    grants = (grants ?? []).filter((g) => g.id !== id);
    emit();
  },
};
