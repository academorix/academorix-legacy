import type { LeadView } from "@academorix/api";
import {
  useAdminLeads,
  useAdminSeasons,
  useEnrollmentStats,
  useMessageLeads,
  useMoveLead,
} from "@academorix/api/react";
import {
  checkLeadMove,
  LEAD_SOURCES,
  LEAD_STAGES,
  LOST_REASONS,
  marketingAudience,
  sport,
  type ContactPurpose,
  type LeadStage,
  type LostReason,
} from "@academorix/domain";
import {
  ArrowRight,
  ArrowUpArrowDown,
  Calendar,
  CircleCheck,
  CircleXmark,
  Ellipsis,
  Envelope,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Kanban, useKanban, useKanbanColumn } from "@heroui-pro/react/kanban";
import { Button, Chip, Dropdown, Label, SearchField } from "@heroui/react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";

import { useT } from "@/components/i18n/i18n";
import { notify } from "@/components/platform/notify";

import { filterToggle, KpiStrip, MetricKpi } from "../analytics";
import { Bound } from "../commerce/kit";
import { errorMessage, ResourcePageHeader, runWithToast, ViewTabs } from "../crud";
import {
  STAGE_BOARD,
  STAGE_BODY,
  STAGE_CARD,
  STAGE_COLUMN,
  STAGE_COUNT,
  STAGE_HEADER,
} from "../crud/stage-columns";
import { OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import { ALL, FilterSelect } from "../filters";
import { formatShortDate } from "../format";
import { FiltersPopover, useUrlView, ViewSegment } from "../layout";
import { ErrorNote, RowsSkeleton } from "../ui";
import { nextStepFor } from "./lead-record-model";
import {
  activeTerm,
  followUpTag,
  inView,
  isOpenLead,
  LEAD_SORTS,
  LEAD_VIEWS,
  OPEN_STAGES,
  offersWaiting,
  overdueCount,
  sortLeads,
  viewCounts,
  toLeadView,
  viewIsList,
  type LeadSort,
  type LeadViewId,
} from "./leads-model";
import { StatusChip, useEnrollmentLabels } from "./kit";
import { LeadsList } from "./leads-list";
import { Notice } from "@/components/platform";

/*
 * /enrollment/leads — the CRM pipeline (LeadsBoardP1): the head (title, the line under it,
 * Message and Add lead), the four tiles, the views strip (Open leads, Unassigned, Won this term,
 * Lost this term) and one toolbar line (search, Filter, Board or List, sort), then the stage
 * board: New → Contacted → Trial booked → Trial done → Offer, and a Closed column whose Won and
 * Lost boxes take a dropped card and link to their lists. The server's rules decide every move
 * (a trial stage needs a booked / attended trial; lost asks why; won is final); each card's •••
 * menu offers the same moves for keyboard users. "Message" is consent-aware: marketing only
 * reaches leads who said yes. Won and lost leads read as a list (`?show=won|lost`); the list
 * layout (`?view=list`) is the same leads, search and filters as a sortable DataGrid.
 */

type LeadsLayout = "board" | "list";
const LAYOUTS: readonly LeadsLayout[] = ["board", "list"];

const toStage = (v: string): LeadStage | undefined => LEAD_STAGES.find((s) => s === v);

const age = (dob: string | null) => {
  if (!dob) return null;
  const d = new Date(`${dob}T00:00:00Z`);
  const now = new Date();
  let a = now.getUTCFullYear() - d.getUTCFullYear();
  if (
    now.getUTCMonth() < d.getUTCMonth() ||
    (now.getUTCMonth() === d.getUTCMonth() && now.getUTCDate() < d.getUTCDate())
  )
    a -= 1;
  return a;
};

export function LeadsView() {
  const navigate = useNavigate();
  const q = useAdminLeads();
  const t = useT();
  const labels = useEnrollmentLabels();
  // Deep links (Reception quick actions): ?new=1&name=… opens "Add lead" pre-filled;
  // ?trial=1&name=… opens it with a trial session to book.
  const [params] = useSearchParams();
  const onBoard = /\/enrollment\/leads\/?$/.test(useLocation().pathname);
  useEffect(() => {
    if (!onBoard) return; // the drawer route keeps its own query string
    const wantsNew = params.get("new") === "1";
    const wantsTrial = params.get("trial") === "1";
    if (!wantsNew && !wantsTrial) return;
    const next = new URLSearchParams();
    const name = params.get("name")?.trim();
    if (name) next.set("name", name);
    if (wantsTrial) next.set("trial", "1");
    void navigate(
      { pathname: "new", search: next.toString() ? `?${next}` : "" },
      { replace: true },
    );
  }, [params, navigate, onBoard]);
  const move = useMoveLead();
  const [layout, setLayout] = useUrlView<LeadsLayout>("view", LAYOUTS, "board");
  const [show, setShow] = useUrlView<LeadViewId>("show", LEAD_VIEWS, "open");
  const [sort, setSort] = useState<LeadSort>("activity");
  const [text, setText] = useState("");
  const [source, setSource] = useState(ALL);
  const [due, setDue] = useState(ALL);
  const [losing, setLosing] = useState<LeadView | null>(null);
  const [messaging, setMessaging] = useState(false);
  // "This term" is the active season; without one (or without the right to read seasons) the
  // closed views count every won or lost lead.
  const seasons = useAdminSeasons();
  const term = activeTerm(seasons.data?.seasons.map((r) => r.season));

  const board = q.data;
  const leads = useMemo(() => {
    const needle = text.trim().toLowerCase();
    return (board?.leads ?? []).filter((l) => {
      if (source !== ALL && l.source !== source) return false;
      if (due === "due" && l.followUp !== "due" && l.followUp !== "overdue") return false;
      if (!needle) return true;
      return `${l.contact.firstName} ${l.contact.lastName} ${l.child?.firstName ?? ""} ${l.contact.email ?? ""} ${l.contact.phone ?? ""}`
        .toLowerCase()
        .includes(needle);
    });
  }, [board, text, source, due]);
  const counts = viewCounts(board?.leads ?? [], term);
  const shown = leads.filter((l) => inView(l, show, term));
  // Won and lost read as a list; the board holds the open leads and counts the closed ones.
  const asList = layout === "list" || viewIsList(show);

  const requestMove = (lead: LeadView, to: LeadStage) => {
    if (lead.stage === to) return false;
    if (!lead.can.edit) {
      notify.danger(t("console.enrollment.board.cantMove"));
      return false;
    }
    const why = checkLeadMove(lead, to, {
      trial: lead.trial?.status ?? null,
      lostReason: to === "lost" ? "other" : null,
    });
    if (why) {
      notify.danger(why);
      return false;
    }
    if (to === "lost") {
      setLosing(lead);
      return false;
    }
    void runWithToast(
      () => move.mutateAsync({ leadId: lead.id, to }),
      t("console.enrollment.board.moved", {
        name: lead.contact.firstName,
        stage: labels.leadStage(to),
      }),
    );
    return true;
  };

  const filterCount = Number(source !== ALL) + Number(due !== ALL);

  // The four tiles (LeadsBoardP1): follow-ups due (it filters the board), new leads and
  // conversion against the period before (they open the funnel), and offers waiting.
  const stats = useEnrollmentStats(undefined, !!board);
  const overdue = overdueCount(board?.leads ?? []);
  const strip = board ? (
    <KpiStrip label={t("console.analytics.list.leads")}>
      <MetricKpi
        detail={
          overdue ? (
            <span className="inline-flex items-center gap-1">
              <TriangleExclamation aria-hidden className="size-3.5" />
              {t("console.enrollment.board.overdueN", { count: overdue })}
            </span>
          ) : undefined
        }
        label={t("console.analytics.list.followUpsDue")}
        tone={overdue ? "warning" : undefined}
        value={board.followUpsDue}
        {...filterToggle(due, setDue)("due")}
      />
      <MetricKpi
        comparison={t("console.analytics.vsPrev30d")}
        href="/reports/enrollment_funnel"
        label={t("console.analytics.list.newLeads")}
        previous={stats.data?.newLeads.previous}
        value={stats.data?.newLeads.value}
      />
      <MetricKpi
        label={t("console.enrollment.board.offersWaiting")}
        value={offersWaiting(board.leads)}
      />
      <MetricKpi
        comparison={t("console.analytics.list.vsPrev90d")}
        href="/reports/enrollment_funnel"
        kind="percent"
        label={t("console.analytics.list.conversion")}
        previous={stats.data?.conversion.previous}
        value={stats.data?.conversion.value}
      />
    </KpiStrip>
  ) : null;

  const viewLabel: Record<LeadViewId, string> = {
    open: t("console.enrollment.board.view.open"),
    unassigned: t("console.enrollment.board.view.unassigned"),
    won: term ? t("console.enrollment.board.view.wonTerm") : t("console.enrollment.board.view.won"),
    lost: term
      ? t("console.enrollment.board.view.lostTerm")
      : t("console.enrollment.board.view.lost"),
  };
  const sortLabel: Record<LeadSort, string> = {
    activity: t("console.enrollment.board.sort.activity"),
    followUp: t("console.enrollment.board.sort.followUp"),
    newest: t("console.enrollment.board.sort.newest"),
  };

  return (
    <div className="space-y-4">
      <ResourcePageHeader
        description={
          board
            ? `${t("console.enrollment.board.subLine")} ${t("console.enrollment.board.openLeads", { count: counts.open })}${board.followUpsDue ? ` · ${t("console.enrollment.board.followUpsDue", { count: board.followUpsDue })}` : ""}.`
            : t("console.enrollment.board.subLine")
        }
        primary={
          board?.can.create
            ? { label: t("console.enrollment.board.addLead"), onPress: () => void navigate("new") }
            : undefined
        }
        secondary={
          board?.can.message ? (
            <Button variant="secondary" onPress={() => setMessaging(true)}>
              <Envelope aria-hidden className="size-4" />
              {t("console.enrollment.board.message")}
            </Button>
          ) : undefined
        }
        title={t("console.enrollment.board.title")}
      />
      {strip}
      {/* The views strip: built-in views with their live counts (none are saved per person). */}
      {board ? (
        <ViewTabs
          activeId={show}
          canSave={false}
          changed={false}
          tabs={LEAD_VIEWS.map((v) => ({ id: v, label: viewLabel[v], count: counts[v] }))}
          onApply={(id) => {
            const next = toLeadView(id);
            if (next) setShow(next);
          }}
          onReset={() => setShow("open")}
          onSave={() => undefined}
          onUpdate={() => undefined}
        />
      ) : null}
      {/* One toolbar line: search, Filter, the layout and the sort. */}
      <div className="flex flex-wrap items-center gap-2" role="search">
        <SearchField
          aria-label={t("console.enrollment.board.search")}
          className="w-full sm:w-80"
          value={text}
          onChange={setText}
        >
          <SearchField.Group className="md:h-8">
            <SearchField.SearchIcon />
            <SearchField.Input placeholder={t("console.enrollment.board.searchPlaceholder")} />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
        <FiltersPopover count={filterCount}>
          <FilterSelect
            allLabel={t("console.enrollment.board.everySource")}
            label={t("console.enrollment.board.source")}
            options={LEAD_SOURCES.map((s) => ({ id: s, label: labels.leadSource(s) }))}
            value={source}
            onChange={setSource}
          />
          <FilterSelect
            allLabel={t("console.enrollment.board.allLeads")}
            label={t("console.enrollment.board.followUp")}
            options={[{ id: "due", label: t("console.enrollment.board.dueOrOverdue") }]}
            value={due}
            onChange={setDue}
          />
        </FiltersPopover>
        <div className="ms-auto flex items-center gap-2">
          <ViewSegment<LeadsLayout>
            ariaLabel={t("console.enrollment.board.viewLabel")}
            options={[
              { id: "board", label: t("console.enrollment.board.viewBoard") },
              { id: "list", label: t("console.enrollment.board.viewList") },
            ]}
            value={asList ? "list" : "board"}
            onChange={(v) => {
              // The board holds the open leads: leaving a closed list for it shows them.
              if (v === "board" && viewIsList(show)) setShow("open");
              setLayout(v);
            }}
          />
          {asList ? null : (
            <Dropdown>
              <Button
                isIconOnly
                aria-label={t("console.enrollment.board.sort.label", { order: sortLabel[sort] })}
                size="sm"
                variant="ghost"
              >
                <ArrowUpArrowDown aria-hidden className="size-4" />
              </Button>
              <Dropdown.Popover className="min-w-[220px]" placement="bottom end">
                <Dropdown.Menu
                  aria-label={t("console.enrollment.board.sort.menu")}
                  selectedKeys={[sort]}
                  selectionMode="single"
                  onAction={(key) => {
                    const next = LEAD_SORTS.find((s) => s === String(key));
                    if (next) setSort(next);
                  }}
                >
                  {LEAD_SORTS.map((s) => (
                    <Dropdown.Item key={s} id={s} textValue={sortLabel[s]}>
                      <Label>{sortLabel[s]}</Label>
                    </Dropdown.Item>
                  ))}
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
          )}
        </div>
      </div>
      {asList ? (
        <LeadsList
          filtered={filterCount > 0 || text.trim() !== "" || show !== "open"}
          allLeads={board?.leads ?? []}
          leads={shown}
          query={q}
          onLose={setLosing}
          onOpen={(l) => void navigate(l.id)}
        />
      ) : q.isPending ? (
        <RowsSkeleton label={t("console.enrollment.board.loading")} />
      ) : q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        // Server data is the truth: remount the board on every refetch.
        <LeadBoard
          key={`${q.dataUpdatedAt}:${source}:${due}:${text}:${show}:${sort}`}
          closed={{
            won: leads.filter((l) => inView(l, "won", term)).length,
            lost: leads.filter((l) => inView(l, "lost", term)).length,
          }}
          leads={sortLeads(
            leads.filter((l) => !isOpenLead(l) || inView(l, show, term)),
            sort,
          )}
          onMove={requestMove}
          onOpen={(l) => void navigate(l.id)}
          onShowClosed={setShow}
        />
      )}
      <LostPrompt
        lead={losing}
        onClose={() => setLosing(null)}
        onConfirm={(reason, note) => {
          const lead = losing;
          if (!lead) return Promise.resolve(false);
          return runWithToast(
            () =>
              move.mutateAsync({
                leadId: lead.id,
                to: "lost",
                lostReason: reason,
                note,
              }),
            t("console.enrollment.board.markedLost", { name: lead.contact.firstName }),
          );
        }}
      />
      <MessageLeads isOpen={messaging} leads={leads} onOpenChange={setMessaging} />
    </div>
  );
}

