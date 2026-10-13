import { isWithin } from "@academorix/domain";
import { STAFF_ROLE_KEYS } from "@academorix/iam";

import type { RecordChangedV1 } from "./events";

/*
 * The one access rule live applies, kept pure so it is tested without Encore: a change notice
 * reaches a connection only when it is the connection's tenant (from AuthData) and the record's
 * scope sits inside one of the connection's granted paths. Empty grants see nothing. The
 * notice carries ids only; the refetch it triggers goes through the owner's read checks.
 */

/** What a connection is allowed to hear, captured from AuthData when it opens. */
export interface Viewer {
  tenantID: string;
  grantedPaths: readonly string[];
}

/** An outbound frame (flat: Encore parses the stream's message type). */
export interface LiveFrame {
  /** `hello` on connect, `change` per notice, `ping` as a keep-alive. */
  t: "hello" | "change" | "ping";
  resource?: string;
  id?: string;
  op?: RecordChangedV1["op"];
  at?: string;
}

const OPS: ReadonlySet<string> = new Set(["create", "update", "delete", "archive"]);

/** True for a well-formed v1 notice (the relay hands back JSON from the shared cache). */
export function isRecordChange(x: unknown): x is RecordChangedV1 {
  if (typeof x !== "object" || x === null) return false;
  const e = x as Record<string, unknown>;
  return (
    e.version === 1 &&
    typeof e.tenantId === "string" &&
    e.tenantId.length > 0 &&
    typeof e.scopePath === "string" &&
    e.scopePath.length > 0 &&
    typeof e.resource === "string" &&
    e.resource.length > 0 &&
    typeof e.id === "string" &&
    typeof e.op === "string" &&
    OPS.has(e.op) &&
    typeof e.at === "string"
  );
}

const STAFF_ROLES: ReadonlySet<string> = new Set(STAFF_ROLE_KEYS);

/**
 * The paths a connection listens on: the scope paths of the caller's staff-role grants only.
 * A family grant (guardian, athlete) also yields a granted path — often the academy root — and
 * must not turn into a feed of every other child's record ids. Families' own screens refresh
 * on their own fetches.
 */
export function staffPaths(
  grants: readonly { role: string | null; scopePath: string }[],
): string[] {
  const out = new Set<string>();
  for (const g of grants)
    if (g.role && STAFF_ROLES.has(g.role) && g.scopePath) out.add(g.scopePath);
  return [...out];
}

/** Whether `viewer` may hear about `e`: same tenant, and the record inside a granted path. */
export function visibleTo(viewer: Viewer, e: RecordChangedV1): boolean {
  if (!viewer.tenantID || e.tenantId !== viewer.tenantID) return false;
  return viewer.grantedPaths.some((g) => g.length > 0 && isWithin(e.scopePath, g));
}

/** The client frame for a notice: no tenant, no scope path — the resource, id and op only. */
export function changeFrame(e: RecordChangedV1): LiveFrame {
  return { t: "change", resource: e.resource, id: e.id, op: e.op, at: e.at };
}
