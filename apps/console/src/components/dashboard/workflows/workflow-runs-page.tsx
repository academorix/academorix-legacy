import { WORKFLOW_RUN_STATES, type WorkflowRun, type WorkflowService } from "@academorix/api";
import { useWorkflowRunPages } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useMemo, useState } from "react";

import { AttentionChip } from "@/components/platform";
import { useI18n } from "@/lib/i18n";

import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import { ALL } from "../filters";
import { PageTabs } from "../layout/page-tabs";
import { ErrorNote } from "../ui";
import { formatWhen } from "../audit/kit";
import { RunStateChip, stepLabel, workflowTitle } from "./kit";
import { ATTENTION_FILTER, runQuery } from "./model";
import { WorkflowRunDrawer } from "./run-drawer";

/*
 * Settings → Background processes (/settings/workflows, backlog 14.15). The academy's durable
 * workflow runs, one hosting service per tab (each keeps its own runs): Messages (WhatsApp
 * delivery checks and their SMS / email fallback), Structure (new scope nodes' set-up), Billing
 * (registration → invoice → payment). "Needs attention" is the stuck view: failed runs, steps
 * overdue or whose worker was lost. A row opens the run's step timeline, where a person with
 * `workflows.manage` can retry or cancel (the server answers canRetry / canCancel). The list
 * polls every 15 s; runs carry ids and step names only, never a person's data.
 */

const SERVICES: readonly WorkflowService[] = ["notifications", "tenancy", "commerce"];

type Translate = ReturnType<typeof useI18n>["t"];

const columns = (t: Translate): readonly ResourceColumn<WorkflowRun>[] => [
  {
    id: "process",
    header: t("console.workflows.col.process"),
    isPrimary: true,
    minWidth: 200,
    value: (r) => workflowTitle(t, r.workflow, r.title),
    cell: (r) => (
      <span>
        <span className="block font-semibold">{workflowTitle(t, r.workflow, r.title)}</span>
        {r.key ? (
          <span className="type-small block text-muted">
            <bdi>{r.key}</bdi>
          </span>
        ) : null}
      </span>
    ),
  },
  {
    id: "state",
    header: t("console.workflows.col.state"),
    card: "status",
    minWidth: 150,
    value: (r) => t.dynamic(`console.workflows.state.${r.state}`, r.state),
    cell: (r) => (
      <span className="flex flex-wrap items-center gap-1.5">
        <RunStateChip state={r.state} />
        {r.attention ? (
          <AttentionChip label={t("console.workflows.attention")} status="action_required" />
        ) : null}
      </span>
    ),
  },
  {
    id: "step",
    header: t("console.workflows.col.step"),
    card: "field",
    minWidth: 170,
    value: (r) => (r.currentStep ? stepLabel(t, r.currentStep) : ""),
  },
  {
    id: "startedBy",
    header: t("console.workflows.col.startedBy"),
    defaultHidden: true,
    value: (r) => r.startedBy,
  },
  {
    id: "updated",
    header: t("console.workflows.col.updated"),
    card: "subtitle",
    value: (r) => r.updatedAt,
    cell: (r) => (
      <time className="type-data text-sm whitespace-nowrap" dateTime={r.updatedAt}>
        {formatWhen(r.updatedAt)}
      </time>
    ),
  },
  {
    id: "error",
    header: t("console.workflows.col.error"),
    minWidth: 220,
    value: (r) => r.error ?? "",
    cell: (r) =>
      r.error ? <span className="type-small line-clamp-2 text-danger">{r.error}</span> : null,
  },
];

export function WorkflowRunsSettingsPage() {
  const { t } = useI18n();
  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-5 px-4 py-6 sm:px-6">
      <title>{t("console.workflows.documentTitle")}</title>
      <header className="min-w-0">
        <h1 className="type-h2">{t("console.workflows.title")}</h1>
        <p className="type-small mt-1 max-w-[62ch] text-muted">{t("console.workflows.intro")}</p>
      </header>
      <PageTabs
        ariaLabel={t("console.workflows.tabsLabel")}
        param="service"
        tabs={SERVICES.map((s) => ({
          id: s,
          label: t(`console.workflows.service.${s}`),
          // Only the selected tab's panel mounts, so only its service is queried and polled.
          content: <ServiceRuns service={s} />,
        }))}
      />
    </div>
  );
}

function ServiceRuns({ service }: { service: WorkflowService }) {
  const { t } = useI18n();
  const COLUMNS = useMemo(() => columns(t), [t]);
  const [state, setState] = useState(ALL);
  const [workflow, setWorkflow] = useState(ALL);
  const [open, setOpen] = useState<WorkflowRun | null>(null);

  const query = useMemo(() => runQuery(service, state, workflow, ALL), [service, state, workflow]);
  const pages = useWorkflowRunPages(query);
  const first = pages.data?.pages[0];
  const items = useMemo(() => pages.data?.pages.flatMap((p) => p.items), [pages.data]);

  const runs = useResource<WorkflowRun>({
    noun: "process",
    plural: "processes",
    list: {
      data: items,
      isPending: pages.isPending,
      isError: pages.isError,
      error: pages.error,
      isFetching: pages.isFetching,
      refetch: () => pages.refetch(),
    },
  });

  if (pages.isError && !first)
    return <ErrorNote error={pages.error} onRetry={() => void pages.refetch()} />;

  return (
    <div className="space-y-4">
      <ResourceTable
        ariaLabel={t(`console.workflows.service.${service}`)}
        columns={COLUMNS}
        csvFilename={`background-processes-${service}`}
        empty={{
          title:
            state === ATTENTION_FILTER
              ? t("console.workflows.emptyAttention")
              : t("console.workflows.empty"),
        }}
        filters={[
          {
            id: "state",
            label: t("console.workflows.filter.state"),
            allLabel: t("console.workflows.filter.allStates"),
            options: [
              { id: ATTENTION_FILTER, label: t("console.workflows.attention") },
              ...WORKFLOW_RUN_STATES.map((s) => ({
                id: s,
                label: t.dynamic(`console.workflows.state.${s}`, s),
              })),
            ],
            value: state,
            onChange: setState,
          },
          {
            id: "workflow",
            label: t("console.workflows.filter.process"),
            allLabel: t("console.workflows.filter.allProcesses"),
            options: (first?.workflows ?? []).map((w) => ({
              id: w.name,
              label: workflowTitle(t, w.name, w.title),
            })),
            value: workflow,
            onChange: setWorkflow,
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "updated", direction: "descending" }}
        resource={runs}
        searchPlaceholder={t("console.workflows.search")}
        onView={setOpen}
      />
      {pages.hasNextPage ? (
        <div className="flex justify-center">
          <Button
            isPending={pages.isFetchingNextPage}
            variant="secondary"
            onPress={() => void pages.fetchNextPage()}
          >
            {t("console.workflows.loadOlder")}
          </Button>
        </div>
      ) : null}
      <WorkflowRunDrawer
        open={open ? { service, id: open.id } : null}
        onOpenChange={(o) => !o && setOpen(null)}
      />
    </div>
  );
}
