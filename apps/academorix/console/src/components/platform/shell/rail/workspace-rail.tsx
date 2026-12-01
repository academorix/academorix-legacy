import { useCoachToday, useFrontDeskToday, useNotificationCounts } from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/react";
import { CHANGELOG_PATH, WHATS_NEW_ID, whatsNewDue } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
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
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Bars, PinSlash } from "@gravity-ui/icons";
import { Button, Card, Skeleton } from "@heroui/react";
import { Sidebar } from "@heroui-pro/react/sidebar";
import { clsx } from "clsx";
import { DRAG_HANDLE_DRAGGING, DRAG_HANDLE_STATES } from "@/components/platform/drag-handle";
import { useEffect, useMemo, useState, type JSX, type ReactNode } from "react";
import { Link, useLocation } from "react-router";

import { formatTime } from "@/components/dashboard/format";
import { navItemById } from "@/components/dashboard/nav";
import { Pictogram } from "@/components/dashboard/pictogram";
import { useCanOpen, useIsTeamScoped } from "@/functions/access.function";
import { useI18n, useLabel, useT } from "@/components/i18n/i18n";
import { landingUrl } from "@/functions/landing.function";
import { useConsoleTours } from "@/components/walkthroughs/use-console-tours";

import { ExternalLink } from "../../external-link";
import { usePanelRegistered, usePanelSlot } from "../panel-slot";

import { GroupedRail } from "./grouped-rail";
import type { RailBodyProps } from "./rail-body";
import { usePinnedPages } from "./rail-data";
import { onNowSessions, pinnedRows, railPosition } from "./rail-model";
import { RailFoot } from "./rail-foot";
import { RailHead } from "./rail-head";

/*
 * The Workspace rail (R1-04a, plan decision 17): the academy switcher as a card, a Today card (what is
 * on now, what needs you), your pinned pages with a handle to reorder them,
 * the sections, and a what's-new card. It draws the same model as Grouped (`GroupedRail` with the
 * labels off), so the same sections and pages show. Folded, it is the icon rail of the Grouped style.
 * The Today card's data loads after the page has painted and never blocks it.
 */

const ICON = 20;

/** The clock, refreshed each minute, so "on now" stays true while the page stays open. */
function useNow(every = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), every);
    return () => window.clearInterval(id);
  }, [every]);
  return now;
}

/** True once the page has had a moment: the Today card asks the server after that, never before. */
function useAfterPage(delay = 1200): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setReady(true), delay);
    return () => window.clearTimeout(id);
  }, [delay]);
  return ready;
}

// --- the Today card ------------------------------------------------------------------------------

function TodayRow({
  label,
  value,
  detail,
  href,
  onPress,
}: {
  label: string;
  value: ReactNode;
  detail?: string | undefined;
  href?: string;
  onPress?: () => void;
}) {
  const body = (
    <>
      <span className="type-caption text-muted">{label}</span>
      <span className="type-body font-medium">{value}</span>
      {detail ? <span className="type-small text-muted">{detail}</span> : null}
    </>
  );
  const cls =
    "flex min-w-0 flex-col rounded-control px-2 py-1.5 text-start hover:bg-default focus-visible:outline-2 focus-visible:outline-focus";
  if (href)
    return (
      <Link className={cls} to={href}>
        {body}
      </Link>
    );
  if (onPress)
    return (
      <button className={cls} type="button" onClick={onPress}>
        {body}
      </button>
    );
  return <div className={cls}>{body}</div>;
}

function OnNowLine({
  live,
  nextAt,
  href,
}: {
  live: number;
  nextAt: string | null;
  href: string | undefined;
}) {
  const t = useT();
  return (
    <TodayRow
      detail={nextAt ? t("console.rail.today.nextAt", { time: formatTime(nextAt) }) : undefined}
      label={t("console.rail.today.onNow")}
      value={
        live > 0
          ? t("console.rail.today.sessionsNow", { count: live })
          : t("console.rail.today.nothingNow")
      }
      {...(href ? { href } : {})}
    />
  );
}

const rowSkeleton = (label: string) => (
  <div aria-busy="true" aria-label={label} className="flex flex-col gap-1 px-2 py-1.5">
    <Skeleton className="h-3 w-16" />
    <Skeleton className="h-4 w-28" />
  </div>
);

