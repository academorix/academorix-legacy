import type {
  WebsiteImportRowState,
  WebsiteRedirect,
  WebsiteRedirectImportPreview,
  WebsiteRedirectImportRow,
  WebsiteRedirectLiveCheck,
} from "@academorix/api";
import {
  useCreateWebsiteRedirect,
  useDeleteWebsiteRedirect,
  useImportWebsiteRedirects,
  usePreviewWebsiteRedirectImport,
  useUpdateWebsiteRedirect,
  useWebsiteRedirectCheck,
  useWebsiteRedirects,
} from "@academorix/api/react";
import {
  ArrowRight,
  CircleCheck,
  CircleExclamation,
  Clock,
  Ellipsis,
  Lock,
  Plus,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import {
  Button,
  Description,
  Dropdown,
  Input,
  Label,
  Modal,
  Radio,
  RadioGroup,
  Switch,
  Tabs,
  TextArea,
  TextField,
} from "@heroui/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { ToneChip } from "@/components/tone-chip";
import { useI18n } from "@/lib/i18n";
import { useWebsiteT } from "@/lib/website/i18n";
import { useOperatorNames } from "@/lib/website/operator-names";
import { cursorOffset, rangeOf } from "@/lib/website/pages";
import {
  canSaveRedirect,
  checkLook,
  IMPORT_ROW_LIMIT,
  IMPORT_SAMPLE,
  importCounts,
  importFileProblem,
  importLook,
  liveLines,
  loopText,
  REDIRECT_FILTERS,
  redirectFilterCount,
  redirectsCsv,
  redirectsQuery,
  type LiveLine,
  type RedirectFilter,
} from "@/lib/website/redirects";
import { redirectsStrings } from "@/lib/website/redirects-strings";
import { PageHeader, RefreshAction, SearchBox, StatusNote } from "@/ui";

import { Address, ContentError, copyText, NoAccess, useContentWords } from "./content-parts";
import {
  ActionDialog,
  FrameEmpty,
  FrameLoading,
  isNoPermission,
  ReadOnlyNote,
  WriteError,
} from "./ui";

/*
 * Website > Redirects (board OpsRedirects): the site's old-address-to-new-address rules. One
 * inline form adds a redirect with the live checks as you type (a loop cannot be saved; a chain
 * or an unpublished target only warns); a list import checks every row before anything is added;
 * every row says whether it is clean, part of a chain, aimed at an unpublished page, or a loop.
 * The landing edge reads the same rules from the backend (cached a minute). Every change needs a
 * fresh second factor (the global dialog). Reads are open; writes need the roster capability
 * `website` (`canEdit`).
 */

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** A site path the way the live check wants it: trimmed, with a leading slash when one is missing. */
const clean = (s: string): string => s.trim();

export function WebsiteRedirectsScreen() {
  const w = useWebsiteT(redirectsStrings);
  const [filter, setFilter] = useState<RedirectFilter>("all");
  const [search, setSearch] = useState("");
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const q = useDebounced(search, 300);
  const cursor = cursors.at(-1) ?? null;
  const query = useWebsiteRedirects(redirectsQuery(filter, q, cursor));

  const change = (next: { filter?: RedirectFilter; search?: string }) => {
    if (next.filter !== undefined) setFilter(next.filter);
    if (next.search !== undefined) setSearch(next.search);
    setCursors([null]);
  };

  if (query.isPending) {
    return (
      <div className="space-y-4">
        <PageHeader title={w("title")} />
        <FrameLoading rows={9} />
      </div>
    );
  }
  if (query.isError && !query.data) {
    return (
      <div className="space-y-4">
        <PageHeader title={w("title")} />
        {isNoPermission(query.error) ? (
          <NoAccess title={w("noAccessTitle")} />
        ) : (
          <ContentError error={query.error} what={w("what")} onRetry={() => void query.refetch()} />
        )}
      </div>
    );
  }
  if (!query.data) return null;
  return (
    <RedirectsBody
      cursor={cursor}
      data={query.data}
      filter={filter}
      isFetching={query.isFetching}
      page={cursors.length}
      search={search}
      onChange={change}
      onNext={(next) => setCursors((s) => [...s, next])}
      onPrevious={() => setCursors((s) => (s.length > 1 ? s.slice(0, -1) : s))}
      onRefresh={() => void query.refetch()}
    />
  );
}

type RedirectsData = NonNullable<ReturnType<typeof useWebsiteRedirects>["data"]>;

type DialogState =
  | { kind: "edit"; row: WebsiteRedirect }
  | { kind: "chain"; row: WebsiteRedirect }
  | { kind: "target"; row: WebsiteRedirect }
  | { kind: "remove"; row: WebsiteRedirect }
  | { kind: "import" }
  | null;

function RedirectsBody({
  data,
  filter,
  search,
  cursor,
  page,
  isFetching,
  onChange,
  onNext,
  onPrevious,
  onRefresh,
}: {
  data: RedirectsData;
  filter: RedirectFilter;
  search: string;
  cursor: string | null;
  page: number;
  isFetching: boolean;
  onChange: (next: { filter?: RedirectFilter; search?: string }) => void;
  onNext: (cursor: string) => void;
  onPrevious: () => void;
  onRefresh: () => void;
}) {
  const w = useWebsiteT(redirectsStrings);
  const { when } = useContentWords();
  const { formatLocale } = useI18n();
  const names = useOperatorNames();
  const { canEdit, counts } = data;
  const [dialog, setDialog] = useState<DialogState>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const number = useMemo(() => new Intl.NumberFormat(formatLocale), [formatLocale]);

  const tabLabel: Record<RedirectFilter, string> = {
    all: w("tabAll"),
    problems: w("tabProblems"),
    permanent: w("tabPermanent"),
    temporary: w("tabTemporary"),
  };

  const exportCsv = () => {
    const blob = new Blob([redirectsCsv(data.redirects)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "redirects.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const columns: DataGridColumn<WebsiteRedirect>[] = [
    {
      id: "from",
      header: w("colFrom"),
      isRowHeader: true,
      width: "1.2fr",
      minWidth: 160,
      cell: (r) => (
        <div className="space-y-0.5 py-1">
          <Address>{r.from}</Address>
          {r.locales ? <p className="text-xs text-muted">{w("alsoLocales")}</p> : null}
        </div>
      ),
    },
    {
      id: "to",
      header: w("colTo"),
      width: "1.2fr",
      minWidth: 160,
      cell: (r) => (
        <span className="flex items-center gap-1.5">
          <ArrowRight aria-hidden className="size-3.5 shrink-0 text-muted rtl:-scale-x-100" />
          <Address>{r.to}</Address>
        </span>
      ),
    },
    {
      id: "type",
      header: w("colType"),
      width: 150,
      cell: (r) => (
        <ToneChip
          icon={r.kind === "permanent" ? Lock : Clock}
          label={r.kind === "permanent" ? w("permanent301") : w("temporary302")}
          tone="default"
        />
      ),
    },
    {
      id: "visits",
      header: w("colVisits"),
      width: 130,
      align: "end",
      cell: (r) => <span className="tabular-nums">{number.format(r.hits30d)}</span>,
    },
    {
      id: "added",
      header: w("colAdded"),
      width: 170,
      cell: (r) => (
        <div className="space-y-0.5 text-sm">
          <p>{r.addedBy ? (names[r.addedBy] ?? "—") : w("siteConfig")}</p>
          <p className="text-xs text-muted">{when(r.addedAt)}</p>
        </div>
      ),
    },
    {
      id: "check",
      header: w("colCheck"),
      width: 190,
      cell: (r) =>
        r.check.state === "target_not_published" ||
        (r.check.state === "chain" && canEdit && r.check.suggestedTo) ? (
          <button
            className="rounded-full focus-visible:outline-2 focus-visible:outline-offset-2"
            type="button"
            onClick={() =>
              setDialog({ kind: r.check.state === "chain" ? "chain" : "target", row: r })
            }
          >
            <CheckChip row={r} />
          </button>
        ) : (
          <CheckChip row={r} />
        ),
    },
    {
      id: "actions",
      header: <span className="sr-only">{w("colActions")}</span>,
      width: 64,
      align: "end",
      cell: (r) => (
        <RowMenu
          canEdit={canEdit}
          row={r}
          onChain={() => setDialog({ kind: "chain", row: r })}
          onCopy={() =>
            void copyText(r.from).then((ok) => ok && setNotice(w("copied", { from: r.from })))
          }
          onEdit={() => setDialog({ kind: "edit", row: r })}
          onRemove={() => setDialog({ kind: "remove", row: r })}
        />
      ),
    },
  ];

  const offset = cursorOffset(cursor);
  const range = rangeOf(offset, data.redirects.length, data.total);
  const problemParts: string[] = [];
  if (counts.chains > 0) problemParts.push(w("pChain", { count: counts.chains }));
  if (counts.notPublished > 0)
    problemParts.push(w("pNotPublished", { count: counts.notPublished }));
  if (counts.loops > 0) problemParts.push(w("pLoop", { count: counts.loops }));
  const hasSearch = search.trim() !== "";

  return (
    <div className="space-y-4">
      <PageHeader
        actions={
          <>
            <RefreshAction isPending={isFetching} onRefresh={onRefresh} />
            {canEdit ? (
              <Button size="sm" variant="secondary" onPress={() => setDialog({ kind: "import" })}>
                {w("importList")}
              </Button>
            ) : null}
            <Button
              aria-describedby="redirects-export-note"
              isDisabled={data.redirects.length === 0}
              size="sm"
              variant="secondary"
              onPress={exportCsv}
            >
              {w("export")}
            </Button>
          </>
        }
        description={w("description", { count: counts.all })}
        title={w("title")}
      />
      <p className="sr-only" id="redirects-export-note">
        {w("exportNote")}
      </p>

      {!canEdit ? <ReadOnlyNote /> : null}
      {notice ? (
        <StatusNote
          icon={<CircleCheck aria-hidden className="size-4" />}
          status="success"
          title={notice}
        />
      ) : null}

      {canEdit ? <AddForm onDone={(text) => setNotice(text)} /> : null}

      {counts.problems > 0 ? (
        <StatusNote
          body={
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span>{w("problemsNote")}</span>
              {filter !== "problems" ? (
                <Button
                  size="sm"
                  variant="tertiary"
                  onPress={() => onChange({ filter: "problems" })}
                >
                  {w("showProblems")}
                </Button>
              ) : null}
            </span>
          }
          icon={<TriangleExclamation aria-hidden className="size-4" />}
          status="warning"
          title={w("problemsStrip", {
            count: counts.problems,
            parts: new Intl.ListFormat(formatLocale, { style: "long", type: "conjunction" }).format(
              problemParts,
            ),
          })}
        />
      ) : null}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <SearchBox label={w("search")} value={search} onChange={(v) => onChange({ search: v })} />
        <Tabs
          selectedKey={filter}
          onSelectionChange={(k) => onChange({ filter: String(k) as RedirectFilter })}
        >
          <Tabs.ListContainer>
            <Tabs.List aria-label={w("tabsLabel")}>
              {REDIRECT_FILTERS.map((f) => (
                <Tabs.Tab key={f} id={f}>
                  {tabLabel[f]}{" "}
                  <span className="ms-1 rounded-full bg-surface-secondary px-1.5 text-xs tabular-nums">
                    {number.format(redirectFilterCount(counts, f))}
                  </span>
                  <Tabs.Indicator />
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>
      </div>

      {data.redirects.length === 0 ? (
        hasSearch ? (
          <FrameEmpty
            action={
              <Button size="sm" variant="secondary" onPress={() => onChange({ search: "" })}>
                {w("clearSearch")}
              </Button>
            }
            body={w("emptySearchBody")}
            title={w("emptySearchTitle", { query: search.trim() })}
          />
        ) : filter !== "all" ? (
          <FrameEmpty
            action={
              <Button size="sm" variant="secondary" onPress={() => onChange({ filter: "all" })}>
                {w("clearFilters")}
              </Button>
            }
            title={w("emptyFilterTitle")}
          />
        ) : (
          <FrameEmpty body={w("emptyAllBody")} title={w("emptyAllTitle")} />
        )
      ) : (
        <div aria-busy={isFetching} className={isFetching ? "opacity-70" : undefined}>
          <DataGrid<WebsiteRedirect>
            aria-label={w("tableLabel")}
            columns={columns}
            contentClassName="min-w-[960px]"
            data={data.redirects}
            getRowId={(r) => r.id}
            scrollContainerClassName="overflow-auto"
            variant="secondary"
          />
        </div>
      )}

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

      {dialog?.kind === "edit" ? (
        <EditDialog
          row={dialog.row}
          onClose={() => setDialog(null)}
          onDone={(text) => {
            setDialog(null);
            setNotice(text);
          }}
        />
      ) : null}
      {dialog?.kind === "chain" ? (
        <ChainDialog
          row={dialog.row}
          onClose={() => setDialog(null)}
          onDone={(text) => {
            setDialog(null);
            setNotice(text);
          }}
        />
      ) : null}
      {dialog?.kind === "target" ? (
        <TargetDialog
          row={dialog.row}
          onClose={() => setDialog(null)}
          onEdit={() => setDialog({ kind: "edit", row: dialog.row })}
        />
      ) : null}
      {dialog?.kind === "remove" ? (
        <RemoveDialog
          row={dialog.row}
          onClose={() => setDialog(null)}
          onDone={(text) => {
            setDialog(null);
            setNotice(text);
          }}
        />
      ) : null}
      {dialog?.kind === "import" ? (
        <ImportDialog
          onClose={() => setDialog(null)}
          onDone={(text) => {
            setDialog(null);
            setNotice(text);
          }}
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Rows                                                                                       */
/* ------------------------------------------------------------------------------------------ */

function CheckChip({ row }: { row: WebsiteRedirect }) {
  const w = useWebsiteT(redirectsStrings);
  const look = checkLook(row.check.state);
  const label =
    row.check.state === "clean"
      ? w("chkClean")
      : row.check.state === "chain"
        ? w("chkChain", { hops: row.check.hops })
        : row.check.state === "loop"
          ? w("chkLoop")
          : w("chkNotPublished");
  return <ToneChip label={label} tone={look.tone} />;
}

function RowMenu({
  row,
  canEdit,
  onEdit,
  onChain,
  onCopy,
  onRemove,
}: {
  row: WebsiteRedirect;
  canEdit: boolean;
  onEdit: () => void;
  onChain: () => void;
  onCopy: () => void;
  onRemove: () => void;
}) {
  const w = useWebsiteT(redirectsStrings);
  const fixable = canEdit && row.check.state === "chain" && Boolean(row.check.suggestedTo);
  return (
    <Dropdown>
      <Button
        isIconOnly
        aria-label={w("rowActions", { from: row.from })}
        size="sm"
        variant="tertiary"
      >
        <Ellipsis aria-hidden className="size-4" />
      </Button>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu
          aria-label={w("rowActions", { from: row.from })}
          onAction={(key) => {
            switch (String(key)) {
              case "edit":
                onEdit();
                break;
              case "chain":
                onChain();
                break;
              case "copy":
                onCopy();
                break;
              case "remove":
                onRemove();
                break;
            }
          }}
        >
          {canEdit ? (
            <Dropdown.Item id="edit" textValue={w("actEdit")}>
              {w("actEdit")}
            </Dropdown.Item>
          ) : null}
          {fixable ? (
            <Dropdown.Item id="chain" textValue={w("actFixChain")}>
              {w("actFixChain")}
            </Dropdown.Item>
          ) : null}
          <Dropdown.Item id="copy" textValue={w("actCopy")}>
            {w("actCopy")}
          </Dropdown.Item>
          {canEdit ? (
            <Dropdown.Item id="remove" textValue={w("actRemove")} variant="danger">
              {w("actRemove")}
            </Dropdown.Item>
          ) : null}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* The live check                                                                             */
/* ------------------------------------------------------------------------------------------ */

/** The server's live check for what is typed (settles after the operator pauses). */
function useLiveCheck(from: string, to: string, excludeId?: string) {
  const f = useDebounced(clean(from), 350);
  const t = useDebounced(clean(to), 350);
  const ready = f !== "" && t !== "";
  const query = useWebsiteRedirectCheck(
    ready ? { from: f, to: t, ...(excludeId ? { excludeId } : {}) } : null,
  );
  // The check answers the settled text; until it catches up, Save stays off.
  const settled = f === clean(from) && t === clean(to);
  const check = ready && settled ? query.data : undefined;
  return { query, check, ready, settled, from: f, to: t };
}

function LiveChecks({
  check,
  from,
  isFetching,
}: {
  check: WebsiteRedirectLiveCheck | undefined;
  from: string;
  isFetching: boolean;
}) {
  const w = useWebsiteT(redirectsStrings);
  if (!check) {
    return isFetching ? (
      <p className="text-xs text-muted" role="status">
        {w("checking")}
      </p>
    ) : null;
  }
  const text = (l: LiveLine): string => {
    switch (l.id) {
      case "same":
        return w("liveSame");
      case "invalid":
        return w("liveInvalid");
      case "loop":
        return l.level === "ok" ? w("liveLoopOk") : w("liveLoopBlock");
      case "target":
        return l.level === "ok" ? w("liveTargetOk") : w("liveTargetWarn");
      case "duplicate":
        return l.level === "ok"
          ? w("liveDuplicateOk", { from })
          : w("liveDuplicateBlock", {
              from,
              to: check.duplicateOf?.to ?? "",
            });
      case "chain":
        return w("liveChainWarn", { hops: check.hops, end: check.finalTarget ?? "" });
    }
  };
  return (
    <div aria-live="polite" className="space-y-1.5">
      <ul className="space-y-1.5">
        {liveLines(check).map((l) => (
          <li
            key={l.id}
            className={`flex items-start gap-2 text-sm ${
              l.level === "block"
                ? "text-danger"
                : l.level === "warn"
                  ? "text-warning-text"
                  : "text-muted"
            }`}
          >
            {l.level === "ok" ? (
              <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success-text" />
            ) : l.level === "warn" ? (
              <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
            ) : (
              <CircleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
            )}
            <span>
              {l.level !== "ok" ? (
                <span className="sr-only">
                  {l.level === "block" ? w("liveBlocks") : w("liveWarns")}
                  {": "}
                </span>
              ) : null}
              {text(l)}
            </span>
          </li>
        ))}
      </ul>
      {check.loop && check.loopPath.length > 0 ? (
        <code
          className="block rounded-control bg-danger-soft p-2 text-xs text-danger-soft-foreground"
          dir="ltr"
        >
          {loopText(check.loopPath)}
        </code>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Add                                                                                        */
/* ------------------------------------------------------------------------------------------ */

function KindChoice({
  value,
  onChange,
}: {
  value: "permanent" | "temporary";
  onChange: (v: "permanent" | "temporary") => void;
}) {
  const w = useWebsiteT(redirectsStrings);
  return (
    <RadioGroup
      aria-label={w("typeLabel")}
      className="gap-2"
      value={value}
      variant="secondary"
      onChange={(v) => onChange(v as "permanent" | "temporary")}
    >
      <Radio value="permanent">
        <Radio.Content>
          <Radio.Control>
            <Radio.Indicator />
          </Radio.Control>
          <Label>{w("permanent")}</Label>
        </Radio.Content>
        <Description>{w("typePermanentBody")}</Description>
      </Radio>
      <Radio value="temporary">
        <Radio.Content>
          <Radio.Control>
            <Radio.Indicator />
          </Radio.Control>
          <Label>{w("temporary")}</Label>
        </Radio.Content>
        <Description>{w("typeTemporaryBody")}</Description>
      </Radio>
    </RadioGroup>
  );
}

function AddForm({ onDone }: { onDone: (text: string) => void }) {
  const w = useWebsiteT(redirectsStrings);
  const create = useCreateWebsiteRedirect();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [kind, setKind] = useState<"permanent" | "temporary">("permanent");
  const live = useLiveCheck(from, to);
  const can = canSaveRedirect(from, to, live.check) && !create.isPending;

  const submit = () => {
    if (!can) return;
    const f = clean(from);
    const t = clean(to);
    create.mutate(
      { from: f, to: t, kind, locales: true },
      {
        onSuccess: () => {
          setFrom("");
          setTo("");
          onDone(w("added", { from: f, to: t }));
        },
      },
    );
  };

  return (
    <form
      className="space-y-3 rounded-lg border border-separator bg-surface p-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        <TextField className="min-w-48 flex-1" name="from" value={from} onChange={setFrom}>
          <Label>{w("fromLabel")}</Label>
          <Input dir="ltr" placeholder={w("fromPlaceholder")} />
        </TextField>
        <ArrowRight aria-hidden className="mb-3 size-4 shrink-0 text-muted rtl:-scale-x-100" />
        <TextField className="min-w-48 flex-1" name="to" value={to} onChange={setTo}>
          <Label>{w("toLabel")}</Label>
          <Input dir="ltr" placeholder={w("toPlaceholder")} />
        </TextField>
        <div className="space-y-1">
          <p className="text-sm font-medium">{w("typeLabel")}</p>
          <div className="flex gap-2">
            {(["permanent", "temporary"] as const).map((k) => (
              <Button
                key={k}
                aria-pressed={kind === k}
                size="sm"
                variant={kind === k ? "primary" : "secondary"}
                onPress={() => setKind(k)}
              >
                {k === "permanent" ? w("permanent") : w("temporary")}
              </Button>
            ))}
          </div>
        </div>
        <Button isDisabled={!can} isPending={create.isPending} type="submit" variant="primary">
          <Plus aria-hidden className="size-4" />
          {w("addRedirect")}
        </Button>
      </div>
      <LiveChecks check={live.check} from={clean(from)} isFetching={live.ready && !live.check} />
      <WriteError error={create.error} />
    </form>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Edit                                                                                       */
/* ------------------------------------------------------------------------------------------ */

function EditDialog({
  row,
  onClose,
  onDone,
}: {
  row: WebsiteRedirect;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const w = useWebsiteT(redirectsStrings);
  const update = useUpdateWebsiteRedirect();
  const [from, setFrom] = useState(row.from);
  const [to, setTo] = useState(row.to);
  const [kind, setKind] = useState(row.kind);
  const [locales, setLocales] = useState(row.locales);
  const live = useLiveCheck(from, to, row.id);
  const can = canSaveRedirect(from, to, live.check) && !update.isPending;

  return (
    <Modal.Backdrop isOpen onOpenChange={(o) => (o ? null : onClose())}>
      <Modal.Container size="md">
        <Modal.Dialog aria-label={w("editTitle")}>
          <Modal.CloseTrigger aria-label={w("cancel")} />
          <Modal.Header>
            <Modal.Heading>{w("editTitle")}</Modal.Heading>
          </Modal.Header>
          <Modal.Body className="space-y-4">
            <TextField name="from" value={from} onChange={setFrom}>
              <Label>{w("fromLabel")}</Label>
              <Input dir="ltr" />
            </TextField>
            <TextField name="to" value={to} onChange={setTo}>
              <Label>{w("toLabel")}</Label>
              <Input dir="ltr" />
            </TextField>
            <KindChoice value={kind} onChange={setKind} />
            <Switch isSelected={locales} onChange={setLocales}>
              <Switch.Content>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
                <Label>{w("localesLabel")}</Label>
              </Switch.Content>
              <Description>{w("localesBody", { from: clean(from) })}</Description>
            </Switch>
            <LiveChecks
              check={live.check}
              from={clean(from)}
              isFetching={live.ready && !live.check}
            />
            <WriteError error={update.error} />
          </Modal.Body>
          <Modal.Footer>
            <Button variant="tertiary" onPress={onClose}>
              {w("cancel")}
            </Button>
            <Button
              isDisabled={!can}
              isPending={update.isPending}
              variant="primary"
              onPress={() =>
                update.mutate(
                  { id: row.id, from: clean(from), to: clean(to), kind, locales },
                  { onSuccess: () => onDone(w("edited", { from: clean(from) })) },
                )
              }
            >
              {w("saveRedirect")}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Chain, target not published, remove                                                        */
/* ------------------------------------------------------------------------------------------ */

function ChainDialog({
  row,
  onClose,
  onDone,
}: {
  row: WebsiteRedirect;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const w = useWebsiteT(redirectsStrings);
  const update = useUpdateWebsiteRedirect();
  const end = row.check.suggestedTo ?? row.check.finalTarget ?? row.to;
  return (
    <ActionDialog
      body={
        <div className="space-y-3">
          <p>{w("chainBody")}</p>
          <code className="block rounded-control bg-surface-secondary p-2 text-xs" dir="ltr">
            {row.from} {"→"} {row.to}
            {row.check.finalTarget && row.check.finalTarget !== row.to
              ? ` → ${row.check.finalTarget}`
              : ""}
          </code>
        </div>
      }
      confirmLabel={w("chainFix", { from: row.from, to: end })}
      error={update.error}
      isOpen
      isPending={update.isPending}
      reason="none"
      stepUp
      title={w("chainTitle", { hops: row.check.hops })}
      onClose={onClose}
      onConfirm={() =>
        update.mutate(
          { id: row.id, to: end },
          { onSuccess: () => onDone(w("chainFixed", { from: row.from, to: end })) },
        )
      }
    />
  );
}

function TargetDialog({
  row,
  onClose,
  onEdit,
}: {
  row: WebsiteRedirect;
  onClose: () => void;
  onEdit: () => void;
}) {
  const w = useWebsiteT(redirectsStrings);
  return (
    <Modal.Backdrop isOpen onOpenChange={(o) => (o ? null : onClose())}>
      <Modal.Container size="sm">
        <Modal.Dialog aria-label={w("targetTitle")}>
          <Modal.CloseTrigger aria-label={w("cancel")} />
          <Modal.Header>
            <Modal.Heading>{w("targetTitle")}</Modal.Heading>
          </Modal.Header>
          <Modal.Body className="space-y-3">
            <code className="block text-xs" dir="ltr">
              {row.from} {"→"} {row.to}
            </code>
            <StatusNote
              icon={<TriangleExclamation aria-hidden className="size-4" />}
              status="warning"
              title={w("targetBody", { target: row.to })}
            />
          </Modal.Body>
          <Modal.Footer>
            <Button variant="secondary" onPress={onEdit}>
              {w("targetChoose")}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function RemoveDialog({
  row,
  onClose,
  onDone,
}: {
  row: WebsiteRedirect;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const w = useWebsiteT(redirectsStrings);
  const remove = useDeleteWebsiteRedirect();
  return (
    <ActionDialog
      body={
        <div className="space-y-2">
          <p className="flex items-start gap-2 rounded-lg bg-warning-soft p-3 text-warning-soft-foreground">
            <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>
              <span className="block font-semibold">{w("removeBody")}</span>
              <span className="block text-xs">{w("removeVisits", { count: row.hits30d })}</span>
            </span>
          </p>
          <p className="text-xs">{w("removeNote")}</p>
        </div>
      }
      confirmLabel={w("removeConfirm")}
      error={remove.error}
      isOpen
      isPending={remove.isPending}
      reason="none"
      stepUp
      title={w("removeTitle", { from: row.from })}
      tone="danger"
      onClose={onClose}
      onConfirm={() =>
        remove.mutate({ id: row.id }, { onSuccess: () => onDone(w("removed", { from: row.from })) })
      }
    />
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Import                                                                                     */
/* ------------------------------------------------------------------------------------------ */

const IMPORT_STATE_KEY: Record<
  WebsiteImportRowState,
  "importReady" | "importExists" | "importLoop" | "importInvalid" | "importRepeated"
> = {
  ready: "importReady",
  exists: "importExists",
  loop: "importLoop",
  invalid: "importInvalid",
  repeated_in_file: "importRepeated",
};

function ImportDialog({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const w = useWebsiteT(redirectsStrings);
  const { formatLocale } = useI18n();
  const preview = usePreviewWebsiteRedirectImport();
  const run = useImportWebsiteRedirects();
  const [csv, setCsv] = useState("");
  const [fileProblem, setFileProblem] = useState<"big" | "type" | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const result: WebsiteRedirectImportPreview | undefined = preview.data;
  const counts = result ? importCounts(result) : null;

  const edit = (text: string) => {
    setCsv(text);
    preview.reset();
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const problem = importFileProblem(file);
    setFileProblem(problem);
    if (problem) return;
    edit(await file.text());
  };

  const columns = [
    { id: "from", header: w("importColFrom") },
    { id: "to", header: w("importColTo") },
    { id: "check", header: w("importColCheck") },
  ];

  return (
    <Modal.Backdrop isOpen onOpenChange={(o) => (o ? null : onClose())}>
      <Modal.Container size="lg">
        <Modal.Dialog aria-label={w("importTitle")}>
          <Modal.CloseTrigger aria-label={w("cancel")} />
          <Modal.Header>
            <Modal.Heading>{w("importTitle")}</Modal.Heading>
          </Modal.Header>
          <Modal.Body className="space-y-4">
            <p className="text-sm text-muted">{w("importBody", { limit: IMPORT_ROW_LIMIT })}</p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileRef}
                accept=".csv,.txt,text/csv,text/plain"
                aria-label={w("importChoose")}
                className="sr-only"
                type="file"
                onChange={(e) => void onFile(e.target.files?.[0])}
              />
              <Button size="sm" variant="secondary" onPress={() => fileRef.current?.click()}>
                {w("importChoose")}
              </Button>
              <Button size="sm" variant="tertiary" onPress={() => edit(IMPORT_SAMPLE)}>
                {w("importSample")}
              </Button>
            </div>
            {fileProblem ? (
              <p className="text-sm text-danger" role="alert">
                {fileProblem === "big"
                  ? w("importBig", { limit: IMPORT_ROW_LIMIT })
                  : w("importType")}
              </p>
            ) : null}
            <TextField name="csv" value={csv} onChange={edit}>
              <Label>{w("importPaste")}</Label>
              <TextArea dir="ltr" rows={5} />
            </TextField>
            <Button
              isDisabled={csv.trim() === ""}
              isPending={preview.isPending}
              size="sm"
              variant="secondary"
              onPress={() => preview.mutate({ csv })}
            >
              {w("importCheck")}
            </Button>
            <WriteError error={preview.error} />

            {result ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{w("importPreview")}</h3>
                  <span className="text-xs text-muted">
                    {w("importRows", { count: result.rows.length })}
                  </span>
                </div>
                <div className="max-h-64 overflow-auto rounded-lg border border-separator">
                  <table aria-label={w("importPreview")} className="w-full text-sm">
                    <thead className="sticky top-0 bg-surface text-start text-xs text-muted">
                      <tr>
                        {columns.map((c) => (
                          <th key={c.id} className="px-3 py-2 text-start font-medium" scope="col">
                            {c.header}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {result.rows.map((r: WebsiteRedirectImportRow) => (
                        <tr key={`${r.line}:${r.from}`} className="border-t border-separator">
                          <td className="px-3 py-2">
                            <Address>{r.from}</Address>
                          </td>
                          <td className="px-3 py-2">
                            <Address>{r.to}</Address>
                          </td>
                          <td className="px-3 py-2">
                            <ToneChip
                              label={w(IMPORT_STATE_KEY[r.state])}
                              tone={importLook(r.state).tone}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {counts ? (
                  <p className="text-xs text-muted">
                    {[
                      w("importCounts", {
                        ready: new Intl.NumberFormat(formatLocale).format(counts.ready),
                      }),
                      counts.skipped > 0 ? w("importSkipped", { count: counts.skipped }) : null,
                      counts.loops > 0 ? w("importLoops", { count: counts.loops }) : null,
                      counts.invalid > 0
                        ? w("importInvalidCount", { count: counts.invalid })
                        : null,
                      counts.repeated > 0
                        ? w("importRepeatedCount", { count: counts.repeated })
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                ) : null}
                {result.truncated ? (
                  <p className="text-xs text-warning-text">
                    {w("importTruncated", { limit: IMPORT_ROW_LIMIT })}
                  </p>
                ) : null}
                {result.ready === 0 ? (
                  <p className="text-sm text-muted">{w("importNothing")}</p>
                ) : null}
              </div>
            ) : null}
            <WriteError error={run.error} />
          </Modal.Body>
          <Modal.Footer>
            <Button variant="tertiary" onPress={onClose}>
              {w("cancel")}
            </Button>
            <Button
              isDisabled={!result || result.ready === 0}
              isPending={run.isPending}
              variant="primary"
              onPress={() =>
                run.mutate(
                  { csv },
                  {
                    onSuccess: (r) =>
                      onDone(
                        w("importDone", {
                          added: r.added,
                          skipped: r.skipped + r.loops + r.invalid,
                        }),
                      ),
                  },
                )
              }
            >
              {w("importConfirm", { count: result?.ready ?? 0 })}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
