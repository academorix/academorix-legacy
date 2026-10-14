import type { ConditionSet, IamObject, IamSubject } from "./conditions";
import { covers, grantStatus, type Grant, type GrantStatus } from "./grants";
import type { PermissionCatalog } from "./permissions";
import type { RoleDefinition } from "./roles";

/*
 * createIam() binds a catalog, roles and conditions into one pure evaluator:
 *
 *   resolvePermissions(grants, scopePath)          what the grants give at a node
 *   check(grants, subject, relation, object)       Zanzibar-shaped yes/no
 *   explain(grants, subject, relation, object)     the same decision, with every grant's verdict
 *
 * No I/O, no clock of its own (pass `now`), no React — the backend, the console and the app
 * run the same code. The server's answer is the authority; clients use it to hide UI.
 */

export interface IamDefinition<
  P extends string,
  R extends string,
  C extends string,
  S extends IamSubject,
> {
  permissions: PermissionCatalog<P>;
  roles: { readonly [K in R]: RoleDefinition<K, P, C> };
  conditions: ConditionSet<S, C>;
}

export interface EvalOptions {
  /** Defaults to the current time. */
  now?: Date;
}

export interface ResolvedPermissions<P extends string, C extends string> {
  /** The node asked about; null = "anywhere the subject holds a grant". */
  scopePath: string | null;
  /** Held with no condition. */
  unconditional: ReadonlySet<P>;
  /** Held only under conditions: alternatives, each a set that must all hold. */
  conditional: ReadonlyMap<P, readonly (readonly C[])[]>;
  /** Held unconditionally. */
  has(permission: P): boolean;
  /** Held at all (unconditionally or under a condition an object may satisfy). */
  mayHave(permission: P): boolean;
  /** Every permission held, unconditional first, in catalog order. */
  list(): P[];
}

export type GrantOutcome =
  | "allowed"
  | "expired"
  | "scheduled"
  | "other-subject"
  | "out-of-scope"
  | "unknown-role"
  | "no-permission"
  | "condition-failed";

export interface GrantEvaluation<R extends string, P extends string, C extends string> {
  grant: Grant<R, P, C>;
  outcome: GrantOutcome;
  /** One sentence for the Access UI. */
  detail: string;
  /** The conditions the decisive alternative needed (allowed), or the first one that failed. */
  conditions: readonly C[];
}

export interface Explanation<R extends string, P extends string, C extends string> {
  allowed: boolean;
  relation: P | string;
  subjectId: string;
  object: IamObject | null;
  /** One sentence: why allowed / why denied. */
  summary: string;
  /** The grant that allowed it, if any. */
  decisive: GrantEvaluation<R, P, C> | null;
  /** Every grant of the subject, in the order given. */
  evaluated: GrantEvaluation<R, P, C>[];
}

export interface Authorizer<
  R extends string,
  P extends string,
  C extends string,
  S extends IamSubject,
> {
  check(subject: S, relation: P, object: IamObject): boolean;
  explain(subject: S, relation: P, object: IamObject | null): Explanation<R, P, C>;
  /** Held on some active grant; conditional ones only with `includeConditional`. */
  canAnywhere(subject: S, relation: P, opts?: { includeConditional?: boolean }): boolean;
  resolve(subjectId: string, scopePath: string | null): ResolvedPermissions<P, C>;
}

export interface Iam<R extends string, P extends string, C extends string, S extends IamSubject> {
  readonly permissions: PermissionCatalog<P>;
  readonly roles: { readonly [K in R]: RoleDefinition<K, P, C> };
  readonly roleKeys: readonly R[];
  readonly conditions: ConditionSet<S, C>;
  /** Permission → condition alternatives this grant carries (role bundle × grant conditions). */
  permissionsOf(grant: Grant<R, P, C>): ReadonlyMap<P, readonly (readonly C[])[]>;
  resolvePermissions(
    grants: readonly Grant<R, P, C>[],
    scopePath: string | null,
    opts?: EvalOptions & { subjectId?: string },
  ): ResolvedPermissions<P, C>;
  check(
    grants: readonly Grant<R, P, C>[],
    subject: S,
    relation: P,
    object: IamObject,
    opts?: EvalOptions,
  ): boolean;
  explain(
    grants: readonly Grant<R, P, C>[],
    subject: S,
    relation: P,
    object: IamObject | null,
    opts?: EvalOptions,
  ): Explanation<R, P, C>;
  /** Bind grants (and a clock) once; check many. */
  authorizer(grants: readonly Grant<R, P, C>[], opts?: EvalOptions): Authorizer<R, P, C, S>;
  /** Roles that hold `permission` (unconditionally unless `includeConditional`), in role order. */
  rolesWith(permission: P, opts?: { among?: readonly R[]; includeConditional?: boolean }): R[];
  /** Whether a role holds a permission unconditionally. */
  roleCan(role: R | null | undefined, permission: P): boolean;
  isRole(key: string): key is R;
  /** Problems with a grant before it's stored (unknown role, bad dates, …). Empty = valid. */
  validateGrant(grant: Grant<R, P, C>): string[];
}

