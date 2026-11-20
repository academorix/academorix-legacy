import { Sidebar } from "@heroui-pro/react/sidebar";
import type { JSX } from "react";

import { GroupedRail } from "./grouped-rail";
import { RailFoot } from "./rail-foot";
import { RailHead } from "./rail-head";
import type { RailBodyProps } from "./rail-body";

/** The Grouped style's whole rail (R1-04): head, the three labels with their sections, foot. Its own chunk. */
export function GroupedBody({ folded, inSettings }: RailBodyProps): JSX.Element {
  return (
    <>
      <Sidebar.Header className="titlebar-pad-top px-1.5 pt-2 pb-2">
        <RailHead folded={folded} />
      </Sidebar.Header>
      <Sidebar.Content className="px-1.5">
        <Sidebar.Group className="py-1">
          <GroupedRail folded={folded} />
        </Sidebar.Group>
      </Sidebar.Content>
      <Sidebar.Footer className="px-1.5 pb-2">
        <RailFoot currentSettings={inSettings} folded={folded} />
      </Sidebar.Footer>
    </>
  );
}
