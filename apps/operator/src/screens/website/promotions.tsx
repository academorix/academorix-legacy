import type { PromotionKind, PromotionShownState, WebsitePromotion } from "@academorix/api";
import {
  useEndWebsitePromotion,
  useOperatorRoster,
  usePauseWebsitePromotion,
  useResumeWebsitePromotion,
  useUpdateWebsitePromotion,
  useWebsitePromotions,
} from "@academorix/api/react";
import {
  Calendar,
  CircleCheck,
  Ellipsis,
  Megaphone,
  Plus,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Button, Dropdown, Label, Modal, ToggleButton, ToggleButtonGroup } from "@heroui/react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";

import { Picker } from "@/components/picker";
import { ToneChip } from "@/components/tone-chip";
import { useI18n } from "@/lib/i18n";
import { PROMOTION_KIND_KEY, PROMOTION_STATE } from "@/lib/website/format";
import { commonStrings, useWebsiteT } from "@/lib/website/i18n";
import {
  clashDisplays,
  clashesOf,
  filterPromotions,
  NO_FILTER,
  pageOptions,
  promotionHref,
  rangeLabel,
  rowActions,
  sortForList,
  stateCounts,
  targetsText,
  timelineRows,
  timelineTicks,
  timelineWindow,
  visibleStates,
  type ClashDisplay,
  type ListFilter,
  type TimelineRow,
  type TimelineWindow,
} from "@/lib/website/promotions";
import { promotionsStrings } from "@/lib/website/promotions-strings";
import { dubaiClock, dubaiDate, dubaiDay, dubaiDayTime } from "@/lib/website/values";
import { PageHeader, RefreshAction, SearchBox, StatusNote, Toolbar } from "@/ui";

import {
  ActionDialog,
  FrameEmpty,
  PromotionStateChip,
  QueryGate,
  ReadOnlyNote,
  toastDone,
  WriteError,
} from "./ui";

/*
 * Website > Promotions (board OpsPromotions): every promotion with its state, what a person can do
 * to it, the next eight weeks as a chart, and a warning when two announcement bars would meet on
 * one page. Read is open to every operator; the controls show when the server says `canEdit`.
 * Pausing, resuming and ending need a reason (10 to 500) and a fresh second factor (the HTTP
 * client asks for it; the dialog says so first). The editor is `promotion-editor.tsx`.
 */

type Names = ReadonlyMap<string, string>;

/** Operator names by user id, when the roster is readable by this operator (else ids stand in). */
function useOperatorNames(): Names {
  const roster = useOperatorRoster();
  return useMemo(
    () => new Map((roster.data ?? []).map((o) => [o.userId, o.name || o.userId])),
    [roster.data],
  );
}

const KIND_NOUN_KEY = {
  announcement_bar: "nounBar",
  pricing_callout: "nounCallout",
  page_banner: "nounBanner",
} as const satisfies Record<PromotionKind, string>;

type Dialog =
  | { kind: "pause" | "resume" | "end"; promotion: WebsitePromotion }
  | { kind: "clash" }
  | null;

export function WebsitePromotionsScreen() {
  const { t } = useI18n();
  const w = useWebsiteT(promotionsStrings);
  const q = useWebsitePromotions();
  const navigate = useNavigate();
  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <>
            <RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />
            {q.data?.canEdit ? (
              <Button
                size="sm"
                variant="primary"
                onPress={() => navigate("/website/promotions/new")}
              >
                <Plus aria-hidden className="size-4" />
                {w("newPromotion")}
              </Button>
            ) : null}
          </>
        }
        description={w("description")}
        title={t("ops.nav.websitePromotions")}
      />
      <QueryGate
        empty={
          <FrameEmpty
            action={
              q.data?.canEdit ? (
                <Button
                  size="sm"
                  variant="primary"
                  onPress={() => navigate("/website/promotions/new")}
                >
                  <Plus aria-hidden className="size-4" />
                  {w("newPromotion")}
                </Button>
              ) : undefined
            }
            body={w("emptyBody")}
            icon={<Megaphone aria-hidden className="size-6 text-muted" />}
            title={w("emptyTitle")}
          />
        }
        isEmpty={(d) => d.promotions.length === 0}
        query={q}
        rows={6}
        what={w("what")}
      >
        {(data) => (
          <PromotionsBoard
            canEdit={data.canEdit}
            promotions={data.promotions}
            serverClashes={data.clashes}
          />
        )}
      </QueryGate>
    </div>
  );
}