const EMPTY: readonly (readonly string[])[] = [];

export function createIam<
  P extends string,
  R extends string,
  C extends string,
  S extends IamSubject,
>(def: IamDefinition<P, R, C, S>): Iam<R, P, C, S> {
  const { permissions, roles, conditions } = def;
  const roleKeys = Object.keys(roles) as R[];
  const isRole = (k: string): k is R => Object.hasOwn(roles, k);
  const roleOf = (k: string) => (isRole(k) ? (roles[k] as RoleDefinition<R, P, C>) : null);

  const permissionsOf = (grant: Grant<R, P, C>): ReadonlyMap<P, readonly (readonly C[])[]> => {
    const extra = grant.conditions ?? [];
    const merge = (alt: readonly C[]) => [...new Set([...alt, ...extra])];
    if (grant.permission !== undefined)
      return permissions.has(grant.permission)
        ? new Map([[grant.permission, [merge([])]]])
        : new Map();
    const role = roleOf(grant.role!);
    if (!role) return new Map();
    if (extra.length === 0) return role.grants;
    const out = new Map<P, (readonly C[])[]>();
    for (const [p, alts] of role.grants) out.set(p, alts.map(merge));
    return out;
  };

  const condLabel = (cs: readonly C[]) => cs.map((c) => conditions[c]?.label ?? c).join(" and ");
  const grantName = (g: Grant<R, P, C>) =>
    g.role !== undefined
      ? (roleOf(g.role)?.label ?? g.role)
      : `"${permissions.has(g.permission!) ? permissions.info(g.permission!).label : g.permission}"`;
  const fmtDate = (iso: string) => iso.slice(0, 10);

  function resolvePermissions(
    grants: readonly Grant<R, P, C>[],
    scopePath: string | null,
    opts: EvalOptions & { subjectId?: string } = {},
  ): ResolvedPermissions<P, C> {
    const now = opts.now ?? new Date();
    const unconditional = new Set<P>();
    const conditional = new Map<P, (readonly C[])[]>();
    for (const g of grants) {
      if (opts.subjectId !== undefined && g.subjectId !== opts.subjectId) continue;
      if (grantStatus(g, now) !== "active") continue;
      if (scopePath !== null && !covers(g.scopePath, scopePath)) continue;
      for (const [p, alts] of permissionsOf(g)) {
        if (alts.some((a) => a.length === 0)) unconditional.add(p);
        else conditional.set(p, [...(conditional.get(p) ?? []), ...alts]);
      }
    }
    for (const p of unconditional) conditional.delete(p);
    return {
      scopePath,
      unconditional,
      conditional,
      has: (p) => unconditional.has(p),
      mayHave: (p) => unconditional.has(p) || conditional.has(p),
      list: () => [
        ...permissions.keys.filter((k) => unconditional.has(k)),
        ...permissions.keys.filter((k) => conditional.has(k)),
      ],
    };
  }

  function evaluate(
    g: Grant<R, P, C>,
    subject: S,
    relation: P,
    object: IamObject | null,
    now: Date,
  ): GrantEvaluation<R, P, C> {
    const base = { grant: g, conditions: [] as readonly C[] };
    const name = grantName(g);
    if (g.subjectId !== subject.id)
      return { ...base, outcome: "other-subject", detail: "Belongs to someone else." };
    const status: GrantStatus = grantStatus(g, now);
    if (status === "expired")
      return {
        ...base,
        outcome: "expired",
        detail: `${name} expired on ${fmtDate(g.expiresAt!)}.`,
      };
    if (status === "scheduled")
      return {
        ...base,
        outcome: "scheduled",
        detail: `${name} starts on ${fmtDate(g.startsAt!)}.`,
      };
    if (object && !covers(g.scopePath, object.scopePath))
      return {
        ...base,
        outcome: "out-of-scope",
        detail: `${name} on ${g.scopePath} doesn't reach ${object.scopePath}.`,
      };
    if (g.role !== undefined && !roleOf(g.role))
      return { ...base, outcome: "unknown-role", detail: `Unknown role "${g.role}".` };
    const alts = permissionsOf(g).get(relation) ?? EMPTY;
    if (alts.length === 0)
      return {
        ...base,
        outcome: "no-permission",
        detail: `${name} doesn't include "${permissions.info(relation).label}".`,
      };
    let firstFailure: readonly C[] = [];
    for (const alt of alts as readonly (readonly C[])[]) {
      const failed = object
        ? alt.find((c) => !conditions[c] || !conditions[c].test(subject, object))
        : alt[0]; // no object: a condition can't be satisfied
      if (failed === undefined)
        return {
          grant: g,
          outcome: "allowed",
          conditions: alt,
          detail:
            alt.length === 0
              ? `${name} on ${g.scopePath}.`
              : `${name} on ${g.scopePath}, for ${condLabel(alt)}.`,
        };
      if (firstFailure.length === 0) firstFailure = [failed];
    }
    return {
      grant: g,
      outcome: "condition-failed",
      conditions: firstFailure,
      detail: `${name} allows this only for ${condLabel(firstFailure)}.`,
    };
  }

  // Denials are summarised by the most specific reason any grant produced.
  const DENY_ORDER: readonly GrantOutcome[] = [
    "condition-failed",
    "no-permission",
    "out-of-scope",
    "expired",
    "scheduled",
    "unknown-role",
  ];

  function explain(
    grants: readonly Grant<R, P, C>[],
    subject: S,
    relation: P,
    object: IamObject | null,
    opts: EvalOptions = {},
  ): Explanation<R, P, C> {
    const now = opts.now ?? new Date();
    const head = { relation, subjectId: subject.id, object };
    if (!permissions.has(relation))
      return {
        ...head,
        allowed: false,
        summary: `Unknown permission "${relation}".`,
        decisive: null,
        evaluated: [],
      };
    const evaluated = grants
      .filter((g) => g.subjectId === subject.id)
      .map((g) => evaluate(g, subject, relation, object, now));
    const decisive =
      evaluated.find((e) => e.outcome === "allowed" && e.conditions.length === 0) ??
      evaluated.find((e) => e.outcome === "allowed") ??
      null;
    if (decisive)
      return {
        ...head,
        allowed: true,
        summary: `Allowed: ${decisive.detail}`,
        decisive,
        evaluated,
      };
    const label = permissions.info(relation).label;
    if (evaluated.length === 0)
      return {
        ...head,
        allowed: false,
        summary: `Denied: no grants, so not "${label}".`,
        decisive: null,
        evaluated,
      };
    const worst = DENY_ORDER.map((o) => evaluated.find((e) => e.outcome === o)).find(Boolean)!;
    return {
      ...head,
      allowed: false,
      summary: `Denied: ${worst.detail}`,
      decisive: null,
      evaluated,
    };
  }

  function authorizer(grants: readonly Grant<R, P, C>[], opts: EvalOptions = {}) {
    const at = () => opts.now ?? new Date();
    return {
      check: (subject: S, relation: P, object: IamObject) =>
        explain(grants, subject, relation, object, { now: at() }).allowed,
      explain: (subject: S, relation: P, object: IamObject | null) =>
        explain(grants, subject, relation, object, { now: at() }),
      canAnywhere(subject: S, relation: P, o: { includeConditional?: boolean } = {}) {
        const r = resolvePermissions(grants, null, { now: at(), subjectId: subject.id });
        return o.includeConditional ? r.mayHave(relation) : r.has(relation);
      },
      resolve: (subjectId: string, scopePath: string | null) =>
        resolvePermissions(grants, scopePath, { now: at(), subjectId }),
    } satisfies Authorizer<R, P, C, S>;
  }

  function validateGrant(g: Grant<R, P, C>): string[] {
    const errors: string[] = [];
    if (!g.subjectId) errors.push("A grant needs a subject.");
    if (!/^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/.test(g.scopePath))
      errors.push("Choose a valid scope.");
    if ((g.role === undefined) === (g.permission === undefined))
      errors.push("A grant carries either a role or a single permission.");
    if (g.role !== undefined && !isRole(g.role)) errors.push(`Unknown role "${g.role}".`);
    if (g.permission !== undefined && !permissions.has(g.permission))
      errors.push(`Unknown permission "${g.permission}".`);
    for (const c of g.conditions ?? [])
      if (!Object.hasOwn(conditions, c)) errors.push(`Unknown condition "${c}".`);
    for (const [k, v] of [
      ["startsAt", g.startsAt],
      ["expiresAt", g.expiresAt],
    ] as const)
      if (v && Number.isNaN(Date.parse(v))) errors.push(`${k} isn't a date.`);
    if (g.startsAt && g.expiresAt && Date.parse(g.expiresAt) <= Date.parse(g.startsAt))
      errors.push("The grant must end after it starts.");
    return errors;
  }

  return {
    permissions,
    roles,
    roleKeys,
    conditions,
    permissionsOf,
    resolvePermissions,
    check: (grants, subject, relation, object, opts) =>
      explain(grants, subject, relation, object, opts).allowed,
    explain,
    authorizer,
    rolesWith(permission, o = {}) {
      const pool = o.among ?? roleKeys;
      return roleKeys.filter((k) => {
        if (!pool.includes(k)) return false;
        const alts = roles[k].grants.get(permission);
        if (!alts) return false;
        return o.includeConditional || alts.some((a) => a.length === 0);
      });
    },
    roleCan(role, permission) {
      if (!role || !isRole(role)) return false;
      return roles[role].grants.get(permission)?.some((a) => a.length === 0) ?? false;
    },
    isRole,
    validateGrant,
  };
}
