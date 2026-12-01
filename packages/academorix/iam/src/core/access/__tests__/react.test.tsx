import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { AcademorixGrant } from "../academy";
import { Can, IamProvider, useCan, useCanFn, useExplain } from "#core/react/index";

const NOW = new Date("2026-09-28T09:00:00Z");
const grants: AcademorixGrant[] = [
  { id: "c", subjectId: "usr_omar", role: "coach", scopePath: "elite.fc.jbr.u12" },
  { id: "d", subjectId: "usr_omar", role: "front_desk", scopePath: "elite.fc.jbr" },
];
const subject = { id: "usr_omar", teamIds: ["team_u12"] };
const own = { type: "event", id: "e1", scopePath: "elite.fc.jbr.u12", ownerIds: ["team_u12"] };
const foreign = { ...own, ownerIds: ["team_u14"] };

const render = (node: React.ReactNode, scopePath: string | null = null, who = subject) =>
  renderToStaticMarkup(
    <IamProvider grants={grants} now={NOW} scopePath={scopePath} subject={who}>
      {node}
    </IamProvider>,
  );

function Probe({ p, on }: { p: Parameters<typeof useCan>[0]; on?: Parameters<typeof useCan>[1] }) {
  return <>{String(useCan(p, on))}</>;
}

describe("React bindings", () => {
  it("useCan checks objects, the active scope, or anywhere", () => {
    expect(render(<Probe on={own} p="attendance.take" />)).toBe("true");
    expect(render(<Probe on={foreign} p="attendance.take" />)).toBe("false");
    expect(render(<Probe p="athletes.create" />)).toBe("true");
    expect(render(<Probe p="athletes.create" />, "elite.fc.marina")).toBe("false");
    expect(render(<Probe p="athletes.create" />, "elite.fc.jbr.u12")).toBe("true");
    expect(render(<Probe on={{ scopePath: "elite.other" }} p="athletes.create" />)).toBe("false");
  });

  it("fails closed without a provider or subject", () => {
    expect(renderToStaticMarkup(<Probe p="athletes.create" />)).toBe("false");
    expect(render(<Probe p="athletes.create" />, null, null as never)).toBe("false");
  });

  it("<Can> renders children or the fallback", () => {
    const ui = (
      <Can I="events.manage" fallback={<i>no</i>}>
        <b>yes</b>
      </Can>
    );
    expect(render(ui)).toBe("<i>no</i>");
    expect(render(<Can I="athletes.create">{() => <b>yes</b>}</Can>)).toBe("<b>yes</b>");
  });

  it("useCanFn and useExplain", () => {
    function Rows() {
      const can = useCanFn();
      const why = useExplain("attendance.take", foreign);
      return (
        <>
          {[own, foreign].map((o) => String(can("attendance.take", o))).join(",")}|{why?.summary}
        </>
      );
    }
    expect(render(<Rows />)).toBe("true,false|Denied: Coach allows this only for their own teams.");
  });
});
