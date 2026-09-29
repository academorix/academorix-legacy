/**
 * The fixture adapter's audit module (`platform/audit`). One `recordAudit()` helper
 * is handed to every module's write path; it takes the actor from the session (never
 * from input), diffs before/after, hashes the client hints and appends to the
 * tenant's hash chain. Reads redact for the caller exactly as the service will.
 */
import {
  createAuditLog,
  diffRecords,
  hashClientHint,
  isAuditAction,
  queryAudit,
  redactEvent,
  REVEAL_NONE,
  toAuditValue,
  type AuditAction,
  type AuditActor,
  type AuditEvent,
  type AuditTarget,
  type AuditTargetType,
  type ChainVerification,
  type FieldChange,
  type RevealGrant,
} from "@academorix/audit";
import type { Role, User } from "@academorix/domain";

import type { AuditApi, AuditChainStatus, AuditLogFilter } from "../audit";
import { ApiError } from "../errors";
import type { World } from "./world";

export interface RecordAuditInput {
  action: AuditAction;
  target: AuditTarget;
  /** Snapshot taken *before* the write (use `auditSnapshot`). `null` = created. */
  before?: object | null;
  /** The record after the write. `null` = removed. */
  after?: object | null;
  /** Pre-computed changes, when a before/after pair doesn't fit (bulk writes). */
  changes?: readonly FieldChange[];
  /** Fields never recorded for this write (derived, noisy). */
  ignore?: readonly string[];
  reason?: string | null;
  idempotencyKey?: string | null;
  /** Defaults to the tenant root. */
  scopePath?: string;
  onBehalfOf?: AuditActor["onBehalfOf"];
}

export type RecordAudit = (input: RecordAuditInput) => AuditEvent;

/** A deep, JSON-safe copy to diff against after the write mutates the record. */
export const auditSnapshot = <T>(v: T): object | null => {
  const x = toAuditValue(v);
  return x && typeof x === "object" && !Array.isArray(x) ? (x as object) : null;
};

interface AuditModuleContext {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
}

/** Roles that read the audit log (`audit.view`); owner also reveals (demo binding). */
const AUDIT_READERS: readonly Role[] = ["owner", "admin"];
const HISTORY_READERS: readonly Role[] = ["owner", "admin", "branch_manager"];
/** Fixture-only salt for hashing demo client hints. Not a secret: the service uses `secret("AuditHashPepper")`. */
const FIXTURE_HINT_SALT = "fixture-audit";

