import type { Translate } from "@academorix/i18n";
import type { WebsiteLocaleStatus, WebsitePageKind, WebsitePageRow } from "@academorix/api";
import { useUnscheduleWebsitePage, useWebsitePages } from "@academorix/api/react";
import {
  Calendar,
  Copy,
  Ellipsis,
  Eye,
  ArrowUpRightFromSquare,
  ClockArrowRotateLeft,
  CircleCheck,
  Lock,
} from "@gravity-ui/icons";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Button, Dropdown, Tabs } from "@heroui/react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, type NavigateFunction } from "react-router";

import { Picker } from "@/components/picker";
import { LANGUAGE_STATE } from "@/lib/website/format";
import { commonStrings, useWebsiteT } from "@/lib/website/i18n";
import {
  canPublishRow,
  cursorOffset,
  EMPTY_PAGE_FILTERS,
  editorsOf,
  hasPageFilters,
  missingAcross,
  PAGE_TABS,
  pageHref,
  pagesQuery,
  rangeOf,
  tabCount,
  type PageFilters,
  type PageTab,
} from "@/lib/website/pages";
import { pagesStrings } from "@/lib/website/pages-strings";
import { asSiteLanguage, isBetaLanguage, LANGUAGE_ORDER } from "@/lib/website/site-languages";
import { PageHeader, RefreshAction, SearchBox, StatusNote, Loading } from "@/ui";

import {
  Address,
  ContentError,
  copyText,
  KindTag,
  LangPips,
  NoAccess,
  PageStatusChip,
  safeHref,
  useContentWords,
} from "./content-parts";
import { ActionDialog, FrameEmpty, isNoPermission, ReadOnlyNote, toastDone } from "./ui";

/*
 * Website > Pages (board OpsWebsitePages): every page of academorix.com with its three languages,
 * its state and who last edited it. Tabs count what waits (changes, a missing language,
 * scheduled, drafts); filters narrow by type, language, language state and editor. A row opens
 * the page (preview, publish, history) or its editor in a new tab. Words and pictures are
 * written in the content engine, never here. Publishing is on the page's own screen (it shows
 * what changes first); a row's Publish opens it. Reads are open to every operator, writes need
 * the roster capability `website` (the server's `canEdit` says so).
 */

const ALL = "__all";

/** A value that settles after the operator stops typing (the search box does not ask per key). */
function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function WebsitePagesScreen() {
  const w = useWebsiteT(pagesStrings);
  const [filters, setFilters] = useState<PageFilters>(EMPTY_PAGE_FILTERS);
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [unschedule, setUnschedule] = useState<WebsitePageRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const q = useDebounced(filters.q, 300);
  const cursor = cursors.at(-1) ?? null;
  const query = useWebsitePages(pagesQuery({ ...filters, q }, cursor));

  const change = (next: Partial<PageFilters>) => {
    setFilters((f) => ({ ...f, ...next }));
    setCursors([null]);
    setNotice(null);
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
      {query.isPending ? (
        <Loading rows={9} />
      ) : query.isError && !query.data ? (
        isNoPermission(query.error) ? (
          <NoAccess title={w("noAccessTitle")} />
        ) : (
          <ContentError error={query.error} what={w("what")} onRetry={() => void query.refetch()} />
        )
      ) : query.data ? (
        <PagesBody
          canEdit={query.data.canEdit}
          cursor={cursor}
          data={query.data}
          filters={filters}
          isFetching={query.isFetching}
          notice={notice}
          onChange={change}
          onClear={() => change({ ...EMPTY_PAGE_FILTERS, tab: filters.tab, q: "" })}
          onNext={(next) => setCursors((s) => [...s, next])}
          onPrevious={() => setCursors((s) => (s.length > 1 ? s.slice(0, -1) : s))}
          onUnschedule={setUnschedule}
          page={cursors.length}
        />
      ) : null}
      {unschedule ? (
        <UnscheduleDialog
          page={unschedule}
          onClose={() => setUnschedule(null)}
          onDone={(text) => {
            setUnschedule(null);
            setNotice(text);
            toastDone(text);
          }}
        />
      ) : null}
    </div>
  );
}

type PagesData = NonNullable<ReturnType<typeof useWebsitePages>["data"]>;

type PagesW = Translate<keyof (typeof pagesStrings)["en"]>;
type ContentWords = ReturnType<typeof useContentWords>;

/**
 * The page list's columns. A plain function at module level (not defined inside the screen's
 * render): its cells are render callbacks for the grid, and each call returns fresh closures over
 * the words and handlers it is given, exactly as before.
 */
