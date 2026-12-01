import { createElement, type ComponentType } from "react";

import type { ContextMenuAction } from "@/components/platform/context-menu";

/*
 * People 360 header right-click menu (backlog 3D.17): the same actions as the ••• menu. A
 * blocked action is left out here — the ••• menu shows it disabled with its reason, so nothing
 * is reachable only by right-click and nothing is offered that would only fail.
 */

export interface MenuSource {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  danger?: boolean;
  blockedReason?: string;
}

export function person360ContextActions(actions: readonly MenuSource[]): ContextMenuAction[] {
  return actions
    .filter((a) => !a.blockedReason)
    .map((a) => ({
      id: a.id,
      label: a.label,
      icon: createElement(a.icon, { "aria-hidden": true, className: "size-4" }),
      ...(a.danger ? { tone: "danger" as const } : {}),
    }));
}
