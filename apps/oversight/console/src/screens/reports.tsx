import type {
  OversightSession,
  ReportCard,
  ReportExport,
  ReportGroupKey,
  ReportsCatalogue,
  ScheduledReport,
} from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import {
  useIntentKey,
  useRemoveReportSchedule,
  useReports,
  useSendReportNow,
  useSetReportStarred,
} from "@academorix/oversight-api/react";
import { Calendar, Ellipsis, Lock, Star, StarFill, TriangleExclamation } from "@gravity-ui/icons";
import { Button, Chip, Dropdown, Label, SearchField } from "@heroui/react";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { EmptyState } from "@/components/kit-console/empty-state";
import { Ltr, OfficialLine } from "@/components/case-kit/case-kit";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { useCursorList } from "@/components/kit-console/use-cursor-list";
import { Panel, QueryState } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { KpiTile, KpiTiles } from "@/components/kpi/kpi";
import { MenuButton } from "@/components/menu-button/menu-button";
import { Notice } from "@/components/notice/notice";
import { OverlayConfirm } from "@/components/overlay/overlay";
import { ExportLogDownload, ExportLogState } from "@/components/export-log-row/export-log-row";
import { ExceptionCounts } from "@/components/presence/exception-counts";
import { ReportScheduleSheet } from "@/components/report-schedule-sheet/report-schedule-sheet";
import { ScheduledRuns } from "@/components/scheduled-runs/scheduled-runs";
import { useRoleName } from "@/components/settings/parts";
import { IconButton } from "@/components/kit-console/icon-button";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import { useEditionNames, useReportWords } from "@/components/report-words/report-words";
import { useRouteSheet } from "@/functions/drawer.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { isBuilt } from "@/functions/nav.function";
import { notify } from "@/components/notify/notify";
import { deliveryCounts } from "@/functions/deliveries.function";
import { matchesQuery } from "@/functions/picker.function";

// The shared words moved to `components/report-words.ts`; the minister's report still reads them here.
export { useEditionNames, useReportWords };

/*
 * Reports (design canvas, board CcReports): the catalogue in its groups, each official's own
 * stars, the scheduled sends (and "Schedule a report", a sheet over the page) and the record of
 * exports. Every report opens as its own page (`/reports/:reportId`). Every figure in a report is aggregated
 * and suppressed exactly as on the screens; there is no unsuppressed export. A report for another
 * role is listed and locked, with who it is for, as the server sent it.
 */

function Card({ card }: { card: ReportCard }) {
  const { t, text } = useI18n();
  const { date, time } = useFmt();
  const words = useReportWords();
  const navigate = useNavigate();
  const star = useSetReportStarred();
  const title = words.title(card.titleKey);
  const target = card.target;
  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-surface bg-surface p-4 shadow-surface">
      <div className="flex items-start justify-between gap-2">
        <h3 className="min-w-0 font-semibold">{title}</h3>
        <IconButton
          label={
            card.starred
              ? t("oversight.reports.card.unstar", { title })
              : t("oversight.reports.card.star", { title })
          }
          aria-pressed={card.starred}
          isPending={star.isPending}
          onPress={() =>
            star.mutate(
              { reportId: card.id, starred: !card.starred },
              { onError: () => notify.error(t("oversight.reports.star.error")) },
            )
          }
        >
          {card.starred ? (
            <StarFill aria-hidden className="size-4" />
          ) : (
            <Star aria-hidden className="size-4" />
          )}
        </IconButton>
      </div>
      <p className="text-sm text-muted">{words.description(card.descriptionKey)}</p>
      <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1">
        {card.formats.map((f) => (
          <Chip key={f} size="sm" variant="soft">
            <Chip.Label>{f.toUpperCase()}</Chip.Label>
          </Chip>
        ))}
        {card.locked ? (
          <StatusChip icon={Lock} label={t("oversight.reports.card.locked")} tone="default" />
        ) : null}
      </div>
      {card.locked ? (
        <p className="text-xs text-muted">
          {card.restrictedTo
            ? t("oversight.reports.card.lockedFor", { name: text(card.restrictedTo.name) })
            : t("oversight.reports.card.lockedRole")}
        </p>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted">
            {card.lastRun
              ? t("oversight.reports.card.lastRun", {
                  when: t("oversight.reports.when", {
                    date: date(card.lastRun),
                    time: time(card.lastRun),
                  }),
                })
              : card.childrenFigures
                ? t("oversight.reports.card.children")
                : null}
          </p>
          {target && isBuilt(target) ? (
            <Button
              aria-label={t("oversight.reports.card.openLabel", { title })}
              size="sm"
              variant="secondary"
              onPress={() => void navigate(target)}
            >
              {t("oversight.reports.card.open")}
            </Button>
          ) : (
            <span className="text-xs text-muted">{t("oversight.reports.card.later")}</span>
          )}
        </div>
      )}
    </li>
  );
}

