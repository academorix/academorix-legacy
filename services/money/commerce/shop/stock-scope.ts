/**
 * Shop stock: the answer for a branch the caller names (ACA-1912, ACA-776). Pure, no Encore
 * runtime, so the platform's isolation rule is unit-tested on its own:
 *
 * - a node of ANOTHER academy (or no node, or an archived one) answers `not_found`, never
 *   confirming it exists;
 * - a node of the SAME academy outside the caller's grant answers `permission_denied`;
 * - a node the caller's grant reaches is the node to work on.
 *
 * `tenancy.context()` lists only the nodes inside the caller's grants (plus their ancestors), so a
 * branch missing from that list is not yet "unknown": the caller of `stock.ts` resolves it in the
 * caller's own academy (RLS, tenant from the session) and passes its path, or `null` when the
 * academy has no such live node.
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
 * @param academyPath - the path of the node in the caller's own academy when the context does not
 *   list it; `null` when the academy has no live node with that id (another academy's node, an
 *   archived node or a made-up id). Ignored when `shown` is set.
 * @param allowed - whether the caller holds the needed permission on a path.
 * @returns the node to work on, `permission_denied` for a same-academy node outside the grant, or
 *   `not_found` for anything the caller's academy does not hold.
 */
export function namedNodeAnswer<N extends { path: string }>(
  shown: N | undefined,
  academyPath: string | null,
  allowed: (path: string) => boolean,
): NamedNodeAnswer<N> {
  if (shown)
    return allowed(shown.path)
      ? { kind: "node", node: shown }
      : { kind: "permission_denied", path: shown.path };
  // A node of this academy the context does not list lies outside every grant: never worked on.
  if (academyPath !== null) return { kind: "permission_denied", path: academyPath };
  return { kind: "not_found" };
}
