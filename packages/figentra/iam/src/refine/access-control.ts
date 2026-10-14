import type { IamObject, IamSubject } from "../core/conditions";
import type { Grant } from "../core/grants";
import type { Iam } from "../core/iam";

/*
 * A Refine `accessControlProvider` over iam. Structurally typed — this package doesn't
 * depend on @refinedev/core; the result is assignable to its `AccessControlProvider`.
 *
 * Resources map Refine actions to permissions. The provider hides and disables UI only;
 * every write is still authorised by the server.
 */

export interface CanParamsLike {
  resource?: string;
  action: string;
  params?: { id?: string | number; [key: string]: unknown };
}

export interface CanResultLike {
  can: boolean;
  reason?: string;
}

export interface ResourcePolicy<P extends string> {
  /** Which delivery module brings the resource's writes (for "Available in M4"). */
  module: string;
  /** Read permission (list/show/export). Default: the provider's gate permission. */
  read?: P;
  /** Reason when `read` is denied. */
  readDeniedReason?: string;
  /** action → permission. An action not listed isn't built yet (module reason). */
  actions?: Readonly<Partial<Record<string, P>>>;
  /**
   * Actions with their own, narrower role list: a denial reads "Only X can do this." rather
   * than "View only — X can make changes." (approve, status, override-age, …).
   */
  strictActions?: readonly string[];
}

export interface AccessContext<
  R extends string,
  P extends string,
  C extends string,
  S extends IamSubject,
> {
  subject: S;
  grants: readonly Grant<R, P, C>[];
  /**
   * Check at this node (a grant must cover it). Null = "anywhere the caller holds a grant",
   * which is what list-level buttons want; the server re-checks the actual target.
   */
  scopePath?: string | null;
  now?: Date;
}

export interface AccessMessages<R extends string> {
  signIn: string;
  notAvailable: string;
  moduleLater(module: string): string;
  readDenied: string;
  /** A strict action denied; `roles` hold it. */
  only(roles: readonly R[]): string;
  /** A write denied; `roles` hold it. */
  viewOnly(roles: readonly R[]): string;
}

export interface AccessControlOptions<
  R extends string,
  P extends string,
  C extends string,
  S extends IamSubject,
> {
  iam: Iam<R, P, C, S>;
  resources: Readonly<Record<string, ResourcePolicy<P>>>;
  /** Required for anything at all (e.g. "console.access"); denial reads `messages.signIn`. */
  gate?: P;
  /** The live caller; null = signed out. */
  context: () => AccessContext<R, P, C, S> | null;
  /** Roles named in denial messages (e.g. the console roles). Default: every role. */
  audience?: readonly R[];
  readActions?: readonly string[];
  messages: AccessMessages<R>;
}

export interface IamAccessControl {
  can(params: CanParamsLike): Promise<CanResultLike>;
  /** The same answer, synchronously (tests, non-Refine callers). */
  decide(params: CanParamsLike): CanResultLike;
  options: { buttons: { enableAccessControl: boolean; hideIfUnauthorized: boolean } };
}

export const DEFAULT_READ_ACTIONS = ["list", "show", "export"] as const;

export function createIamAccessControl<
  R extends string,
  P extends string,
  C extends string,
  S extends IamSubject,
>(o: AccessControlOptions<R, P, C, S>): IamAccessControl {
  const reads = o.readActions ?? DEFAULT_READ_ACTIONS;
  const audience = o.audience ?? o.iam.roleKeys;

  function decide({ resource, action, params }: CanParamsLike): CanResultLike {
    const ctx = o.context();
    if (!ctx) return { can: false, reason: o.messages.signIn };
    const auth = o.iam.authorizer(ctx.grants, ctx.now ? { now: ctx.now } : {});
    const path = typeof params?.scopePath === "string" ? params.scopePath : (ctx.scopePath ?? null);
    const holds = (p: P) => {
      if (path === null) return auth.canAnywhere(ctx.subject, p);
      const target: IamObject = {
        type: resource ?? "resource",
        id: String(params?.id ?? ""),
        scopePath: path,
      };
      return auth.check(ctx.subject, p, target);
    };
    if (o.gate && !holds(o.gate)) return { can: false, reason: o.messages.signIn };

    const policy = resource ? o.resources[resource] : undefined;
    if (reads.includes(action)) {
      const read = policy?.read;
      if (read && !holds(read))
        return { can: false, reason: policy?.readDeniedReason ?? o.messages.readDenied };
      return { can: true };
    }
    if (!policy) return { can: false, reason: o.messages.notAvailable };
    const permission = policy.actions?.[action];
    if (!permission) return { can: false, reason: o.messages.moduleLater(policy.module) };
    if (holds(permission)) return { can: true };
    const roles = o.iam.rolesWith(permission, { among: audience });
    return {
      can: false,
      reason: policy.strictActions?.includes(action)
        ? o.messages.only(roles)
        : o.messages.viewOnly(roles),
    };
  }

  return {
    decide,
    can: async (params) => decide(params),
    options: { buttons: { enableAccessControl: true, hideIfUnauthorized: false } },
  };
}