function PromotionsBoard({
  promotions,
  serverClashes,
  canEdit,
}: {
  promotions: WebsitePromotion[];
  serverClashes: { winnerId: string; loserIds: string[] }[];
  canEdit: boolean;
}) {
  const w = useWebsiteT(promotionsStrings);
  const c = useWebsiteT(commonStrings);
  const { formatLocale } = useI18n();
  const names = useOperatorNames();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<ListFilter>(NO_FILTER);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [done, setDone] = useState<string | null>(null);

  const counts = useMemo(() => stateCounts(promotions), [promotions]);
  const clashes = useMemo(
    () => clashDisplays(promotions, serverClashes),
    [promotions, serverClashes],
  );
  const shown = useMemo(
    () => sortForList(filterPromotions(promotions, filter)),
    [promotions, filter],
  );
  const live = counts.live;
  const pages = useMemo(() => pageOptions(promotions), [promotions]);
  // The board's clock: read in the state initialiser and then once a minute (a clock read while
  // rendering is impure), so a board left open still moves a promotion from live to ended.
  const [openedAt, setOpenedAt] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setOpenedAt(Date.now()), 60_000);
    return () => clearInterval(tick);
  }, []);
  const now = useMemo(() => new Date(openedAt), [openedAt]);
  const kindLabel = (k: PromotionKind) => c(PROMOTION_KIND_KEY[k]);

  const where = (p: WebsitePromotion): string => targetsText(p.targets) ?? w("allPages");
  const subLine = (p: WebsitePromotion): string | null => {
    const who = (id: string | null) => (id ? (names.get(id) ?? w("anOperator")) : w("anOperator"));
    const clash = clashesOf(clashes, p.id).find((x) => x.loser.id === p.id);
    switch (p.shownState) {
      case "live":
        return p.liveSource === "founding_places_left"
          ? w("liveNumberFounding")
          : p.approvedAt
            ? w("subApproved", {
                name: who(p.approvedBy),
                at: dubaiDayTime(p.approvedAt, formatLocale),
              })
            : null;
      case "scheduled":
      case "approved":
        return p.approvedAt
          ? w("subApproved", {
              name: who(p.approvedBy),
              at: dubaiDayTime(p.approvedAt, formatLocale),
            })
          : null;
      case "submitted":
        return p.submittedAt
          ? w("subAsked", {
              name: who(p.submittedBy),
              at: dubaiDayTime(p.submittedAt, formatLocale),
            })
          : null;
      case "draft":
        return clash
          ? w("subDraftClash", { name: who(p.createdBy), other: clash.winner.name })
          : w("subDraft", { name: who(p.createdBy) });
      case "paused":
        return p.pausedAt ? w("subPaused", { at: dubaiDayTime(p.pausedAt, formatLocale) }) : null;
      case "ended":
        return p.endedAt || p.endsAt
          ? w("subEnded", { at: dubaiDayTime((p.endedAt ?? p.endsAt)!, formatLocale) })
          : null;
      case "rejected":
        return p.rejectionReason ? w("subRejected", { reason: p.rejectionReason }) : null;
      default:
        return null;
    }
  };

  const columns: DataGridColumn<WebsitePromotion>[] = [
    {
      id: "name",
      header: w("colName"),
      width: "2fr",
      minWidth: 200,
      isRowHeader: true,
      cell: (p) => (
        <div className="min-w-0">
          <Link
            className="font-medium hover:underline focus-visible:underline"
            dir="auto"
            to={promotionHref(p.id)}
          >
            {p.name}
          </Link>
          {subLine(p) ? (
            <p className="text-xs text-muted" dir="auto">
              {subLine(p)}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      id: "kind",
      header: w("colKind"),
      width: 150,
      cell: (p) => (
        <span className="inline-block rounded-control border border-separator bg-surface-secondary px-2 py-0.5 text-xs">
          {kindLabel(p.kind)}
        </span>
      ),
    },
    {
      id: "where",
      header: w("colWhere"),
      width: 130,
      cell: (p) => (
        <span dir="ltr" className="text-sm">
          {where(p)}
        </span>
      ),
    },
    {
      id: "when",
      header: w("colWhen"),
      width: 190,
      cell: (p) =>
        p.startsAt ? (
          <div className="text-sm">
            <p>{rangeLabel(p.startsAt, p.endsAt, formatLocale, now, w("noEnd"))}</p>
            <p className="text-xs text-muted">
              {p.endsAt
                ? w("timeSpan", {
                    from: dubaiClock(p.startsAt, formatLocale),
                    to: dubaiClock(p.endsAt, formatLocale),
                  })
                : w("timeFrom", { from: dubaiClock(p.startsAt, formatLocale) })}
            </p>
          </div>
        ) : (
          <span className="text-sm text-muted">{w("noDates")}</span>
        ),
    },
    {
      id: "state",
      header: w("colState"),
      width: 150,
      cell: (p) => <PromotionStateChip state={p.shownState} />,
    },
    {
      id: "priority",
      header: w("colPriority"),
      width: 90,
      align: "end",
      cell: (p) => <span className="tabular-nums">{p.priority}</span>,
    },
    {
      id: "actions",
      header: <span className="sr-only">{w("colActions")}</span>,
      width: 56,
      align: "end",
      cell: (p) => (
        <RowMenu
          canEdit={canEdit}
          promotion={p}
          onAction={(a) => {
            setDone(null);
            if (a === "edit") navigate(promotionHref(p.id));
            else setDialog({ kind: a, promotion: p });
          }}
        />
      ),
    },
  ];

  const win = useMemo(() => timelineWindow(openedAt), [openedAt]);
  const rows = useMemo(() => timelineRows(promotions, clashes, win), [promotions, clashes, win]);
  const firstClash = clashes[0];

  return (
    <div className="space-y-4">
      {canEdit ? null : <ReadOnlyNote />}
      {done ? <StatusNote status="success" title={done} /> : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <StateFilter
          counts={counts}
          total={promotions.length}
          value={filter.state}
          onChange={(state) => setFilter({ ...filter, state })}
        />
        {live > 0 ? (
          <ToneChip icon={CircleCheck} label={w("liveNow", { count: live })} tone="success" />
        ) : null}
      </div>

      <Toolbar>
        <SearchBox
          label={w("searchLabel")}
          value={filter.q}
          onChange={(q) => setFilter({ ...filter, q })}
        />
        <Picker
          className="w-full sm:w-44"
          label={w("kindFilter")}
          options={[
            { id: "all", label: w("kindAll") },
            ...(["announcement_bar", "pricing_callout", "page_banner"] as const).map((k) => ({
              id: k,
              label: kindLabel(k),
            })),
          ]}
          value={filter.kind}
          onChange={(id) => setFilter({ ...filter, kind: (id ?? "all") as ListFilter["kind"] })}
        />
        <Picker
          className="w-full sm:w-44"
          label={w("pageFilter")}
          options={[{ id: "all", label: w("pageAll") }, ...pages.map((p) => ({ id: p, label: p }))]}
          value={filter.page}
          onChange={(id) => setFilter({ ...filter, page: id ?? "all" })}
        />
      </Toolbar>

      {firstClash ? (
        <StatusNote
          body={
            <div className="space-y-2">
              <p dir="auto">
                {w("clashDetail", {
                  winner: firstClash.winner.name,
                  winnerPriority: firstClash.winner.priority,
                  loser: firstClash.loser.name,
                  loserPriority: firstClash.loser.priority,
                })}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => navigate(promotionHref(firstClash.loser.id))}
                >
                  {w("openDraft")}
                </Button>
                <Button size="sm" variant="secondary" onPress={() => setDialog({ kind: "clash" })}>
                  {w("changeDate")}
                </Button>
              </div>
            </div>
          }
          icon={<TriangleExclamation aria-hidden className="size-4" />}
          status="warning"
          title={
            clashes.length > 1
              ? w("clashTitleMany", { count: clashes.length })
              : w("clashTitle", {
                  pages: firstClash.pages.length ? firstClash.pages.join(", ") : w("everyPage"),
                  from: dubaiDay(new Date(firstClash.fromMs), formatLocale),
                  to: firstClash.toMs
                    ? dubaiDay(new Date(firstClash.toMs), formatLocale)
                    : w("noEnd"),
                })
          }
        />
      ) : null}

      <section
        aria-label={w("listTitle")}
        className="space-y-3 rounded-surface border border-separator bg-surface p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-heading text-lg font-bold uppercase">
            <Megaphone aria-hidden className="size-4 text-accent" />
            {filter.state === "all" ? w("listAll") : c(PROMOTION_STATE[filter.state].label)}
          </h2>
          <p className="text-xs text-muted">{w("priorityRule")}</p>
        </div>
        {shown.length === 0 ? (
          <FrameEmpty
            action={
              <Button size="sm" variant="secondary" onPress={() => setFilter(NO_FILTER)}>
                {w("clearFilters")}
              </Button>
            }
            body={w("noMatchBody")}
            title={w("noMatchTitle")}
          />
        ) : (
          <DataGrid<WebsitePromotion>
            aria-label={w("listTitle")}
            columns={columns}
            contentClassName="min-w-[960px]"
            data={shown}
            getRowId={(p) => p.id}
            scrollContainerClassName="overflow-auto"
            variant="secondary"
          />
        )}
      </section>

      <EightWeeks clashes={clashes} rows={rows} win={win} />

      {dialog && dialog.kind !== "clash" ? (
        <StateChangeDialog
          key={`${dialog.kind}-${dialog.promotion.id}`}
          kind={dialog.kind}
          promotion={dialog.promotion}
          onClose={() => setDialog(null)}
          onDone={(message) => {
            setDialog(null);
            setDone(message);
            toastDone(message);
          }}
        />
      ) : null}
      {dialog?.kind === "clash" ? (
        <ClashDialog canEdit={canEdit} clashes={clashes} onClose={() => setDialog(null)} />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Filters                                                                                    */
/* ------------------------------------------------------------------------------------------ */

function StateFilter({
  counts,
  total,
  value,
  onChange,
}: {
  counts: Record<PromotionShownState, number>;
  total: number;
  value: PromotionShownState | "all";
  onChange: (v: PromotionShownState | "all") => void;
}) {
  const w = useWebsiteT(promotionsStrings);
  const c = useWebsiteT(commonStrings);
  const items: { id: PromotionShownState | "all"; label: string; count: number }[] = [
    { id: "all", label: w("filterAll"), count: total },
    ...visibleStates(counts).map((s) => ({
      id: s,
      label: c(PROMOTION_STATE[s].label),
      count: counts[s],
    })),
  ];
  return (
    <ToggleButtonGroup
      disallowEmptySelection
      aria-label={w("filterByState")}
      className="flex-wrap"
      selectedKeys={[value]}
      selectionMode="single"
      size="sm"
      onSelectionChange={(keys) => {
        const [next] = [...keys] as (PromotionShownState | "all")[];
        if (next !== undefined) onChange(next);
      }}
    >
      {items.map((i, n) => (
        <ToggleButton key={i.id} id={i.id}>
          {n > 0 ? <ToggleButtonGroup.Separator /> : null}
          {i.label}
          <span className="ms-1.5 text-xs tabular-nums text-muted">{i.count}</span>
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* A row's menu                                                                               */
/* ------------------------------------------------------------------------------------------ */

type RowAction = "edit" | "pause" | "resume" | "end";

function RowMenu({
  promotion,
  canEdit,
  onAction,
}: {
  promotion: WebsitePromotion;
  canEdit: boolean;
  onAction: (a: RowAction) => void;
}) {
  const w = useWebsiteT(promotionsStrings);
  const can = rowActions(promotion, canEdit);
  const items: { id: RowAction; label: string; danger?: boolean }[] = [
    { id: "edit", label: can.edit ? w("actEdit") : w("actOpen") },
    ...(can.pause ? [{ id: "pause" as const, label: w("actPause") }] : []),
    ...(can.resume ? [{ id: "resume" as const, label: w("actResume") }] : []),
    ...(can.end ? [{ id: "end" as const, label: w("actEnd"), danger: true }] : []),
  ];
  return (
    <Dropdown>
      <Button
        isIconOnly
        aria-label={w("actionsFor", { name: promotion.name })}
        size="sm"
        variant="ghost"
      >
        <Ellipsis aria-hidden className="size-4" />
      </Button>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu
          aria-label={w("actionsFor", { name: promotion.name })}
          onAction={(key) => onAction(String(key) as RowAction)}
        >
          {items.map((i) => (
            <Dropdown.Item
              key={i.id}
              id={i.id}
              textValue={i.label}
              variant={i.danger ? "danger" : "default"}
            >
              <Label>{i.label}</Label>
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Pause, resume, end                                                                         */
/* ------------------------------------------------------------------------------------------ */

function StateChangeDialog({
  kind,
  promotion,
  onClose,
  onDone,
}: {
  kind: "pause" | "resume" | "end";
  promotion: WebsitePromotion;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const w = useWebsiteT(promotionsStrings);
  const c = useWebsiteT(commonStrings);
  const pause = usePauseWebsitePromotion();
  const resume = useResumeWebsitePromotion();
  const end = useEndWebsitePromotion();
  const m = kind === "pause" ? pause : kind === "resume" ? resume : end;
  const noun = w(KIND_NOUN_KEY[promotion.kind]);
  const subject = `${c(PROMOTION_KIND_KEY[promotion.kind])} · ${targetsText(promotion.targets) ?? w("allPages")}`;
  const text = {
    pause: {
      title: w("pauseTitle", { name: promotion.name }),
      body: w("pauseBody", { noun }),
      confirm: w("pauseConfirm", { noun }),
      note: w("pauseNote"),
      done: w("pausedDone", { name: promotion.name }),
    },
    resume: {
      title: w("resumeTitle", { name: promotion.name }),
      body: w("resumeBody", { noun }),
      confirm: w("resumeConfirm", { noun }),
      note: w("resumeNote"),
      done: w("resumedDone", { name: promotion.name }),
    },
    end: {
      title: w("endTitle", { name: promotion.name }),
      body: w("endBody", { noun }),
      confirm: w("endConfirm", { noun }),
      note: w("endNote"),
      done: w("endedDone", { name: promotion.name }),
    },
  }[kind];
  return (
    <ActionDialog
      body={
        <div className="space-y-2">
          <p>{text.body}</p>
        </div>
      }
      confirmLabel={text.confirm}
      error={m.error}
      isOpen
      isPending={m.isPending}
      reason="required"
      stepUp
      subject={subject}
      title={text.title}
      tone={kind === "end" ? "danger" : "primary"}
      onClose={onClose}
      onConfirm={(reason) =>
        m.mutate({ id: promotion.id, reason }, { onSuccess: () => onDone(text.done) })
      }
    >
      <p className="text-xs text-muted">{text.note}</p>
    </ActionDialog>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* The clash, opened                                                                          */
/* ------------------------------------------------------------------------------------------ */

function ClashDialog({
  clashes,
  canEdit,
  onClose,
}: {
  clashes: readonly ClashDisplay[];
  canEdit: boolean;
  onClose: () => void;
}) {
  const w = useWebsiteT(promotionsStrings);
  const c = useWebsiteT(commonStrings);
  const { formatLocale } = useI18n();
  const navigate = useNavigate();
  const update = useUpdateWebsitePromotion();
  return (
    <Modal.Backdrop isOpen onOpenChange={(o) => (o ? null : onClose())}>
      <Modal.Container size="md">
        <Modal.Dialog aria-label={w("clashDialogTitle")}>
          <Modal.CloseTrigger aria-label={c("close")} />
          <Modal.Header>
            <Modal.Heading>{w("clashDialogTitle")}</Modal.Heading>
          </Modal.Header>
          <Modal.Body className="space-y-4">
            <p className="text-sm text-muted">{w("clashDialogBody")}</p>
            {clashes.map((cl) => (
              <section
                key={cl.id}
                aria-label={w("clashCardLabel", {
                  pages: cl.pages.length ? cl.pages.join(", ") : w("everyPage"),
                })}
                className="space-y-3 rounded-surface border border-separator bg-surface-secondary p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold" dir="ltr">
                    {cl.pages.length ? cl.pages.join(", ") : w("everyPage")}
                    {", "}
                    {w("fromTo", {
                      from: dubaiDay(new Date(cl.fromMs), formatLocale),
                      to: cl.toMs ? dubaiDay(new Date(cl.toMs), formatLocale) : w("noEnd"),
                    })}
                  </p>
                  <ToneChip icon={TriangleExclamation} label={w("tlClash")} tone="warning" />
                </div>
                <ul className="space-y-2">
                  {[
                    { p: cl.winner, shows: true },
                    { p: cl.loser, shows: false },
                  ].map(({ p, shows }) => (
                    <li
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-separator bg-surface px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium" dir="auto">
                          {p.name}
                        </p>
                        <p className="text-xs text-muted">
                          {w("kindPriority", {
                            kind: c(PROMOTION_KIND_KEY[p.kind]),
                            priority: p.priority,
                          })}
                        </p>
                      </div>
                      <ToneChip
                        icon={shows ? CircleCheck : Calendar}
                        label={shows ? w("shows") : w("hidden")}
                        tone={shows ? "success" : "default"}
                      />
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => navigate(promotionHref(cl.loser.id))}
                  >
                    {w("moveDates")}
                  </Button>
                  {canEdit && cl.loser.state !== "submitted" ? (
                    <Button
                      isPending={update.isPending}
                      size="sm"
                      variant="secondary"
                      onPress={() =>
                        update.mutate(
                          { id: cl.loser.id, kind: "page_banner" },
                          { onSuccess: onClose },
                        )
                      }
                    >
                      {w("makeBanner")}
                    </Button>
                  ) : null}
                </div>
              </section>
            ))}
            <WriteError error={update.error} />
          </Modal.Body>
          <Modal.Footer>
            <Button variant="tertiary" onPress={onClose}>
              {c("close")}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* The next eight weeks                                                                       */
/* ------------------------------------------------------------------------------------------ */

/** The bar's look by state: a soft fill, a border, an icon and a word (never colour alone). */
const BAR_CLASS: Record<PromotionShownState, string> = {
  live: "border-success bg-success-soft text-success-soft-foreground",
  scheduled: "border-accent bg-accent-soft text-accent-soft-foreground",
  approved: "border-accent bg-accent-soft text-accent-soft-foreground",
  submitted: "border-warning bg-warning-soft text-warning-soft-foreground",
  draft: "border-dashed border-separator bg-surface-secondary text-foreground",
  rejected: "border-danger bg-danger-soft text-danger-soft-foreground",
  paused: "border-separator bg-default text-muted",
  ended: "border-separator bg-default text-muted",
};

function EightWeeks({
  rows,
  clashes,
  win,
}: {
  rows: TimelineRow[];
  clashes: readonly ClashDisplay[];
  win: TimelineWindow;
}) {
  const w = useWebsiteT(promotionsStrings);
  const c = useWebsiteT(commonStrings);
  const { formatLocale } = useI18n();
  const ticks = timelineTicks(win);
  const first = clashes[0];
  return (
    <section
      aria-label={w("timelineTitle")}
      className="space-y-3 rounded-surface border border-separator bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-heading text-lg font-bold uppercase">
          <Calendar aria-hidden className="size-4 text-accent" />
          {w("timelineTitle")}
        </h2>
        <p className="text-xs text-muted">
          {w("timelineRange", {
            from: dubaiDate(new Date(win.startMs), formatLocale),
            to: dubaiDate(new Date(win.endMs - 1), formatLocale),
          })}
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted" role="status">
          {w("timelineEmpty")}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <ul aria-label={w("timelineTitle")} className="min-w-[720px] text-sm">
            <li className="grid grid-cols-[220px_1fr] items-end border-b border-separator pb-1 text-xs text-muted">
              <span>{w("colPromotion")}</span>
              <span className="relative block h-4" aria-hidden>
                {ticks.map((tk) => (
                  <span
                    key={tk.ms}
                    className="absolute top-0 whitespace-nowrap"
                    style={{ insetInlineStart: `${tk.leftPct}%` }}
                  >
                    {dubaiDay(new Date(tk.ms), formatLocale)}
                  </span>
                ))}
              </span>
            </li>
            {rows.map((r) => {
              const p = r.promotion;
              const state = r.clash ? "clash" : p.shownState;
              const stateWord = r.clash
                ? w("tlClash")
                : p.shownState === "live"
                  ? p.endsAt
                    ? w("tlLiveUntil", { date: dubaiDay(p.endsAt, formatLocale) })
                    : c("stateLive")
                  : p.shownState === "submitted"
                    ? w("tlWaiting")
                    : c(PROMOTION_STATE[p.shownState].label);
              const Icon = r.clash ? TriangleExclamation : PROMOTION_STATE[p.shownState].icon;
              return (
                <li
                  key={p.id}
                  className="grid grid-cols-[220px_1fr] items-center border-b border-separator py-1.5 last:border-b-0"
                >
                  <div className="min-w-0 pe-3">
                    <p className="truncate font-medium" dir="auto" title={p.name}>
                      {p.name}
                    </p>
                    <p className="truncate text-xs text-muted">
                      {w("kindWhere", {
                        kind: c(PROMOTION_KIND_KEY[p.kind]),
                        where: targetsText(p.targets) ?? w("allPagesLower"),
                      })}
                    </p>
                  </div>
                  <div className="relative h-8">
                    {ticks.map((tk) => (
                      <span
                        key={tk.ms}
                        aria-hidden
                        className="absolute inset-y-0 border-s border-separator"
                        style={{ insetInlineStart: `${tk.leftPct}%` }}
                      />
                    ))}
                    <div
                      className={`absolute top-1 flex h-6 items-center gap-1 overflow-hidden rounded-control border px-2 text-xs font-medium whitespace-nowrap ${
                        r.clash
                          ? "border-2 border-warning bg-warning-soft text-warning-soft-foreground"
                          : BAR_CLASS[p.shownState]
                      }`}
                      data-state={state}
                      style={{
                        insetInlineStart: `${r.layout.leftPct}%`,
                        width: `${r.layout.widthPct}%`,
                      }}
                    >
                      <Icon aria-hidden className="size-3 shrink-0" />
                      <span className="truncate">{stateWord}</span>
                    </div>
                    {r.overlaps.map((o, i) => (
                      <div
                        key={i}
                        aria-hidden
                        className="absolute bottom-0 h-1.5 text-warning"
                        style={{
                          insetInlineStart: `${o.leftPct}%`,
                          width: `${o.widthPct}%`,
                          background:
                            "repeating-linear-gradient(-45deg, currentColor 0 2px, transparent 2px 6px)",
                        }}
                      />
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {first ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator pt-2 text-xs text-muted">
          <p className="flex items-start gap-2" dir="auto">
            <TriangleExclamation
              aria-hidden
              className="mt-0.5 size-3.5 shrink-0 text-warning-text"
            />
            <span>
              {w("tlClashNote", {
                from: dubaiDay(new Date(first.fromMs), formatLocale),
                to: first.toMs ? dubaiDay(new Date(first.toMs), formatLocale) : w("noEnd"),
                pages: first.pages.length ? first.pages.join(", ") : w("everyPage"),
                winner: first.winner.name,
              })}
            </span>
          </p>
          <p className="flex items-center gap-2">
            <span
              aria-hidden
              className="inline-block h-1.5 w-8 text-warning"
              style={{
                background:
                  "repeating-linear-gradient(-45deg, currentColor 0 2px, transparent 2px 6px)",
              }}
            />
            {w("tlOverlapLegend")}
          </p>
        </div>
      ) : null}
    </section>
  );
}
