import {
  OPEN_WORKFLOW_STATES,
  WORKFLOW_SERVICES,
  type WorkflowRun,
  type WorkflowRunsView,
  type WorkflowService,
} from "@academorix/api";
import {
  useCancelWorkflowRun,
  useSupportSession,
  useWorkflowRun,
  useWorkflowRuns,
} from "@academorix/api/react";
import { useCan } from "@academorix/tenancy";
import { ArrowsRotateRight, CircleCheck, TriangleExclamation } from "@gravity-ui/icons";
import { Button, Chip, Switch, Tabs } from "@heroui/react";
import { useMemo, useState } from "react";

import { notify } from "@/components/platform/notify";
import { useI18n } from "@/lib/i18n";

import { formatWhen } from "../audit/kit";
import { ConfirmDialog, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { errorMessage } from "../crud/use-resource";
import { DrawerFacts, DrawerSection, OverlaySheet, ResourceDrawer } from "../drawer";
import { ErrorNote } from "../ui";

/*
 * Settings → Background processes (/settings/workflows, BL 14.15). The durable workflow runs
 * each service keeps (WhatsApp → SMS → email fallback, new branch / team setup …): the stuck
 * ones by default — failed, or not moved for 15 minutes — or the most recent. A row opens the
 * run's steps; an open run can be cancelled (its finished steps are undone first).
 *
 * Who sees what is the server's answer: `workflows.view` reads, `workflows.manage` cancels, and
 * the "Runs without an academy" switch appears only for a platform operator who signed in with
 * a second factor. A run's data never reaches the page — names, states and error codes only.
 */

type Translate = ReturnType<typeof useI18n>["t"];

const VIEWS: readonly WorkflowRunsView[] = ["stuck", "recent"];
const KNOWN_WORKFLOWS = ["message-fallback", "provision-scope-node"];
const RUN_STATES = [
  "running",
  "waiting",
  "compensating",
  "done",
  "failed",
  "reverted",
  "cancelled",
];
const STEP_STATES = ["due", "waiting", "done", "skipped", "failed", "compensated"];

const workflowLabel = (t: Translate, name: string) =>
  KNOWN_WORKFLOWS.includes(name)
    ? t.dynamic(`console.settings.workflows.workflow.${name}`, name)
    : name;

const serviceLabel = (t: Translate, service: string) =>
  (WORKFLOW_SERVICES as readonly string[]).includes(service)
    ? t.dynamic(`console.settings.workflows.service.${service}`, service)
    : service;

const stateLabel = (t: Translate, state: string) =>
  RUN_STATES.includes(state)
    ? t.dynamic(`console.settings.workflows.state.${state}`, state)
    : state;

const stepStateLabel = (t: Translate, state: string) =>
  STEP_STATES.includes(state)
    ? t.dynamic(`console.settings.workflows.stepState.${state}`, state)
    : state;

const stateColor = (state: string): "danger" | "warning" | "success" | "default" =>
  state === "failed"
    ? "danger"
    : state === "compensating" || state === "reverted"
      ? "warning"
      : state === "done"
        ? "success"
        : "default";

/** The state as a chip with an icon and its words — colour is never the only signal. */
function StateChip({ run }: { run: Pick<WorkflowRun, "state" | "stuck"> }) {
  const { t } = useI18n();
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Chip color={stateColor(run.state)} size="sm" variant="soft">
        {run.state === "done" ? <CircleCheck aria-hidden className="size-3.5" /> : null}
        <Chip.Label>{stateLabel(t, run.state)}</Chip.Label>
      </Chip>
      {run.stuck ? (
        <Chip color="danger" size="sm" variant="soft">
          <TriangleExclamation aria-hidden className="size-3.5" />
          <Chip.Label>{t("console.settings.workflows.stuck")}</Chip.Label>
        </Chip>
      ) : null}
    </span>
  );
}

const columns = (t: Translate): readonly ResourceColumn<WorkflowRun>[] => [
  {
    id: "workflow",
    header: t("console.settings.workflows.col.workflow"),
    isPrimary: true,
    sortable: true,
    minWidth: 220,
    value: (r) => workflowLabel(t, r.workflow),
    cell: (r) => (
      <span>
        <span className="block font-semibold">{workflowLabel(t, r.workflow)}</span>
        <span className="type-small block text-muted">{serviceLabel(t, r.service)}</span>
      </span>
    ),
  },
  {
    id: "state",
    header: t("console.settings.workflows.col.state"),
    sortable: true,
    minWidth: 170,
    card: "status",
    value: (r) => stateLabel(t, r.state),
    cell: (r) => <StateChip run={r} />,
  },
  {
    id: "error",
    header: t("console.settings.workflows.col.error"),
    minWidth: 240,
    card: "field",
    value: (r) => r.error ?? "",
    cell: (r) =>
      r.error ? (
        <span className="type-small line-clamp-2" title={r.error}>
          {r.error}
        </span>
      ) : (
        <span className="text-muted">—</span>
      ),
  },
  {
    id: "updatedAt",
    header: t("console.settings.workflows.col.updated"),
    sortable: true,
    minWidth: 150,
    card: "subtitle",
    value: (r) => r.updatedAt,
    cell: (r) => (
      <time className="type-data whitespace-nowrap" dateTime={r.updatedAt}>
        {formatWhen(r.updatedAt)}
      </time>
    ),
  },
  {
    id: "createdAt",
    header: t("console.settings.workflows.col.started"),
    sortable: true,
    defaultHidden: true,
    value: (r) => r.createdAt,
    cell: (r) => (
      <time className="type-data whitespace-nowrap" dateTime={r.createdAt}>
        {formatWhen(r.createdAt)}
      </time>
    ),
  },
  {
    id: "id",
    header: t("console.settings.workflows.col.id"),
    defaultHidden: true,
    value: (r) => r.id,
  },
];

