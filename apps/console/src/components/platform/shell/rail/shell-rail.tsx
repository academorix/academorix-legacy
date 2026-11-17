import { Sidebar, useSidebar } from "@heroui-pro/react/sidebar";
import type { JSX } from "react";
import { useLocation } from "react-router";

import { currentNavItem, sectionOf } from "@/components/dashboard/nav";

import { GroupedRail } from "./grouped-rail";
import { RailFoot } from "./rail-foot";
import { RailHead } from "./rail-head";

/**
 * The console's rail in the Grouped style (R1-04): the head (academy switcher, compose pencil, search),
 * the three labels with their sections and pages, and the foot (settings, account, "Powered by").
 * The frame mounts it as the `sidebar` of Pro's AppLayout; it reads the open or folded state from the
 * sidebar it sits in, so it needs no props.
 */
export function ShellRail(): JSX.Element {
  const { isOpen, isMobile } = useSidebar();
  const folded = !isOpen && !isMobile;
  const { pathname, search } = useLocation();
  const current = currentNavItem(pathname, search);
  const inSettings = current ? sectionOf(current.id)?.id === "settings" : false;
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