function pageColumns({
  w,
  p,
  when,
  canEdit,
  navigate,
  onUnschedule,
}: {
  w: PagesW;
  p: ContentWords["p"];
  when: ContentWords["when"];
  canEdit: boolean;
  navigate: NavigateFunction;
  onUnschedule: (row: WebsitePageRow) => void;
}): DataGridColumn<WebsitePageRow>[] {
  return [
    {
      id: "page",
      header: w("colPage"),
      isRowHeader: true,
      width: "2fr",
      minWidth: 220,
      cell: (r) => (
        <div className="min-w-0 space-y-0.5 py-1">
          <Link className="font-semibold text-link hover:underline" to={pageHref(r)}>
            {r.title}
          </Link>
          <div>
            <Address>{r.address}</Address>
          </div>
          {r.legal ? (
            <p className="flex items-center gap-1 text-xs text-muted">
              <Lock aria-hidden className="size-3" />
              {p("legalNote")}
            </p>
          ) : null}
        </div>
      ),
    },
    { id: "type", header: w("colType"), width: 120, cell: (r) => <KindTag kind={r.kind} /> },
    {
      id: "languages",
      header: w("colLanguages"),
      width: 230,
      minWidth: 200,
      cell: (r) => <LangPips languages={r.languages} />,
    },
    {
      id: "edited",
      header: w("colEdited"),
      width: 160,
      cell: (r) => (
        <div className="space-y-0.5 text-sm">
          <p>{r.lastEditedBy?.name ?? "—"}</p>
          <p className="text-xs text-muted">{when(r.lastEditedAt)}</p>
        </div>
      ),
    },
    {
      id: "status",
      header: w("colStatus"),
      width: 200,
      cell: (r) => <PageStatusChip row={r} />,
    },
    {
      id: "actions",
      header: <span className="sr-only">{w("colActions")}</span>,
      width: 200,
      align: "end",
      cell: (r) => (
        <div className="flex items-center justify-end gap-1">
          {canPublishRow(r, canEdit) ? (
            <Button
              aria-label={w("publishPage", { page: r.title })}
              size="sm"
              variant="secondary"
              onPress={() => void navigate(pageHref(r), { state: { publish: true } })}
            >
              {w("publish")}
            </Button>
          ) : null}
          <RowMenu canEdit={canEdit} row={r} onUnschedule={() => onUnschedule(r)} />
        </div>
      ),
    },
  ];
}

