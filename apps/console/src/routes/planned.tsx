import { useLocation } from "react-router";

import { navItemByHref } from "@/components/dashboard/nav";
import { PlannedModulePage } from "@/components/dashboard/planned-module";
import { EmptyNote, PageHeader } from "@/components/dashboard/ui";

/**
 * Every console route without its own page renders the planned-module scaffold for its
 * nav item. A module that ships adds a real route, which takes precedence.
 */
export function PlannedRoute() {
  const { pathname } = useLocation();
  const item = navItemByHref(pathname.replace(/\/$/, "") || "/");
  if (!item)
    return (
      <div className="space-y-6">
        <title>Not found · Academorix Console</title>
        <PageHeader title="Page not found" />
        <EmptyNote illustration="error" title="Nothing lives here">
          Use the sidebar or ⌘K to find a section.
        </EmptyNote>
      </div>
    );
  return (
    <>
      <title>{`${item.label} · Academorix Console`}</title>
      <PlannedModulePage id={item.id} />
    </>
  );
}
