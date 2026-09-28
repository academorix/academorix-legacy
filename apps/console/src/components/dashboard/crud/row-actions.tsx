import { Archive, Copy, Eye, Pencil } from "@gravity-ui/icons";

import type { ModuleId } from "../nav";
import type { RowAction } from "./types";
import type { Resource } from "./use-resource";

/**
 * View / edit / duplicate / archive for a resource. Writes come from the resource's
 * handlers (or explicit overrides); anything missing renders "Available in M#".
 */
export function standardRowActions<T>(
  resource: Resource<T, never> | Resource<T>,
  opts: {
    onView?: (row: T) => void;
    onEdit?: (row: T) => void;
    onDuplicate?: (row: T) => void;
    label: (row: T) => string;
    /** Module for duplicate/archive when it differs from the resource's. */
    module?: ModuleId;
  },
): RowAction<T>[] {
  const m = opts.module ?? resource.module;
  const remove = resource.remove;
  return [
    {
      id: "view",
      label: "View",
      icon: <Eye aria-hidden className="size-4" />,
      onAction: opts.onView,
      availableIn: m,
    },
    {
      id: "edit",
      label: "Edit",
      icon: <Pencil aria-hidden className="size-4" />,
      onAction: resource.can.update ? opts.onEdit : undefined,
      availableIn: m,
    },
    {
      id: "duplicate",
      label: "Duplicate",
      icon: <Copy aria-hidden className="size-4" />,
      onAction: resource.can.create ? opts.onDuplicate : undefined,
      availableIn: m,
    },
    {
      id: "archive",
      label: "Archive",
      tone: "danger",
      icon: <Archive aria-hidden className="size-4" />,
      onAction: remove ? (row: T) => remove(row) : undefined,
      availableIn: m,
      confirm: (row) => ({
        title: `Archive ${opts.label(row)}?`,
        body: "Archived records leave active lists but keep their history. You can restore them later.",
        confirmLabel: "Archive",
      }),
    },
  ];
}