/** A coach: their sessions today, from the same read as the coach's Home. */
function CoachOnNow() {
  const t = useT();
  const q = useCoachToday();
  const now = useNow();
  const { live, nextAt } = useMemo(
    () =>
      onNowSessions(
        (q.data?.today ?? []).map((e) => e.event),
        now,
      ),
    [q.data, now],
  );
  if (q.isError)
    return (
      <TodayRow label={t("console.rail.today.onNow")} value={t("console.rail.today.unavailable")} />
    );
  if (!q.data) return rowSkeleton(t("console.rail.today.loading"));
  return <OnNowLine href="/schedule" live={live} nextAt={nextAt} />;
}

/** The front desk's read of the day: the sessions today and who has checked in. */
function DeskOnNow() {
  const t = useT();
  const q = useFrontDeskToday();
  if (q.isError)
    return (
      <TodayRow label={t("console.rail.today.onNow")} value={t("console.rail.today.unavailable")} />
    );
  if (!q.data) return rowSkeleton(t("console.rail.today.loading"));
  const d = q.data;
  return (
    <TodayRow
      detail={t("console.rail.today.checkedIn", { checked: d.checkedIn, expected: d.expected })}
      href="/front-desk"
      label={t("console.rail.today.onNow")}
      value={t("console.rail.today.sessionsToday", { count: d.sessions })}
    />
  );
}

function NeedsYou() {
  const t = useT();
  const q = useNotificationCounts();
  const slot = usePanelSlot();
  const hasPanel = usePanelRegistered("activity");
  if (q.isError)
    return (
      <TodayRow
        label={t("console.rail.today.needsYou")}
        value={t("console.rail.today.unavailable")}
      />
    );
  if (!q.data) return rowSkeleton(t("console.rail.today.loading"));
  const n = q.data.needsYou;
  return (
    <TodayRow
      label={t("console.rail.today.needsYou")}
      value={
        n > 0
          ? t("console.rail.today.waitingOnYou", { count: n })
          : t("console.rail.today.allClear")
      }
      {...(hasPanel ? { onPress: () => slot.open("activity") } : {})}
    />
  );
}

function TodayCard(): JSX.Element {
  const t = useT();
  const canOpen = useCanOpen();
  const teamScoped = useIsTeamScoped();
  const ready = useAfterPage();
  return (
    <Card className="gap-1 p-2" data-testid="rail-today" variant="secondary">
      <h2 className="type-label px-2 pt-0.5 text-muted">{t("console.rail.today.title")}</h2>
      {ready ? (
        <>
          {teamScoped ? <CoachOnNow /> : canOpen("/front-desk") ? <DeskOnNow /> : null}
          <NeedsYou />
        </>
      ) : (
        rowSkeleton(t("console.rail.today.loading"))
      )}
    </Card>
  );
}

// --- pinned pages --------------------------------------------------------------------------------

function PinRow({
  id,
  href,
  current,
  onUnpin,
}: {
  id: string;
  href: string;
  current: boolean;
  onUnpin: (id: string) => void;
}) {
  const t = useT();
  const label = useLabel();
  const track = useTrack();
  const {
    attributes,
    isDragging,
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
  } = useSortable({ id });
  const item = navItemById(id);
  if (!item) return null;
  const name = label("nav.item", item.id, item.label);
  return (
    <li
      ref={setNodeRef}
      className={clsx(
        "group flex items-center gap-1 rounded-control bg-background",
        isDragging && "relative z-10 shadow-overlay",
      )}
      style={{ transform: CSS.Transform.toString(transform), transition: transition }}
    >
      <button
        ref={setActivatorNodeRef}
        aria-label={t("console.rail.dragPin", { page: name })}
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
      <Link
        aria-current={current ? "page" : undefined}
        className="group flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-control px-2 text-start hover:bg-default focus-visible:outline-2 focus-visible:outline-focus aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent-soft-foreground aria-[current=page]:inset-ring aria-[current=page]:inset-ring-(--lit-edge)"
        to={href}
        onClick={() => track("click", { target: `nav.${id}`, area: "rail", href })}
      >
        <span className="text-muted">
          <Pictogram name={item.pictogram} size={ICON} />
        </span>
        <span
          className="min-w-0 flex-1 truncate type-small group-aria-[current=page]:font-semibold!"
          title={name}
        >
          {name}
        </span>
      </Link>
      <Button
        isIconOnly
        aria-label={t("console.rail.unpin", { page: name })}
        size="sm"
        variant="ghost"
        onPress={() => onUnpin(id)}
      >
        <PinSlash aria-hidden className="size-4" />
      </Button>
    </li>
  );
}