export function auditModule(ctx: AuditModuleContext) {
  const { world, now, currentUser, run, idempotent } = ctx;
  const log = createAuditLog();
  let requestSeq = 0;

  const viewerOrNull = (): User | null => {
    try {
      return currentUser();
    } catch {
      return null;
    }
  };
  const nameOf = (u: User) => `${u.firstName} ${u.lastName}`;
  const roleOf = (u: User): Role => {
    const consoleRole = world.consoleRoles.get(u.id);
    if (consoleRole) return consoleRole;
    const personas = world.personas.get(u.id) ?? [];
    if (personas.includes("coach")) return "coach";
    if (personas.includes("family")) return "parent_guardian";
    if (personas.includes("athlete")) return "athlete";
    return "viewer";
  };
  const actorOf = (u: User | null, onBehalfOf?: AuditActor["onBehalfOf"]): AuditActor =>
    u
      ? {
          userId: u.id,
          personId: null,
          name: nameOf(u),
          role: roleOf(u),
          onBehalfOf: onBehalfOf ?? null,
        }
      : { userId: null, personId: null, name: "System", role: "system", onBehalfOf: null };

  // Demo client hints: stable per user so the viewer can correlate, never raw.
  const hints = (u: User | null) => {
    const n = u ? [...u.id].reduce((a, c) => a + c.charCodeAt(0), 0) % 250 : 0;
    return {
      ipHash: hashClientHint(u ? `198.51.100.${n}` : null, FIXTURE_HINT_SALT),
      uaHash: hashClientHint(
        u ? (n % 2 ? "Academorix/iOS" : "Mozilla/5.0 Console") : null,
        FIXTURE_HINT_SALT,
      ),
    };
  };

  function append(input: RecordAuditInput, u: User | null, at: Date): AuditEvent {
    if (!isAuditAction(input.action)) throw new Error(`Unknown audit action "${input.action}"`);
    const changes =
      input.changes ??
      diffRecords(
        input.target.type,
        input.before ?? null,
        input.after ?? null,
        input.ignore ? { ignore: input.ignore } : {},
      );
    return log.append({
      tenantId: world.tenant.id,
      // A child's record sits under the child's team; everything else at the tenant root.
      scopePath:
        input.scopePath ??
        (input.target.athleteId ? athleteScopePath(input.target.athleteId) : undefined) ??
        world.tenant.slug,
      actor: actorOf(u, input.onBehalfOf),
      action: input.action,
      target: { ...input.target },
      changes: [...changes],
      reason: input.reason?.trim() || null,
      requestId: `req_${(++requestSeq).toString(36).padStart(5, "0")}`,
      idempotencyKey: input.idempotencyKey ?? null,
      ...hints(u),
      occurredAt: at.toISOString(),
    });
  }

  /** The one helper every write path calls. Never trusts input for the actor. */
  const recordAudit: RecordAudit = (input) => append(input, viewerOrNull(), now());

  // --- scope helpers ----------------------------------------------------------------
  const scopePathOf = (scopeId: string | null | undefined): string | undefined =>
    scopeId ? world.scopes.find((s) => s.id === scopeId)?.path : undefined;
  const athleteScopePath = (athleteId: string): string | undefined => {
    const en = world.enrollments.find((e) => e.athleteId === athleteId && e.endedOn === null);
    const team = en ? world.teams.find((t) => t.id === en.teamId) : undefined;
    return team?.scopePath;
  };

  // --- seed: a little history so the viewer isn't empty on first open ------------------
  if (world.demo)
    (() => {
      const reem = world.users.find((u) => u.id === "usr_reem") ?? null;
      const hessa = world.users.find((u) => u.id === "usr_hessa") ?? null;
      const omar = world.users.find((u) => u.id === "usr_omar") ?? null;
      const adam = world.athletes.find((a) => a.id === "ath_adam");
      const invoice = world.invoices.find((i) => i.status === "paid") ?? world.invoices[0];
      const season = world.seasons.find((s) => s.status === "active") ?? world.seasons[0];
      const branch = world.branches[0];
      const base = now().getTime();
      const ago = (days: number, h = 10) => new Date(base - days * 86_400_000 + h * 3_600_000);
      if (season)
        append(
          {
            action: "season.created",
            target: { type: "season", id: season.id, label: season.name },
            after: { name: season.name, startsOn: season.startsOn, endsOn: season.endsOn },
            idempotencyKey: "seed-season",
          },
          reem,
          ago(40),
        );
      if (branch)
        append(
          {
            action: "branch.saved",
            target: { type: "branch", id: branch.scopeId, label: branch.name },
            before: { name: branch.name, capacity: 120 },
            after: { name: branch.name, capacity: 160 },
            scopePath: scopePathOf(branch.scopeId) ?? world.tenant.slug,
            idempotencyKey: "seed-branch",
          },
          reem,
          ago(21),
        );
      if (adam) {
        append(
          {
            action: "athlete.updated",
            target: {
              type: "athlete",
              id: adam.id,
              label: `${adam.firstName} ${adam.lastName}`,
              athleteId: adam.id,
            },
            before: { dateOfBirth: "2016-04-11", jerseyNumber: 7 },
            after: { dateOfBirth: adam.dateOfBirth, jerseyNumber: 9 },
            reason: "Birth certificate checked at the front desk",
            scopePath: athleteScopePath(adam.id) ?? world.tenant.slug,
            idempotencyKey: "seed-athlete",
          },
          hessa,
          ago(12),
        );
        append(
          {
            action: "medical_card.updated",
            target: {
              type: "medical_card",
              id: adam.id,
              label: `${adam.firstName} ${adam.lastName}`,
              athleteId: adam.id,
            },
            before: { allergies: ["Peanuts"], medications: [] },
            after: { allergies: ["Peanuts", "Penicillin"], medications: ["Salbutamol inhaler"] },
            reason: "Guardian updated after a GP visit",
            scopePath: athleteScopePath(adam.id) ?? world.tenant.slug,
            idempotencyKey: "seed-medical",
          },
          omar,
          ago(6),
        );
      }
      if (invoice)
        append(
          {
            action: "invoice.paid",
            target: {
              type: "invoice",
              id: invoice.id,
              label: invoice.number ?? invoice.id,
              athleteId: invoice.athleteId,
            },
            before: { status: "open" },
            after: { status: "paid" },
            scopePath: athleteScopePath(invoice.athleteId) ?? world.tenant.slug,
            idempotencyKey: "seed-invoice",
          },
          hessa,
          ago(3),
        );
      append(
        {
          action: "settings.updated",
          target: { type: "settings", id: "security", label: "Security" },
          before: { sessionHours: 12, requireTwoFactor: false },
          after: { sessionHours: 8, requireTwoFactor: true },
          idempotencyKey: "seed-settings",
        },
        reem,
        ago(1),
      );
    })();

  // --- reads ------------------------------------------------------------------------
  const grantOf = (u: User): RevealGrant =>
    world.consoleRoles.get(u.id) === "owner" ? { pii: true, special: true } : REVEAL_NONE;
  const requireRole = (u: User, roles: readonly Role[], what: string) => {
    const role = world.consoleRoles.get(u.id);
    if (!role || !roles.includes(role))
      throw new ApiError("permission_denied", `You can't read ${what}`);
  };

  const chainStatus = (): AuditChainStatus => {
    const r: ChainVerification = log.verify();
    const head = log.head();
    return {
      ok: r.ok,
      count: log.all().length,
      headSeq: head?.seq ?? null,
      headHash: head ? head.hash.slice(0, 12) : null,
      checkedAt: now().toISOString(),
      broken: r.ok ? null : { seq: r.brokenAt, eventId: r.eventId, reason: r.reason },
    };
  };

  const scopeLabel = (path: string) => world.scopes.find((s) => s.path === path)?.name ?? path;

  const methods: AuditApi = {
    auditLog: (filter: AuditLogFilter = {}) =>
      run(() => {
        const u = currentUser();
        requireRole(u, AUDIT_READERS, "the audit log");
        if (filter.action && !isAuditAction(filter.action))
          throw new ApiError("invalid_argument", "Unknown action");
        if (filter.scopePath && !world.scopes.some((s) => s.path === filter.scopePath))
          throw new ApiError("not_found", "Scope not found");
        let page;
        try {
          page = queryAudit(log.all(), { ...filter });
        } catch {
          throw new ApiError("invalid_argument", "Invalid cursor");
        }
        const grant = grantOf(u);
        const actors = new Map<string, string>();
        const scopes = new Set<string>();
        for (const e of log.all()) {
          if (e.actor.userId) actors.set(e.actor.userId, e.actor.name);
          scopes.add(e.scopePath);
        }
        return {
          items: page.items.map((e) => redactEvent(e, grant)),
          nextCursor: page.nextCursor,
          chain: chainStatus(),
          canReveal: grant,
          actors: [...actors]
            .map(([userId, name]) => ({ userId, name }))
            .sort((a, b) => a.name.localeCompare(b.name)),
          scopes: [...scopes].sort().map((path) => ({ path, label: scopeLabel(path) })),
        };
      }),

    recordHistory: (targetType: AuditTargetType, targetId: string) =>
      run(() => {
        const u = currentUser();
        requireRole(u, HISTORY_READERS, "this record's history");
        const q = targetType === "athlete" ? { athleteId: targetId } : { targetType, targetId };
        const items = queryAudit(log.all(), { ...q, limit: 100 }).items;
        const grant = grantOf(u);
        return {
          targetType,
          targetId,
          items: items.map((e) => redactEvent(e, grant)),
          canReveal: grant,
          chain: chainStatus(),
        };
      }),

    revealAuditEvent: (input) =>
      idempotent("revealAuditEvent", input.idempotencyKey, () => {
        const u = currentUser();
        requireRole(u, AUDIT_READERS, "the audit log");
        const e = log.all().find((x) => x.id === input.eventId);
        if (!e) throw new ApiError("not_found", "Event not found");
        if (input.reason.trim().length < 3)
          throw new ApiError("invalid_argument", "Say why you need to see these values");
        const grant = grantOf(u);
        const view = redactEvent(e, grant);
        // Revealing values of a child's record is itself a read of that record.
        if (e.target.athleteId && (grant.pii || grant.special))
          recordAudit({
            action: "record.viewed",
            target: { ...e.target },
            changes: [],
            reason: `Audit reveal: ${input.reason.trim()}`,
            idempotencyKey: input.idempotencyKey,
            scopePath: e.scopePath,
          });
        return view;
      }),

    verifyAuditChain: () =>
      run(() => {
        requireRole(currentUser(), AUDIT_READERS, "the audit log");
        return chainStatus();
      }),
  };

  return {
    recordAudit,
    methods,
    /** Test / tooling access to the raw chain. */
    log,
    /** Scope path of a scope node id, for writers that have one. */
    scopePathOf,
    athleteScopePath,
  };
}
