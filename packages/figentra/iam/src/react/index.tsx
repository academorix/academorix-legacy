import { createContext, useContext, useMemo, type ReactNode } from "react";

import {
  academorixIam,
  type AcademorixCondition,
  type AcademorixPermission,
  type AcademorixRole,
  type AcademorixSubject,
} from "../academorix";
import type { IamObject, IamSubject } from "../core/conditions";
import type { Grant } from "../core/grants";
import type { Authorizer, Explanation, Iam } from "../core/iam";

/*
 * React bindings — no DOM, no React Native: the same provider and hooks serve the console
 * and the app. They hide UI only; the server re-checks every request.
 *
 *   <IamProvider subject grants scopePath>   once, under the session
 *   useCan("athletes.edit", athlete)          boolean
 *   <Can I="invoices.refund" on={invoice} fallback={…}>…</Can>
 *   useExplain("athletes.edit", athlete)      why / why not (Access UI)
 *
 * `createIamReact(iam)` binds them to any catalog; the default exports are Academorix's.
 */

/** A full object, or just a place in the tree ("can I create teams here?"). */
export type CanTarget = IamObject | { scopePath: string } | null | undefined;

interface IamState<R extends string, P extends string, C extends string, S extends IamSubject> {
  auth: Authorizer<R, P, C, S>;
  subject: S | null;
  scopePath: string | null;
}

export interface IamProviderProps<
  R extends string,
  P extends string,
  C extends string,
  S extends IamSubject,
> {
  /** Null while signed out: every check answers false. */
  subject: S | null;
  grants: readonly Grant<R, P, C>[];
  /** The active scope; checks without a target use it (null = anywhere in scope). */
  scopePath?: string | null;
  /** Fixed clock (tests, previews). */
  now?: Date;
  children: ReactNode;
}

export function createIamReact<
  R extends string,
  P extends string,
  C extends string,
  S extends IamSubject,
>(iam: Iam<R, P, C, S>) {
  const Ctx = createContext<IamState<R, P, C, S> | null>(null);

  function IamProvider({
    subject,
    grants,
    scopePath = null,
    now,
    children,
  }: IamProviderProps<R, P, C, S>) {
    const value = useMemo<IamState<R, P, C, S>>(
      () => ({ auth: iam.authorizer(grants, now ? { now } : {}), subject, scopePath }),
      [grants, subject, scopePath, now],
    );
    return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
  }

  function useIamState() {
    return useContext(Ctx);
  }

  const toObject = (target: CanTarget, fallback: string | null): IamObject | null => {
    if (target && "type" in target) return target;
    const path = target?.scopePath ?? fallback;
    return path === null ? null : { type: "scope", id: path, scopePath: path };
  };

  function decide(state: IamState<R, P, C, S> | null, relation: P, target: CanTarget): boolean {
    if (!state?.subject || !iam.permissions.has(relation)) return false;
    const object = toObject(target, state.scopePath);
    return object === null
      ? state.auth.canAnywhere(state.subject, relation)
      : state.auth.check(state.subject, relation, object);
  }

  /** Whether the caller may `relation` on `target` (default: the active scope). */
  function useCan(relation: P, target?: CanTarget): boolean {
    return decide(useIamState(), relation, target);
  }

  /** A `can(relation, target)` function for lists (one hook call, many rows). */
  function useCanFn(): (relation: P, target?: CanTarget) => boolean {
    const state = useIamState();
    return (relation, target) => decide(state, relation, target);
  }

  /** The explained decision, or null while signed out. */
  function useExplain(relation: P, target?: CanTarget): Explanation<R, P, C> | null {
    const state = useIamState();
    if (!state?.subject) return null;
    return state.auth.explain(state.subject, relation, toObject(target, state.scopePath));
  }

  function Can({
    I,
    on,
    fallback = null,
    children,
  }: {
    I: P;
    on?: CanTarget;
    fallback?: ReactNode;
    children: ReactNode | ((allowed: true) => ReactNode);
  }): ReactNode {
    const allowed = useCan(I, on);
    if (!allowed) return fallback;
    return typeof children === "function" ? children(true) : children;
  }

  return { IamProvider, useCan, useCanFn, useExplain, Can, useIamState };
}

const academorix = createIamReact(academorixIam);

export const IamProvider = academorix.IamProvider;
export const useCan = academorix.useCan;
export const useCanFn = academorix.useCanFn;
export const useExplain = academorix.useExplain;
export const Can = academorix.Can;

export type AcademorixIamProviderProps = IamProviderProps<
  AcademorixRole,
  AcademorixPermission,
  AcademorixCondition,
  AcademorixSubject
>;
