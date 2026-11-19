import { Breadcrumbs } from "@heroui/react";
import { useLayoutEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useShellLayout } from "@/components/dashboard/layout/shell-layout";

/*
 * The console top bar's two slots for a work surface (rule W2 and W3): the place, once, as a
 * breadcrumb ("Website > Home"), and the surface's views as ONE segmented control right after it.
 * While a page that declares a breadcrumb is mounted the shell shows it in place of the one it
 * derives from the path, and puts the original back when the page unmounts. The slots render
 * through portals, so the declaring page keeps its own state and context (no copying of nodes
 * into shell state, no update loops).
 */

/** The declaration: either may be left out. */
export interface TopBarSlotsDeclaration {
  /** The place, as `WorkSurfaceBreadcrumb` or any node. */
  breadcrumb?: ReactNode;
  /** The surface's views: one segmented control (Register / Map; Now / Pickups / Issues). */
  views?: ReactNode;
}

/** Render this once in the work surface page; it puts the nodes in the top bar. */
export function TopBarSlots({ breadcrumb, views }: TopBarSlotsDeclaration) {
  const shell = useShellLayout();
  const declared = breadcrumb !== undefined && breadcrumb !== null && breadcrumb !== false;
  const setDeclared = shell?.setBreadcrumbDeclared;
  useLayoutEffect(() => {
    if (!declared) return;
    setDeclared?.(true);
    return () => setDeclared?.(false);
  }, [declared, setDeclared]);
  return (
    <>
      {declared && shell?.breadcrumbEl ? createPortal(breadcrumb, shell.breadcrumbEl) : null}
      {views && shell?.viewsEl ? createPortal(views, shell.viewsEl) : null}
    </>
  );
}

/**
 * The hook form: `const slots = useTopBarSlots({ breadcrumb, views })` and render `{slots}` once
 * in the page. It returns the portal element (a hook, so a page can declare the slots next to its
 * other chrome hooks); outside the console shell it renders nothing.
 */
export function useTopBarSlots(declaration: TopBarSlotsDeclaration): ReactNode {
  return <TopBarSlots {...declaration} />;
}

/** The place: parts in order, the last is the page ("Website", "Home"). The shell's own look. */
export function WorkSurfaceBreadcrumb({ parts }: { parts: readonly ReactNode[] }) {
  return (
    <Breadcrumbs className="min-w-0" data-testid="header-breadcrumb">
      {parts.map((part, i) => (
        <Breadcrumbs.Item key={i}>{part}</Breadcrumbs.Item>
      ))}
    </Breadcrumbs>
  );
}
