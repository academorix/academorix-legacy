import { useDeleteSavedWidget, useSavedWidgets } from "@academorix/api/react";
import type { SavedWidgetWire } from "@academorix/domain";
import { Pencil, Plus, TrashBin } from "@gravity-ui/icons";
import { Button, Skeleton } from "@heroui/react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { ConfirmDialog } from "@/components/dashboard/crud/confirm-dialog";
import {
  EmptyState,
  ErrorState,
  SummaryTable,
  notify,
  type SummaryColumn,
} from "@/components/platform";

import { useWhen } from "./keys-tab";
import { useWidgetT } from "./strings";

/*
 * The Widgets tab of /website/widgets (canvas EmbedKeys / EmbedUsage tab "Widgets"; study 03 §12):
 * the academy's saved widgets, each saved at "Save widget" in the set-up's last step. A row names
 * the widget, its look and how it opens, who saved it last and when; Edit opens the set-up at
 * /website/widgets/<id> with its choices, Delete asks first. The list, its limit and whether this
 * person may change it (`canManage`) are the server's answer (`GET /marketing/site/widgets`).
 */

export function SavedWidgetsTab() {
  const w = useWidgetT();
  const navigate = useNavigate();
  const when = useWhen();
  const q = useSavedWidgets();
  const remove = useDeleteSavedWidget();
  const [deleting, setDeleting] = useState<SavedWidgetWire | null>(null);

  if (q.isPending)
    return (
      <div aria-busy className="grid gap-2">
        <Skeleton className="h-12 w-full rounded-surface" />
        <Skeleton className="h-12 w-full rounded-surface" />
      </div>
    );
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const { widgets, canManage } = q.data;
  if (widgets.length === 0)
    return (
      <section
        aria-label={w("console.website.widgets.tab.widgets")}
        className="rounded-surface border border-separator bg-surface"
      >
        <EmptyState
          action={
            <Button variant="secondary" onPress={() => void navigate("new")}>
              <Plus aria-hidden className="size-4" />
              {w("console.website.widgets.add")}
            </Button>
          }
          illustration="academy"
          title={w("console.website.widgets.list.empty.title")}
          why={w("console.website.widgets.list.empty.why")}
        />
      </section>
    );

  return (
    <section className="grid gap-3">
      <SummaryTable
        caption={w("console.website.widgets.tab.widgets")}
        columns={savedWidgetColumns({
          w,
          when,
          canManage,
          onEdit: (id) => void navigate(id),
          onDelete: setDeleting,
        })}
        getRowId={(s) => s.id}
        rows={widgets}
      />
      <ConfirmDialog
        isOpen={deleting !== null}
        spec={
          deleting
            ? {
                title: w("console.website.widgets.list.deleteTitle", { name: deleting.name }),
                body: w("console.website.widgets.list.deleteBody"),
                confirmLabel: w("console.website.widgets.list.delete"),
                tone: "danger",
              }
            : null
        }
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await remove.mutateAsync({ id: deleting.id });
            notify.success(w("console.website.widgets.list.deleted", { name: deleting.name }));
            setDeleting(null);
          } catch (e) {
            notify.apiError(e);
          }
        }}
        onOpenChange={(open) => !open && setDeleting(null)}
      />
    </section>
  );
}

type SavedWidgetColumnContext = {
  w: ReturnType<typeof useWidgetT>;
  when: ReturnType<typeof useWhen>;
  canManage: boolean;
  onEdit: (id: string) => void;
  onDelete: (widget: SavedWidgetWire) => void;
};

/**
 * The table's columns. They are built here, outside the component, so a cell is a plain function the
 * table calls and not a component defined in a render; what a cell needs comes in as `context`.
 */
function savedWidgetColumns({
  w,
  when,
  canManage,
  onEdit,
  onDelete,
}: SavedWidgetColumnContext): SummaryColumn<SavedWidgetWire>[] {
  return [
    {
      id: "name",
      header: w("console.website.widgets.list.col.name"),
      cell: (s) => (
        <span className="flex flex-col gap-1">
          <b className="type-small font-semibold!">{s.name}</b>
          <span className="type-caption text-muted">
            {w(`console.website.widgets.kind.${s.widget}.name`)}
          </span>
        </span>
      ),
    },
    {
      id: "style",
      header: w("console.website.widgets.list.col.style"),
      cell: (s) => (
        <span className="type-small">
          {w(`console.website.widgets.look.${s.settings.look}.name`)}
          {" · "}
          {w(`console.website.widgets.mode.${s.settings.mode}.name`)}
        </span>
      ),
    },
    {
      id: "saved",
      header: w("console.website.widgets.list.col.saved"),
      cell: (s) => (
        <span className="type-small tabular-nums">
          {s.updatedBy
            ? w("console.website.widgets.list.savedBy", {
                when: when(s.updatedAt),
                name: s.updatedBy,
              })
            : when(s.updatedAt)}
        </span>
      ),
    },
    {
      id: "actions",
      header: <span className="sr-only">{w("console.website.widgets.list.col.actions")}</span>,
      align: "end",
      cell: (s) =>
        canManage ? (
          <span className="flex justify-end gap-2">
            <Button
              aria-label={w("console.website.widgets.list.editA11y", { name: s.name })}
              size="sm"
              variant="ghost"
              onPress={() => onEdit(s.id)}
            >
              <Pencil aria-hidden className="size-4" />
              {w("console.website.widgets.list.edit")}
            </Button>
            <Button
              aria-label={w("console.website.widgets.list.deleteA11y", { name: s.name })}
              size="sm"
              variant="danger-soft"
              onPress={() => onDelete(s)}
            >
              <TrashBin aria-hidden className="size-4" />
              {w("console.website.widgets.list.delete")}
            </Button>
          </span>
        ) : null,
    },
  ];
}