export function WorkflowRunsSettingsPage() {
  const { t } = useI18n();
  const COLUMNS = useMemo(() => columns(t), [t]);
  const [view, setView] = useState<WorkflowRunsView>("stuck");
  const session = useSupportSession();
  // The server's answer (criterion 5.3): an operator who signed in with a second factor.
  const operator =
    session.data?.operator === true &&
    session.data.operatorFactor === true &&
    !session.data.actingFor;
  const [system, setSystem] = useState(false);
  const [open, setOpen] = useState<WorkflowRun | null>(null);
  const q = useWorkflowRuns({ view, system: operator && system });

  const runs = useResource<WorkflowRun>({
    noun: "run",
    plural: "runs",
    list: {
      data: q.runs,
      isPending: q.isLoading,
      isError: q.failed.length === WORKFLOW_SERVICES.length,
      error: q.failed[0]?.error ?? null,
      isFetching: q.isFetching,
      refetch: () => q.refetch(),
    },
  });

  const table = (
    <div className="space-y-3">
      {q.failed.length > 0 && q.failed.length < WORKFLOW_SERVICES.length ? (
        <p className="type-small text-muted" role="status">
          {t("console.settings.workflows.partial", {
            services: q.failed.map((f) => serviceLabel(t, f.service)).join(", "),
          })}
        </p>
      ) : null}
      {q.failed.length === WORKFLOW_SERVICES.length ? (
        <ErrorNote error={q.failed[0]?.error} onRetry={() => void q.refetch()} />
      ) : (
        <ResourceTable
          ariaLabel={t("console.settings.workflows.title")}
          columns={COLUMNS}
          csvFilename="background-processes"
          empty={{
            title:
              view === "stuck"
                ? t("console.settings.workflows.emptyStuck")
                : t("console.settings.workflows.emptyRecent"),
            description:
              view === "stuck"
                ? t("console.settings.workflows.emptyStuckWhy")
                : t("console.settings.workflows.emptyRecentWhy"),
          }}
          filters={[
            {
              id: "service",
              label: t("console.settings.workflows.filter.service"),
              allLabel: t("console.settings.workflows.filter.allServices"),
              options: WORKFLOW_SERVICES.map((s) => ({ id: s, label: serviceLabel(t, s) })),
              match: (r, v) => r.service === v,
            },
          ]}
          getRowId={(r) => `${r.service}:${r.id}`}
          initialSort={{
            column: "updatedAt",
            direction: view === "stuck" ? "ascending" : "descending",
          }}
          resource={runs}
          searchPlaceholder={t("console.settings.workflows.search")}
          onView={setOpen}
        />
      )}
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-5 px-4 py-6 sm:px-6">
      <title>{t("console.settings.workflows.documentTitle")}</title>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="type-h2">{t("console.settings.workflows.title")}</h1>
          <p className="type-small mt-1 max-w-[62ch] text-muted">
            {t("console.settings.workflows.intro")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {operator ? (
            <Switch isSelected={system} onChange={setSystem}>
              <Switch.Content className="type-small font-semibold">
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
                {t("console.settings.workflows.system")}
              </Switch.Content>
            </Switch>
          ) : null}
          <Button
            aria-label={t("console.settings.workflows.refresh")}
            isPending={q.isFetching}
            size="sm"
            variant="tertiary"
            onPress={() => void q.refetch()}
          >
            <ArrowsRotateRight aria-hidden className="size-4" />
            {t("console.settings.workflows.refresh")}
          </Button>
        </div>
      </header>

      <Tabs selectedKey={view} onSelectionChange={(k) => setView(k as WorkflowRunsView)}>
        <Tabs.ListContainer>
          <Tabs.List aria-label={t("console.settings.workflows.viewLabel")}>
            {VIEWS.map((v) => (
              <Tabs.Tab key={v} id={v}>
                {t(`console.settings.workflows.view.${v}`)}
                <Tabs.Indicator />
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>
        {VIEWS.map((v) => (
          <Tabs.Panel key={v} className="pt-4" id={v}>
            {v === view ? table : null}
          </Tabs.Panel>
        ))}
      </Tabs>

      <RunDrawer run={open} system={operator && system} onOpenChange={(o) => !o && setOpen(null)} />
    </div>
  );
}

function RunDrawer({
  run,
  system,
  onOpenChange,
}: {
  run: WorkflowRun | null;
  system: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  return (
    <OverlaySheet
      ariaLabel={t("console.settings.workflows.run.ariaLabel")}
      isOpen={run !== null}
      size="lg"
      onOpenChange={onOpenChange}
    >
      {run ? (
        <RunBody
          key={`${run.service}:${run.id}`}
          run={run}
          system={system}
          onClose={() => onOpenChange(false)}
        />
      ) : null}
    </OverlaySheet>
  );
}

function RunBody({
  run: row,
  system,
  onClose,
}: {
  run: WorkflowRun;
  system: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const service = row.service as WorkflowService;
  const q = useWorkflowRun(service, row.id, system);
  const cancel = useCancelWorkflowRun();
  const canCancel = useCan("workflows.manage", null) || system;
  const [confirming, setConfirming] = useState(false);
  const run = q.data?.run ?? row;
  const open = OPEN_WORKFLOW_STATES.includes(run.state) && run.state !== "compensating";

  const doCancel = async () => {
    try {
      await cancel.mutateAsync({ service, id: run.id, system });
      notify.success(t("console.settings.workflows.run.cancelled"), {
        description: t("console.settings.workflows.run.cancelledHint"),
      });
      onClose();
    } catch (e) {
      notify.danger(t("console.settings.workflows.run.cancelFailed"), {
        description: errorMessage(e),
      });
    }
  };

  return (
    <>
      <ResourceDrawer
        hideCancel
        meta={<StateChip run={run} />}
        secondary={
          open && canCancel
            ? [
                {
                  label: t("console.settings.workflows.run.cancel"),
                  variant: "danger-soft",
                  isPending: cancel.isPending,
                  onPress: () => setConfirming(true),
                },
              ]
            : undefined
        }
        subtitle={`${serviceLabel(t, run.service)} · ${formatWhen(run.updatedAt)}`}
        title={workflowLabel(t, run.workflow)}
      >
        <div className="space-y-5 px-1">
          <DrawerFacts
            items={[
              { label: t("console.settings.workflows.run.id"), value: run.id, wide: true },
              {
                label: t("console.settings.workflows.run.startedBy"),
                value:
                  run.actor === "system" ? t("console.settings.workflows.run.system") : run.actor,
              },
              {
                label: t("console.settings.workflows.run.started"),
                value: formatWhen(run.createdAt),
              },
              ...(run.error
                ? [
                    {
                      label: t("console.settings.workflows.run.error"),
                      value: run.error,
                      wide: true,
                    },
                  ]
                : []),
              ...(run.parentRunId
                ? [
                    {
                      label: t("console.settings.workflows.run.parent"),
                      value: run.parentRunId,
                      wide: true,
                    },
                  ]
                : []),
            ]}
          />
          <DrawerSection title={t("console.settings.workflows.run.steps")}>
            {q.isError ? (
              <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
            ) : !q.data ? (
              <p className="type-small text-muted">{t("console.settings.workflows.run.loading")}</p>
            ) : q.data.steps.length === 0 ? (
              <p className="type-small text-muted">{t("console.settings.workflows.run.noSteps")}</p>
            ) : (
              <ol className="space-y-2">
                {q.data.steps.map((s) => (
                  <li
                    key={s.step}
                    className="rounded-surface border border-separator bg-surface px-3 py-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">{s.step}</span>
                      <Chip
                        color={
                          s.state === "failed"
                            ? "danger"
                            : s.state === "done"
                              ? "success"
                              : "default"
                        }
                        size="sm"
                        variant="soft"
                      >
                        <Chip.Label>{stepStateLabel(t, s.state)}</Chip.Label>
                      </Chip>
                    </div>
                    <p className="type-small mt-1 text-muted">
                      {t("console.settings.workflows.run.attempts", { count: s.attempt })} ·{" "}
                      <time dateTime={s.updatedAt}>{formatWhen(s.updatedAt)}</time>
                    </p>
                    {s.error ? <p className="type-small mt-1 break-words">{s.error}</p> : null}
                  </li>
                ))}
              </ol>
            )}
          </DrawerSection>
        </div>
      </ResourceDrawer>
      <ConfirmDialog
        isOpen={confirming}
        spec={{
          title: t("console.settings.workflows.run.confirmTitle"),
          body: t("console.settings.workflows.run.confirmBody"),
          confirmLabel: t("console.settings.workflows.run.cancel"),
          tone: "danger",
        }}
        onConfirm={doCancel}
        onOpenChange={setConfirming}
      />
    </>
  );
}