function LeadBoard({
  leads,
  closed,
  onMove,
  onOpen,
  onShowClosed,
}: {
  leads: readonly LeadView[];
  closed: { won: number; lost: number };
  onMove: (lead: LeadView, to: LeadStage) => boolean;
  onOpen: (lead: LeadView) => void;
  onShowClosed: (view: LeadViewId) => void;
}) {
  const t = useT();
  const kanban = useKanban<LeadView>({
    initialItems: [...leads],
    getColumn: (l) => l.stage,
    // Called on drop: ask the server; only move the card when the rules allow it.
    setColumn: (l, column) => {
      const stage = toStage(column);
      return stage && onMove(l, stage) ? { ...l, stage } : l;
    },
  });
  return (
    <Kanban aria-label={t("console.enrollment.board.pipeline")} className={STAGE_BOARD} size="sm">
      {OPEN_STAGES.map((stage) => (
        <StageColumn key={stage} kanban={kanban} stage={stage} onMove={onMove} onOpen={onOpen} />
      ))}
      <ClosedColumn closed={closed} kanban={kanban} onShow={onShowClosed} />
    </Kanban>
  );
}

function StageColumn({
  kanban,
  stage,
  onMove,
  onOpen,
}: {
  kanban: ReturnType<typeof useKanban<LeadView>>;
  stage: LeadStage;
  onMove: (lead: LeadView, to: LeadStage) => boolean;
  onOpen: (lead: LeadView) => void;
}) {
  const t = useT();
  const labels = useEnrollmentLabels();
  const { items, dragAndDropHooks } = useKanbanColumn(kanban, stage);
  return (
    <Kanban.Column className={STAGE_COLUMN}>
      <Kanban.ColumnHeader className={STAGE_HEADER}>
        <Kanban.ColumnTitle>{labels.leadStage(stage)}</Kanban.ColumnTitle>
        <Kanban.ColumnCount className={STAGE_COUNT}>{items.length}</Kanban.ColumnCount>
      </Kanban.ColumnHeader>
      <Kanban.ColumnBody className={STAGE_BODY}>
        <Kanban.CardList
          aria-label={t("console.enrollment.board.columnLabel", { stage: labels.leadStage(stage) })}
          dragAndDropHooks={dragAndDropHooks}
          items={items}
          // An empty column draws nothing (the count says 0); the words stay for screen readers.
          renderEmptyState={() => (
            <span className="sr-only">{t("console.enrollment.board.noLeads")}</span>
          )}
          onAction={(key) => {
            const l = items.find((x) => x.id === key);
            if (l) onOpen(l);
          }}
        >
          {(l) => (
            <Kanban.Card
              className={STAGE_CARD}
              id={l.id}
              textValue={`${l.contact.firstName} ${l.contact.lastName}`}
            >
              <LeadCard lead={l} onMove={onMove} onOpen={onOpen} />
            </Kanban.Card>
          )}
        </Kanban.CardList>
      </Kanban.ColumnBody>
    </Kanban.Column>
  );
}

