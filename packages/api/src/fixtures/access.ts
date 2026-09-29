import { academorixIam, fromDomainRole, grantStatus, type AcademorixGrant } from "@academorix/iam";
import type { User } from "@academorix/domain";

import type { AccessApi, AccessGrantView } from "../access";
import { ApiError } from "../errors";
import type { World } from "./world";

/*
 * Access grants for the fixture adapter: in memory, seeded once from the demo world (each
 * console role at the tenant root, each coach assignment on its team). The seed is lazy so a
 * blank self-served academy gets just its owner.
 */

export interface AccessModuleContext {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
}

export function accessModule(ctx: AccessModuleContext) {
  let rows: AccessGrantView[] | null = null;
  let seq = 0;

  const userName = (id: string) => {
    const u = ctx.world.users.find((x) => x.id === id);
    return u ? `${u.firstName} ${u.lastName}`.trim() : null;
  };
  const scopeOf = (id: string) => ctx.world.scopes.find((n) => n.id === id);
  const iso = () => ctx.now().toISOString();

  const view = (g: Omit<AccessGrantView, "status">): AccessGrantView => ({
    ...g,
    subjectName: userName(g.subjectUserId),
    subjectEmail: ctx.world.users.find((u) => u.id === g.subjectUserId)?.email ?? null,
    status: g.revokedAt
      ? "revoked"
      : grantStatus({ startsAt: g.startsAt, expiresAt: g.expiresAt } as AcademorixGrant, ctx.now()),
  });

  function seed(): AccessGrantView[] {
    const w = ctx.world;
    const root = w.scopes.find((n) => n.parentId === null);
    const out: AccessGrantView[] = [];
    const base = { conditions: [], startsAt: null, expiresAt: null, revokedAt: null };
    if (root)
      for (const [userId, role] of w.consoleRoles) {
        const r = fromDomainRole(role);
        if (!r || r === "coach") continue;
        out.push(
          view({
            ...base,
            id: `grt_${userId}_${r}`,
            subjectUserId: userId,
            role: r,
            permission: null,
            scopeId: root.id,
            scopePath: root.path,
            note: r === "owner" ? "Academy owner" : null,
            createdAt: iso(),
          }),
        );
      }
    for (const a of w.assignments) {
      if (a.endedOn) continue;
      const staff = w.staff.find((s) => s.id === a.staffId);
      const team = w.teams.find((t) => t.id === a.teamId);
      if (!staff?.userId || !team) continue;
      out.push(
        view({
          ...base,
          id: `grt_${staff.id}_${team.id}`,
          subjectUserId: staff.userId,
          role: a.role === "head_coach" ? "head_coach" : "coach",
          permission: null,
          scopeId: team.scopeId,
          scopePath: team.scopePath,
          note: null,
          createdAt: iso(),
        }),
      );
    }
    return out;
  }
  const all = () => (rows ??= seed());

  const methods: AccessApi = {
    accessGrants: (q = {}) =>
      ctx.run(() =>
        all()
          .filter((g) => (q.includeRevoked ? true : !g.revokedAt))
          .filter((g) => (q.subjectUserId ? g.subjectUserId === q.subjectUserId : true))
          .map((g) => view(g)),
      ),
    giveAccessGrant: (input) =>
      ctx.idempotent("giveAccessGrant", input.idempotencyKey, () => {
        ctx.currentUser();
        if (!input.role === !input.permission)
          throw new ApiError("invalid_argument", "Give exactly one of a role or a permission.");
        const scope = scopeOf(input.scopeId);
        if (!scope) throw new ApiError("not_found", "That place doesn't exist.");
        const g = view({
          id: `grt_new_${++seq}`,
          subjectUserId: input.subjectUserId,
          role: input.role ?? null,
          permission: input.permission ?? null,
          scopeId: scope.id,
          scopePath: scope.path,
          conditions: input.conditions ?? [],
          startsAt: input.startsAt ?? null,
          expiresAt: input.expiresAt ?? null,
          note: input.note ?? null,
          createdAt: iso(),
          revokedAt: null,
        });
        const problems = academorixIam.validateGrant({
          id: g.id,
          subjectId: g.subjectUserId,
          scopePath: g.scopePath,
          conditions: g.conditions,
          startsAt: g.startsAt,
          expiresAt: g.expiresAt,
          ...(g.role ? { role: g.role } : { permission: g.permission }),
        } as AcademorixGrant);
        if (problems.length)
          throw new ApiError(
            "invalid_argument",
            problems[0]!,
            problems.map((message) => ({ field: "grant", message })),
          );
        all().push(g);
        return g;
      }),
    changeAccessGrant: (input) =>
      ctx.idempotent("changeAccessGrant", input.idempotencyKey, () => {
        const list = all();
        const i = list.findIndex((g) => g.id === input.id && !g.revokedAt);
        if (i < 0) throw new ApiError("not_found", "That grant doesn't exist.");
        const cur = list[i]!;
        const next = view({
          ...cur,
          ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt } : {}),
          ...(input.note !== undefined ? { note: input.note } : {}),
          ...(input.conditions !== undefined ? { conditions: input.conditions } : {}),
        });
        list[i] = next;
        return next;
      }),
    revokeAccessGrant: (id) =>
      ctx.run(() => {
        const list = all();
        const i = list.findIndex((g) => g.id === id);
        if (i < 0) throw new ApiError("not_found", "That grant doesn't exist.");
        if (list[i]!.revokedAt) return list[i]!;
        list[i] = view({ ...list[i]!, revokedAt: iso() });
        return list[i]!;
      }),
  };

  return { methods };
}
