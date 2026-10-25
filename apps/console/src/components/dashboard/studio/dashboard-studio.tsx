import { useEffectiveSettings, useResetSetting, useSaveSetting } from "@academorix/api/react";
import {
  resolveDashboardLayout,
  resolveWidgetConfig,
  withDashboardLayout,
  type DashboardLayoutsValue,
  type DashboardWidgetInstance,
  type WidgetConfig,
  type WidgetSpan,
} from "@academorix/domain";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Bars, LayoutCellsLarge } from "@gravity-ui/icons";
import { Button, Checkbox } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState, type ReactNode } from "react";

import { OverlaySheet, ResourceDrawer } from "@/components/dashboard/drawer";
import { ViewSegment } from "@/components/dashboard/layout";
import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { RowsSkeleton } from "../ui";
import { EmptyState } from "@/components/platform/empty-state";

/*
 * Dashboard Studio (spec 051 §7, row 12.27): one framework for every dashboard — a registry
 * of widgets the caller may see, a three-column grid, and a right-side customiser (show / hide,
 * drag to reorder, width, and each widget's data settings such as a period). Layouts persist in
 * the `dashboard.layouts` setting: a member's own value, else the academy default, else the
 * coded default passed here. Which widgets exist is the caller's (role-aware) registry; the server still checks every read behind each widget.
 */

export interface DashboardWidget {
  /** Stable registry key, e.g. `academy.kpis` — stored in layouts, never renamed. */
  id: string;
  /** Translated name shown in the customiser. */
  label: string;
  /** Data settings the member may choose (e.g. the period a chart covers). */
  settings?: readonly DashboardWidgetSetting[];
  /** Gets the resolved config: every setting's stored choice, else its default. */
  render: (config: WidgetConfig) => ReactNode;
}

export interface DashboardWidgetSetting {
  /** Stable config key, e.g. `period` — stored in layouts, never renamed. */
  key: string;
  /** Translated accessible name of the choice control, e.g. "Period of Attendance". */
  label: string;
  default: string;
  choices: readonly { id: string; label: string }[];
}

const KEY = "dashboard.layouts";

const SPAN_CLASS: Record<WidgetSpan, string> = {
  1: "",
  2: "lg:col-span-2",
  3: "lg:col-span-3",
};

