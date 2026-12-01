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
import {
  ArrowRight,
  ArrowRotateLeft,
  Bars,
  Display,
  Ellipsis,
  Eye,
  LayoutCellsLarge,
} from "@gravity-ui/icons";
import { Button, Checkbox, Dropdown, Label } from "@heroui/react";
import { clsx } from "clsx";
import { DRAG_HANDLE_DRAGGING, DRAG_HANDLE_STATES } from "@/components/platform/drag-handle";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { OverlaySheet, ResourceDrawer } from "@/components/dashboard/drawer";
import { ViewSegment } from "@/components/dashboard/layout";
import { notify } from "@/components/platform/notify";
import { SheetMenu, useSheetOverlays } from "@/components/platform/responsive-menu";
import { PhoneSheet } from "@/components/platform/shell/phone-sheet";
import { useHolds } from "@/functions/access.function";
import { useT } from "@/components/i18n/i18n";

import { RowsSkeleton } from "../ui";
import { EmptyState } from "@/components/platform/empty-state";
import {
  BackToMyHome,
  RoleHomeBand,
  RolePicker,
  WidgetNoAccess,
  useFirstRunDecision,
  useRoleHome,
} from "./role-home";
import { DashboardKiosk } from "./dashboard-kiosk";
import { ShareDashboardDialog } from "./dashboard-share";
import {
  studioMenuItem,
  studioMenuItems,
  type DashboardLink,
  type StudioMenuItem,
} from "./header-menu-model";
import type { FirstRunCard } from "./first-run-model";
import { kioskLayout } from "./kiosk-model";
import { widgetsWithoutAccess } from "./role-home-model";

