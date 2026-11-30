import type { PlatformTourRecord } from "@academorix/domain";
import { useOperatorPlatformGuides, useSeedPlatformGuides } from "@academorix/api/react";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Button, Link } from "@heroui/react";
import { useState } from "react";

import { ToneChip } from "@/components/tone-chip/tone-chip";
import { useI18n } from "@/components/i18n/i18n";
import { filterTours, storedCount, tourTitle, type TourFilter } from "@/functions/tours.function";
import {
  Choice,
  Empty,
  LoadError,
  Loading,
  PageHeader,
  ReasonDialog,
  RefreshAction,
  SearchBox,
  Toolbar,
} from "@/components/ui";

/*
 * Tours (HARDCODED-SCAN-PLAN move 3): the walkthroughs every academy and app shows — the console's
 * section stories, the mobile stories, What's new and the welcome tour. This list is the code's
 * tours with the saved copies laid over them; a tour with no saved copy is still shown by the app
 * from its own code. Changing one is the editor's (`/tours/:id`): slides, one picture per slide,
 * order, audience, on / off. Every operator reads; `platform_config` changes.
 */
export function ToursScreen() {
  const { t } = useI18n();
  const q = useOperatorPlatformGuides();
  const seed = useSeedPlatformGuides();
  const [filter, setFilter] = useState<TourFilter>({ app: "all", kind: "all", query: "" });
  const [seeding, setSeeding] = useState(false);
  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  const { tours, canEdit } = q.data;
  const shown = filterTours(tours, filter);

  const columns: DataGridColumn<PlatformTourRecord>[] = [
    {
      id: "tour",
      header: t("ops.tours.col.tour"),
      isRowHeader: true,
      cell: (r) => (
        <Link
          className="block text-link hover:underline"
          href={`/tours/${encodeURIComponent(r.id)}`}
        >
          <span className="font-medium" dir="auto">
            {tourTitle(r)}
          </span>
          <span className="block text-xs text-muted" dir="ltr">
            {r.id}
          </span>
        </Link>
      ),
    },
    { id: "app", header: t("ops.tours.col.app"), cell: (r) => t(`ops.tours.app.${r.app}`) },
    { id: "kind", header: t("ops.tours.col.kind"), cell: (r) => t(`ops.tours.kind.${r.kind}`) },
    {
      id: "audience",
      header: t("ops.tours.col.audience"),
      cell: (r) => (r.audience.length ? r.audience.join(", ") : t("ops.tours.everyone")),
    },
    {
      id: "slides",
      header: t("ops.tours.col.slides"),
      align: "end",
      cellClassName: "tabular-nums",
      cell: (r) => r.slides.length,
    },
    {
      id: "state",
      header: t("ops.tours.col.state"),
      cell: (r) => (
        <ToneChip
          label={r.enabled ? t("ops.tours.on") : t("ops.tours.off")}
          tone={r.enabled ? "success" : "default"}
        />
      ),
    },
    {
      id: "source",
      header: t("ops.tours.col.source"),
      cell: (r) => (
        <ToneChip
          label={r.stored ? t("ops.tours.saved") : t("ops.tours.builtIn")}
          tone={r.stored ? "accent" : "default"}
        />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <>
            <RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />
            {canEdit ? (
              <Button variant="secondary" onPress={() => setSeeding(true)}>
                {t("ops.tours.seed")}
              </Button>
            ) : null}
          </>
        }
        description={t("ops.tours.note")}
        title={t("ops.tours.title")}
      />
      <p className="text-sm text-muted" role="status">
        {t("ops.tours.counts", { saved: storedCount(tours), total: tours.length })}
      </p>
      {canEdit ? null : <p className="text-sm text-muted">{t("ops.tours.readOnly")}</p>}
      <Toolbar>
        <SearchBox
          label={t("ops.tours.search")}
          value={filter.query}
          onChange={(query) => setFilter({ ...filter, query })}
        />
        <Choice
          label={t("ops.tours.col.app")}
          options={[
            { id: "all", label: t("ops.tours.all") },
            { id: "console", label: t("ops.tours.app.console") },
            { id: "mobile", label: t("ops.tours.app.mobile") },
          ]}
          value={filter.app}
          onChange={(app) => setFilter({ ...filter, app })}
        />
        <Choice
          label={t("ops.tours.col.kind")}
          options={[
            { id: "all", label: t("ops.tours.all") },
            { id: "story", label: t("ops.tours.kind.story") },
            { id: "whats_new", label: t("ops.tours.kind.whats_new") },
            { id: "welcome", label: t("ops.tours.kind.welcome") },
          ]}
          value={filter.kind}
          onChange={(kind) => setFilter({ ...filter, kind })}
        />
      </Toolbar>
      {shown.length === 0 ? (
        <Empty>{t("ops.tours.empty")}</Empty>
      ) : (
        <DataGrid<PlatformTourRecord>
          aria-label={t("ops.tours.title")}
          columns={columns}
          contentClassName="min-w-[860px]"
          data={shown}
          getRowId={(r) => r.id}
          scrollContainerClassName="overflow-auto"
          variant="secondary"
        />
      )}
      <ReasonDialog
        body={t("ops.tours.seedBody")}
        confirmLabel={t("ops.tours.seedConfirm")}
        error={seed.error}
        isOpen={seeding}
        isPending={seed.isPending}
        title={t("ops.tours.seed")}
        onClose={() => setSeeding(false)}
        onConfirm={(reason) => seed.mutate({ reason }, { onSuccess: () => setSeeding(false) })}
      />
    </div>
  );
}