/**
 * The sixth column: Won and Lost as two drop boxes, each with what dropping there means and a
 * link to its list. Closed cards are not drawn here; the views strip and the links list them.
 */
function ClosedColumn({
  kanban,
  closed,
  onShow,
}: {
  kanban: ReturnType<typeof useKanban<LeadView>>;
  closed: { won: number; lost: number };
  onShow: (view: LeadViewId) => void;
}) {
  const t = useT();
  const won = useKanbanColumn(kanban, "won");
  const lost = useKanbanColumn(kanban, "lost");
  const boxes: {
    id: LeadViewId;
    hooks: typeof won.dragAndDropHooks;
    icon: ReactNode;
    title: string;
    hint: string;
    link: string;
    count: number;
  }[] = [
    {
      id: "won",
      hooks: won.dragAndDropHooks,
      icon: <CircleCheck aria-hidden className="size-4 text-success" />,
      title: t("console.enrollment.board.closed.won"),
      hint: t("console.enrollment.board.closed.wonHint"),
      link: t("console.enrollment.board.closed.seeWon", { count: closed.won }),
      count: closed.won,
    },
    {
      id: "lost",
      hooks: lost.dragAndDropHooks,
      icon: <CircleXmark aria-hidden className="size-4 text-danger" />,
      title: t("console.enrollment.board.closed.lost"),
      hint: t("console.enrollment.board.closed.lostHint"),
      link: t("console.enrollment.board.closed.seeLost", { count: closed.lost }),
      count: closed.lost,
    },
  ];
  return (
    <Kanban.Column className={STAGE_COLUMN}>
      <Kanban.ColumnHeader className={STAGE_HEADER}>
        <Kanban.ColumnTitle>{t("console.enrollment.board.closed.title")}</Kanban.ColumnTitle>
        <Kanban.ColumnCount className={STAGE_COUNT}>{closed.won + closed.lost}</Kanban.ColumnCount>
      </Kanban.ColumnHeader>
      <Kanban.ColumnBody className={`${STAGE_BODY} gap-2`}>
        {boxes.map((b) => (
          <div
            key={b.id}
            className="flex flex-col gap-1.5 rounded-surface border border-dashed border-border p-2.5"
          >
            <div className="flex items-center gap-1.5">
              {b.icon}
              <span className="type-small flex-1 font-semibold">{b.title}</span>
              <span className={STAGE_COUNT}>{b.count}</span>
            </div>
            <Kanban.CardList
              aria-label={t("console.enrollment.board.closed.drop", { stage: b.title })}
              dragAndDropHooks={b.hooks}
              items={[]}
              renderEmptyState={() => <span className="type-small text-muted">{b.hint}</span>}
            >
              {(l: LeadView) => (
                <Kanban.Card id={l.id} textValue={l.contact.firstName}>
                  {l.contact.firstName}
                </Kanban.Card>
              )}
            </Kanban.CardList>
            {b.count ? (
              <Button
                className="self-start px-0"
                size="sm"
                variant="ghost"
                onPress={() => onShow(b.id)}
              >
                {b.link}
                <ArrowRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
              </Button>
            ) : null}
          </div>
        ))}
      </Kanban.ColumnBody>
    </Kanban.Column>
  );
}

