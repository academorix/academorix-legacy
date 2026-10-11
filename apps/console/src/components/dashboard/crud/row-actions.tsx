import { Archive, Copy, Eye, Pencil } from "@gravity-ui/icons";

import type { useT } from "@/lib/i18n";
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
    t: ReturnType<typeof useT>;
    /** Module for duplicate/archive when it differs from the resource's. */
    module?: ModuleId;
    /** The caller can't write: keep only "View". */
    readOnly?: boolean;
  },
): RowAction<T>[] {
  const m = opts.module ?? resource.module;
  const remove = resource.remove;
  const view: RowAction<T> = {
    id: "view",
    label: opts.t("console.row.view"),
    icon: <Eye aria-hidden className="size-4" />,
    onAction: opts.onView,
    availableIn: m,
  };
  if (opts.readOnly) return [view];
  return [
    view,
    {
      id: "edit",
      label: opts.t("console.row.edit"),
      icon: <Pencil aria-hidden className="size-4" />,
      onAction: resource.can.update ? opts.onEdit : undefined,
      availableIn: m,
    },
    {
      id: "duplicate",
      label: opts.t("console.row.duplicate"),
      icon: <Copy aria-hidden className="size-4" />,
      onAction: resource.can.create ? opts.onDuplicate : undefined,
      availableIn: m,
    },
    {
      id: "archive",
      label: opts.t("console.row.archive"),
      tone: "danger",
      icon: <Archive aria-hidden className="size-4" />,
      onAction: remove ? (row: T) => remove(row) : undefined,
      availableIn: m,
      confirm: (row) => ({
        title: opts.t("console.row.archiveTitle", { name: opts.label(row) }),
        body: opts.t("console.row.archiveBody"),
        confirmLabel: opts.t("console.row.archive"),
      }),
    },
  ];
}