export function DashboardStudio({
  dashboardId,
  widgets,
  defaults,
  header,
  children,
}: {
  dashboardId: string;
  /** Only the widgets this caller may see. */
  widgets: readonly DashboardWidget[];
  defaults: readonly DashboardWidgetInstance[];
  /** The page header, given the "Customize" control to place in its actions. */
  header: (customize: ReactNode) => ReactNode;
  /** Fixed content between the header and the grid (first-run cards). */
  children?: ReactNode;
}) {
  const t = useT();
  const user = useEffectiveSettings("user");
  const [open, setOpen] = useState(false);
  const entry = user.data?.entries.find((e) => e.key === KEY);
  const byId = useMemo(() => new Map(widgets.map((w) => [w.id, w])), [widgets]);
  const shown = useMemo(
    () =>
      resolveDashboardLayout(
        [entry?.value, entry?.inherited],
        dashboardId,
        new Set(byId.keys()),
        defaults,
      ),
    [entry?.value, entry?.inherited, dashboardId, byId, defaults],
  );

  const customize = (
    <>
      <Button size="sm" variant="secondary" onPress={() => setOpen(true)}>
        <LayoutCellsLarge aria-hidden className="size-4" />
        {t("console.studio.customize")}
      </Button>
      <OverlaySheet
        ariaLabel={t("console.studio.customize")}
        isOpen={open}
        size="md"
        onOpenChange={setOpen}
      >
        {open ? (
          <Customizer
            dashboardId={dashboardId}
            shown={shown}
            userValue={entry?.overridden ? entry.value : null}
            userVersion={entry?.overridden ? entry.rowVersion : undefined}
            widgets={widgets}
            onDone={() => setOpen(false)}
          />
        ) : null}
      </OverlaySheet>
    </>
  );

  return (
    <div className="space-y-6">
      {header(customize)}
      {children}
      {user.isPending ? (
        <RowsSkeleton rows={4} />
      ) : shown.length ? (
        <div className="grid gap-4 lg:grid-cols-3 lg:items-start">
          {shown.map((w) => (
            <div key={w.id} className={clsx("min-w-0", SPAN_CLASS[w.span])}>
              {byId
                .get(w.id)!
                .render(resolveWidgetConfig(w.config, byId.get(w.id)!.settings ?? []))}
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          illustration="empty-schedule"
          title={t("console.studio.empty.title")}
          why={t("console.studio.empty.body")}
        />
      )}
    </div>
  );
}

interface Draft extends DashboardWidgetInstance {
  visible: boolean;
}

function Customizer({
  dashboardId,
  widgets,
  shown,
  userValue,
  userVersion,
  onDone,
}: {
  dashboardId: string;
  widgets: readonly DashboardWidget[];
  shown: readonly DashboardWidgetInstance[];
  userValue: unknown;
  userVersion: number | undefined;
  onDone: () => void;
}) {
  const t = useT();
  // Read only while the customiser is open: whether this member may set the academy default.
  const tenant = useEffectiveSettings("tenant");
  const tenantEntry = tenant.data?.entries.find((e) => e.key === KEY);
  const save = useSaveSetting();
  const reset = useResetSetting();
  // Shown widgets first, in order; the rest after, hidden, at a sensible width.
  const [draft, setDraft] = useState<Draft[]>(() => [
    ...shown.map((w) => ({ ...w, visible: true })),
    ...widgets
      .filter((w) => !shown.some((s) => s.id === w.id))
      .map((w) => ({ id: w.id, span: 1 as WidgetSpan, visible: false })),
  ]);
  const labelOf = (id: unknown) => widgets.find((w) => w.id === id)?.label ?? String(id);
  const layout = draft
    .filter((d) => d.visible)
    .map(({ id, span, config }) => ({ id, span, config }));
  const hasOwn = !!userValue && !!(userValue as DashboardLayoutsValue).dashboards?.[dashboardId];

  const write = (
    scope: "user" | "tenant",
    value: DashboardLayoutsValue,
    expectedVersion: number | undefined,
    done: string,
  ) =>
    save.mutate(
      { scope, key: KEY, value, expectedVersion },
      {
        onSuccess: () => {
          notify.success(done);
          onDone();
        },
        onError: (e) => notify.apiError(e),
      },
    );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    setDraft((d) =>
      arrayMove(
        d,
        d.findIndex((x) => x.id === active.id),
        d.findIndex((x) => x.id === over.id),
      ),
    );
  };
  const accessibility = {
    screenReaderInstructions: { draggable: t("console.studio.dnd.instructions") },
    announcements: {
      onDragStart: ({ active }: { active: { id: unknown } }) =>
        t("console.studio.dnd.pickedUp", { widget: labelOf(active.id) }),
      onDragOver: ({ active, over }: { active: { id: unknown }; over: { id: unknown } | null }) =>
        over
          ? t("console.studio.dnd.moved", { widget: labelOf(active.id), over: labelOf(over.id) })
          : undefined,
      onDragEnd: ({ active, over }: { active: { id: unknown }; over: { id: unknown } | null }) =>
        over
          ? t("console.studio.dnd.dropped", { widget: labelOf(active.id), over: labelOf(over.id) })
          : t("console.studio.dnd.cancelled", { widget: labelOf(active.id) }),
      onDragCancel: ({ active }: { active: { id: unknown } }) =>
        t("console.studio.dnd.cancelled", { widget: labelOf(active.id) }),
    },
  };

  return (
    <ResourceDrawer
      subtitle={t("console.studio.hint")}
      primary={{
        label: t("console.studio.saveMine"),
        isPending: save.isPending,
        onPress: () =>
          write(
            "user",
            withDashboardLayout(userValue, dashboardId, layout),
            userVersion,
            t("console.studio.saved"),
          ),
      }}
      secondary={[
        ...(tenantEntry?.editable
          ? [
              {
                label: t("console.studio.saveAcademy"),
                onPress: () =>
                  write(
                    "tenant",
                    withDashboardLayout(
                      tenantEntry.overridden ? tenantEntry.value : null,
                      dashboardId,
                      layout,
                    ),
                    tenantEntry.overridden ? tenantEntry.rowVersion : undefined,
                    t("console.studio.savedAcademy"),
                  ),
              },
            ]
          : []),
        ...(hasOwn
          ? [
              {
                label: t("console.studio.useDefault"),
                // Last override gone: clear the setting, never store an empty { dashboards: {} } (#43).
                onPress: () => {
                  const next = withDashboardLayout(userValue, dashboardId, null);
                  if (Object.keys(next.dashboards).length)
                    return write("user", next, userVersion, t("console.studio.reset"));
                  reset.mutate(
                    { scope: "user", key: KEY, expectedVersion: userVersion },
                    {
                      onSuccess: () => {
                        notify.success(t("console.studio.reset"));
                        onDone();
                      },
                      onError: (e) => notify.apiError(e),
                    },
                  );
                },
              },
            ]
          : []),
      ]}
      title={t("console.studio.customize")}
    >
      <h3 className="type-label">{t("console.studio.widgets")}</h3>
      <DndContext
        accessibility={accessibility}
        collisionDetection={closestCenter}
        sensors={sensors}
        onDragEnd={onDragEnd}
      >
        <SortableContext items={draft.map((d) => d.id)} strategy={verticalListSortingStrategy}>
          <ul aria-label={t("console.studio.widgets")} className="space-y-1">
            {draft.map((d) => (
              <Row
                key={d.id}
                item={d}
                label={labelOf(d.id)}
                settings={widgets.find((w) => w.id === d.id)?.settings ?? []}
                onChange={(next) =>
                  setDraft((all) => all.map((x) => (x.id === d.id ? { ...x, ...next } : x)))
                }
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
    </ResourceDrawer>
  );
}

function Row({
  item,
  label,
  settings,
  onChange,
}: {
  item: Draft;
  label: string;
  settings: readonly DashboardWidgetSetting[];
  onChange: (next: Partial<Draft>) => void;
}) {
  const t = useT();
  const s = useSortable({ id: item.id });
  return (
    <li
      ref={s.setNodeRef}
      className={clsx(
        "flex flex-wrap items-center gap-2 rounded-md bg-surface px-1 py-1",
        s.isDragging && "relative z-10 shadow-overlay",
      )}
      style={{ transform: CSS.Transform.toString(s.transform), transition: s.transition }}
    >
      <button
        ref={s.setActivatorNodeRef}
        aria-label={t("console.studio.drag", { widget: label })}
        className="flex size-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-sm text-muted outline-none hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus"
        type="button"
        {...s.attributes}
        {...s.listeners}
      >
        <Bars aria-hidden className="size-4" />
      </button>
      <Checkbox
        aria-label={t("console.studio.show", { widget: label })}
        isSelected={item.visible}
        variant="secondary"
        onChange={(visible) => onChange({ visible })}
      >
        <Checkbox.Content>
          <Checkbox.Control>
            <Checkbox.Indicator />
          </Checkbox.Control>
        </Checkbox.Content>
      </Checkbox>
      <span className="min-w-0 flex-1 truncate text-sm">{label}</span>
      <ViewSegment<`${WidgetSpan}`>
        ariaLabel={t("console.studio.width", { widget: label })}
        options={(["1", "2", "3"] as const).map((id) => ({
          id,
          label: t(`console.studio.span.${id}`),
        }))}
        size="sm"
        value={`${item.span}`}
        onChange={(v) => onChange({ span: Number(v) as WidgetSpan })}
      />
      {item.visible && settings.length ? (
        <div className="flex w-full flex-wrap gap-2 ps-10">
          {settings.map((st) => (
            <ViewSegment<string>
              key={st.key}
              ariaLabel={st.label}
              options={st.choices}
              size="sm"
              value={resolveWidgetConfig(item.config, [st])[st.key]!}
              onChange={(v) => onChange({ config: { ...item.config, [st.key]: v } })}
            />
          ))}
        </div>
      ) : null}
    </li>
  );
}