/** The card's follow-up tag: Overdue, Today, the day, or "No follow-up". */
function FollowUpTag({ lead }: { lead: LeadView }) {
  const t = useT();
  const tag = followUpTag(lead);
  const prefix = <span className="sr-only">{t("console.enrollment.board.followUp")}: </span>;
  if (tag.kind === "overdue")
    return (
      <span className="inline-flex">
        {prefix}
        <StatusChip
          icon={TriangleExclamation}
          label={t("console.enrollment.board.followOverdue")}
          tone="danger"
        />
      </span>
    );
  if (tag.kind === "today")
    return (
      <span className="inline-flex">
        {prefix}
        <StatusChip
          icon={Calendar}
          label={t("console.enrollment.board.followToday")}
          tone="warning"
        />
      </span>
    );
  if (tag.kind === "on")
    return (
      <span className="inline-flex">
        {prefix}
        <StatusChip icon={Calendar} label={formatShortDate(tag.day)} tone="default" />
      </span>
    );
  return (
    <span className="type-small whitespace-nowrap text-muted">
      {t("console.enrollment.board.noFollowUp")}
    </span>
  );
}

function LeadCard({
  lead: l,
  onMove,
  onOpen,
}: {
  lead: LeadView;
  onMove: (lead: LeadView, to: LeadStage) => boolean;
  onOpen: (lead: LeadView) => void;
}) {
  const t = useT();
  const labels = useEnrollmentLabels();
  const childAge = age(l.child?.dateOfBirth ?? null);
  const name = `${l.contact.firstName} ${l.contact.lastName}`;
  const step = nextStepFor(l.stage);
  const stepWords = {
    firstContact: t("console.enrollment.board.next.firstContact"),
    bookTrial: t("console.enrollment.board.next.bookTrial"),
    recordTrial: t("console.enrollment.board.next.recordTrial"),
    makeOffer: t("console.enrollment.board.next.makeOffer"),
    chaseOffer: t("console.enrollment.board.next.chaseOffer"),
  };
  const moves = l.moves.filter((s) => s !== l.stage);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{name}</span>
        <span className="flex shrink-0 items-center">
          <Kanban.DragHandle
            aria-label={t("console.enrollment.board.moveCard", { name: l.contact.firstName })}
          />
          <Dropdown>
            <Button
              isIconOnly
              aria-label={t("console.enrollment.board.cardMenu", { name })}
              className="-me-1 -mt-1 size-6 min-w-6"
              size="sm"
              variant="ghost"
            >
              <Ellipsis aria-hidden className="size-4" />
            </Button>
            <Dropdown.Popover className="min-w-[200px]" placement="bottom end">
              <Dropdown.Menu
                aria-label={t("console.enrollment.board.cardMenu", { name })}
                onAction={(key) => {
                  const k = String(key);
                  const stage = toStage(k);
                  if (k === "open") onOpen(l);
                  else if (stage) onMove(l, stage);
                }}
              >
                <Dropdown.Item id="open" textValue={t("console.enrollment.board.openLead")}>
                  <Label>{t("console.enrollment.board.openLead")}</Label>
                </Dropdown.Item>
                {l.can.edit
                  ? moves.map((s) => (
                      <Dropdown.Item
                        key={s}
                        id={s}
                        textValue={t("console.enrollment.board.moveTo", {
                          stage: labels.leadStage(s),
                        })}
                        variant={s === "lost" ? "danger" : undefined}
                      >
                        <Label>
                          {t("console.enrollment.board.moveTo", { stage: labels.leadStage(s) })}
                        </Label>
                      </Dropdown.Item>
                    ))
                  : null}
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>
        </span>
      </div>
      {l.child || l.sportKey ? (
        <span className="type-small text-muted">
          {l.child
            ? `${l.child.firstName}${childAge !== null ? `, ${childAge}` : ""}${l.sportKey ? ` · ${sport(l.sportKey).name}` : ""}`
            : l.sportKey
              ? sport(l.sportKey).name
              : null}
        </span>
      ) : null}
      <div className="flex flex-wrap items-center gap-1">
        {/* The source is a kind (a 4 px tag); consent and the trial's outcome are states (pills). */}
        <span className="type-small rounded-control bg-surface-secondary px-1.5 py-0.5">
          {labels.leadSource(l.source)}
        </span>
        {l.consent.marketing ? (
          <Chip color="success" size="sm" variant="soft">
            <CircleCheck aria-hidden className="size-3" />
            <Chip.Label>{t("console.enrollment.board.marketingOk")}</Chip.Label>
          </Chip>
        ) : null}
        {l.trial?.status === "attended" ? (
          <StatusChip
            icon={CircleCheck}
            label={t("console.enrollment.board.attendedChip")}
            tone="success"
          />
        ) : l.trial?.status === "no_show" ? (
          <StatusChip
            icon={CircleXmark}
            label={t("console.enrollment.board.didntAttendChip")}
            tone="danger"
          />
        ) : null}
      </div>
      {l.trial && l.trial.status !== "cancelled" ? (
        <span className="type-small">
          {t("console.enrollment.board.trialOn", {
            date: formatShortDate(l.trial.session.startsAt.slice(0, 10)),
          })}
        </span>
      ) : null}
      {step ? (
        <span className="type-small">
          <span className="text-muted">{t("console.enrollment.board.nextLabel")}</span>{" "}
          {stepWords[step]}
        </span>
      ) : null}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span
          className={`type-small min-w-0 truncate ${l.ownerName ? "" : "text-muted"}`}
          title={l.ownerName ?? undefined}
        >
          {l.ownerName ?? t("console.enrollment.board.unassigned")}
        </span>
        <FollowUpTag lead={l} />
      </div>
    </div>
  );
}

