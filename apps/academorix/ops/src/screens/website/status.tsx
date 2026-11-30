import type { WebsiteStatus, WebsiteStatusChip } from "@academorix/api";
import type { Translate } from "@academorix/i18n";
import { TagChip } from "@/components/tag-chip/tag-chip";
import { OpsGrid } from "@/components/ops-grid/ops-grid";
import {
  useSetWebsiteStatus,
  useWebsiteStatusHistory,
  useWebsiteStatuses,
} from "@academorix/api/react";
import {
  ArrowDownToLine,
  CircleCheck,
  Lock,
  Magnifier,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Button, Description, Label, Radio, RadioGroup } from "@heroui/react";
import { useMemo, useState } from "react";

import { DetailDrawer } from "@/components/detail-drawer/detail-drawer";
import { KpiTile, KpiTiles } from "@/components/kpi-tiles/kpi-tiles";
import { ToneChip } from "@/components/tone-chip/tone-chip";
import { useI18n } from "@/components/i18n/i18n";
import { dubaiDayTime, SITE_STATUS } from "@/functions/website/format.function";
import { commonStrings, useWebsiteT } from "@/functions/website/i18n.function";
import { useOperatorNames } from "@/functions/website/operator-names.function";
import {
  changingCount,
  filterStatuses,
  savedMeanwhile,
  STATUS_ORDER,
  statusCounts,
  statusesCsv,
  type KindFilter,
  type StatusFilter,
} from "@/functions/website/status-chips.function";
import { statusStrings } from "@/constants/website/status-strings.constant";
import { Choice, PageHeader, SearchBox, StatusNote, Trail } from "@/components/ui";

import { ActionDialog, FrameEmpty, QueryGate, ReadOnlyNote, SiteStatusChip, toastDone } from "./ui";

type StatusKey = keyof (typeof statusStrings)["en"];

/*
 * Website > Status chips (board OpsStatusChips): every capability and page with its chip (Live,
 * Beta by invitation, Coming). One list feeds the site, the console Apps page and the trust
 * pages. A change needs a reason of 10 to 500 characters and "Confirm it's you" (asked by the HTTP
 * client, then the same request repeats); one reason can cover several items. The server refuses
 * Live or Beta for something the product code marks as not built: its reason is shown as it is.
 *
 * Whether the operator may change anything is the server's `canEdit` on the list; without it the
 * rows show only History and a "read only" note.
 */
export function WebsiteStatusScreen() {
  const w = useWebsiteT(statusStrings);
  const q = useWebsiteStatuses();
  const [saved, setSaved] = useState<string | null>(null);
  return (
    <div className="space-y-6">
      <PageHeader
        description={w("description", { count: q.data?.statuses.length ?? 0 })}
        title={w("title")}
        actions={q.data ? <ExportButton list={q.data.statuses} /> : undefined}
      />
      {saved ? (
        <StatusNote
          icon={<CircleCheck aria-hidden className="size-4" />}
          status="success"
          title={saved}
        />
      ) : null}
      <QueryGate
        isEmpty={(d) => d.statuses.length === 0}
        empty={<FrameEmpty body={w("noItemsBody")} title={w("noItemsTitle")} />}
        query={q}
        rows={8}
        what={w("listWhat")}
      >
        {(d) => <Loaded canEdit={d.canEdit} list={d.statuses} onSaved={setSaved} />}
      </QueryGate>
    </div>
  );
}