export type { DashboardLink } from "./header-menu-model";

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
  /**
   * The permission its reads need. A person without it sees "your role cannot see this" in its
   * place (never a failed tile) and is not offered it in the customiser. The server still checks.
   */
  permission?: string;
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
  links = [],
  firstRun = [],
}: {
  dashboardId: string;
  /** Only the widgets this caller may see. */
  widgets: readonly DashboardWidget[];
  defaults: readonly DashboardWidgetInstance[];
  /**
   * The page header, given the dashboard's controls to place at the end of its actions: the role
   * picker, "Back to my home", "Customise dashboard" and the `•••` menu holding the rest.
   */
  header: (customize: ReactNode) => ReactNode;
  /** Pages this dashboard leads to (its own page, Reports & exports): rows of the `•••` menu, never bare text links among the buttons. */
  links?: readonly DashboardLink[];
  /**
   * First-run cards between the band and the grid, in order. Each is decided once, when the body
   * first paints (`first-run-model.ts`): their reads are waited for with the role home's boot.
   */
  firstRun?: readonly FirstRunCard[];
}) {
  const t = useT();
  const home = useRoleHome();
  const holds = useHolds();
  const user = useEffectiveSettings("user");
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [kiosk, setKiosk] = useState(false);
  const [share, setShare] = useState(false);
  const entry = user.data?.entries.find((e) => e.key === KEY);
  const byId = useMemo(() => new Map(widgets.map((w) => [w.id, w])), [widgets]);
  // Another role's starting layout: the academy default, else the built-in one. Never this
  // person's own layout, which stays as it is.
  const preview = !!home?.preview;
  const shown = useMemo(
    () =>
      resolveDashboardLayout(
        [preview ? undefined : entry?.value, entry?.inherited],
        dashboardId,
        new Set(byId.keys()),
        defaults,
      ),
    [preview, entry?.value, entry?.inherited, dashboardId, byId, defaults],
  );
  const denied = useMemo(
    () => new Set(widgetsWithoutAccess(shown, widgets, (p) => holds(p as never))),
    [shown, widgets, holds],
  );
  const allowed = useMemo(
    () => widgets.filter((w) => !w.permission || holds(w.permission as never)),
    [widgets, holds],
  );
  const hasOwnLayout =
    !preview &&
    !!entry?.overridden &&
    !!(entry.value as DashboardLayoutsValue | undefined)?.dashboards?.[dashboardId];
  const resetOwn = useLayoutReset(
    dashboardId,
    entry?.overridden ? entry.value : null,
    entry?.overridden ? entry.rowVersion : undefined,
  );

  const renderGrid = (list: readonly DashboardWidgetInstance[]) => (
    <div className="grid gap-4 lg:grid-cols-3 lg:items-start">
      {list.map((w) => (
        <div key={w.id} className={clsx("min-w-0", SPAN_CLASS[w.span])}>
          {denied.has(w.id) ? (
            <WidgetNoAccess label={byId.get(w.id)!.label} />
          ) : (
            byId.get(w.id)!.render(resolveWidgetConfig(w.config, byId.get(w.id)!.settings ?? []))
          )}
        </div>
      ))}
    </div>
  );

  const menu = studioMenuItems({
    links,
    canShare: !!home?.canPick,
    canReset: !!home && hasOwnLayout,
  });
  const runMenu = (item: StudioMenuItem) => {
    if (item.type === "link") void navigate(item.link.to);
    else if (item.action === "share") setShare(true);
    else if (item.action === "kiosk") setKiosk(true);
    else if (!resetOwn.isPending) resetOwn.run();
  };

  const customize = (
    <>
      <RolePicker />
      <BackToMyHome />
      <Button size="sm" variant="secondary" onPress={() => setOpen(true)}>
        <LayoutCellsLarge aria-hidden className="size-4" />
        {t("console.studio.customize")}
      </Button>
      <StudioMoreMenu items={menu} onAction={runMenu} />
      {home?.canPick ? (
        <ShareDashboardDialog
          dashboardTitle={t("console.studio.kiosk.title")}
          isOpen={share}
          onOpenChange={setShare}
        />
      ) : null}
      <DashboardKiosk
        isOpen={kiosk}
        title={t("console.studio.kiosk.title")}
        onClose={() => setKiosk(false)}
      >
        {renderGrid(kioskLayout(shown, widgets, (p) => holds(p as never)))}
      </DashboardKiosk>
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
            tenantOnly={preview}
            widgets={allowed}
            onDone={() => setOpen(false)}
          />
        ) : null}
      </OverlaySheet>
    </>
  );

  // The body waits (briefly) for what decides its shape: set-up mode and the Today card (the role
  // home's boot), the first-run cards and the person's layout, all within the one boot wait. The
  // cards are decided at that moment and kept, so nothing painted moves after.
  const cards = useFirstRunDecision(firstRun, !user.isPending);
  if (!cards)
    return (
      <div className="space-y-6">
        {header(customize)}
        <RowsSkeleton rows={4} />
      </div>
    );
  return (
    <div className="space-y-6">
      {header(customize)}
      <RoleHomeBand />
      {firstRun
        .filter((c) => cards[c.id])
        .map((c) => (
          <Fragment key={c.id}>{c.render()}</Fragment>
        ))}
      {/* Only when the wait ran out before the person's layout answered: the grid is the last
          thing on the page, so its skeleton giving way moves nothing painted. */}
      {user.isPending ? (
        <RowsSkeleton rows={4} />
      ) : shown.length ? (
        renderGrid(shown)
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

/**
 * "Reset to my role's layout": removes this person's own layout for the dashboard, so the academy
 * default (else the built-in starting layout) shows again. Says so, and Undo puts theirs back.
 */
function useLayoutReset(dashboardId: string, userValue: unknown, userVersion: number | undefined) {
  const t = useT();
  const save = useSaveSetting();
  const reset = useResetSetting();
  const done = (onDone?: () => void) => (saved: { overridden: boolean; rowVersion: number }) => {
    notify.success(t("console.home.resetDone"), {
      undo: {
        label: t("console.home.undoA11y"),
        onUndo: () =>
          save.mutate(
            {
              scope: "user",
              key: KEY,
              value: userValue,
              expectedVersion: saved.overridden ? saved.rowVersion : undefined,
            },
            { onError: (e) => notify.apiError(e) },
          ),
      },
    });
    onDone?.();
  };
  return {
    isPending: save.isPending || reset.isPending,
    run: (onDone?: () => void) => {
      // Last override gone: clear the setting, never store an empty { dashboards: {} } (#43).
      const next = withDashboardLayout(userValue, dashboardId, null);
      const opts = { onSuccess: done(onDone), onError: (e: unknown) => notify.apiError(e) };
      if (Object.keys(next.dashboards).length)
        return save.mutate(
          { scope: "user", key: KEY, value: next, expectedVersion: userVersion },
          opts,
        );
      reset.mutate({ scope: "user", key: KEY, expectedVersion: userVersion }, opts);
    },
  };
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
  tenantOnly,
  onDone,
}: {
  dashboardId: string;
  widgets: readonly DashboardWidget[];
  shown: readonly DashboardWidgetInstance[];
  userValue: unknown;
  userVersion: number | undefined;
  /** Another role's layout: only the academy default can be saved (R1-44); this person's own is left alone. */
  tenantOnly?: boolean;
  onDone: () => void;
}) {
  const t = useT();
  // Read only while the customiser is open: whether this member may set the academy default.
  const tenant = useEffectiveSettings("tenant");
  const tenantEntry = tenant.data?.entries.find((e) => e.key === KEY);
  const save = useSaveSetting();
  const resetOwn = useLayoutReset(dashboardId, userValue, userVersion);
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

  const saveAcademy = tenantEntry?.editable
    ? () =>
        write(
          "tenant",
          withDashboardLayout(
            tenantEntry.overridden ? tenantEntry.value : null,
            dashboardId,
            layout,
          ),
          tenantEntry.overridden ? tenantEntry.rowVersion : undefined,
          t("console.studio.savedAcademy"),
        )
    : null;

  return (
    <ResourceDrawer
      subtitle={tenantOnly ? t("console.home.defaultHint") : t("console.studio.hint")}
      primary={
        tenantOnly
          ? {
              label: t("console.studio.saveAcademy"),
              isPending: save.isPending,
              isDisabled: !saveAcademy,
              onPress: () => saveAcademy?.(),
            }
          : {
              label: t("console.studio.saveMine"),
              isPending: save.isPending,
              onPress: () =>
                write(
                  "user",
                  withDashboardLayout(userValue, dashboardId, layout),
                  userVersion,
                  t("console.studio.saved"),
                ),
            }
      }
      secondary={
        tenantOnly
          ? []
          : [
              ...(saveAcademy
                ? [{ label: t("console.studio.saveAcademy"), onPress: saveAcademy }]
                : []),
              ...(hasOwn
                ? [
                    {
                      label: t("console.studio.useDefault"),
                      onPress: () => resetOwn.run(onDone),
                    },
                  ]
                : []),
            ]
      }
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
  const {
    attributes,
    isDragging,
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
  } = useSortable({ id: item.id });
  return (
    <li
      ref={setNodeRef}
      className={clsx(
        "flex flex-wrap items-center gap-2 rounded-surface bg-surface px-1 py-1",
        isDragging && "relative z-10 shadow-overlay",
      )}
      style={{ transform: CSS.Transform.toString(transform), transition: transition }}
    >
      <button
        ref={setActivatorNodeRef}
        aria-label={t("console.studio.drag", { widget: label })}
        className={clsx(
          "flex size-8 shrink-0 items-center justify-center",
          DRAG_HANDLE_STATES,
          isDragging && DRAG_HANDLE_DRAGGING,
        )}
        type="button"
        {...attributes}
        {...listeners}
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
      <span className="min-w-0 flex-1 truncate type-small">{label}</span>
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

/**
 * The dashboard header's `•••` menu (ui.md 5g.4): the pages the dashboard leads to, Share by role,
 * Kiosk and Reset to my role's layout, so the header keeps one row of like buttons. A phone gets
 * the same rows as a sheet (R1-15). The trigger is an icon button with its accessible name.
 */
function StudioMoreMenu({
  items,
  onAction,
}: {
  items: readonly StudioMenuItem[];
  onAction: (item: StudioMenuItem) => void;
}) {
  const t = useT();
  const sheet = useSheetOverlays();
  const [open, setOpen] = useState(false);
  const label = t("console.studio.moreActions");
  const rows = items.map((item) => ({ id: item.id, ...studioMenuRow(item, t) }));
  const run = (key: string) => {
    const item = studioMenuItem(items, key);
    if (item) onAction(item);
  };
  if (items.length === 0) return null;
  const trigger = (onPress?: () => void) => (
    <Button
      isIconOnly
      aria-label={label}
      className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9"
      size="sm"
      variant="secondary"
      onPress={onPress}
    >
      <Ellipsis aria-hidden className="size-4" />
    </Button>
  );
  if (sheet)
    return (
      <>
        {trigger(() => setOpen(true))}
        <PhoneSheet
          ariaLabel={label}
          isOpen={open}
          testId="studio-more-sheet"
          onOpenChange={setOpen}
        >
          <SheetMenu
            items={rows}
            label={label}
            onAction={(id) => {
              setOpen(false);
              run(id);
            }}
          />
        </PhoneSheet>
      </>
    );
  return (
    <Dropdown>
      {trigger()}
      <Dropdown.Popover className="min-w-[220px]" placement="bottom end">
        <Dropdown.Menu aria-label={label} onAction={(key) => run(String(key))}>
          {rows.map((r) => (
            <Dropdown.Item key={r.id} id={r.id} textValue={r.label}>
              <span className="flex size-4 shrink-0 items-center">{r.icon}</span>
              <Label>{r.label}</Label>
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

/** A menu row's words and icon; a row that navigates carries the arrow (ui.md "Action links"). */
function studioMenuRow(
  item: StudioMenuItem,
  t: ReturnType<typeof useT>,
): { label: string; icon: ReactNode } {
  if (item.type === "link")
    return {
      label: item.link.label,
      icon: <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />,
    };
  if (item.action === "share")
    return {
      label: t("console.studio.shareRole.open"),
      icon: <Eye aria-hidden className="size-4" />,
    };
  if (item.action === "kiosk")
    return {
      label: t("console.studio.kiosk.open"),
      icon: <Display aria-hidden className="size-4" />,
    };
  return {
    label: t("console.home.reset"),
    icon: <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />,
  };
}
