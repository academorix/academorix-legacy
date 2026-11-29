import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { defineConditions, intersects, type IamSubject } from "../../core/conditions";
import type { Grant } from "../../core/grants";
import { createIam } from "../../core/iam";
import { definePermissions } from "../../core/permissions";
import { defineRoles } from "../../core/roles";
import { createIamReact } from "../index";

/*
 * The bindings on a small, made-up catalog — they pin the factory; a product's own package
 * tests its bound set.
 */

const catalog = definePermissions({
  "notes.read": { group: "Notes", label: "Read notes" },
  "notes.write": { group: "Notes", label: "Write notes" },
});

interface Subject extends IamSubject {
  teamIds?: readonly string[];
}

const conditions = defineConditions({
  "own-teams": {
    label: "their own teams",
    test: (s: Subject, o) => intersects(s.teamIds, o.ownerIds),
  },
});

const roles = defineRoles(catalog, conditions, {
  writer: {
    label: "Writer",
    permissions: ["notes.read", { permission: "notes.write", when: "own-teams" }],
  },
});

const iam = createIam({ permissions: catalog, roles, conditions });
const { IamProvider, useCan, useCanFn, useExplain, Can } = createIamReact(iam);

const NOW = new Date("2026-09-28T09:00:00Z");
const grants: Grant<"writer", "notes.read" | "notes.write", "own-teams">[] = [
  { id: "g", subjectId: "alice", role: "writer", scopePath: "org.a" },
];
const subject: Subject = { id: "alice", teamIds: ["team_a"] };
const own = { type: "note", id: "n1", scopePath: "org.a.x", ownerIds: ["team_a"] };
const foreign = { ...own, ownerIds: ["team_b"] };

const render = (node: React.ReactNode, scopePath: string | null = null, who = subject) =>
  renderToStaticMarkup(
    <IamProvider grants={grants} now={NOW} scopePath={scopePath} subject={who}>
      {node}
    </IamProvider>,
  );

function Probe({ p, on }: { p: Parameters<typeof useCan>[0]; on?: Parameters<typeof useCan>[1] }) {
  return <>{String(useCan(p, on))}</>;
}

describe("createIamReact", () => {
  it("useCan checks objects, the active scope, or anywhere", () => {
    expect(render(<Probe on={own} p="notes.write" />)).toBe("true");
    expect(render(<Probe on={foreign} p="notes.write" />)).toBe("false");
    expect(render(<Probe p="notes.read" />)).toBe("true");
    expect(render(<Probe p="notes.read" />, "org.b")).toBe("false");
    expect(render(<Probe p="notes.read" />, "org.a.x")).toBe("true");
    expect(render(<Probe on={{ scopePath: "org.b" }} p="notes.read" />)).toBe("false");
  });

  it("fails closed without a provider or subject", () => {
    expect(renderToStaticMarkup(<Probe p="notes.read" />)).toBe("false");
    expect(render(<Probe p="notes.read" />, null, null as never)).toBe("false");
  });

  it("<Can> renders children or the fallback", () => {
    const ui = (
      <Can I="notes.write" on={foreign} fallback={<i>no</i>}>
        <b>yes</b>
      </Can>
    );
    expect(render(ui)).toBe("<i>no</i>");
    expect(render(<Can I="notes.read">{() => <b>yes</b>}</Can>)).toBe("<b>yes</b>");
  });

  it("useCanFn and useExplain", () => {
    function Rows() {
      const can = useCanFn();
      const why = useExplain("notes.write", foreign);
      return (
        <>
          {[own, foreign].map((o) => String(can("notes.write", o))).join(",")}|
          {why?.allowed ? "allowed" : "denied"}
        </>
      );
    }
    expect(render(<Rows />)).toBe("true,false|denied");
  });
});
