import type {
  WebsiteActivityEntry,
  WebsiteContentLocale,
  WebsiteActivityType,
  WebsiteFallbackItem,
  WebsiteFallbackKind,
} from "@academorix/api";
import { useWebsiteActivity, useWebsiteFallbacks } from "@academorix/api/react";
import { useDebounced } from "@academorix/logic/react";
import { TagChip } from "@/components/tag-chip/tag-chip";
import { OpsGrid } from "@/components/ops-grid/ops-grid";
import {
  ArrowRotateRight,
  ChevronRight,
  CircleCheck,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Button, Tabs } from "@heroui/react";
import { useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";

import { DetailDrawer } from "@/components/detail-drawer/detail-drawer";
import { Picker } from "@/components/picker/picker";
import { ToneChip } from "@/components/tone-chip/tone-chip";
import { useI18n } from "@/components/i18n/i18n";
import {
  ACTIVITY_SINCE,
  ACTIVITY_TYPES,
  activityCsv,
  activityQuery,
  actorName,
  actorsIn,
  describeEntry,
  EMPTY_ACTIVITY_FILTERS,
  hasActivityFilters,
  RESULT_FILTERS,
  RESULT_TONE,
  resultOf,
  sortFallbacks,
  type ActivityFilters,
  type ActivitySince,
  type ActivityTab,
  type ResultId,
  type What,
} from "@/functions/website/activity.function";
import { activityStrings } from "@/constants/website/activity-strings.constant";
import { useWebsiteT } from "@/functions/website/i18n.function";
import { useOperatorNames } from "@/functions/website/operator-names.function";
import { cursorOffset, rangeOf } from "@/functions/website/pages.function";
import { dubaiDateTime } from "@/functions/website/values.function";
import { Facts, PageHeader, RefreshAction, SearchBox, StatusNote, Loading } from "@/components/ui";

import { Address, ContentError, NoAccess, useContentWords } from "./content-parts";
import { FrameEmpty, isNoPermission } from "./ui";

/*
 * Website > Activity (board OpsWebsiteAudit): who changed or published what on the website
 * (pages, promotions, statuses, providers, prices, structure, redirects), filterable, with an
 * entry's detail in a drawer; and a second tab, "Served from fallback": what the site showed
 * visitors from a backup copy instead of the live content, and since when. Both reads are open to
 * every operator. A warning strip above the list keeps the fallback in sight.
 */

const ALL = "__all";

type W = ReturnType<typeof useWebsiteT<keyof (typeof activityStrings)["en"]>>;

export const TYPE_KEY: Record<
  WebsiteActivityType,
  | "typePage"
  | "typePromotion"
  | "typeStatus"
  | "typeProvider"
  | "typePrice"
  | "typeStructure"
  | "typeRedirect"
> = {
  page: "typePage",
  promotion: "typePromotion",
  status: "typeStatus",
  provider: "typeProvider",
  price: "typePrice",
  structure: "typeStructure",
  redirect: "typeRedirect",
};

export const RESULT_KEY: Record<
  ResultId,
  | "rPublished"
  | "rDraftSaved"
  | "rChanged"
  | "rAdded"
  | "rRemoved"
  | "rScheduled"
  | "rUnscheduled"
  | "rRestored"
  | "rApproved"
  | "rRejected"
  | "rSubmitted"
  | "rPaused"
  | "rResumed"
  | "rEnded"
  | "rReplaced"
  | "rFailed"
  | "rDraftDiscarded"
> = {
  published: "rPublished",
  draftSaved: "rDraftSaved",
  changed: "rChanged",
  added: "rAdded",
  removed: "rRemoved",
  scheduled: "rScheduled",
  unscheduled: "rUnscheduled",
  restored: "rRestored",
  approved: "rApproved",
  rejected: "rRejected",
  submitted: "rSubmitted",
  paused: "rPaused",
  resumed: "rResumed",
  ended: "rEnded",
  replaced: "rReplaced",
  failed: "rFailed",
  draftDiscarded: "rDraftDiscarded",
};

const SINCE_KEY: Record<ActivitySince, "since24h" | "since7d" | "since30d" | "sinceAll"> = {
  "24h": "since24h",
  "7d": "since7d",
  "30d": "since30d",
  all: "sinceAll",
};

const FALLBACK_KIND_KEY: Record<
  WebsiteFallbackKind,
  "kPrices" | "kPlacesLeft" | "kWords" | "kPromotions" | "kNavigation" | "kSettings"
> = {
  prices: "kPrices",
  places_left: "kPlacesLeft",
  words: "kWords",
  promotions: "kPromotions",
  navigation: "kNavigation",
  settings: "kSettings",
};

const SEES_KEY: Record<
  WebsiteFallbackItem["visitorsSee"],
  "seeCode" | "seeLast" | "seeEnglish" | "seeNone"
> = {
  code_copy: "seeCode",
  last_known: "seeLast",
  english_only: "seeEnglish",
  none: "seeNone",
};

/** What the entry says happened, in words (the descriptor is `describeEntry`'s). */
function whatText(
  w: W,
  what: What,
  entry: WebsiteActivityEntry,
  langList: (locales: readonly string[]) => string,
  fmtWhen: (iso: string) => string,
): string {
  const fields = what.fields.join(", ");
  const result = w(RESULT_KEY[resultOf(entry.action)]);
  switch (what.id) {
    case "pagePublished":
      return w("wPagePublished", { languages: langList(what.locales) });
    case "pagePublishedFields":
      return fields ? w("wPagePublishedFields", { fields }) : result;
    case "pageScheduled":
      return what.to ? w("wPageScheduled", { when: fmtWhen(what.to) }) : w("wPageScheduledPlain");
    case "pageUnscheduled":
      return w("wPageUnscheduled");
    case "pageRestored":
      return w("wPageRestored");
    case "pageDraft":
      return what.locales.length > 0
        ? w("wPageDraft", { languages: langList(what.locales) })
        : fields
          ? w("wPageDraftFields", { fields })
          : result;
    case "statusChanged":
      return w("wStatusChanged", { from: what.from ?? "—", to: what.to ?? "—" });
    case "redirectAdded":
      return w("wRedirectAdded", { to: what.to ?? "—" });
    case "redirectRemoved":
      return w("wRedirectRemoved");
    case "redirectChanged":
      return w("wRedirectChanged", { to: what.to ?? "—" });
    case "structurePublished":
      return w("wStructurePublished");
    case "structureDraft":
      return w("wStructureDraft");
    case "withReason":
      return w("wReason", { result, reason: what.reason ?? "" });
    case "result":
      return result;
  }
}

export function useActivityWords() {
  const w = useWebsiteT(activityStrings);
  const { formatLocale } = useI18n();
  const { langName, when } = useContentWords();
  const names = useOperatorNames();
  const langList = (locales: readonly string[]) =>
    new Intl.ListFormat(formatLocale, { style: "long", type: "conjunction" }).format(
      locales.map((l) => langName(l as WebsiteContentLocale)),
    );
  const fmtWhen = (iso: string) => dubaiDateTime(iso, formatLocale);
  const who = (e: WebsiteActivityEntry): string =>
    actorName(e, names) ??
    (e.source === "content_engine"
      ? w("contentEngine")
      : e.actorUserId
        ? w("unknownOperator")
        : w("systemActor"));
  const text = (e: WebsiteActivityEntry) => whatText(w, describeEntry(e), e, langList, fmtWhen);
  return { w, formatLocale, when, names, who, text, fmtWhen };
}

export function WebsiteActivityScreen() {
  const [params] = useSearchParams();
  const [tab, setTab] = useState<ActivityTab>(
    params.get("tab") === "fallback" ? "fallback" : "changes",
  );
  const fallbacks = useWebsiteFallbacks();
  const count = fallbacks.data?.items.length ?? 0;

  return (
    <div className="space-y-4">
      {tab === "changes" ? (
        <ChangesTab
          tabs={<ActivityTabs count={count} tab={tab} onChange={setTab} />}
          fallbackCount={count}
          fallbackOldest={fallbacks.data?.oldestSince ?? null}
          onOpenReport={() => setTab("fallback")}
        />
      ) : (
        <FallbackTab
          query={fallbacks}
          tabs={<ActivityTabs count={count} tab={tab} onChange={setTab} />}
        />
      )}
    </div>
  );
}

function ActivityTabs({
  tab,
  count,
  onChange,
}: {
  tab: ActivityTab;
  count: number;
  onChange: (t: ActivityTab) => void;
}) {
  const w = useWebsiteT(activityStrings);
  return (
    <Tabs selectedKey={tab} onSelectionChange={(k) => onChange(String(k) as ActivityTab)}>
      <Tabs.ListContainer>
        <Tabs.List aria-label={w("tabsLabel")}>
          <Tabs.Tab id="changes">
            {w("tabChanges")}
            <Tabs.Indicator />
          </Tabs.Tab>
          <Tabs.Tab id="fallback">
            {w("tabFallback")}
            {count > 0 ? (
              <ToneChip
                className="ms-1"
                icon={TriangleExclamation}
                label={String(count)}
                tone="warning"
              />
            ) : null}
            <Tabs.Indicator />
          </Tabs.Tab>
        </Tabs.List>
      </Tabs.ListContainer>
    </Tabs>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Changes                                                                                    */
/* ------------------------------------------------------------------------------------------ */

function ChangesTab({
  tabs,
  fallbackCount,
  fallbackOldest,
  onOpenReport,
}: {
  /** The Changes / Served from fallback tabs, drawn under the page title (board OpsWebsiteAudit). */
  tabs: ReactNode;
  fallbackCount: number;
  fallbackOldest: string | null;
  onOpenReport: () => void;
}) {
  const { w, when } = useActivityWords();
  const [filters, setFilters] = useState<ActivityFilters>(EMPTY_ACTIVITY_FILTERS);
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const q = useDebounced(filters.q, 300);
  const cursor = cursors.at(-1) ?? null;
  const query = useWebsiteActivity(activityQuery({ ...filters, q }, cursor));

  const change = (next: Partial<ActivityFilters>) => {
    setFilters((f) => ({ ...f, ...next }));
    setCursors([null]);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        actions={
          <RefreshAction isPending={query.isFetching} onRefresh={() => void query.refetch()} />
        }
        description={w("description")}
        title={w("title")}
      />
      {tabs}
      {fallbackCount > 0 ? (
        <StatusNote
          body={
            <span className="flex flex-wrap items-center justify-between gap-2">
              {fallbackOldest ? (
                <span>{w("stripOldest", { when: when(fallbackOldest) })}</span>
              ) : (
                <span />
              )}
              <Button size="sm" variant="tertiary" onPress={onOpenReport}>
                {w("openReport")}
                <ChevronRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
              </Button>
            </span>
          }
          icon={<TriangleExclamation aria-hidden className="size-4" />}
          status="warning"
          title={w("stripTitle", { count: fallbackCount })}
        />
      ) : null}
      {query.isPending ? (
        <Loading rows={9} />
      ) : query.isError && !query.data ? (
        isNoPermission(query.error) ? (
          <NoAccess title={w("noAccessTitle")} />
        ) : (
          <ContentError error={query.error} what={w("what")} onRetry={() => void query.refetch()} />
        )
      ) : query.data ? (
        <ChangesBody
          cursor={cursor}
          data={query.data}
          filters={filters}
          isFetching={query.isFetching}
          page={cursors.length}
          onChange={change}
          onClear={() => change({ ...EMPTY_ACTIVITY_FILTERS, since: filters.since })}
          onNext={(next) => setCursors((s) => [...s, next])}
          onPrevious={() => setCursors((s) => (s.length > 1 ? s.slice(0, -1) : s))}
        />
      ) : null}
    </div>
  );
}

type ActivityData = NonNullable<ReturnType<typeof useWebsiteActivity>["data"]>;

type ActivityWords = ReturnType<typeof useActivityWords>;

interface ChangeColumnsInput extends Pick<ActivityWords, "w" | "when" | "who" | "text"> {
  setOpen: (entry: WebsiteActivityEntry | null) => void;
}

/** The changes grid's columns. A module-level function, not a component's local: its cells are not components defined during render. */
function changeColumns({
  w,
  when,
  who,
  text,
  setOpen,
}: ChangeColumnsInput): DataGridColumn<WebsiteActivityEntry>[] {
  return [
    {
      id: "when",
      header: w("colWhen"),
      width: 150,
      cell: (e) => <span className="text-sm">{when(e.at)}</span>,
    },
    {
      id: "operator",
      header: w("colOperator"),
      width: 150,
      cell: (e) => <span className="text-sm">{who(e)}</span>,
    },
    {
      id: "type",
      header: w("colType"),
      width: 120,
      cell: (e) => <TagChip>{w(TYPE_KEY[e.type])}</TagChip>,
    },
    {
      id: "what",
      header: w("colWhat"),
      isRowHeader: true,
      width: "2fr",
      minWidth: 240,
      cell: (e) => (
        <span className="text-sm" dir="auto">
          {text(e)}
        </span>
      ),
    },
    {
      id: "where",
      header: w("colWhere"),
      width: "1fr",
      minWidth: 160,
      cell: (e) =>
        e.subject.startsWith("/") ? (
          <Address>{e.subject}</Address>
        ) : (
          <span className="text-sm font-semibold" dir="auto">
            {e.subject}
          </span>
        ),
    },
    {
      id: "result",
      header: w("colResult"),
      width: 160,
      cell: (e) => {
        const r = resultOf(e.action);
        return <ToneChip label={w(RESULT_KEY[r])} tone={RESULT_TONE[r]} />;
      },
    },
    {
      id: "open",
      header: <span className="sr-only">{w("colOpen")}</span>,
      width: 56,
      align: "end",
      cell: (e) => (
        <Button
          isIconOnly
          aria-label={w("openEntry", { subject: e.subject })}
          size="sm"
          variant="tertiary"
          onPress={() => setOpen(e)}
        >
          <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
        </Button>
      ),
    },
  ];
}

function ChangesBody({
  data,
  filters,
  cursor,
  page,
  isFetching,
  onChange,
  onClear,
  onNext,
  onPrevious,
}: {
  data: ActivityData;
  filters: ActivityFilters;
  cursor: string | null;
  page: number;
  isFetching: boolean;
  onChange: (next: Partial<ActivityFilters>) => void;
  onClear: () => void;
  onNext: (cursor: string) => void;
  onPrevious: () => void;
}) {
  const { w, when, names, who, text, formatLocale } = useActivityWords();
  const [open, setOpen] = useState<WebsiteActivityEntry | null>(null);

  const actors = useMemo(() => {
    const list = actorsIn(data.entries, names);
    if (filters.actor && !list.some((a) => a.id === filters.actor)) {
      list.push({ id: filters.actor, name: names[filters.actor] ?? filters.actor });
    }
    return list;
  }, [data.entries, names, filters.actor]);

  const exportCsv = () => {
    const blob = new Blob([activityCsv(data.entries, names)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "website-activity.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const columns = changeColumns({ w, when, who, text, setOpen });

  const offset = cursorOffset(cursor);
  const range = rangeOf(offset, data.entries.length, data.matched);
  const filtered = hasActivityFilters(filters);

  return (
    <div className="space-y-4">
      {!data.engineAvailable ? (
        <StatusNote
          icon={<TriangleExclamation aria-hidden className="size-4" />}
          status="warning"
          title={w("engineDown")}
        />
      ) : null}
      <div className="flex flex-wrap items-end gap-x-3 gap-y-3">
        <SearchBox label={w("search")} value={filters.q} onChange={(v) => onChange({ q: v })} />
        <Picker
          className="w-44"
          label={w("filterType")}
          options={[
            { id: ALL, label: w("allTypes") },
            ...ACTIVITY_TYPES.map((t) => ({ id: t, label: w(TYPE_KEY[t]) })),
          ]}
          value={filters.type ?? ALL}
          onChange={(id) =>
            onChange({ type: id && id !== ALL ? (id as WebsiteActivityType) : null })
          }
        />
        <Picker
          className="w-48"
          label={w("filterOperator")}
          options={[
            { id: ALL, label: w("anyOperator") },
            ...actors.map((a) => ({ id: a.id, label: a.name })),
          ]}
          value={filters.actor ?? ALL}
          onChange={(id) => onChange({ actor: id && id !== ALL ? id : null })}
        />
        <Picker
          className="w-48"
          label={w("filterResult")}
          options={[
            { id: ALL, label: w("anyResult") },
            ...RESULT_FILTERS.map((r) => ({ id: r.id, label: w(RESULT_KEY[r.result]) })),
          ]}
          value={filters.result ?? ALL}
          onChange={(id) => onChange({ result: id && id !== ALL ? id : null })}
        />
        <Picker
          className="w-48"
          label={w("filterSince")}
          options={ACTIVITY_SINCE.map((s) => ({ id: s, label: w(SINCE_KEY[s]) }))}
          value={filters.since}
          onChange={(id) => id && onChange({ since: id as ActivitySince })}
        />
        <p className="ms-auto pb-2 text-sm text-muted" role="status">
          {w("entries", { count: data.matched })}
        </p>
        <Button
          aria-describedby="activity-export-note"
          isDisabled={data.entries.length === 0}
          size="sm"
          variant="secondary"
          onPress={exportCsv}
        >
          {w("exportCsv")}
        </Button>
        <span className="sr-only" id="activity-export-note">
          {w("exportNote")}
        </span>
      </div>

      {data.entries.length === 0 ? (
        filtered ? (
          <FrameEmpty
            action={
              <Button size="sm" variant="secondary" onPress={onClear}>
                {w("clearFilters")}
              </Button>
            }
            body={w("emptyFilteredBody")}
            title={
              filters.type && !filters.q.trim() && !filters.actor && !filters.result
                ? w("emptyTypeTitle", { type: w(TYPE_KEY[filters.type]) })
                : w("emptyFilteredTitle")
            }
          />
        ) : (
          <FrameEmpty
            action={
              filters.since !== "7d" && filters.since !== "30d" && filters.since !== "all" ? (
                <Button size="sm" variant="secondary" onPress={() => onChange({ since: "7d" })}>
                  {w("show7d")}
                </Button>
              ) : undefined
            }
            body={w("emptyBody")}
            title={w("emptyTitle")}
          />
        )
      ) : (
        <div aria-busy={isFetching} className={isFetching ? "opacity-70" : undefined}>
          <OpsGrid<WebsiteActivityEntry>
            aria-label={w("tableLabel")}
            columns={columns}
            contentClassName="min-w-[960px]"
            data={data.entries}
            getRowId={(e) => e.id}
            onRowAction={(key) => {
              const found = data.entries.find((e) => e.id === String(key));
              if (found) setOpen(found);
            }}
          />
        </div>
      )}

      <nav aria-label={w("pager")} className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {w("range", {
            from: new Intl.NumberFormat(formatLocale).format(range.from),
            to: new Intl.NumberFormat(formatLocale).format(range.to),
            total: new Intl.NumberFormat(formatLocale).format(range.total),
          })}
        </p>
        <div className="flex items-center gap-2">
          <Button isDisabled={page <= 1} size="sm" variant="secondary" onPress={onPrevious}>
            {w("previous")}
          </Button>
          <Button
            isDisabled={!data.next}
            size="sm"
            variant="secondary"
            onPress={() => data.next && onNext(data.next)}
          >
            {w("next")}
          </Button>
        </div>
      </nav>

      {open ? <EntryDrawer entry={open} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function EntryDrawer({ entry, onClose }: { entry: WebsiteActivityEntry; onClose: () => void }) {
  const { w, who, text, fmtWhen } = useActivityWords();
  const r = resultOf(entry.action);
  const items = [
    { label: w("dOperator"), value: who(entry) },
    { label: w("dWhen"), value: w("dTimeNote", { when: fmtWhen(entry.at) }) },
    { label: w("dType"), value: w(TYPE_KEY[entry.type]) },
    {
      label: w("dWhere"),
      value: entry.subject.startsWith("/") ? <Address>{entry.subject}</Address> : entry.subject,
    },
    { label: w("dSource"), value: entry.source === "ops" ? w("srcOps") : w("srcEngine") },
    ...(entry.version !== null ? [{ label: w("dVersion"), value: String(entry.version) }] : []),
    ...(entry.fields.length > 0 ? [{ label: w("dFields"), value: entry.fields.join(", ") }] : []),
  ];
  return (
    <DetailDrawer eyebrow={w("drawerEyebrow")} isOpen title={entry.subject} onClose={onClose}>
      <div className="flex items-center gap-2">
        <ToneChip label={w(RESULT_KEY[r])} tone={RESULT_TONE[r]} />
        <span className="text-sm" dir="auto">
          {text(entry)}
        </span>
      </div>
      <Facts items={items} single />
      {entry.from !== null || entry.to !== null ? (
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div className="space-y-1">
            <p className="text-xs text-muted">{w("dBefore")}</p>
            <p
              className="rounded-control bg-danger-soft px-2 py-1 text-danger-soft-foreground"
              dir="auto"
            >
              <span aria-hidden>{"− "}</span>
              {entry.from ?? "—"}
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-muted">{w("dAfter")}</p>
            <p
              className="rounded-control bg-success-soft px-2 py-1 text-success-soft-foreground"
              dir="auto"
            >
              <span aria-hidden>{"+ "}</span>
              {entry.to ?? "—"}
            </p>
          </div>
        </div>
      ) : null}
      <div className="space-y-1">
        <p className="text-xs font-medium text-muted">{w("dReason")}</p>
        <p className="text-sm" dir="auto">
          {entry.reason ?? w("dNoReason")}
        </p>
      </div>
    </DetailDrawer>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Served from fallback                                                                       */
/* ------------------------------------------------------------------------------------------ */

/** The fallbacks grid's columns (module level, as `changeColumns`). */
function fallbackColumns({
  w,
  when,
  langName,
}: Pick<ActivityWords, "w" | "when"> & {
  langName: ReturnType<typeof useContentWords>["langName"];
}): DataGridColumn<WebsiteFallbackItem>[] {
  return [
    {
      id: "item",
      header: w("fbColItem"),
      isRowHeader: true,
      width: "1.6fr",
      minWidth: 200,
      cell: (i) => (
        <div className="space-y-0.5 py-1">
          <p className="font-semibold">{w(FALLBACK_KIND_KEY[i.kind])}</p>
          <Address>{i.where}</Address>
          <p className="text-xs text-muted">
            {i.origin === "reported" ? w("originReported") : w("originFound")}
          </p>
        </div>
      ),
    },
    {
      id: "sees",
      header: w("fbColSees"),
      width: 170,
      cell: (i) => <ToneChip label={w(SEES_KEY[i.visitorsSee])} tone="warning" />,
    },
    {
      id: "language",
      header: w("fbColLang"),
      width: 130,
      cell: (i) => (
        <span className="text-sm">{i.locale ? langName(i.locale) : w("allLanguages")}</span>
      ),
    },
    {
      id: "since",
      header: w("fbColSince"),
      width: 150,
      cell: (i) => <span className="text-sm">{when(i.since)}</span>,
    },
    {
      id: "seen",
      header: w("fbColSeen"),
      width: 150,
      cell: (i) => <span className="text-sm">{when(i.lastSeen)}</span>,
    },
    {
      id: "hits",
      header: w("fbColHits"),
      width: 130,
      align: "end",
      cell: (i) => <span className="tabular-nums">{i.hits}</span>,
    },
  ];
}

function FallbackTab({
  query,
  tabs,
}: {
  query: ReturnType<typeof useWebsiteFallbacks>;
  tabs: ReactNode;
}) {
  const { w, when } = useActivityWords();
  const { langName } = useContentWords();

  const items = useMemo(() => sortFallbacks(query.data?.items ?? []), [query.data]);

  if (query.isPending)
    return (
      <div className="space-y-4">
        <PageHeader title={w("title")} />
        {tabs}
        <Loading rows={5} />
      </div>
    );
  if (query.isError && !query.data) {
    return (
      <div className="space-y-4">
        <PageHeader title={w("title")} />
        {tabs}
        {isNoPermission(query.error) ? (
          <NoAccess title={w("noAccessTitle")} />
        ) : (
          <ContentError
            error={query.error}
            what={w("fbTitle")}
            onRetry={() => void query.refetch()}
          />
        )}
      </div>
    );
  }
  if (!query.data) return null;
  const report = query.data;

  const columns = fallbackColumns({ w, when, langName });

  return (
    <div className="space-y-4">
      <PageHeader
        actions={
          <Button
            isPending={query.isFetching}
            size="sm"
            variant="secondary"
            onPress={() => void query.refetch()}
          >
            <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
            {w("checkAgain")}
          </Button>
        }
        badge={
          items.length === 0 ? (
            <ToneChip icon={CircleCheck} label={w("fbNone")} size="md" tone="success" />
          ) : (
            <ToneChip
              icon={TriangleExclamation}
              label={w("fbCount", { count: items.length })}
              size="md"
              tone="warning"
            />
          )
        }
        description={w("fbHint")}
        title={w("fbTitle")}
      />
      {tabs}
      {!report.engineAvailable ? (
        <StatusNote
          icon={<TriangleExclamation aria-hidden className="size-4" />}
          status="warning"
          title={w("fbEngineDown")}
        />
      ) : null}
      {items.length === 0 ? (
        <FrameEmpty
          body={w("fbEmptyBody", { when: when(report.checkedAt) })}
          icon={<CircleCheck aria-hidden className="size-6 text-success-text" />}
          title={w("fbEmptyTitle")}
        />
      ) : (
        <OpsGrid<WebsiteFallbackItem>
          aria-label={w("fbTableLabel")}
          columns={columns}
          contentClassName="min-w-[900px]"
          data={items}
          getRowId={(i) => i.id}
        />
      )}
      <p className="text-xs text-muted">{w("fbChecked", { when: when(report.checkedAt) })}</p>
    </div>
  );
}
