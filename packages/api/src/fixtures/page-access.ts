/**
 * Shared context + access helpers for the console-page fixture modules (regions, rosters,
 * trials, private sessions, registers, memberships). Same rules as the rest of the fixture:
 * the actor comes from the session, a coach (`TEAM_SCOPED_CONSOLE_ROLES`) is limited to the
 * teams he is assigned to, and every other console role holds the whole workspace.
 */
import type { Id, Order, Role, User } from "@academorix/domain";
import { isTeamScopedConsoleRole, roleCan } from "@academorix/iam";

import type { AcademorixClient } from "../client";
import type { OrderDraft } from "../commerce";
import { ApiError } from "../errors";
import type { RecordAudit } from "./audit";
import type { World } from "./world";

type Permission = Parameters<typeof roleCan>[1];

/** Commerce hooks (the same ones facilities bills hires through). */
export interface PageCommerce {
  placeOrder: (d: OrderDraft & { submit: boolean }, actor: Id<"user">) => Order;
  cancelUnpaidOrder: (orderId: string, actor: Id<"user">, note: string) => Order | null;
  orderOf: (orderId: string) => Order | undefined;
}

export interface PageModuleContext {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  recordAudit: RecordAudit;
  /** Late-bound: the whole client (tenancy tree writes, registration requests, events). */
  client: () => AcademorixClient;
  commerce: PageCommerce;
}

export function pageAccess(world: World) {
  const roleOf = (u: User): Role | null => world.consoleRoles.get(u.id) ?? null;
  const isCoach = (u: User) => isTeamScopedConsoleRole(roleOf(u));
  const staffOf = (u: User) => world.staff.find((s) => s.userId === u.id) ?? null;
  const coachedTeamIds = (u: User): Set<string> => {
    const s = staffOf(u);
    return new Set(
      s
        ? world.assignments
            .filter((a) => a.staffId === s.id && a.endedOn === null)
            .map((a) => a.teamId as string)
        : [],
    );
  };
  /** Workspace console roles (not the coach). */
  const isWorkspace = (u: User) => roleCan(roleOf(u), "console.workspace");
  const can = (u: User, p: Permission) => roleCan(roleOf(u), p);

  return {
    roleOf,
    isCoach,
    staffOf,
    coachedTeamIds,
    isWorkspace,
    can,
    /** Team ids the caller may read, or null for the whole workspace. Throws for non-console users. */
    teamScope(u: User): Set<string> | null {
      if (isWorkspace(u)) return null;
      if (isCoach(u)) return coachedTeamIds(u);
      throw new ApiError("permission_denied", "This account has no console access");
    },
    requireWorkspace(u: User) {
      if (!isWorkspace(u)) throw new ApiError("permission_denied", "Your role can't see this");
    },
    need(u: User, p: Permission, what: string) {
      if (!roleOf(u)) throw new ApiError("permission_denied", "This account has no console access");
      if (!can(u, p)) throw new ApiError("permission_denied", `Your role can't ${what}`);
    },
    userName(id: string) {
      const x = world.users.find((y) => y.id === id);
      return x ? `${x.firstName} ${x.lastName}` : "Unknown";
    },
    athleteName(id: string) {
      const a = world.athletes.find((y) => y.id === id);
      return a ? `${a.firstName} ${a.lastName}` : "Unknown";
    },
    branchName(scopeId: string) {
      return world.branches.find((b) => b.scopeId === scopeId)?.name ?? "";
    },
    teamOr404(id: string) {
      const t = world.teams.find((x) => x.id === id);
      if (!t) throw new ApiError("not_found", "Team not found");
      return t;
    },
  };
}

export type PageAccess = ReturnType<typeof pageAccess>;
