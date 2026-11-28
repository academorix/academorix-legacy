import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { settings, tenancy } from "~encore/clients";

import { idem } from "../../lib/testing";
import { assertNodeWithinGrants } from "./read";
import { installTestDefinitions, provisionAcademy } from "./test-fixtures";

/*
 * ACA-2645: settings follow the header scope switcher, and the server re-checks that scope (AGENTS.md
 * rule 10). A branch manager granted on North names South (a sibling branch of the same academy):
 *   - a write or a reset there is refused (`permission_denied`): the key's permission is checked on
 *     South's path, which no grant of theirs covers;
 *   - a read there answers `not_found`, as another academy's node does, so nothing says South exists
 *     and none of its values reach them (a node above their grant stays readable: their own chain
 *     inherits it);
 *   - their own branch (and the team under it) still reads and writes as before.
 */

/** The error's code (`permission_denied`, `not_found` …), read without a type assertion. */
function codeOf(e: unknown): string {
  if (typeof e === "object" && e !== null && "code" in e && typeof e.code === "string")
    return e.code;
  return String(e);
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return codeOf(e);
  }
};

type Academy = Awaited<ReturnType<typeof provisionAcademy>>;
let A: Academy;
let southId: string;

beforeAll(async () => {
  installTestDefinitions();
  A = await provisionAcademy("sg");
  const south = await tenancy.saveScopeNode(
    {
      idempotencyKey: `test-${newPublicId("event")}`,
      type: "branch",
      parentId: A.rootScopeId,
      name: "South",
    },
    { authData: A.owner },
  );
  southId = south.id;
  // South has a value of its own, written by the owner (granted on the whole academy).
  await settings.putValue(
    { idempotencyKey: idem(), scope: `node:${southId}`, key: "zztest.node.ratio", value: 4 },
    { authData: A.owner },
  );
});

describe("a scope outside the caller's grants (ACA-2645)", () => {
  it("refuses a write and a reset at a sibling branch", async () => {
    expect(
      await code(
        settings.putValue(
          { idempotencyKey: idem(), scope: `node:${southId}`, key: "zztest.node.ratio", value: 9 },
          { authData: A.manager },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        settings.resetValue(
          { idempotencyKey: idem(), scope: `node:${southId}`, key: "zztest.node.ratio" },
          { authData: A.manager },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        settings.resetValueWithReason(
          { idempotencyKey: idem(), scope: `node:${southId}`, key: "zztest.node.ratio" },
          { authData: A.manager },
        ),
      ),
    ).toBe("permission_denied");
    // South's own value is untouched.
    const south = (
      await settings.effective({ scope: `node:${southId}` }, { authData: A.owner })
    ).entries.find((e) => e.key === "zztest.node.ratio");
    expect(south).toMatchObject({ value: 4, overridden: true });
  });

  it("answers not_found for a read of a sibling branch, the set and one key alike", async () => {
    expect(
      await code(settings.effective({ scope: `node:${southId}` }, { authData: A.manager })),
    ).toBe("not_found");
    expect(
      await code(
        settings.effectiveValue(
          { key: "zztest.node.ratio", scope: `node:${southId}` },
          { authData: A.manager },
        ),
      ),
    ).toBe("not_found");
    // A coach granted on a team under North reads North (its own chain inherits it), never South.
    expect(
      await code(settings.effective({ scope: `node:${A.branch.id}` }, { authData: A.coach })),
    ).toBe("ok");
    expect(
      await code(settings.effective({ scope: `node:${southId}` }, { authData: A.coach })),
    ).toBe("not_found");
  });

  it("keeps the caller's own branch and the team under it readable and writable", async () => {
    await settings.putValue(
      { idempotencyKey: idem(), scope: `node:${A.branch.id}`, key: "zztest.node.ratio", value: 7 },
      { authData: A.manager },
    );
    const team = (
      await settings.effective({ scope: `node:${A.team.id}` }, { authData: A.manager })
    ).entries.find((e) => e.key === "zztest.node.ratio");
    expect(team).toMatchObject({ value: 7, source: "node", sourceRef: A.branch.id });
    expect(
      (await settings.effective({ scope: `node:${A.team.id}` }, { authData: A.coach })).entries
        .length,
    ).toBeGreaterThan(0);
  });

  it("lists only the nodes under the caller's grants in the scope options", async () => {
    const items = (await settings.scopes({ authData: A.manager })).items;
    expect(items.map((s) => s.selector)).not.toContain(`node:${southId}`);
    expect(items.map((s) => s.selector)).toContain(`node:${A.branch.id}`);
  });
});

describe("assertNodeWithinGrants", () => {
  const north = { grantedPaths: ["root.north"] };
  const refused = (path: string) => {
    try {
      assertNodeWithinGrants(north, { scope: "node", nodeId: "scp_x" }, { scopePath: path });
      return "ok";
    } catch (e) {
      return codeOf(e);
    }
  };
  it("passes the granted node and anything below it", () => {
    expect(refused("root.north")).toBe("ok");
    expect(refused("root.north.u12")).toBe("ok");
  });
  it("passes a node above the grant: its values are already in the caller's chain", () => {
    expect(refused("root")).toBe("ok");
  });
  it("refuses a sibling or a cousin with not_found", () => {
    expect(refused("root.south")).toBe("not_found");
    expect(refused("root.south.u12")).toBe("not_found");
    expect(refused("root.northern")).toBe("not_found");
  });
  it("never applies to the academy or the member's own scope", () => {
    expect(() =>
      assertNodeWithinGrants(north, { scope: "tenant" }, { scopePath: null }),
    ).not.toThrow();
  });
});