// --- lost reason ---------------------------------------------------------------------------------

function LostPrompt({
  lead,
  onClose,
  onConfirm,
}: {
  lead: LeadView | null;
  onClose: () => void;
  onConfirm: (reason: LostReason, note: string | undefined) => Promise<boolean>;
}) {
  const t = useT();
  const labels = useEnrollmentLabels();
  const [reason, setReason] = useState<string>("");
  const [note, setNote] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const id = "lead-lost-form";
  return (
    <OverlaySheet
      ariaLabel={t("console.enrollment.board.markLostLabel")}
      isOpen={lead !== null}
      size="sm"
      onOpenChange={(v) => !v && onClose()}
    >
      {lead ? (
        <ResourceDrawer
          primary={{
            label: t("console.enrollment.board.markLost"),
            form: id,
            isPending: busy,
            variant: "danger",
          }}
          subtitle={t("console.enrollment.board.markLostHint")}
          title={`${lead.contact.firstName} ${lead.contact.lastName}`}
        >
          <OverlayForm
            className="space-y-4"
            id={id}
            isDirty={!!reason && !busy}
            onSubmit={async (e) => {
              e.preventDefault();
              setShown(true);
              const why = LOST_REASONS.find((r) => r === reason);
              if (!why) return;
              setBusy(true);
              try {
                if (await onConfirm(why, note.trim() || undefined)) {
                  setReason("");
                  setNote("");
                  onClose();
                }
              } finally {
                setBusy(false);
              }
            }}
          >
            <Bound
              error={shown && !reason ? t("console.enrollment.board.chooseReason") : undefined}
              field={{
                name: "reason",
                label: t("console.enrollment.board.whyLost"),
                kind: "select",
                required: true,
                options: LOST_REASONS.map((r) => ({ id: r, label: labels.lostReason(r) })),
              }}
              value={reason || null}
              onChange={(v) => setReason(typeof v === "string" ? v : "")}
            />
            <Bound
              field={{
                name: "note",
                label: t("console.enrollment.board.noteOptional"),
                kind: "textarea",
              }}
              value={note}
              onChange={(v) => setNote(typeof v === "string" ? v : "")}
            />
          </OverlayForm>
        </ResourceDrawer>
      ) : null}
    </OverlaySheet>
  );
}