function PinnedList(): JSX.Element {
  const t = useT();
  const label = useLabel();
  const canOpen = useCanOpen();
  const { pathname, search } = useLocation();
  const position = railPosition(pathname, search);
  const pins = usePinnedPages(t("console.rail.pinFailed"));
  const rows = useMemo(() => pinnedRows(pins.ids, canOpen), [pins.ids, canOpen]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) pins.reorder(String(active.id), String(over.id));
  };
  const nameOf = (id: unknown) => {
    const item = navItemById(String(id));
    return item ? label("nav.item", item.id, item.label) : String(id);
  };
  // dnd-kit's own announcements are English only; these follow the console's language.
  const accessibility = {
    screenReaderInstructions: { draggable: t("console.rail.dnd.instructions") },
    announcements: {
      onDragStart: ({ active }: { active: { id: unknown } }) =>
        t("console.rail.dnd.pickedUp", { page: nameOf(active.id) }),
      onDragOver: ({ active, over }: { active: { id: unknown }; over: { id: unknown } | null }) =>
        over
          ? t("console.rail.dnd.moved", { page: nameOf(active.id), over: nameOf(over.id) })
          : undefined,
      onDragEnd: ({ active, over }: { active: { id: unknown }; over: { id: unknown } | null }) =>
        over
          ? t("console.rail.dnd.dropped", { page: nameOf(active.id), over: nameOf(over.id) })
          : t("console.rail.dnd.cancelled", { page: nameOf(active.id) }),
      onDragCancel: ({ active }: { active: { id: unknown } }) =>
        t("console.rail.dnd.cancelled", { page: nameOf(active.id) }),
    },
  };
  return (
    <section aria-labelledby="rail-pinned-title" className="flex flex-col gap-1">
      <h2 className="type-label px-2 text-muted" id="rail-pinned-title">
        {t("console.rail.pinned")}
      </h2>
      {rows.length ? (
        <DndContext
          accessibility={accessibility}
          collisionDetection={closestCenter}
          sensors={sensors}
          onDragEnd={onDragEnd}
        >
          <SortableContext items={rows.map((r) => r.id)} strategy={verticalListSortingStrategy}>
            <ul aria-label={t("console.rail.pinned")} className="flex flex-col gap-1">
              {rows.map((r) => (
                <PinRow
                  key={r.id}
                  current={position?.itemId === r.id}
                  href={r.href}
                  id={r.id}
                  onUnpin={pins.toggle}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      ) : (
        <p className="px-2 type-small text-muted">{t("console.rail.pinnedEmpty")}</p>
      )}
    </section>
  );
}

// --- what's new ----------------------------------------------------------------------------------

function WhatsNewCard(): JSX.Element | null {
  const { t, locale } = useI18n();
  const { ready, seen, markSeen, accountCreatedAt } = useConsoleTours();
  const due = ready ? whatsNewDue("console", seen, accountCreatedAt) : null;
  if (!due) return null;
  const first = due.items.console[0];
  const key = (k: string) => k as AcademorixMessageKey;
  return (
    <Card className="gap-2 p-3" data-testid="rail-whats-new" variant="secondary">
      <h2 className="type-label text-muted">{t("whatsNew.title")}</h2>
      {first ? <p className="type-small font-medium">{t(key(first.title))}</p> : null}
      <div className="flex items-center justify-between gap-2">
        <ExternalLink
          className="type-small"
          href={landingUrl(
            `${locale === "ar" || locale === "ru" ? `/${locale}` : ""}${CHANGELOG_PATH}`,
          )}
        >
          {t("whatsNew.changelog")}
        </ExternalLink>
        <Button
          size="sm"
          variant="ghost"
          onPress={() => void markSeen(WHATS_NEW_ID, due.release, "completed")}
        >
          {t("whatsNew.done")}
        </Button>
      </div>
    </Card>
  );
}

// --- the rail ------------------------------------------------------------------------------------

export function WorkspaceRail({ folded, inSettings }: RailBodyProps): JSX.Element {
  return (
    <>
      <Sidebar.Header className="titlebar-pad-top px-1.5 pt-2 pb-2">
        <RailHead folded={folded} />
      </Sidebar.Header>
      <Sidebar.Content className="px-1.5">
        {folded ? null : (
          <div className="flex flex-col gap-3 py-1">
            <TodayCard />
            <PinnedList />
          </div>
        )}
        <Sidebar.Group className="py-1">
          <GroupedRail folded={folded} variant="workspace" />
        </Sidebar.Group>
        {folded ? null : <WhatsNewCard />}
      </Sidebar.Content>
      <Sidebar.Footer className="px-1.5 pb-2">
        <RailFoot currentSettings={inSettings} folded={folded} />
      </Sidebar.Footer>
    </>
  );
}