function PagesBody({
  data,
  filters,
  canEdit,
  cursor,
  page,
  isFetching,
  notice,
  onChange,
  onClear,
  onNext,
  onPrevious,
  onUnschedule,
}: {
  data: PagesData;
  filters: PageFilters;
  canEdit: boolean;
  cursor: string | null;
  page: number;
  isFetching: boolean;
  notice: string | null;
  onChange: (next: Partial<PageFilters>) => void;
  onClear: () => void;
  onNext: (cursor: string) => void;
  onPrevious: () => void;
  onUnschedule: (row: WebsitePageRow) => void;
}) {
  const w = useWebsiteT(pagesStrings);
  const c = useWebsiteT(commonStrings);
  const { p, formatLocale, langName, kindName, listShort, when } = useContentWords();
  const navigate = useNavigate();

  const tabLabel: Record<PageTab, string> = {
    all: w("tabAll"),
    changes: w("tabChanges"),
    missing_language: w("tabMissing"),
    scheduled: w("tabScheduled"),
    draft: w("tabDrafts"),
  };

  const editors = useMemo(() => {
    const list = editorsOf(data.pages);
    // Keep the chosen editor in the list even when this page of rows does not hold them.
    if (filters.editedBy && !list.some((e) => e.id === filters.editedBy)) {
      list.push({ id: filters.editedBy, name: filters.editedBy });
    }
    return list;
  }, [data.pages, filters.editedBy]);

  const stateLabel = (s: WebsiteLocaleStatus) => c(LANGUAGE_STATE[s].label);

  const columns = pageColumns({ w, p, when, canEdit, navigate, onUnschedule });

  // What the filters say, for the empty state ("Language is Russian and Status is Scheduled").
  const filterWords: string[] = [];
  if (filters.q.trim()) filterWords.push(w("fSearch", { value: filters.q.trim() }));
  if (filters.tab !== "all") filterWords.push(w("fTab", { value: tabLabel[filters.tab] }));
  if (filters.type)
    filterWords.push(w("fType", { value: kindName(filters.type as WebsitePageKind) }));
  if (filters.language) filterWords.push(w("fLanguage", { value: langName(filters.language) }));
  if (filters.languageStatus) {
    filterWords.push(w("fLangState", { value: stateLabel(filters.languageStatus) }));
  }
  if (filters.editedBy) {
    const name = editors.find((e) => e.id === filters.editedBy)?.name ?? filters.editedBy;
    filterWords.push(w("fEditor", { value: name }));
  }

  const offset = cursorOffset(cursor);
  const range = rangeOf(offset, data.pages.length, data.total);
  const missing = missingAcross(data.pages);

  return (
    <div className="space-y-4">
      {!canEdit ? <ReadOnlyNote /> : null}
      {data.source === "fake" ? <StatusNote status="default" title={p("sampleData")} /> : null}
      {notice ? (
        <StatusNote
          icon={<CircleCheck aria-hidden className="size-4" />}
          status="success"
          title={notice}
        />
      ) : null}
      <Tabs
        selectedKey={filters.tab}
        onSelectionChange={(k) => onChange({ tab: String(k) as PageTab })}
      >
        <Tabs.ListContainer>
          <Tabs.List aria-label={w("tabsLabel")}>
            {PAGE_TABS.map((t) => (
              <Tabs.Tab key={t} id={t}>
                {tabLabel[t]}{" "}
                <span className="ms-1 rounded-full bg-surface-secondary px-1.5 text-xs tabular-nums">
                  {tabCount(data.counts, t)}
                </span>
                <Tabs.Indicator />
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>
      </Tabs>

      <div className="flex flex-wrap items-end gap-x-3 gap-y-3">
        <SearchBox label={w("search")} value={filters.q} onChange={(v) => onChange({ q: v })} />
        <Picker
          className="w-44"
          label={w("filterType")}
          options={[
            { id: ALL, label: w("allTypes") },
            ...data.types.map((t) => ({ id: t, label: kindName(t) })),
          ]}
          value={filters.type ?? ALL}
          onChange={(id) => onChange({ type: id && id !== ALL ? id : null })}
        />
        <Picker
          className="w-44"
          label={w("filterLanguage")}
          options={[
            { id: ALL, label: w("anyLanguage") },
            ...LANGUAGE_ORDER.map((l) => ({
              id: l,
              textValue: l,
              label: isBetaLanguage(l) ? `${langName(l)} · ${p("betaMark")}` : langName(l),
            })),
          ]}
          value={filters.language ?? ALL}
          onChange={(id) => onChange({ language: id && id !== ALL ? asSiteLanguage(id) : null })}
        />
        <Picker
          className="w-44"
          label={w("filterLangState")}
          options={[
            { id: ALL, label: w("anyState") },
            ...(["published", "draft", "missing"] as const).map((s) => ({
              id: s,
              label: stateLabel(s),
            })),
          ]}
          value={filters.languageStatus ?? ALL}
          onChange={(id) =>
            onChange({ languageStatus: id && id !== ALL ? (id as WebsiteLocaleStatus) : null })
          }
        />
        <Picker
          className="w-48"
          label={w("filterEditedBy")}
          options={[
            { id: ALL, label: w("anyone") },
            ...editors.map((e) => ({ id: e.id, label: e.name })),
          ]}
          value={filters.editedBy ?? ALL}
          onChange={(id) => onChange({ editedBy: id && id !== ALL ? id : null })}
        />
        <p className="ms-auto pb-2 text-sm text-muted" role="status">
          {w("shown", { shown: data.pages.length, total: data.total })}
        </p>
      </div>

      {data.pages.length === 0 ? (
        hasPageFilters(filters) || filters.tab !== "all" ? (
          <FrameEmpty
            action={
              <Button size="sm" variant="secondary" onPress={onClear}>
                {w("clearFilters")}
              </Button>
            }
            body={w("emptyFilteredBody", {
              filters: new Intl.ListFormat(formatLocale, {
                style: "long",
                type: "conjunction",
              }).format(filterWords),
            })}
            title={w("emptyFilteredTitle")}
          />
        ) : (
          <FrameEmpty body={w("emptyAllBody")} title={w("emptyAllTitle")} />
        )
      ) : (
        <div aria-busy={isFetching} className={isFetching ? "opacity-70" : undefined}>
          <DataGrid<WebsitePageRow>
            aria-label={w("tableLabel")}
            columns={columns}
            contentClassName="min-w-[1000px]"
            data={data.pages}
            getRowId={(r) => r.key}
            scrollContainerClassName="overflow-auto"
            variant="secondary"
          />
        </div>
      )}

      {filters.tab === "changes" && data.pages.length > 0 ? (
        <p className="text-sm text-muted">{w("noteChanges")}</p>
      ) : null}
      {filters.tab === "missing_language" && missing.length > 0 ? (
        <StatusNote status="warning" title={w("noteMissing", { languages: listShort(missing) })} />
      ) : null}
      {filters.tab === "scheduled" && data.pages.length > 0 ? (
        <p className="text-sm text-muted">{w("noteScheduled")}</p>
      ) : null}

      <nav aria-label={w("pager")} className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {w("range", { from: range.from, to: range.to, total: range.total })}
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
    </div>
  );
}

/** A row's `•••`: the editor, the preview, publish, history, copy the address (and unschedule). */
function RowMenu({
  row,
  canEdit,
  onUnschedule,
}: {
  row: WebsitePageRow;
  canEdit: boolean;
  onUnschedule: () => void;
}) {
  const w = useWebsiteT(pagesStrings);
  const c = useWebsiteT(commonStrings);
  const navigate = useNavigate();
  const editor = safeHref(row.editUrl);
  return (
    <Dropdown>
      <Button
        isIconOnly
        aria-label={w("rowActions", { page: row.title })}
        size="sm"
        variant="tertiary"
      >
        <Ellipsis aria-hidden className="size-4" />
      </Button>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu
          aria-label={w("rowActions", { page: row.title })}
          onAction={(key) => {
            switch (String(key)) {
              case "editor":
                if (editor) window.open(editor, "_blank", "noopener,noreferrer");
                break;
              case "preview":
                void navigate(pageHref(row));
                break;
              case "publish":
                void navigate(pageHref(row), { state: { publish: true } });
                break;
              case "history":
                void navigate(`${pageHref(row)}#history`);
                break;
              case "copy":
                void copyText(row.address);
                break;
              case "unschedule":
                onUnschedule();
                break;
              case "time":
                void navigate(pageHref(row), { state: { schedule: true } });
                break;
            }
          }}
        >
          {editor ? (
            <Dropdown.Item id="editor" textValue={`${w("actEditor")} (${c("newTab")})`}>
              <span className="flex items-center gap-2">
                <ArrowUpRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
                {w("actEditor")}
                <span className="sr-only">({c("newTab")})</span>
              </span>
            </Dropdown.Item>
          ) : null}
          <Dropdown.Item id="preview" textValue={w("actPreview")}>
            <span className="flex items-center gap-2">
              <Eye aria-hidden className="size-4" />
              {w("actPreview")}
            </span>
          </Dropdown.Item>
          {canPublishRow(row, canEdit) ? (
            <Dropdown.Item id="publish" textValue={w("publish")}>
              <span className="flex items-center gap-2">
                <CircleCheck aria-hidden className="size-4" />
                {w("publish")}
              </span>
            </Dropdown.Item>
          ) : null}
          {canEdit && row.status === "scheduled" ? (
            <Dropdown.Item id="time" textValue={w("actChangeTime")}>
              <span className="flex items-center gap-2">
                <Calendar aria-hidden className="size-4" />
                {w("actChangeTime")}
              </span>
            </Dropdown.Item>
          ) : null}
          {canEdit && row.status === "scheduled" ? (
            <Dropdown.Item id="unschedule" textValue={w("actUnschedule")}>
              <span className="flex items-center gap-2">
                <Calendar aria-hidden className="size-4" />
                {w("actUnschedule")}
              </span>
            </Dropdown.Item>
          ) : null}
          <Dropdown.Item id="history" textValue={w("actHistory")}>
            <span className="flex items-center gap-2">
              <ClockArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
              {w("actHistory")}
            </span>
          </Dropdown.Item>
          <Dropdown.Item id="copy" textValue={w("actCopy")}>
            <span className="flex items-center gap-2">
              <Copy aria-hidden className="size-4" />
              {w("actCopy")}
            </span>
          </Dropdown.Item>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

/** Takes a page off its schedule (a fresh second factor; a reason is optional). */
function UnscheduleDialog({
  page,
  onClose,
  onDone,
}: {
  page: WebsitePageRow;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const w = useWebsiteT(pagesStrings);
  const unschedule = useUnscheduleWebsitePage();
  return (
    <ActionDialog
      body={w("unscheduleBody")}
      confirmLabel={w("unscheduleConfirm")}
      error={unschedule.error}
      isOpen
      isPending={unschedule.isPending}
      reason="optional"
      stepUp
      subject={page.title}
      title={w("unscheduleTitle", { page: page.title })}
      onClose={onClose}
      onConfirm={(reason) =>
        unschedule.mutate(
          { docType: page.docType, slug: page.slug, ...(reason ? { reason } : {}) },
          { onSuccess: () => onDone(w("unscheduledDone", { page: page.title })) },
        )
      }
    />
  );
}
