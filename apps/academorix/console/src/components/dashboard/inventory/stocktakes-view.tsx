/**
 * Stocktakes (ACA-776): a whole-branch count of kit stock on the one stock ledger. Opening one lists
 * every kit product and size with the shelf level at that moment; staff type what they count (saved
 * as they go, no stock moves), then post it: the server sets the shelf to each counted line, one
 * `counted` movement each. Cancelling moves nothing. The branch comes from the header scope switcher
 * or the picker here; the server re-checks it against the caller's grants. Counting is blind by
 * default; differences read in words and sign, never colour alone; every count box has its label.
 *
 * The count sheet is the data-entry table of apps/academorix/docs/src/internal/standards/ui.md 5g.7 (CTO ruling, 30 Nov 2026): a
 * HeroUI Table, one labelled count box per row, Enter and arrow-down move down the column (Shift+Enter
 * and arrow-up back up), and a totals row for the lines shown. The table is a react-aria grid, which
 * would take the arrow keys and typed characters from a box inside a cell, so the sheet's wrapper
 * handles the keys of its count boxes in the capture phase (`entryKey` in ./stocktake-model).
 *
 * Only the sheet's table (in SheetBody) and its rows (SheetRow, TotalsRow) sit between the
 * check-platform data-entry markers; the rest of this file keeps the console's table rule, so the
 * stocktake list stays a ResourceTable (scripts/check-platform.mjs, ACA-776 follow-up).
 */
