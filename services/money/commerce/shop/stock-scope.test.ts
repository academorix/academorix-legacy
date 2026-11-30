/**
 * Shop stock, the answer for a named branch (ACA-1912, ACA-776): another academy's node answers
 * not_found, a node of the same academy outside the grant answers permission_denied, a granted node
 * is the node to work on. Plain unit test, no Encore runtime.
 */
import { describe, expect, it } from "vitest";

import { namedNodeAnswer } from "./stock-scope";

const dubai = { id: "scp_dubai", path: "acad.dubai", name: "Dubai" };
const root = { id: "scp_root", path: "acad", name: "Academy" };
/** A branch member of Dubai: `orders.manage` on the Dubai subtree only. */
const dubaiDesk = (path: string) => path === "acad.dubai" || path.startsWith("acad.dubai.");
const nobody = () => false;
const everywhere = () => true;

describe("namedNodeAnswer", () => {
  it("hands back a listed node the grant reaches", () => {
    expect(namedNodeAnswer(dubai, null, dubaiDesk)).toEqual({ kind: "node", node: dubai });
  });

  it("refuses a listed node outside the grant with permission_denied (an ancestor, say)", () => {
    // The context lists the ancestors of a grant (the academy root) but the grant stops below it.
    expect(namedNodeAnswer(root, null, dubaiDesk)).toEqual({
      kind: "permission_denied",
      path: "acad",
    });
  });

  it("answers permission_denied for a branch of the same academy outside the grant", () => {
    // Riyadh is not in a Dubai member's context; tenancy resolves it in their own academy.
    expect(namedNodeAnswer(undefined, "acad.riyadh", dubaiDesk)).toEqual({
      kind: "permission_denied",
      path: "acad.riyadh",
    });
  });

  it("never works on an unlisted node, even when the permission check would pass", () => {
    expect(namedNodeAnswer(undefined, "acad.riyadh", everywhere)).toEqual({
      kind: "permission_denied",
      path: "acad.riyadh",
    });
  });

  it("answers not_found for another academy's branch, never confirming it exists", () => {
    // Tenancy resolves under the caller's own tenant (RLS): another academy's node is null.
    expect(namedNodeAnswer(undefined, null, dubaiDesk)).toEqual({ kind: "not_found" });
    expect(namedNodeAnswer(undefined, null, everywhere)).toEqual({ kind: "not_found" });
    expect(namedNodeAnswer(undefined, null, nobody)).toEqual({ kind: "not_found" });
  });

  it("ignores the academy path once the context lists the node", () => {
    expect(namedNodeAnswer(dubai, "acad.elsewhere", dubaiDesk)).toEqual({
      kind: "node",
      node: dubai,
    });
    expect(namedNodeAnswer(dubai, "acad.dubai", nobody)).toEqual({
      kind: "permission_denied",
      path: "acad.dubai",
    });
  });
});
