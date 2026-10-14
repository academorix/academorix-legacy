/*
 * Conditions narrow a permission to *some* objects in scope: "own teams", "own children".
 * A condition is a pure predicate over the subject and the object — relationship data
 * (which teams a coach runs, which children a guardian holds) travels on the subject, and
 * the object says who it belongs to through `ownerIds`.
 */

/** Who is asking. Products extend it with relationship sets (team ids, child ids, …). */
export interface IamSubject {
  id: string;
}

/**
 * What is being accessed. `scopePath` places it in the scope tree (grants on an ancestor
 * cover it); `ownerIds` names whoever it belongs to (athlete, team, author) for conditions.
 */
export interface IamObject<T extends string = string> {
  type: T;
  id: string;
  scopePath: string;
  ownerIds?: readonly string[];
}

export interface ConditionSpec<S extends IamSubject> {
  /** Short phrase used in explanations ("their own teams"). */
  label: string;
  description?: string;
  test(subject: S, object: IamObject): boolean;
}

export type ConditionSet<S extends IamSubject, C extends string> = {
  readonly [K in C]: ConditionSpec<S>;
};

export function defineConditions<S extends IamSubject, C extends string>(specs: {
  [K in C]: ConditionSpec<S>;
}): ConditionSet<S, C> {
  for (const k of Object.keys(specs))
    if (!/^[a-z][a-z0-9-]*$/.test(k))
      throw new Error(`defineConditions: "${k}" is not a kebab-case key (e.g. "own-teams")`);
  return specs;
}

/** True when the two id lists share an entry. */
export function intersects(a: readonly string[] | undefined, b: readonly string[] | undefined) {
  if (!a?.length || !b?.length) return false;
  const s = new Set(a);
  return b.some((x) => s.has(x));
}
