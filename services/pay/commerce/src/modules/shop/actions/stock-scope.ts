/**
 * Shop stock: the answer for a branch the caller names (ACA-1912, ACA-776; CTO condition of 30 Nov,
 * r9-shop w2). Pure, no Encore runtime, so the platform's isolation rule is unit-tested on its own.
 *
 * A node answers `permission_denied` only where the caller can already see that it exists:
 *
 * - a node the caller's context lists (`tenancy.context()`: their granted subtrees plus those
 *   subtrees' ancestors) is worked on inside the grant and refused with `permission_denied`
 *   outside it (an ancestor, say);
 * - a node of the SAME academy the context does not list (a sibling branch) answers
 *   `permission_denied` only to a caller who can read the whole academy structure
 *   (`structure.view`, `GET /tenancy/structure`, which lists every branch of the academy). To
 *   anyone else (a front desk or finance grant on one branch) it answers `not_found`, exactly like
 *   another academy's node: they cannot see that it exists, so the answer must not tell them;
 * - a node of ANOTHER academy, an archived node or a made-up id answers `not_found`, never
 *   confirming it exists.
 *
 * Every named node costs the same reads in the same order, whatever the case: one academy lookup
 * (`resolveNamedNode` awaits it before deciding, listed or not), then the pure decision. No case
 * answers before that lookup, so a test can't tell the cases apart by their path.
 */

/** What a named node is for the caller. */
export type NamedNodeAnswer<N> =
  | { kind: "node"; node: N }
  | { kind: "permission_denied"; path: string }
  | { kind: "not_found" };

/**
 * The answer for a node the caller named.
 *
 * @param shown - the node as the caller's context lists it, when it does.
 * @param academyPath - the node's path in the caller's own academy (whether or not their grants
 *   reach it); `null` when the academy has no live node with that id (another academy's node, an
 *   archived node or a made-up id). Ignored when `shown` is set.
 * @param allowed - whether the caller holds the needed permission on a path.
 * @param seesAcademy - whether the caller can already see every node of their academy through the
 *   structure reads (`structure.view`), so naming an unlisted sibling reveals nothing new.
 * @returns the node to work on; `permission_denied` for a node the caller can see but has no grant
 *   on; `not_found` for anything else, the same answer for a hidden sibling, another academy's
 *   node and an unknown id.
 */
export function namedNodeAnswer<N extends { path: string }>(
  shown: N | undefined,
  academyPath: string | null,
  allowed: (path: string) => boolean,
  seesAcademy: boolean,
): NamedNodeAnswer<N> {
  if (shown)
    return allowed(shown.path)
      ? { kind: "node", node: shown }
      : { kind: "permission_denied", path: shown.path };
  // Unlisted: outside every grant, so never worked on. Refused by name only where the caller can
  // already see the node through the structure reads; otherwise it is as unknown as a foreign one.
  if (academyPath !== null && seesAcademy) return { kind: "permission_denied", path: academyPath };
  return { kind: "not_found" };
}

/** The reads behind a named node; `stock.ts` passes the real ones, the tests count them. */
export interface NamedNodeReads<N> {
  /** The node as the caller's context lists it (already loaded; no read of its own). */
  shown: (scopeId: string) => N | undefined;
  /** The node's path in the caller's own academy (tenant from the session), or `null`. */
  academyPath: (scopeId: string) => Promise<string | null>;
  /** Whether the caller holds the needed permission on a path. */
  allowed: (path: string) => boolean;
  /** Whether the caller can see every node of their academy (`structure.view`). */
  seesAcademy: boolean;
}

/**
 * The answer for a named node, with the same reads on every path: the academy lookup is awaited
 * once for every id, listed or not, before the decision, so a foreign node, an unknown id and a
 * hidden sibling take the identical path to the identical answer.
 */
export async function resolveNamedNode<N extends { path: string }>(
  scopeId: string,
  reads: NamedNodeReads<N>,
): Promise<NamedNodeAnswer<N>> {
  const academyPath = await reads.academyPath(scopeId);
  return namedNodeAnswer(reads.shown(scopeId), academyPath, reads.allowed, reads.seesAcademy);
}
