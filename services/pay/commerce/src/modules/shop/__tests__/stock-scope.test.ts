/**
 * Shop stock, the answer for a named branch (ACA-1912, ACA-776; CTO condition 30 Nov, r9-shop w2):
 * another academy's node and an unknown id answer not_found; a sibling branch of the same academy
 * answers permission_denied only to a caller who can already see it through the structure reads
 * (`structure.view`), not_found to anyone else; a granted node is the node to work on. Every case
 * takes the same reads in the same order. Plain unit test, no Encore runtime.
 */
import { describe, expect, it } from "vitest";

import { namedNodeAnswer, resolveNamedNode, type NamedNodeReads } from "../actions/stock-scope";

type Node = { id: string; path: string; name: string };

const dubai: Node = { id: "scp_dubai", path: "acad.dubai", name: "Dubai" };
const root: Node = { id: "scp_root", path: "acad", name: "Academy" };
/** `orders.manage` on the Dubai subtree only (a front desk or a branch manager of Dubai). */
const dubaiGrant = (path: string) => path === "acad.dubai" || path.startsWith("acad.dubai.");
const nobody = () => false;
const everywhere = () => true;

describe("namedNodeAnswer", () => {
  it("hands back a listed node the grant reaches", () => {
    expect(namedNodeAnswer(dubai, null, dubaiGrant, false)).toEqual({ kind: "node", node: dubai });
  });

  it("refuses a listed node outside the grant with permission_denied (an ancestor, say)", () => {
    // The context lists the ancestors of a grant (the academy root): the caller already sees it.
    for (const seesAcademy of [false, true])
      expect(namedNodeAnswer(root, null, dubaiGrant, seesAcademy)).toEqual({
        kind: "permission_denied",
        path: "acad",
      });
  });

  it("answers not_found for a sibling branch the caller can't see (front desk, finance)", () => {
    // Riyadh is not in a Dubai desk's context and they have no structure.view to list it.
    expect(namedNodeAnswer(undefined, "acad.riyadh", dubaiGrant, false)).toEqual({
      kind: "not_found",
    });
  });

  it("answers permission_denied for a sibling the caller already sees in the structure", () => {
    // A Dubai branch manager holds structure.view: GET /tenancy/structure lists Riyadh to them.
    expect(namedNodeAnswer(undefined, "acad.riyadh", dubaiGrant, true)).toEqual({
      kind: "permission_denied",
      path: "acad.riyadh",
    });
  });

  it("never works on an unlisted node, even when the permission check would pass", () => {
    expect(namedNodeAnswer(undefined, "acad.riyadh", everywhere, true)).toEqual({
      kind: "permission_denied",
      path: "acad.riyadh",
    });
    expect(namedNodeAnswer(undefined, "acad.riyadh", everywhere, false)).toEqual({
      kind: "not_found",
    });
  });

  it("answers not_found for another academy's node or an unknown id, whoever asks", () => {
    // Tenancy resolves under the caller's own tenant (RLS): another academy's node is null.
    for (const allowed of [dubaiGrant, everywhere, nobody])
      for (const seesAcademy of [false, true])
        expect(namedNodeAnswer(undefined, null, allowed, seesAcademy)).toEqual({
          kind: "not_found",
        });
  });

  it("ignores the academy path once the context lists the node", () => {
    expect(namedNodeAnswer(dubai, "acad.elsewhere", dubaiGrant, false)).toEqual({
      kind: "node",
      node: dubai,
    });
    expect(namedNodeAnswer(dubai, "acad.dubai", nobody, true)).toEqual({
      kind: "permission_denied",
      path: "acad.dubai",
    });
  });
});

/** An academy of three branches, another academy with its own, and a counted set of reads. */
function world(seesAcademy: boolean) {
  const listed = new Map<string, Node>([
    [root.id, root],
    [dubai.id, dubai],
  ]);
  const ours = new Map<string, string>([
    [root.id, "acad"],
    [dubai.id, "acad.dubai"],
    ["scp_riyadh", "acad.riyadh"],
  ]);
  // Another academy's node exists, but the caller's academy lookup (RLS) never reaches it.
  const theirs = new Map<string, string>([["scp_their_dubai", "other.dubai"]]);
  const calls: string[] = [];
  const reads: NamedNodeReads<Node> = {
    shown: (id) => {
      calls.push(`shown:${id}`);
      return listed.get(id);
    },
    academyPath: async (id) => {
      calls.push(`academy:${id}`);
      await Promise.resolve();
      return ours.get(id) ?? null;
    },
    allowed: (path) => {
      calls.push(`allowed:${path}`);
      return dubaiGrant(path);
    },
    seesAcademy,
  };
  return { reads, calls, theirs };
}

/** The shape of the reads, with the ids taken out: what a test could observe of the path. */
const shape = (calls: string[]) => calls.map((c) => c.split(":")[0] ?? "");

describe("resolveNamedNode", () => {
  const FOREIGN = "scp_their_dubai";
  const UNKNOWN = "scp_made_up";
  const SIBLING = "scp_riyadh";

  it("answers not_found for a foreign node, an unknown id and a hidden sibling alike", async () => {
    const w = world(false);
    expect(w.theirs.has(FOREIGN)).toBe(true);
    const answers = [];
    for (const id of [FOREIGN, UNKNOWN, SIBLING]) answers.push(await resolveNamedNode(id, w.reads));
    expect(answers).toEqual([{ kind: "not_found" }, { kind: "not_found" }, { kind: "not_found" }]);
  });

  it("gives the hidden sibling the same reads, in the same order, as foreign and unknown", async () => {
    const paths: string[][] = [];
    for (const id of [FOREIGN, UNKNOWN, SIBLING]) {
      const w = world(false);
      await resolveNamedNode(id, w.reads);
      paths.push(shape(w.calls));
    }
    // One academy lookup awaited before the context is even consulted, on every path.
    expect(paths[0]).toEqual(["academy", "shown"]);
    expect(paths[1]).toEqual(paths[0]);
    expect(paths[2]).toEqual(paths[0]);
  });

  it("answers permission_denied for a sibling only to a caller who sees the structure", async () => {
    const manager = world(true);
    expect(await resolveNamedNode(SIBLING, manager.reads)).toEqual({
      kind: "permission_denied",
      path: "acad.riyadh",
    });
    expect(await resolveNamedNode(FOREIGN, manager.reads)).toEqual({ kind: "not_found" });
    expect(await resolveNamedNode(UNKNOWN, manager.reads)).toEqual({ kind: "not_found" });
  });

  it("still does the academy lookup first for a listed node (no early answer)", async () => {
    const w = world(false);
    expect(await resolveNamedNode(dubai.id, w.reads)).toEqual({ kind: "node", node: dubai });
    expect(shape(w.calls)).toEqual(["academy", "shown", "allowed"]);
    const up = world(false);
    expect(await resolveNamedNode(root.id, up.reads)).toEqual({
      kind: "permission_denied",
      path: "acad",
    });
    expect(shape(up.calls)).toEqual(["academy", "shown", "allowed"]);
  });

  it("reads only: an answer never comes with a write", async () => {
    // The reads are the only effects resolveNamedNode can have; none of them writes.
    const w = world(true);
    for (const id of [FOREIGN, UNKNOWN, SIBLING, dubai.id, root.id])
      await resolveNamedNode(id, w.reads);
    expect(w.calls.every((c) => /^(shown|academy|allowed):/.test(c))).toBe(true);
  });
});