import {
  SHOP_STOCKTAKE_STATUSES,
  type ShopStocktake,
  type ShopStocktakeDetail,
  type ShopStocktakeLine,
} from "@academorix/api";
import {
  useAdminShopStocktake,
  useAdminShopStocktakes,
  useCancelShopStocktake,
  useOpenShopStocktake,
  usePostShopStocktake,
  useRecordShopStocktakeCounts,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { useActiveScope, useScopeLabel } from "@academorix/tenancy";
import { Button, Input, Label, Switch, Table, TextField } from "@heroui/react";
import { type KeyboardEvent as ReactKeyboardEvent, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";

import { LifecycleChip } from "@/components/platform";
import { notify } from "@/components/platform/notify";
import { PageState } from "@/components/platform/page-states";
import { useT } from "@/components/i18n/i18n";

import { KpiStrip, MetricKpi } from "../analytics";
import { ConfirmDialog, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { formatDateTime, formatNumber } from "../format";
import { SelectField } from "../pickers";
import {
  entryKey,
  filterLines,
  lineKey,
  openAt,
  parseCount,
  pendingCounts,
  saveBatches,
  savedText,
  sheetSummary,
  sheetTotals,
  shownVariance,
  sortLines,
  stocktakeLifecycle,
  type Drafts,
  type SheetTotals,
} from "./stocktake-model";

const PARAM = "stocktake";
/** The data attribute that marks a count box and holds its row on the sheet. */
const ENTRY_ATTR = "data-entry-index";

/** Focuses the count box on row `index` inside `root` and selects its text, ready to type over. */
function focusEntry(root: HTMLElement | null, index: number) {
  const box = root?.querySelector(`input[${ENTRY_ATTR}="${index}"]`);
  if (box instanceof HTMLInputElement) {
    box.focus();
    box.select();
  }
}

/** The Shop page's Stocktakes tab: the list, or one sheet when `?stocktake=<id>` names it. */
export function StocktakesTab() {
  const [params, setParams] = useSearchParams();
  const selected: Id<"shopStocktake"> | null = params.get(PARAM);
  const choose = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set(PARAM, id);
    else next.delete(PARAM);
    setParams(next, { replace: false });
  };
  return selected ? (
    <StocktakeSheet id={selected} onBack={() => choose(null)} />
  ) : (
    <StocktakeList onOpen={(id) => choose(id)} />
  );
}

function useStatusLabel() {
  const t = useT();
  return (s: ShopStocktake["status"]) =>
    s === "open"
      ? t("console.inventory.stocktake.status.open")
      : s === "posted"
        ? t("console.inventory.stocktake.status.posted")
        : t("console.inventory.stocktake.status.cancelled");
}

function StocktakeStatusChip({ status }: { status: ShopStocktake["status"] }) {
  const label = useStatusLabel();
  return <LifecycleChip label={label(status)} status={stocktakeLifecycle(status)} />;
}

function useColumns() {
  const t = useT();
  const statusLabel = useStatusLabel();
  const scopeLabel = useScopeLabel();
  return useMemo<readonly ResourceColumn<ShopStocktake>[]>(
    () => [
      {
        id: "opened",
        header: t("console.inventory.stocktake.col.opened"),
        isPrimary: true,
        sortable: true,
        value: (r) => r.openedAt,
        cell: (r) => <span className="font-semibold">{formatDateTime(r.openedAt)}</span>,
      },
      {
        id: "branch",
        header: scopeLabel("branch"),
        sortable: true,
        card: "subtitle",
        value: (r) => r.scopeName ?? "",
      },
      {
        id: "progress",
        header: t("console.inventory.stocktake.col.counted"),
        align: "end",
        card: "field",
        value: (r) => r.countedCount,
        cell: (r) => (
          <span className="type-data whitespace-nowrap">
            {t("console.inventory.stocktake.progress", {
              counted: r.countedCount,
              total: r.lineCount,
            })}
          </span>
        ),
      },
      {
        id: "variance",
        header: t("console.inventory.stocktake.col.variance"),
        align: "end",
        sortable: true,
        value: (r) => r.varianceUnits,
        cell: (r) => <span className="type-data">{formatNumber(r.varianceUnits)}</span>,
      },
      {
        id: "status",
        header: t("console.inventory.stocktake.col.status"),
        sortable: true,
        card: "status",
        value: (r) => statusLabel(r.status),
        cell: (r) => <StocktakeStatusChip status={r.status} />,
      },
      {
        id: "closed",
        header: t("console.inventory.stocktake.col.closed"),
        sortable: true,
        value: (r) => r.closedAt ?? "",
        cell: (r) => (r.closedAt ? formatDateTime(r.closedAt) : "—"),
      },
    ],
    [t, statusLabel, scopeLabel],
  );
}

function StocktakeList({ onOpen }: { onOpen: (id: string) => void }) {
  const t = useT();
  const statusLabel = useStatusLabel();
  const { scope } = useActiveScope();
  const scopeId: Id<"scope"> | undefined = scope?.id ?? undefined;
  const list = useAdminShopStocktakes(scopeId ? { scopeId } : undefined);
  const rows = useResource<ShopStocktake>({
    noun: "stocktake",
    plural: "stocktakes",
    list: { ...list, data: list.data?.stocktakes },
  });
  const columns = useColumns();
  const [starting, setStarting] = useState(false);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="type-body max-w-prose text-muted">{t("console.inventory.stocktake.intro")}</p>
        {!starting ? (
          <Button variant="primary" onPress={() => setStarting(true)}>
            {t("console.inventory.stocktake.start")}
          </Button>
        ) : null}
      </div>
      {starting ? (
        <OpenStocktakeForm
          existing={list.data?.stocktakes ?? []}
          onCancel={() => setStarting(false)}
          onOpened={(id) => {
            setStarting(false);
            onOpen(id);
          }}
        />
      ) : null}
      <ResourceTable
        ariaLabel={t("console.inventory.stocktake.title")}
        columns={columns}
        csvFilename="shop-stocktakes"
        displayId={(r) => r.id}
        empty={{
          title: t("console.inventory.stocktake.empty.title"),
          description: t("console.inventory.stocktake.empty.description"),
          pictogram: "invoice",
        }}
        filters={[
          {
            id: "status",
            label: t("console.inventory.stocktake.col.status"),
            allLabel: t("console.inventory.stocktake.filter.allStatuses"),
            options: SHOP_STOCKTAKE_STATUSES.map((s) => ({
              id: s,
              label: statusLabel(s),
            })),
            match: (r, v) => r.status === v,
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "opened", direction: "descending" }}
        resource={rows}
        rowActions={[
          {
            id: "open",
            label: t("console.inventory.stocktake.openSheet"),
            onAction: (r) => onOpen(r.id),
          },
        ]}
        searchPlaceholder={t("console.inventory.stocktake.search")}
        onView={(r) => onOpen(r.id)}
      />
    </div>
  );
}

function OpenStocktakeForm({
  existing,
  onCancel,
  onOpened,
}: {
  existing: readonly ShopStocktake[];
  onCancel: () => void;
  onOpened: (id: string) => void;
}) {
  const t = useT();
  const scopeLabel = useScopeLabel();
  const { scope, options } = useActiveScope();
  const branches = options.filter((o) => o.id !== null);
  const [scopeId, setScopeId] = useState<string | null>(scope?.id ?? branches[0]?.id ?? null);
  const [note, setNote] = useState("");
  const open = useOpenShopStocktake();
  const already = openAt(existing, scopeId);

  const submit = () => {
    if (!scopeId) return;
    open.mutate(
      { scopeId, note: note.trim() || null },
      {
        onSuccess: (d) => {
          notify.success(t("console.inventory.stocktake.opened"));
          onOpened(d.stocktake.id);
        },
        onError: (e) => notify.apiError(e),
      },
    );
  };

  return (
    <section
      aria-labelledby="stocktake-open"
      className="space-y-4 rounded-surface border border-border bg-surface p-4"
    >
      <h2 className="type-h4" id="stocktake-open">
        {t("console.inventory.stocktake.start")}
      </h2>
      <p className="type-small text-muted">{t("console.inventory.stocktake.startHint")}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          isRequired
          label={scopeLabel("branch")}
          options={branches.map((b) => ({ id: String(b.id), label: b.label }))}
          value={scopeId}
          onChange={setScopeId}
        />
        <TextField value={note} onChange={setNote}>
          <Label>{t("console.inventory.stocktake.note")}</Label>
          <Input maxLength={500} placeholder={t("console.inventory.stocktake.notePlaceholder")} />
        </TextField>
      </div>
      {already ? (
        <p className="type-small text-muted" role="status">
          {t("console.inventory.stocktake.alreadyOpen")}{" "}
          <Button size="sm" variant="tertiary" onPress={() => onOpened(already.id)}>
            {t("console.inventory.stocktake.continue")}
          </Button>
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="tertiary" onPress={onCancel}>
          {t("console.inventory.stocktake.dismiss")}
        </Button>
        <Button
          isDisabled={!scopeId || already !== null}
          isPending={open.isPending}
          variant="primary"
          onPress={submit}
        >
          {t("console.inventory.stocktake.startConfirm")}
        </Button>
      </div>
    </section>
  );
}

function StocktakeSheet({ id, onBack }: { id: Id<"shopStocktake">; onBack: () => void }) {
  const t = useT();
  const q = useAdminShopStocktake(id);
  return (
    <div className="space-y-6">
      <Button size="sm" variant="tertiary" onPress={onBack}>
        {t("console.inventory.stocktake.all")}
      </Button>
      <PageState
        error={q.error}
        isPending={!q.data}
        label={t("console.inventory.stocktake.loading")}
        rows={8}
        onRetry={() => void q.refetch()}
      >
        {q.data ? <SheetBody key={q.data.stocktake.id} detail={q.data} /> : null}
      </PageState>
    </div>
  );
}

type Confirm = "post" | "cancel" | null;

function SheetBody({ detail }: { detail: ShopStocktakeDetail }) {
  const t = useT();
  const { stocktake: st } = detail;
  const isOpen = st.status === "open";
  const [drafts, setDrafts] = useState<Drafts>({});
  const [showExpected, setShowExpected] = useState(!isOpen);
  const [query, setQuery] = useState("");
  const [confirm, setConfirm] = useState<Confirm>(null);
  const record = useRecordShopStocktakeCounts();
  const post = usePostShopStocktake();
  const cancel = useCancelShopStocktake();
  const [saving, setSaving] = useState(false);

  const lines = useMemo(() => sortLines(detail.lines), [detail.lines]);
  const shown = useMemo(() => filterLines(lines, query), [lines, query]);
  const summary = sheetSummary(lines, drafts);
  const pending = pendingCounts(lines, drafts);
  const dirty = pending.counts.length > 0;
  const expectedVisible = showExpected || !isOpen;
  const posted = st.status === "posted";
  const totals = sheetTotals(shown, drafts, posted);
  const sheetRef = useRef<HTMLDivElement>(null);

  /**
   * The count boxes' keys, before the grid sees them (capture phase): Enter and the up and down
   * arrows move along the column, typing and the caret keys stay in the box, the rest goes on.
   */
  const onEntryKeys = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const box = e.target;
    if (!(box instanceof HTMLInputElement)) return;
    const row = box.getAttribute(ENTRY_ATTR);
    if (row === null) return;
    const action = entryKey(e, Number(row), shown.length);
    if (action.kind === "pass") return;
    e.stopPropagation();
    if (action.kind === "box") return;
    e.preventDefault();
    if (action.kind === "move") focusEntry(sheetRef.current, action.to);
  };

  /** Saves typed counts in batches the server accepts; resolves to the latest version. */
  const save = async (): Promise<number> => {
    let version = st.version;
    if (!dirty) return version;
    setSaving(true);
    try {
      for (const counts of saveBatches(pending.counts)) {
        const d = await record.mutateAsync({ id: st.id, counts, version });
        version = d.stocktake.version;
      }
      setDrafts({});
      return version;
    } finally {
      setSaving(false);
    }
  };

  const onSave = () => {
    save().then(
      () => notify.success(t("console.inventory.stocktake.saved")),
      (e: unknown) => notify.apiError(e),
    );
  };

  const onPost = async () => {
    try {
      const version = await save();
      await post.mutateAsync({ id: st.id, version });
      notify.success(t("console.inventory.stocktake.posted"));
    } catch (e) {
      notify.apiError(e);
      throw e;
    }
  };

  const onCancel = async () => {
    try {
      await cancel.mutateAsync({ id: st.id, version: st.version });
      setDrafts({});
      notify.success(t("console.inventory.stocktake.cancelled"));
    } catch (e) {
      notify.apiError(e);
      throw e;
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="type-h3">
            {t("console.inventory.stocktake.sheetTitle", { branch: st.scopeName ?? "—" })}
          </h2>
          <p className="type-small text-muted">
            {t("console.inventory.stocktake.openedAt", { when: formatDateTime(st.openedAt) })}
            {st.closedAt
              ? ` · ${t("console.inventory.stocktake.closedAt", { when: formatDateTime(st.closedAt) })}`
              : ""}
          </p>
          {st.note ? <p className="type-body">{st.note}</p> : null}
        </div>
        <StocktakeStatusChip status={st.status} />
      </header>

      <KpiStrip label={t("console.inventory.stocktake.kpi.label")}>
        <MetricKpi
          detail={t("console.inventory.stocktake.kpi.countedDetail", { count: summary.uncounted })}
          display={t("console.inventory.stocktake.progress", {
            counted: summary.counted,
            total: summary.lines,
          })}
          label={t("console.inventory.stocktake.kpi.counted")}
          value={summary.counted}
        />
        {expectedVisible ? (
          <>
            <MetricKpi
              detail={t("console.inventory.stocktake.kpi.shortDetail")}
              label={t("console.inventory.stocktake.kpi.short")}
              value={summary.short}
            />
            <MetricKpi
              detail={t("console.inventory.stocktake.kpi.overDetail")}
              label={t("console.inventory.stocktake.kpi.over")}
              value={summary.over}
            />
          </>
        ) : null}
      </KpiStrip>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <TextField className="w-full sm:w-72" value={query} onChange={setQuery}>
          <Label className="sr-only">{t("console.inventory.stocktake.searchLines")}</Label>
          <Input placeholder={t("console.inventory.stocktake.searchLines")} type="search" />
        </TextField>
        {isOpen ? (
          <Switch isSelected={showExpected} onChange={setShowExpected}>
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Label>{t("console.inventory.stocktake.showExpected")}</Label>
            </Switch.Content>
          </Switch>
        ) : null}
      </div>
      {isOpen && !showExpected ? (
        <p className="type-small text-muted">{t("console.inventory.stocktake.blindHint")}</p>
      ) : null}
      {isOpen ? (
        <p className="type-small text-muted">{t("console.inventory.stocktake.keysHint")}</p>
      ) : null}

      {/* The data-entry table (ui.md 5g.7): the wrapper keeps the count boxes' keys from the grid. */}
      <div ref={sheetRef} onKeyDownCapture={onEntryKeys}>
        {/* check-platform: data-entry-table begin */}
        <Table variant="secondary">
          <Table.ScrollContainer>
            <Table.Content
              aria-label={t("console.inventory.stocktake.sheetCaption")}
              style={{ minWidth: 560 }}
            >
              <Table.Header>
                <Table.Column id="product" isRowHeader>
                  {t("console.inventory.stocktake.col.product")}
                </Table.Column>
                <Table.Column id="size">{t("console.inventory.stocktake.col.size")}</Table.Column>
                {expectedVisible ? (
                  <Table.Column className="text-end" id="expected">
                    {t("console.inventory.stocktake.col.expected")}
                  </Table.Column>
                ) : null}
                <Table.Column className="text-end" id="count">
                  {t("console.inventory.stocktake.col.count")}
                </Table.Column>
                {expectedVisible ? (
                  <Table.Column className="text-end" id="difference">
                    {posted
                      ? t("console.inventory.stocktake.col.posted")
                      : t("console.inventory.stocktake.col.difference")}
                  </Table.Column>
                ) : null}
              </Table.Header>
              <Table.Body
                renderEmptyState={() => (
                  <p className="px-4 py-6 type-body text-muted">
                    {t("console.inventory.stocktake.noLines")}
                  </p>
                )}
              >
                {shown.map((l, index) => (
                  <SheetRow
                    key={lineKey(l)}
                    drafts={drafts}
                    expectedVisible={expectedVisible}
                    index={index}
                    isOpen={isOpen}
                    line={l}
                    posted={posted}
                    onChange={(text) => setDrafts((d) => ({ ...d, [lineKey(l)]: text }))}
                  />
                ))}
                {shown.length > 0 ? (
                  <TotalsRow expectedVisible={expectedVisible} totals={totals} />
                ) : null}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
        {/* check-platform: data-entry-table end */}
      </div>

      {isOpen ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {pending.invalid.length > 0 ? (
            <p className="me-auto type-small text-danger" role="alert">
              {t("console.inventory.stocktake.invalidCounts", { count: pending.invalid.length })}
            </p>
          ) : dirty ? (
            <p className="me-auto type-small text-muted" role="status">
              {t("console.inventory.stocktake.unsaved", { count: pending.counts.length })}
            </p>
          ) : null}
          <Button variant="danger-soft" onPress={() => setConfirm("cancel")}>
            {t("console.inventory.stocktake.cancel")}
          </Button>
          <Button
            isDisabled={!dirty || pending.invalid.length > 0}
            isPending={saving && confirm === null}
            variant="secondary"
            onPress={onSave}
          >
            {t("console.inventory.stocktake.save")}
          </Button>
          <Button
            isDisabled={summary.counted === 0 || pending.invalid.length > 0}
            variant="primary"
            onPress={() => setConfirm("post")}
          >
            {t("console.inventory.stocktake.post")}
          </Button>
        </div>
      ) : null}

      <ConfirmDialog
        isOpen={confirm === "post"}
        spec={{
          title: t("console.inventory.stocktake.postTitle"),
          body: t("console.inventory.stocktake.postBody", {
            counted: summary.counted,
            uncounted: summary.uncounted,
          }),
          confirmLabel: t("console.inventory.stocktake.post"),
          tone: "default",
        }}
        onConfirm={onPost}
        onOpenChange={(o) => setConfirm(o ? "post" : null)}
      />
      <ConfirmDialog
        isOpen={confirm === "cancel"}
        spec={{
          title: t("console.inventory.stocktake.cancelTitle"),
          body: t("console.inventory.stocktake.cancelBody"),
          confirmLabel: t("console.inventory.stocktake.cancel"),
          tone: "danger",
        }}
        onConfirm={onCancel}
        onOpenChange={(o) => setConfirm(o ? "cancel" : null)}
      />
    </div>
  );
}

/* check-platform: data-entry-table begin */
/** One line of the sheet: product (the row header), size, shelf, the count box, the difference. */
function SheetRow({
  line: l,
  index,
  drafts,
  isOpen,
  posted,
  expectedVisible,
  onChange,
}: {
  line: ShopStocktakeLine;
  /** The row's place among the lines shown: Enter and the arrows move by it. */
  index: number;
  drafts: Drafts;
  isOpen: boolean;
  posted: boolean;
  expectedVisible: boolean;
  onChange: (text: string) => void;
}) {
  const t = useT();
  const key = lineKey(l);
  const text = drafts[key] ?? savedText(l);
  const invalid = parseCount(text).kind === "invalid";
  const variance = posted ? l.postedDelta : shownVariance(l, drafts);
  const product = l.variant ? `${l.productName} (${l.variant})` : l.productName;
  return (
    <Table.Row id={key}>
      <Table.Cell className="font-medium">{l.productName}</Table.Cell>
      <Table.Cell>{l.variant ?? "—"}</Table.Cell>
      {expectedVisible ? (
        <Table.Cell className="type-data text-end whitespace-nowrap">
          {formatNumber(l.expected)}
        </Table.Cell>
      ) : null}
      <Table.Cell className="text-end">
        {isOpen ? (
          <TextField
            aria-label={t("console.inventory.stocktake.countFor", { product })}
            className="ms-auto w-24"
            isInvalid={invalid}
            value={text}
            onChange={onChange}
          >
            <Input
              autoComplete="off"
              data-entry-index={index}
              className="text-end tabular-nums"
              enterKeyHint="next"
              inputMode="numeric"
            />
          </TextField>
        ) : (
          <span className="type-data">{l.counted === null ? "—" : formatNumber(l.counted)}</span>
        )}
      </Table.Cell>
      {expectedVisible ? (
        <Table.Cell className="text-end type-small whitespace-nowrap">
          <VarianceText value={variance} />
        </Table.Cell>
      ) : null}
    </Table.Row>
  );
}

/**
 * The sheet's last row: the lines shown, added up in the same columns. The shelf and the difference
 * stay hidden with their columns during a blind count; nothing counted yet reads "—", never 0.
 */
function TotalsRow({ totals, expectedVisible }: { totals: SheetTotals; expectedVisible: boolean }) {
  const t = useT();
  return (
    <Table.Row className="font-semibold" id="totals">
      <Table.Cell>{t("console.inventory.stocktake.totals", { count: totals.lines })}</Table.Cell>
      <Table.Cell>{null}</Table.Cell>
      {expectedVisible ? (
        <Table.Cell className="type-data text-end whitespace-nowrap">
          {formatNumber(totals.expected)}
        </Table.Cell>
      ) : null}
      <Table.Cell className="type-data text-end whitespace-nowrap">
        {totals.counted === null ? "—" : formatNumber(totals.counted)}
      </Table.Cell>
      {expectedVisible ? (
        <Table.Cell className="text-end type-small whitespace-nowrap">
          <VarianceText value={totals.difference} />
        </Table.Cell>
      ) : null}
    </Table.Row>
  );
}
/* check-platform: data-entry-table end */

/** The difference in words and sign, never colour alone. */
function VarianceText({ value }: { value: number | null }) {
  const t = useT();
  if (value === null) return <span className="text-muted">—</span>;
  if (value === 0)
    return <span className="text-muted">{t("console.inventory.stocktake.variance.match")}</span>;
  return value < 0 ? (
    <span className="text-danger">
      {t("console.inventory.stocktake.variance.short", { count: -value })}
    </span>
  ) : (
    <span className="text-warning">
      {t("console.inventory.stocktake.variance.over", { count: value })}
    </span>
  );
}