function Group({
  title,
  hint,
  cards,
  empty,
}: {
  title: string;
  hint: string;
  cards: readonly ReportCard[];
  empty?: string;
}) {
  if (!cards.length && !empty) return null;
  return (
    <section className="space-y-3">
      <header>
        <h2 className="type-section-title">{title}</h2>
        <p className="text-sm text-muted">{hint}</p>
      </header>
      {cards.length ? (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {cards.map((c) => (
            <Card key={c.id} card={c} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">{empty}</p>
      )}
    </section>
  );
}

/*
 * The table cells that draw more than a word are components of their own, defined once here (a component defined
 * inside a screen is a new component on every render). Each cell reads its words and formats where it is drawn.
 */

function ScheduledReportCell({ row }: { row: ScheduledReport }) {
  const { t, text } = useI18n();
  const { list } = useFmt();
  const names = useNames();
  const words = useReportWords();
  const editions = useEditionNames();
  return (
    <span className="block space-y-0.5">
      <span className="font-semibold">{words.title(row.titleKey)}</span>
      <span className="block text-xs font-normal text-muted">
        {[
          row.savedBy
            ? t("oversight.reports.scheduled.savedBy", { name: text(row.savedBy.name) })
            : "",
          row.scheduledBy
            ? t("oversight.reports.scheduled.scheduledBy", { name: text(row.scheduledBy.name) })
            : "",
          row.officeIds.length ? list(row.officeIds.map((id) => names.office(id))) : "",
          row.editions.length
            ? t("oversight.reports.scheduled.editions", { languages: editions(row.editions) })
            : "",
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
    </span>
  );
}
const scheduledReportOf = (r: ScheduledReport) => <ScheduledReportCell row={r} />;

function RecipientsCell({ row }: { row: ScheduledReport }) {
  const { t } = useI18n();
  const roleName = useRoleName();
  return (
    <span className="flex flex-col items-start gap-1">
      {row.recipients.map((o) =>
        o.kind === "official" ? (
          <OfficialLine key={`official:${o.official.id}`} official={o.official} />
        ) : o.kind === "role" ? (
          <span key={`role:${o.role}`} className="min-w-0">
            {roleName(o.role)}
            <span className="text-muted">
              {" · "}
              {t("oversight.reportRecipients.role.count", { count: o.officials })}
            </span>
          </span>
        ) : (
          <Ltr key={`address:${o.address}`}>{o.address}</Ltr>
        ),
      )}
    </span>
  );
}
const recipientsOf = (r: ScheduledReport) => <RecipientsCell row={r} />;

function LastSendCell({ row }: { row: ScheduledReport }) {
  const { t, td } = useI18n();
  const { n, day, time } = useFmt();
  if (!row.lastSend) return t("oversight.reports.scheduled.notSent");
  const retried = row.lastSend.retried;
  const counts = deliveryCounts(row.lastSend.deliveries ?? []);
  const notDelivered = counts.failed + counts.bounced;
  if (notDelivered > 0)
    return (
      <span className="flex max-w-72 flex-col items-start gap-1">
        <StatusChip
          icon={TriangleExclamation}
          label={t("oversight.reports.scheduled.notDelivered", { count: notDelivered })}
          tone="warning"
        />
        <span className="text-xs text-muted">
          {t("oversight.reports.scheduled.sentOn", {
            date: day(row.lastSend.at),
            time: time(row.lastSend.at),
          })}
        </span>
      </span>
    );
  return retried ? (
    <span className="flex max-w-72 flex-col items-start gap-1">
      <StatusChip
        icon={TriangleExclamation}
        label={t("oversight.reports.scheduled.sentAgain", {
          time: time(row.lastSend.at),
          date: day(row.lastSend.at),
        })}
        tone="warning"
      />
      <span className="text-xs text-muted">
        {t("oversight.reports.scheduled.retried", {
          time: time(retried.failedAt),
          reason: td(`oversight.reportFailure.${retried.reasonKey}`, ""),
        })}
      </span>
    </span>
  ) : row.lastSend.recipients > 1 ? (
    t("oversight.reports.scheduled.sentTo", {
      count: n(row.lastSend.recipients),
      date: day(row.lastSend.at),
    })
  ) : (
    t("oversight.reports.scheduled.sent", { date: day(row.lastSend.at) })
  );
}
const lastSendOf = (r: ScheduledReport) => <LastSendCell row={r} />;

/** What a schedule's row menu can do, and where "Open the report" goes (`open`, null when it has no page). */
interface ScheduledActions {
  open: (row: ScheduledReport) => string | null;
  onRemove: (row: ScheduledReport) => void;
  onEdit: (row: ScheduledReport) => void;
  onSendNow: (row: ScheduledReport) => void;
  onSends: (row: ScheduledReport) => void;
}

function ScheduledActionsCell({
  row,
  actions,
}: {
  row: ScheduledReport;
  actions: ScheduledActions;
}) {
  const navigate = useNavigate();
  const { t } = useI18n();
  const words = useReportWords();
  const title = words.title(row.titleKey);
  const open = actions.open(row);
  return (
    <MenuButton
      label={t("oversight.reports.scheduled.more", { title })}
      renderTrigger={(trigger) => (
        <IconButton label={t("oversight.reports.scheduled.more", { title })} onPress={trigger}>
          <Ellipsis aria-hidden className="size-4" />
        </IconButton>
      )}
      onAction={(key) => {
        if (key === "open" && open) void navigate(open);
        if (key === "sends") actions.onSends(row);
        if (key === "edit") actions.onEdit(row);
        if (key === "sendNow") actions.onSendNow(row);
        if (key === "remove") actions.onRemove(row);
      }}
    >
      {row.can.edit ? (
        <Dropdown.Item id="edit" textValue={t("oversight.reports.scheduled.edit")}>
          <Label>{t("oversight.reports.scheduled.edit")}</Label>
        </Dropdown.Item>
      ) : null}
      {row.can.sendNow ? (
        <Dropdown.Item id="sendNow" textValue={t("oversight.reports.scheduled.sendNow")}>
          <Label>{t("oversight.reports.scheduled.sendNow")}</Label>
        </Dropdown.Item>
      ) : null}
      <Dropdown.Item id="sends" textValue={t("oversight.reports.scheduled.sends")}>
        <Label>{t("oversight.reports.scheduled.sends")}</Label>
      </Dropdown.Item>
      {open ? (
        <Dropdown.Item id="open" textValue={t("oversight.reports.scheduled.open")}>
          <Label>{t("oversight.reports.scheduled.open")}</Label>
        </Dropdown.Item>
      ) : null}
      {row.canRemove ? (
        <Dropdown.Item
          id="remove"
          textValue={t("oversight.reports.scheduled.remove")}
          variant="danger"
        >
          <Label>{t("oversight.reports.scheduled.remove")}</Label>
        </Dropdown.Item>
      ) : null}
    </MenuButton>
  );
}
// The row's actions are the page's, so the cell is made for them once per page.
const scheduledActionsOf = (actions: ScheduledActions) => (r: ScheduledReport) => (
  <ScheduledActionsCell actions={actions} row={r} />
);

function Scheduled({
  rows,
  cards,
  onRemove,
  onEdit,
  onSendNow,
  onSends,
}: {
  rows: readonly ScheduledReport[];
  /** The catalogue the caller sees: where a report opens is what the server sent on its card. */
  cards: readonly ReportCard[];
  onRemove: (row: ScheduledReport) => void;
  /** Opens the schedule sheet on this schedule. */
  onEdit: (row: ScheduledReport) => void;
  /** Asks to send this schedule's report now. */
  onSendNow: (row: ScheduledReport) => void;
  /** Opens the sends of one schedule (what became of each message). */
  onSends: (row: ScheduledReport) => void;
}) {
  const navigate = useNavigate();
  // A schedule opens its report where the card says; a report for another role (locked) or one
  // with no page yet has no target, so its row has none either.
  const reportTarget = (reportId: string): string | null => {
    const card = cards.find((c) => c.id === reportId);
    return card && !card.locked && card.target && isBuilt(card.target) ? card.target : null;
  };
  const { t, td } = useI18n();
  const { n, day, time } = useFmt();
  const words = useReportWords();
  const when = (iso: string) => t("oversight.reports.when", { date: day(iso), time: time(iso) });
  const columns: SummaryColumn<ScheduledReport>[] = [
    {
      id: "report",
      header: t("oversight.reports.scheduled.col.report"),
      cell: scheduledReportOf,
    },
    {
      id: "often",
      header: t("oversight.reports.scheduled.col.often"),
      cell: (r) =>
        r.schedule.every === "month"
          ? t("oversight.reports.scheduled.monthly", {
              day: n(r.schedule.dayOfMonth),
              time: r.schedule.time,
            })
          : t("oversight.reports.scheduled.weekly", {
              weekday: td(`oversight.weekday.${r.schedule.weekday}`, ""),
              time: r.schedule.time,
            }),
    },
    { id: "to", header: t("oversight.reports.scheduled.col.to"), cell: recipientsOf },
    {
      id: "format",
      header: t("oversight.reports.scheduled.col.format"),
      cell: (r) => r.format.toUpperCase(),
    },
    {
      id: "next",
      header: t("oversight.reports.scheduled.col.next"),
      cell: (r) => when(r.nextSend),
    },
    { id: "last", header: t("oversight.reports.scheduled.col.last"), cell: lastSendOf },
    {
      id: "actions",
      header: t("oversight.reports.scheduled.col.actions"),
      align: "end",
      cell: scheduledActionsOf({
        open: (r) => reportTarget(r.reportId),
        onRemove,
        onEdit,
        onSendNow,
        onSends,
      }),
    },
  ];
  return (
    <Panel
      aside={<span className="text-xs text-muted">{t("oversight.reports.scheduled.note")}</span>}
      title={t("oversight.reports.scheduled.title")}
    >
      {rows.length ? (
        <SummaryTable
          caption={t("oversight.reports.scheduled.title")}
          columns={columns}
          getRowId={(r) => r.id}
          minWidth={1040}
          // A schedule with no report page has no row target: no hand, no hover, no focus stop.
          rowOpens={(r) => Boolean(reportTarget(r.reportId))}
          rowTitle={(r) => words.title(r.titleKey)}
          rows={rows}
          onRowAction={(r) => {
            const target = reportTarget(r.reportId);
            if (target) void navigate(target);
          }}
        />
      ) : (
        <p className="text-sm text-muted">{t("oversight.reports.scheduled.empty")}</p>
      )}
    </Panel>
  );
}

const GROUPS: readonly ReportGroupKey[] = [
  "licensing",
  "people",
  "safety",
  "participation",
  "inspections_cases",
];

type View = "catalogue" | "exports" | "runs" | "exceptions";

function Catalogue({
  data,
  session,
  onRemove,
  onEdit,
  onSendNow,
  onSends,
}: {
  data: ReportsCatalogue;
  session: OversightSession;
  onRemove: (row: ScheduledReport) => void;
  onEdit: (row: ScheduledReport) => void;
  onSendNow: (row: ScheduledReport) => void;
  onSends: (row: ScheduledReport) => void;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const words = useReportWords();
  const [query, setQuery] = useState("");
  const fits = (c: ReportCard) =>
    matchesQuery(
      { id: c.id, label: words.title(c.titleKey), textValue: words.description(c.descriptionKey) },
      query,
    );
  const grouped = data.groups.flatMap((g) => g.reports);
  const locked = grouped.filter((c) => c.locked).length;
  const starred = [...data.composed, ...grouped].filter((c) => c.starred && fits(c));
  const shown = [...data.composed, ...grouped].filter(fits).length;
  const foot = (
    <Notice
      role="note"
      title={t("oversight.reports.foot", { authority: session.authority.shortName })}
    />
  );
  return (
    <>
      <KpiTiles label={t("oversight.reports.figures")}>
        <KpiTile label={t("oversight.reports.kpi.reports")} value={n(data.counts.reports)} />
        <KpiTile label={t("oversight.reports.kpi.starred")} value={n(data.counts.starred)} />
        <KpiTile label={t("oversight.reports.kpi.scheduled")} value={n(data.counts.scheduled)} />
        <KpiTile
          hint={t("oversight.reports.kpi.exportsHint")}
          label={t("oversight.reports.kpi.exports")}
          value={n(data.counts.exportsThisMonth)}
        />
      </KpiTiles>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchField
          aria-label={t("oversight.reports.search")}
          className="w-full sm:w-80"
          value={query}
          variant="secondary"
          onChange={setQuery}
        >
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input
              className="text-base sm:text-sm"
              placeholder={t("oversight.reports.search")}
            />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
        <p className="text-sm text-muted">
          {t("oversight.reports.summary", {
            reports: n(data.counts.reports),
            groups: n(data.groups.length),
          })}
          {locked ? ` · ${t("oversight.reports.summaryLocked", { count: locked })}` : ""}
        </p>
      </div>

      {shown === 0 ? (
        <EmptyState title={t("oversight.reports.noMatch")} />
      ) : (
        <>
          <Group
            cards={starred}
            empty={query ? undefined : t("oversight.reports.starred.empty")}
            hint={t("oversight.reports.starred.hint")}
            title={t("oversight.reports.starred.title")}
          />
          {GROUPS.map((key) => (
            <Group
              key={key}
              cards={(data.groups.find((g) => g.group === key)?.reports ?? []).filter(fits)}
              hint={t(`oversight.reports.group.${key}.hint`)}
              title={t(`oversight.reports.group.${key}.title`)}
            />
          ))}
          <Group
            cards={data.composed.filter(fits)}
            hint={t("oversight.reports.group.composed.hint")}
            title={t("oversight.reports.group.composed.title")}
          />
        </>
      )}

      <Scheduled
        cards={[...data.composed, ...grouped]}
        rows={data.scheduled}
        onEdit={onEdit}
        onRemove={onRemove}
        onSendNow={onSendNow}
        onSends={onSends}
      />
      {foot}
    </>
  );
}

const exporterOf = (r: ReportExport) => <OfficialLine official={r.by} />;
const exportStateOf = (r: ReportExport) => <ExportLogState row={r} />;
const exportFileOf = (r: ReportExport) => <ExportLogDownload row={r} />;

function Exports() {
  const { t } = useI18n();
  const { n, date, time } = useFmt();
  const words = useReportWords();
  const {
    state: exports,
    paging,
    first,
  } = useCursorList(
    "reports",
    "listReportExports",
    {},
    {
      tableId: "report-exports",
      getId: (r) => r.id,
    },
  );
  const columns: SummaryColumn<ReportExport>[] = [
    {
      id: "when",
      header: t("oversight.reports.exports.col.when"),
      cell: (r) => t("oversight.reports.when", { date: date(r.at), time: time(r.at) }),
    },
    { id: "who", header: t("oversight.reports.exports.col.who"), cell: exporterOf },
    {
      id: "report",
      header: t("oversight.reports.exports.col.report"),
      cell: (r) => words.title(r.titleKey),
    },
    {
      id: "suppression",
      header: t("oversight.reports.exports.col.suppression"),
      cell: (r) =>
        r.suppression === null
          ? t("oversight.reports.exports.noChildren")
          : r.suppression.underFloor + r.suppression.hidden === 0
            ? t("oversight.reports.exports.noSmall")
            : t("oversight.reports.exports.suppressed", {
                underFloor: r.suppression.underFloor,
                hidden: n(r.suppression.hidden),
              }),
    },
    {
      id: "format",
      header: t("oversight.reports.exports.col.format"),
      cell: (r) => r.format.toUpperCase(),
    },
    { id: "state", header: t("oversight.reports.exports.col.state"), cell: exportStateOf },
    {
      id: "file",
      header: t("oversight.reports.exports.col.file"),
      align: "end",
      cell: exportFileOf,
    },
  ];
  return (
    <QueryState query={exports} rows={6}>
      {(rows) => (
        <Panel
          aside={
            first ? (
              <span className="text-xs text-muted">
                {t("oversight.reports.exports.head", {
                  count: n(first.thisMonth),
                  years: n(first.keptYears),
                })}
              </span>
            ) : null
          }
          title={t("oversight.reports.exports.title")}
        >
          {rows.length ? (
            <SummaryTable
              caption={t("oversight.reports.exports.title")}
              columns={columns}
              getRowId={(r) => r.id}
              minWidth={960}
              paging={paging}
              rows={rows}
            />
          ) : (
            <p className="text-sm text-muted">{t("oversight.reports.exports.empty")}</p>
          )}
          <p className="mt-3 text-xs text-muted">{t("oversight.reports.exports.foot")}</p>
        </Panel>
      )}
    </QueryState>
  );
}

/**
 * "Send it now" from a schedule's row: a copy goes to every recipient at once, as well as at the
 * schedule's times, so it is confirmed first. Each press of a sheet is one intent: it has its own key,
 * so a retry after a lost answer sends one copy. What became of each message is under Sent reports.
 */
function SendNowConfirm({
  row,
  onClose,
  onSeeSends,
}: {
  row: ScheduledReport;
  onClose: () => void;
  onSeeSends: (row: ScheduledReport) => void;
}) {
  const { t } = useI18n();
  const words = useReportWords();
  const send = useSendReportNow();
  const intent = useIntentKey();
  const title = words.title(row.titleKey);
  return (
    <OverlayConfirm
      body={t("oversight.reports.sendNow.body")}
      confirmLabel={t("oversight.reports.sendNow.confirm")}
      isOpen
      isPending={send.isPending}
      title={t("oversight.reports.sendNow.title", { title })}
      onCancel={onClose}
      onConfirm={() =>
        send.mutate(
          { scheduleId: row.id },
          {
            intentKey: intent,
            onSuccess: () => {
              onSeeSends(row);
              notify.success(t("oversight.reports.sendNow.done", { title }));
            },
            onError: (error) => {
              onClose();
              notify.error(
                isApiError(error, "failed_precondition") && error.reason === "no_recipients"
                  ? t("oversight.reports.sendNow.noRecipients")
                  : t("oversight.reports.sendNow.error"),
              );
            },
          },
        )
      }
    />
  );
}

export function ReportsScreen({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const view: View =
    params.get("view") === "exports"
      ? "exports"
      : params.get("view") === "runs"
        ? "runs"
        : params.get("view") === "exceptions"
          ? "exceptions"
          : "catalogue";
  // The sends of one schedule, when the page was opened from its row.
  const scheduleFilter = params.get("schedule") ?? undefined;
  const reports = useReports();
  const remove = useRemoveReportSchedule();
  // One intent per decision: a retry after a lost answer replays the first attempt.
  const removeKey = useIntentKey();
  const routeSheet = useRouteSheet();
  const scheduling = routeSheet.sheet?.name === "report-schedule";
  const [removing, setRemoving] = useState<ScheduledReport | null>(null);
  const [sending, setSending] = useState<ScheduledReport | null>(null);
  const words = useReportWords();
  return (
    <PageShell variant="list">
      {view === "exports" || view === "runs" || view === "exceptions" ? (
        <SubPageHeader
          fallback="/reports"
          title={t(
            view === "runs"
              ? "oversight.reports.view.runs"
              : view === "exceptions"
                ? "oversight.reports.exceptions.title"
                : "oversight.reports.view.exports",
          )}
        />
      ) : (
        <PageHeader
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="ghost"
                onPress={() => setParams({ view: "runs" }, { replace: false })}
              >
                {t("oversight.reports.view.runs")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onPress={() => setParams({ view: "exports" }, { replace: false })}
              >
                {t("oversight.reports.view.exports")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onPress={() => setParams({ view: "exceptions" }, { replace: false })}
              >
                {t("oversight.reports.exceptions.title")}
              </Button>
              {session.can.exportReports ? (
                <Button
                  size="sm"
                  variant="primary"
                  onPress={() => routeSheet.open("report-schedule")}
                >
                  <Calendar aria-hidden className="size-4" />
                  {t("oversight.reports.schedule")}
                </Button>
              ) : null}
            </div>
          }
          description={
            <p className="max-w-3xl text-sm text-muted">
              {t("oversight.reports.subtitle", { authority: session.authority.shortName })}
            </p>
          }
          title={t("oversight.nav.reports")}
        />
      )}
      {view === "exports" ? (
        <Exports />
      ) : view === "exceptions" ? (
        <ExceptionCounts session={session} />
      ) : view === "runs" ? (
        <>
          {scheduleFilter ? (
            <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
              {t("oversight.reports.runs.one")}
              <Button
                size="sm"
                variant="ghost"
                onPress={() => setParams({ view: "runs" }, { replace: true })}
              >
                {t("oversight.reports.runs.all")}
              </Button>
            </div>
          ) : null}
          <ScheduledRuns scheduleId={scheduleFilter} session={session} />
        </>
      ) : (
        <QueryState query={reports} rows={8}>
          {(d) => (
            <Catalogue
              data={d}
              session={session}
              onEdit={(row) => routeSheet.open("report-schedule", null, row.id)}
              onRemove={setRemoving}
              onSendNow={setSending}
              onSends={(row) => setParams({ view: "runs", schedule: row.id }, { replace: false })}
            />
          )}
        </QueryState>
      )}
      {scheduling ? (
        <ReportScheduleSheet
          reportId={null}
          scheduleId={routeSheet.sheet?.ref ?? null}
          session={session}
          onClose={routeSheet.close}
        />
      ) : null}
      {sending ? (
        <SendNowConfirm
          row={sending}
          onClose={() => setSending(null)}
          onSeeSends={(row) => {
            setSending(null);
            setParams({ view: "runs", schedule: row.id }, { replace: false });
          }}
        />
      ) : null}
      <OverlayConfirm
        body={t("oversight.reports.remove.body")}
        confirmLabel={t("oversight.reports.remove.confirm")}
        isOpen={removing !== null}
        isPending={remove.isPending}
        title={t("oversight.reports.remove.title", {
          title: removing ? words.title(removing.titleKey) : "",
        })}
        tone="danger"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (!removing) return;
          const row = removing;
          remove.mutate(
            { scheduleId: row.id },
            {
              intentKey: removeKey,
              onSuccess: () => {
                setRemoving(null);
                notify.success(
                  t("oversight.reports.remove.done", { title: words.title(row.titleKey) }),
                );
              },
              onError: () => {
                setRemoving(null);
                notify.error(t("oversight.reports.remove.error"));
              },
            },
          );
        }}
      />
    </PageShell>
  );
}
