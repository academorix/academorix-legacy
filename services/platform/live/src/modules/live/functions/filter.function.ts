import { isWithin } from "@academorix/domain";
import { STAFF_ROLE_KEYS } from "@academorix/iam";

import type { RecordChangedV1 } from "../../../infra/topics";

/*
 * The one access rule live applies, kept pure so it is tested without Encore: a change notice
 * reaches a connection only when it is the connection's tenant (from AuthData) and the record's
 * scope sits inside one of the connection's staff grant paths, or (families) a schedule / match
 * notice sits inside a team their athlete plays on. Empty grants see nothing. The
 * notice carries ids only; the refetch it triggers goes through the owner's read checks.
 */

/** What a connection is allowed to hear, captured from AuthData when it opens. */
export interface Viewer {
  tenantID: string;
  /** The signed-in user (AuthData): the only one a member-targeted notice reaches. */
  userID?: string;
  /** Staff-role grant paths: every resource inside them. */
  grantedPaths: readonly string[];
  /**
   * Family connections (guardian / athlete grant): the team paths their athletes are rostered
   * on, resolved once at connect. Only `FAMILY_RESOURCES` inside them.
   */
  familyPaths?: readonly string[];
  /**
   * Every staff grant of the connection is medical staff: of the Match Day notices it hears only
   * the `medical` channel (injury flags), never the scoreboard or the coach's events.
   */
  medicalOnly?: boolean;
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
const AUDIENCES: ReadonlySet<string> = new Set(["staff", "family", "medical"]);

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
    typeof e.at === "string" &&
    (e.userId === undefined || (typeof e.userId === "string" && e.userId.length > 0)) &&
    (e.audience === undefined || AUDIENCES.has(e.audience as string))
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

/** True when the connection's staff grants are all medical staff (Match Day: injury channel only). */
export function medicalOnly(
  grants: readonly { role: string | null; scopePath: string }[],
): boolean {
  const staff = grants.filter((g) => g.role && STAFF_ROLES.has(g.role) && g.scopePath);
  return staff.length > 0 && staff.every((g) => g.role === "medical");
}

/** Roles that make a connection a family one (admitted by `familyPaths`, not grant paths). */
export const FAMILY_ROLES: ReadonlySet<string> = new Set(["guardian", "athlete"]);

/**
 * What a family connection may hear about, inside its athletes' team paths: schedule (sessions,
 * RSVPs), matches and standings. Never athlete, invoice, document or attendance notices — those
 * ids would describe other children on the same team.
 */
export const FAMILY_RESOURCES: ReadonlySet<string> = new Set([
  "event",
  "fixture",
  "match",
  "standing",
]);

/** True when one of the caller's grants is a family role on a path AuthData lists as active. */
export function hasFamilyGrant(
  grants: readonly { role: string | null; scopePath: string }[],
  grantedPaths: readonly string[],
): boolean {
  return grants.some(
    (g) => !!g.role && FAMILY_ROLES.has(g.role) && grantedPaths.includes(g.scopePath),
  );
}

const within = (paths: readonly string[] | undefined, path: string) =>
  !!paths?.some((g) => g.length > 0 && isWithin(path, g));

/**
 * Whether `viewer` may hear about `e`: same tenant, and the record inside a staff grant path,
 * or a family-safe resource inside one of the family's team paths.
 */
export function visibleTo(viewer: Viewer, e: RecordChangedV1): boolean {
  if (!viewer.tenantID || e.tenantId !== viewer.tenantID) return false;
  // A member-targeted notice reaches that member's own connections and nobody else, grants or not.
  if (e.userId !== undefined) return !!viewer.userID && viewer.userID === e.userId;
  // Match Day channels: a medical-only connection hears injury flags only; families hear the
  // scoreboard only (never an injury, a card or a coach's note, even as an id).
  if (e.audience !== undefined && viewer.medicalOnly && e.audience !== "medical") return false;
  if (within(viewer.grantedPaths, e.scopePath)) return true;
  if (e.audience !== undefined && e.audience !== "family") return false;
  return FAMILY_RESOURCES.has(e.resource) && within(viewer.familyPaths, e.scopePath);
}

/** The client frame for a notice: no tenant, no scope path — the resource, id and op only. */
export function changeFrame(e: RecordChangedV1): LiveFrame {
  return { t: "change", resource: e.resource, id: e.id, op: e.op, at: e.at };
}