// --- consent-aware messaging --------------------------------------------------------------------

function MessageLeads({
  isOpen,
  onOpenChange,
  leads,
}: {
  isOpen: boolean;
  onOpenChange: (v: boolean) => void;
  leads: readonly LeadView[];
}) {
  const t = useT();
  const send = useMessageLeads();
  const [purpose, setPurpose] = useState<ContactPurpose>("marketing");
  const [channel, setChannel] = useState<"email" | "whatsapp">("email");
  const [body, setBody] = useState("");
  const [shown, setShown] = useState(false);
  const open = leads.filter((l) => l.stage !== "won" && l.stage !== "lost");
  const audience = marketingAudience(open, purpose, channel);
  const id = "message-leads-form";
  return (
    <OverlaySheet
      ariaLabel={t("console.enrollment.board.messageLeads")}
      isOpen={isOpen}
      size="md"
      onOpenChange={onOpenChange}
    >
      {isOpen ? (
        <ResourceDrawer
          primary={{
            label: t("console.enrollment.board.sendTo", { count: audience.eligible.length }),
            form: id,
            isPending: send.isPending,
            isDisabled: audience.eligible.length === 0,
          }}
          subtitle={t("console.enrollment.board.messageSubtitle")}
          title={t("console.enrollment.board.messageLeads")}
        >
          <OverlayForm
            className="space-y-4"
            id={id}
            isDirty={body.trim().length > 0 && !send.isPending}
            onSubmit={async (e) => {
              e.preventDefault();
              setShown(true);
              if (!body.trim()) return;
              try {
                const r = await send.mutateAsync({
                  leadIds: audience.eligible.map((l) => l.id),
                  purpose,
                  channel,
                  body: body.trim(),
                });
                notify.success(
                  `${t("console.enrollment.board.sentTo", { count: r.sent.length })}${r.skipped.length ? ` · ${t("console.enrollment.board.skippedCount", { count: r.skipped.length })}` : ""}`,
                );
                setBody("");
                setShown(false);
                onOpenChange(false);
              } catch (err) {
                notify.danger(errorMessage(err));
              }
            }}
          >
            <Bound
              field={{
                name: "purpose",
                description:
                  purpose === "marketing"
                    ? t("console.enrollment.board.marketingHint")
                    : t("console.enrollment.board.serviceHint"),
                label: t("console.enrollment.board.kind"),
                kind: "select",
                options: [
                  { id: "marketing", label: t("console.enrollment.board.kindMarketing") },
                  { id: "service", label: t("console.enrollment.board.kindService") },
                ],
              }}
              value={purpose}
              onChange={(v) => setPurpose(v === "service" ? "service" : "marketing")}
            />
            <Bound
              field={{
                name: "channel",
                label: t("console.enrollment.board.channel"),
                kind: "select",
                options: [
                  { id: "email", label: t("console.enrollment.board.channelEmail") },
                  { id: "whatsapp", label: t("console.enrollment.board.channelWhatsapp") },
                ],
              }}
              value={channel}
              onChange={(v) => setChannel(v === "whatsapp" ? "whatsapp" : "email")}
            />
            <Bound
              error={shown && !body.trim() ? t("console.enrollment.board.writeMessage") : undefined}
              field={{
                name: "body",
                label: t("console.enrollment.board.message"),
                kind: "textarea",
                required: true,
              }}
              value={body}
              onChange={(v) => setBody(typeof v === "string" ? v : "")}
            />
            <Notice kind="info">
              <p>
                <span className="type-data font-semibold">{audience.eligible.length}</span>{" "}
                {t("console.enrollment.board.willReceive", { count: audience.eligible.length })}
                {audience.skipped.length ? (
                  <>
                    {" · "}
                    <TriangleExclamation
                      aria-hidden
                      className="inline size-3.5 text-warning"
                    />{" "}
                    <span className="type-data font-semibold">{audience.skipped.length}</span>{" "}
                    {t("console.enrollment.board.skippedWord", { count: audience.skipped.length })}
                  </>
                ) : null}
              </p>
              {audience.skipped.length ? (
                <ul className="type-small mt-1 max-h-32 overflow-y-auto text-muted">
                  {audience.skipped.map((s) => (
                    <li key={s.lead.id}>
                      {s.lead.contact.firstName} {s.lead.contact.lastName} — {s.reason}
                    </li>
                  ))}
                </ul>
              ) : null}
            </Notice>
          </OverlayForm>
        </ResourceDrawer>
      ) : null}
    </OverlaySheet>
  );
}