function ExportButton({ list }: { list: readonly WebsiteStatusChip[] }) {
  const w = useWebsiteT(statusStrings);
  return (
    <Button
      size="sm"
      variant="secondary"
      onPress={() => {
        // The list as a file on this computer; nothing is sent anywhere.
        const url = URL.createObjectURL(new Blob([statusesCsv(list)], { type: "text/csv" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = w("exportFile");
        a.click();
        URL.revokeObjectURL(url);
      }}
    >
      <ArrowDownToLine aria-hidden className="size-4" />
      {w("exportList")}
    </Button>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* The list                                                                                   */
/* ------------------------------------------------------------------------------------------ */

interface StatusColumnsInput {
  w: Translate<StatusKey>;
  names: ReturnType<typeof useOperatorNames>;
  formatLocale: string;
  canEdit: boolean;
  setChanging: (items: WebsiteStatusChip[] | null) => void;
  setHistory: (item: WebsiteStatusChip | null) => void;
}

/** The chips grid's columns. A module-level function, so its cells are not components defined during render. */
function statusColumns({
  w,
  names,
  formatLocale,
  canEdit,
  setChanging,
  setHistory,
}: StatusColumnsInput): DataGridColumn<WebsiteStatusChip>[] {
  return [
    {
      id: "item",
      header: w("colItem"),
      isRowHeader: true,
      cell: (s) => (
        <div className="min-w-0 space-y-1">
          <p className="font-medium [overflow-wrap:anywhere]" dir="auto">
            {s.label}
          </p>
          <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <TagChip>{s.kind === "page" ? w("kindPage") : w("kindCapability")}</TagChip>
            <code dir="ltr">{s.key}</code>
          </p>
        </div>
      ),
    },
    {
      id: "status",
      header: w("colStatus"),
      cell: (s) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <SiteStatusChip status={s.status} />
          {s.codeCeiling ? (
            <ToneChip icon={Lock} label={w("lockedByProduct")} tone="default" />
          ) : null}
        </div>
      ),
    },
    {
      id: "last",
      header: w("colLast"),
      cell: (s) => (
        <div className="min-w-0 space-y-0.5 text-xs">
          <p className="text-muted">
            {s.changedBy ? `${names[s.changedBy] ?? w("anotherOperator")} · ` : ""}
            {dubaiDayTime(s.changedAt, formatLocale)}
          </p>
          {s.reason ? (
            <p className="[overflow-wrap:anywhere]" dir="auto">
              {s.reason}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      id: "actions",
      header: w("colActions"),
      align: "end",
      cell: (s) => (
        <div className="flex flex-wrap justify-end gap-1">
          {canEdit ? (
            <Button
              aria-label={w("changeStatusOf", { name: s.label })}
              size="sm"
              variant="secondary"
              onPress={() => setChanging([s])}
            >
              {w("changeStatus")}
            </Button>
          ) : null}
          <Button
            aria-label={w("historyOf", { name: s.label })}
            size="sm"
            variant="tertiary"
            onPress={() => setHistory(s)}
          >
            {w("history")}
          </Button>
        </div>
      ),
    },
  ];
}

function Loaded({
  list,
  canEdit,
  onSaved,
}: {
  list: readonly WebsiteStatusChip[];
  canEdit: boolean;
  onSaved: (message: string) => void;
}) {
  const w = useWebsiteT(statusStrings);
  const c = useWebsiteT(commonStrings);
  const { formatLocale } = useI18n();
  const names = useOperatorNames();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<KindFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [changing, setChanging] = useState<WebsiteStatusChip[] | null>(null);
  const [history, setHistory] = useState<WebsiteStatusChip | null>(null);

  const counts = useMemo(() => statusCounts(list), [list]);
  const rows = useMemo(
    () => filterStatuses(list, { query, kind, status }),
    [list, query, kind, status],
  );
  const num = (n: number) => new Intl.NumberFormat(formatLocale).format(n);
  const picked = list.filter((s) => selected.has(s.key));
  const filtered = query !== "" || kind !== "all" || status !== "all";

  const columns = statusColumns({
    w,
    names,
    formatLocale,
    canEdit,
    setChanging,
    setHistory,
  });

  return (
    <div className="space-y-4">
      {canEdit ? null : <ReadOnlyNote />}
      <KpiTiles label={w("kpiLabel")}>
        <KpiTile hint={w("hintLive")} label={c("chipLive")} value={num(counts.byStatus.live)} />
        <KpiTile
          hint={w("hintBeta")}
          label={c("chipBeta")}
          value={num(counts.byStatus.beta_invite)}
        />
        <KpiTile
          hint={w("hintComing")}
          label={c("chipComing")}
          value={num(counts.byStatus.coming)}
        />
      </KpiTiles>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <SearchBox label={w("search")} value={query} onChange={setQuery} />
        <Choice<KindFilter>
          label={w("kindFilter")}
          options={[
            { id: "all", label: w("filterAll", { count: counts.total }) },
            { id: "topic", label: w("filterCapabilities", { count: counts.topic }) },
            { id: "page", label: w("filterPages", { count: counts.page }) },
          ]}
          value={kind}
          onChange={setKind}
        />
        <Choice<StatusFilter>
          label={w("statusFilter")}
          options={[
            { id: "all", label: w("allStatuses") },
            ...STATUS_ORDER.map((s) => ({ id: s, label: c(SITE_STATUS[s].label) })),
          ]}
          value={status}
          onChange={setStatus}
        />
      </div>
      {rows.length === 0 ? (
        <FrameEmpty
          action={
            filtered ? (
              <Button
                size="sm"
                variant="secondary"
                onPress={() => {
                  setQuery("");
                  setKind("all");
                  setStatus("all");
                }}
              >
                {w("clearFilters")}
              </Button>
            ) : undefined
          }
          body={w("emptyBody")}
          icon={<Magnifier aria-hidden className="size-6 text-muted" />}
          title={w("emptyTitle")}
        />
      ) : (
        <OpsGrid<WebsiteStatusChip>
          aria-label={w("title")}
          columns={columns}
          contentClassName="min-w-[760px]"
          data={[...rows]}
          footer={
            <span className="text-xs text-muted">
              {w("shown", { shown: rows.length, total: list.length })}
            </span>
          }
          getRowId={(s) => s.key}
          selectedKeys={new Set(selected)}
          selectionMode={canEdit ? "multiple" : "none"}
          showSelectionCheckboxes={canEdit}
          onSelectionChange={(keys) =>
            setSelected(
              keys === "all" ? new Set(rows.map((r) => r.key)) : new Set([...keys].map(String)),
            )
          }
        />
      )}
      {canEdit && picked.length > 0 ? (
        <div
          className="sticky bottom-4 flex flex-wrap items-center justify-between gap-3 rounded-surface border border-separator bg-surface p-3 shadow-lg"
          role="region"
          aria-label={w("selected", { count: picked.length })}
        >
          <span className="text-sm font-medium">{w("selected", { count: picked.length })}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="primary" onPress={() => setChanging(picked)}>
              {w("changeStatus")}
            </Button>
            <Button size="sm" variant="tertiary" onPress={() => setSelected(new Set())}>
              {w("clearSelection")}
            </Button>
          </div>
        </div>
      ) : null}
      {changing ? (
        <ChangeStatusDialog
          all={list}
          items={changing}
          onClose={() => setChanging(null)}
          onSaved={(count) => {
            setChanging(null);
            setSelected(new Set());
            onSaved(count === 1 ? w("saved") : w("savedMany", { count }));
          }}
        />
      ) : null}
      {history ? <HistoryDrawer item={history} onClose={() => setHistory(null)} /> : null}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Change status                                                                              */
/* ------------------------------------------------------------------------------------------ */

const OPTION_WORD = { live: "optLive", beta_invite: "optBeta", coming: "optComing" } as const;

function ChangeStatusDialog({
  items,
  all,
  onClose,
  onSaved,
}: {
  items: WebsiteStatusChip[];
  all: readonly WebsiteStatusChip[];
  onClose: () => void;
  onSaved: (count: number) => void;
}) {
  const w = useWebsiteT(statusStrings);
  const c = useWebsiteT(commonStrings);
  const { formatLocale } = useI18n();
  const names = useOperatorNames();
  const set = useSetWebsiteStatus();
  const single = items.length === 1 ? (items[0] ?? null) : null;
  const [pick, setPick] = useState<WebsiteStatus | null>(null);
  // The state this dialog was opened on; a later save by someone else is a conflict.
  const [base, setBase] = useState(() =>
    single ? { changedAt: single.changedAt, status: single.status } : null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState(0);

  const now = single ? all.find((s) => s.key === single.key) : undefined;
  const conflict = !!(base && single && savedMeanwhile(base, now));
  const ceiling = items.some((i) => i.codeCeiling === "coming");
  const changes = pick ? changingCount(items, pick) : 0;
  const statusWord = (s: WebsiteStatus) => c(SITE_STATUS[s].label);

  const run = async (reason: string) => {
    if (!pick) return;
    setBusy(true);
    setError(null);
    let saved = 0;
    for (const item of items) {
      if (item.status === pick) continue;
      try {
        await set.mutateAsync({ key: item.key, status: pick, reason });
        saved += 1;
      } catch (e) {
        setError(e);
        setDone(saved);
        setBusy(false);
        return;
      }
    }
    setBusy(false);
    onSaved(saved);
    toastDone(saved === 1 ? w("saved") : w("savedMany", { count: saved }));
  };

  const head = single ? single.label : w("bulkTitle", { count: items.length });
  return (
    <ActionDialog
      canConfirm={pick !== null && changes > 0 && !conflict}
      confirmLabel={w("saveStatus")}
      error={error}
      isOpen
      isPending={busy}
      reason="required"
      stepUp
      subject={head}
      title={w("changeTitle")}
      onClose={() => {
        set.reset();
        onClose();
      }}
      onConfirm={(reason) => void run(reason)}
    >
      <div className="space-y-3">
        <p className="text-xs text-muted">{w("changeIntro")}</p>
        {single ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">{w("statusNow")}</span>
            <SiteStatusChip status={now?.status ?? single.status} />
            {pick ? (
              <>
                <span aria-hidden className="text-muted">
                  {"→"}
                </span>
                <span className="text-muted">{w("statusNew")}</span>
                <SiteStatusChip status={pick} />
              </>
            ) : null}
          </div>
        ) : (
          <ul className="max-h-32 space-y-1 overflow-auto text-sm">
            {items.map((i) => (
              <li key={i.key} className="flex items-center justify-between gap-2">
                <span className="truncate" dir="auto">
                  {i.label}
                </span>
                <SiteStatusChip status={i.status} />
              </li>
            ))}
          </ul>
        )}
        {conflict && single && now ? (
          <StatusNote
            body={
              <div className="space-y-3">
                <p className="text-xs">{w("conflictBody")}</p>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="space-y-1">
                    <p className="text-muted">{w("conflictYours")}</p>
                    {pick ? <SiteStatusChip status={pick} /> : null}
                  </div>
                  <div className="space-y-1">
                    <p className="text-muted">{w("conflictSaved")}</p>
                    <SiteStatusChip status={now.status} />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="tertiary" onPress={onClose}>
                    {w("conflictKeep")}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => {
                      setBase({ changedAt: now.changedAt, status: now.status });
                      setPick(null);
                    }}
                  >
                    {w("conflictReload")}
                  </Button>
                </div>
              </div>
            }
            icon={<TriangleExclamation aria-hidden className="size-4" />}
            status="warning"
            title={w("conflictTitle", {
              name: (now.changedBy ? names[now.changedBy] : undefined) ?? w("anotherOperator"),
              status: statusWord(now.status),
              when: dubaiDayTime(now.changedAt, formatLocale),
            })}
          />
        ) : null}
        <RadioGroup
          aria-label={w("chooseStatus")}
          isDisabled={conflict}
          value={pick ?? ""}
          variant="secondary"
          onChange={(v) => setPick(v as WebsiteStatus)}
        >
          {STATUS_ORDER.map((s) => (
            <Radio key={s} value={s}>
              <Radio.Content>
                <Radio.Control>
                  <Radio.Indicator />
                </Radio.Control>
                <Label className="flex items-center gap-2">
                  <SiteStatusChip status={s} />
                </Label>
              </Radio.Content>
              <Description>{w(OPTION_WORD[s])}</Description>
            </Radio>
          ))}
        </RadioGroup>
        {pick && changes === 0 ? (
          <p className="text-xs text-muted">{w("nothingToChange")}</p>
        ) : null}
        {ceiling ? (
          <StatusNote
            body={w("ceilingBody")}
            icon={<Lock aria-hidden className="size-4" />}
            status="warning"
            title={w("ceilingTitle")}
          />
        ) : null}
        {!single ? (
          <p className="text-xs text-muted">{w("bulkHint", { count: changes || items.length })}</p>
        ) : null}
        {!single && done > 0 && error ? (
          <p className="text-xs text-warning-text" role="status">
            {w("bulkProgress", { done, total: changes })}
          </p>
        ) : null}
      </div>
    </ActionDialog>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* One item's history                                                                         */
/* ------------------------------------------------------------------------------------------ */

function HistoryDrawer({ item, onClose }: { item: WebsiteStatusChip; onClose: () => void }) {
  const w = useWebsiteT(statusStrings);
  const c = useWebsiteT(commonStrings);
  const { formatLocale } = useI18n();
  const names = useOperatorNames();
  const q = useWebsiteStatusHistory({ key: item.key });
  const word = (s: string | null) =>
    s && s in SITE_STATUS ? c(SITE_STATUS[s as WebsiteStatus].label) : (s ?? "");
  return (
    <DetailDrawer eyebrow={w("historyTitle")} isOpen title={item.label} onClose={onClose}>
      <QueryGate
        isEmpty={(d) => d.changes.length === 0}
        empty={<p className="text-sm text-muted">{w("historyEmpty")}</p>}
        query={q}
        rows={4}
        what={w("historyWhat")}
      >
        {(d) => (
          <div className="space-y-3">
            <p className="text-xs text-muted">{w("historyCount", { count: d.changes.length })}</p>
            <Trail
              getKey={(ch) => ch.id}
              items={d.changes}
              label={w("historyTitle")}
              render={(ch) => (
                <>
                  <p className="text-sm font-medium">
                    {names[ch.actorUserId] ?? w("anotherOperator")}
                    {" · "}
                    {ch.from && ch.to && ch.from !== ch.to
                      ? w("historyFromTo", { from: word(ch.from), to: word(ch.to) })
                      : w("historyChanged")}
                  </p>
                  <p className="text-xs text-muted">{dubaiDayTime(ch.at, formatLocale)}</p>
                  {ch.reason ? (
                    <p className="text-xs" dir="auto">
                      {w("historyReason", { reason: ch.reason })}
                    </p>
                  ) : null}
                </>
              )}
            />
          </div>
        )}
      </QueryGate>
    </DetailDrawer>
  );
}
