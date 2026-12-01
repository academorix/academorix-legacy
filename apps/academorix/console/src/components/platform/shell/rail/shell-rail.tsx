import { Sidebar, useSidebar } from "@heroui-pro/react/sidebar";
import { lazy, Suspense, type JSX } from "react";
import { useLocation } from "react-router";

import { currentNavItem, sectionOf } from "@/components/dashboard/nav";

import { usePreferences } from "#components/platform/preferences";

import { RailHead } from "./rail-head";
import { readRailStyle, type RailStyle } from "./rail-model";

/*
 * The console's rail (R1-04, R1-04a). One model (`rail-model.ts`), three renderers chosen by the person's
 * `appearance.navigation` setting: Grouped (default), Two-level, Workspace. Each style is its own chunk,
 * so a person loads only the one they chose. The frame mounts this as the `sidebar` of Pro's AppLayout;
 * it reads the open or folded state from the sidebar it sits in, so it needs no props.
 */

const GroupedBody = lazy(() => import("./grouped-body").then((m) => ({ default: m.GroupedBody })));
const TwoLevelRail = lazy(() =>
  import("./two-level-rail").then((m) => ({ default: m.TwoLevelRail })),
);
const WorkspaceRail = lazy(() =>
  import("./workspace-rail").then((m) => ({ default: m.WorkspaceRail })),
);

const STYLES = {
  grouped: GroupedBody,
  "two-level": TwoLevelRail,
  workspace: WorkspaceRail,
} satisfies Record<RailStyle, unknown>;

export function ShellRail(): JSX.Element {
  const { isOpen, isMobile } = useSidebar();
  const folded = !isOpen && !isMobile;
  const { pathname, search } = useLocation();
  const current = currentNavItem(pathname, search);
  const inSettings = current ? sectionOf(current.id)?.id === "settings" : false;
  const { prefs } = usePreferences();
  const Body = STYLES[readRailStyle(prefs.navigation)];
  return (
    <Suspense
      fallback={
        <>
          <Sidebar.Header className="titlebar-pad-top px-1.5 pt-2 pb-2">
            <RailHead folded={folded} />
          </Sidebar.Header>
          <Sidebar.Content className="px-1.5">{null}</Sidebar.Content>
        </>
      }
    >
      <Body folded={folded} inSettings={inSettings} />
    </Suspense>
  );
}
