import type { useT } from "@/lib/i18n";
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
    /** The UI translator (`useT()` of the calling component). */
    t: ReturnType<typeof useT>;
    /** Module for duplicate/archive when it differs from the resource's. */
    module?: ModuleId;
  },
): RowAction<T>[] {
  const { t } = opts;
  const m = opts.module ?? resource.module;
  const remove = resource.remove;
  return [
    {
      id: "view",
      label: t("console.athletes.views.view"),
      icon: <Eye aria-hidden className="size-4" />,
      onAction: opts.onView,
      availableIn: m,
    },
    {
      id: "edit",
      label: t("console.care.care.documents.edit"),
      icon: <Pencil aria-hidden className="size-4" />,
      onAction: resource.can.update ? opts.onEdit : undefined,
      availableIn: m,
    },
    {
      id: "duplicate",
      label: t("console.commerce.kit.disputeReason.duplicate"),
      icon: <Copy aria-hidden className="size-4" />,
      onAction: resource.can.create ? opts.onDuplicate : undefined,
      availableIn: m,
    },
    {
      id: "archive",
      label: t("console.athletes.statusAction.archive"),
      tone: "danger",
      icon: <Archive aria-hidden className="size-4" />,
      onAction: remove ? (row: T) => remove(row) : undefined,
      availableIn: m,
      confirm: (row) => ({
        title: t("console.table.archiveTitle", { name: opts.label(row) }),
        body: t("console.table.archiveBody"),
        confirmLabel: t("console.athletes.statusAction.archive"),
      }),
    },
  ];
}
