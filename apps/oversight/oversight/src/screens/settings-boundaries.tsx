import type {
  BoundariesView,
  BoundaryImportJob,
  BoundarySet,
  FileRef,
  OversightSession,
} from "@academorix/oversight-api";
import {
  useApplyBoundaryImport,
  useBoundaries,
  useBoundaryImport,
  useDiscardBoundaryImport,
  useIntentKey,
  useRemoveBoundaries,
  useStartBoundaryImport,
} from "@academorix/oversight-api/react";
import { Layers, TrashBin } from "@gravity-ui/icons";
import { Button, Label, ProgressBar, Switch } from "@heroui/react";
import { useState } from "react";

import { FileUpload } from "@/components/file-upload/file-upload";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { PersonLine, QueryState } from "@/components/kit/kit";
import { EmptyState } from "@/components/kit-console/empty-state";
import { ErrorState } from "@/components/kit-console/error-state";
import { IconButton } from "@/components/kit-console/icon-button";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlayConfirm } from "@/components/overlay/overlay";
import { Picker } from "@/components/picker/picker";
import { ActionLink } from "@/components/pressable/pressable";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import {
  Block,
  Field,
  Ltr,
  SettingsPage,
  StateChip,
  SubSheet,
  useFail,
  useSettingsStack,
} from "@/components/settings/parts";
import { StaleNotice } from "@/components/settings/stale-notice";
import { useWriteFail } from "@/components/settings/write-fail";
import {
  applyRefusalOf,
  canApplyNow,
  defaultNameColumn,
  findingRows,
  hasRepairable,
  importCount,
  isReading,
  jobPhase,
  missingBeforeApply,
} from "@/functions/boundary-job.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";

/*
 * Settings: boundaries (design canvas, board CcGisImport). The authority brings its own
 * districts, zones or catchment areas as GeoJSON or a zipped shapefile. The file is uploaded
 * (`FileUpload`, purpose `boundary_import`) and the server reads it as a job (`useStartBoundaryImport`,
 * polled only while it is `reading`): the findings come by shape (the rows of the file), each with
 * what it does to them. Nothing reaches the map until the official applies the job with a name column
 * (and a projection when the file does not say), on the revision the job carried; discarding asks
 * first. An import adds the outlines inside the official's reach to the map as the "Planning zones"
 * layer. Nothing here is about a person.
 */

/** Where the import sheet's apply error is shown, per field. */
const ERROR_PREFIX = "oversight.settings.error.";

function ImportSheet({ view }: { view: BoundariesView }) {
  const { t } = useI18n();
  const { n, time } = useFmt();
  const { hide } = useSettingsStack();
  const start = useStartBoundaryImport();
  const apply = useApplyBoundaryImport();
  const discard = useDiscardBoundaryImport();
  // A refusal that named a wait is counted down and the action that was refused waits for it.
  const startWait = useRetryAfter(start.error);
  const applyWait = useRetryAfter(apply.error);
  const fail = useWriteFail(ERROR_PREFIX);
  // One key for each of the two writes of this form: a press after a failure nobody saw replays the first.
  const startKey = useIntentKey();
  const applyKey = useIntentKey();
  const [importId, setImportId] = useState<string | null>(null);
  const [started, setStarted] = useState<BoundaryImportJob | null>(null);
  const [polling, setPolling] = useState(true);
  const [projection, setProjection] = useState<string | null>(null);
  const [column, setColumn] = useState<string | null>(null);
  const [repair, setRepair] = useState(true);
  const [tried, setTried] = useState(false);
  const [stale, setStale] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const read = useBoundaryImport(importId, polling);
  const job = read.data ?? started;

  // The job is asked about again only while the server is reading it.
  const status = job?.status;
  const reading = importId === null ? polling : isReading(status ? { status } : null);
  if (polling !== reading) setPolling(reading);
  // The first name column the file offers is chosen once it has been read; the person's choice is never overwritten.
  const firstColumn = job ? defaultNameColumn(job) : null;
  if (column === null && firstColumn !== null) setColumn(firstColumn);

  const phase = job ? jobPhase(job) : null;
  const found = job !== null && phase === "found";
  const missing = job && found ? missingBeforeApply(job, { nameColumn: column, projection }) : [];
  const willImport = job ? importCount(job, repair) : 0;
  const ready = job !== null && canApplyNow(job, willImport);
  const repairable = job ? hasRepairable(job.findings) : false;
  const rows = job ? findingRows(job.findings) : [];

  const onFile = (file: FileRef | null) => {
    // Replacing or removing the file lets go of the job that was read from it.
    if (importId && phase !== "applied" && phase !== "discarded")
      discard.mutate({ importId }, { onError: () => undefined });
    setImportId(null);
    setStarted(null);
    setPolling(true);
    setColumn(null);
    setProjection(null);
    setTried(false);
    setStale(false);
    if (!file) return;
    start.mutate(
      { fileId: file.fileId },
      {
        intentKey: startKey,
        onSuccess: (created) => {
          setStarted(created);
          setImportId(created.importId);
        },
        onError: (error) => fail(error),
      },
    );
  };

  const send = () => {
    if (!job || !ready) return;
    if (missing.length) {
      setTried(true);
      return;
    }
    apply.mutate(
      {
        importId: job.importId,
        revision: job.revision,
        nameColumn: column ?? "",
        ...(job.projectionNeeded && projection ? { projection } : {}),
        repair: repairable ? repair : false,
      },
      {
        intentKey: applyKey,
        onSuccess: (set) => {
          notify.success(t("oversight.settings.boundaries.done", { count: set.shapes }));
          hide();
        },
        onError: (error) => {
          const refusal = applyRefusalOf(error);
          if (!refusal) return;
          if (refusal.kind === "stale") setStale(true);
          else if (refusal.kind === "projection" || refusal.kind === "name_column") setTried(true);
          else if (refusal.kind === "other") fail(error);
          else {
            notify.error(
              t(
                refusal.kind === "already_done"
                  ? `oversight.settings.boundaries.job.done.${refusal.as}`
                  : `oversight.settings.boundaries.job.refused.${refusal.kind}`,
              ),
            );
            void read.refetch();
          }
        },
      },
    );
  };

  const projectionLabel = (id: string | undefined) =>
    job?.options.projections.find((p) => p.id === id)?.label ?? "";

  return (
    <SubSheet
      dirty={importId !== null || start.isPending}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          {job?.can.discard && (found || phase === "failed") ? (
            <Button
              isPending={discard.isPending}
              size="sm"
              variant="secondary"
              onPress={() => setConfirmDiscard(true)}
            >
              {t("oversight.settings.boundaries.job.discard")}
            </Button>
          ) : null}
          <Button
            isDisabled={!ready || applyWait.waiting}
            isPending={apply.isPending}
            size="sm"
            variant="primary"
            onPress={send}
          >
            {ready
              ? t("oversight.settings.boundaries.import", { count: willImport })
              : t("oversight.settings.boundaries.chooseFirst")}
          </Button>
        </>
      }
      kicker={t("oversight.settings.nav.boundaries")}
      title={t("oversight.settings.boundaries.importTitle")}
    >
      <FileUpload
        hint={t("oversight.settings.boundaries.job.zipHint")}
        isDisabled={apply.isPending || startWait.waiting}
        label={t("oversight.settings.boundaries.job.fileLabel")}
        purpose="boundary_import"
        onChange={onFile}
      />
      <RateLimitNotice error={start.error} />
      <RateLimitNotice error={apply.error} />

      {read.isError && !job ? (
        // The file was sent but the job cannot be read: say why instead of "starting" for ever.
        <ErrorState compact error={read.error} onRetry={() => void read.refetch()} />
      ) : start.isPending || (importId !== null && !job) ? (
        <p aria-live="polite" className="text-sm text-muted" role="status">
          {t("oversight.settings.boundaries.job.starting")}
        </p>
      ) : null}

      {stale ? (
        <StaleNotice
          isPending={read.isFetching}
          onReload={() => {
            setStale(false);
            void read.refetch();
          }}
        />
      ) : null}

      {job && phase === "reading" ? (
        <div aria-live="polite" className="space-y-2" role="status">
          <p className="text-sm text-muted">
            {t("oversight.settings.boundaries.reading", { name: job.fileName })}
          </p>
          <ProgressBar
            isIndeterminate
            aria-label={t("oversight.settings.boundaries.job.readingBar")}
            size="sm"
          >
            <ProgressBar.Track>
              <ProgressBar.Fill />
            </ProgressBar.Track>
          </ProgressBar>
        </div>
      ) : null}

      {job && phase === "failed" ? (
        <Notice
          kind="danger"
          role="alert"
          title={t(`oversight.settings.boundaries.job.failed.${job.failed ?? "file_unreadable"}`)}
        />
      ) : null}

      {job && phase === "applied" ? (
        <Notice kind="success" title={t("oversight.settings.boundaries.job.done.applied")} />
      ) : null}

      {job && found ? (
        <section aria-live="polite" className="space-y-3">
          <p className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 text-sm">
              <Ltr>{job.fileName}</Ltr>
              <span className="block text-xs text-muted">
                {t("oversight.settings.boundaries.job.facts", {
                  shapes: n(job.shapes),
                  time: time(job.readAt ?? job.startedAt),
                })}
              </span>
            </span>
            <StateChip
              label={t(
                job.status === "ready"
                  ? "oversight.settings.boundaries.status.ready"
                  : "oversight.settings.boundaries.status.needs_you",
              )}
              tone={job.status === "ready" ? "done" : "waiting"}
            />
          </p>

          <div className="space-y-2">
            <h3 className="type-section-title">
              {t("oversight.settings.boundaries.job.findings")}
            </h3>
            {rows.length === 0 ? (
              <p className="text-sm text-muted">{t("oversight.settings.boundaries.job.none")}</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {rows.map((row, i) => (
                  <li key={`${row.kind}-${i}`} className="space-y-0.5">
                    <StateChip
                      label={
                        row.kind === "name_collision" && row.name
                          ? t("oversight.settings.boundaries.job.finding.name_collision.named", {
                              name: row.name,
                            })
                          : t(`oversight.settings.boundaries.job.finding.${row.kind}`)
                      }
                      tone={row.effect === "blocks" ? "problem" : "waiting"}
                    />
                    <span className="block text-xs text-muted">
                      {row.more > 0
                        ? t("oversight.settings.boundaries.job.rowsMore", {
                            list: row.shown.map((x) => n(x)).join(", "),
                            more: n(row.more),
                          })
                        : t("oversight.settings.boundaries.job.rows", {
                            list: row.shown.map((x) => n(x)).join(", "),
                            count: row.count,
                          })}
                      {" · "}
                      {t(
                        row.effect === "blocks"
                          ? row.fixable
                            ? "oversight.settings.boundaries.job.effect.fixable"
                            : "oversight.settings.boundaries.job.effect.blocks"
                          : "oversight.settings.boundaries.job.effect.warns",
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {job.projectionNeeded ? (
            <Picker
              isRequired
              description={t("oversight.settings.boundaries.projectionHint", {
                usual: projectionLabel(job.options.usualProjection),
              })}
              errorMessage={t("oversight.settings.boundaries.projectionError")}
              isInvalid={tried && missing.includes("projection")}
              label={t("oversight.settings.boundaries.projection")}
              options={job.options.projections.map((p) => ({ id: p.id, label: p.label }))}
              placeholder={t("oversight.settings.boundaries.projectionChoose")}
              value={projection}
              onChange={(id) => setProjection(id)}
            />
          ) : null}
          <Picker
            isRequired
            description={t("oversight.settings.boundaries.nameHint")}
            errorMessage={t("oversight.settings.boundaries.job.nameError")}
            isInvalid={tried && missing.includes("name_column")}
            label={t("oversight.settings.boundaries.nameFrom")}
            options={job.options.nameColumns.map((c) => ({ id: c, label: c }))}
            value={column}
            onChange={setColumn}
          />
          {repairable ? (
            <Switch className="w-full" isSelected={repair} onChange={setRepair}>
              <Switch.Content className="flex w-full items-center justify-between gap-4">
                <Label className="text-sm font-medium">
                  {t("oversight.settings.boundaries.repair", {
                    count: job.findings
                      .filter((f) => f.fixable === "repair")
                      .reduce((sum, f) => sum + f.shapes.length, 0),
                  })}
                </Label>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
              </Switch.Content>
            </Switch>
          ) : null}
          <p className="text-sm font-medium">
            {t("oversight.settings.boundaries.summary", {
              importable: n(willImport),
              total: n(job.shapes),
            })}
          </p>
        </section>
      ) : null}

      <section className="space-y-1 text-sm">
        <h3 className="type-section-title">{t("oversight.settings.boundaries.works")}</h3>
        <ul className="space-y-1 text-muted">
          <li>
            {t("oversight.settings.boundaries.works.areas", { shapes: n(view.limits.shapes) })}
          </li>
          <li>{t("oversight.settings.boundaries.works.projection")}</li>
          <li>{t("oversight.settings.boundaries.works.name")}</li>
        </ul>
      </section>
      <p className="text-xs text-muted">{t("oversight.settings.boundaries.stored")}</p>

      <OverlayConfirm
        body={t("oversight.settings.boundaries.job.discardBody")}
        confirmLabel={t("oversight.settings.boundaries.job.discardConfirm")}
        isOpen={confirmDiscard}
        isPending={discard.isPending}
        title={t("oversight.settings.boundaries.job.discardTitle", { name: job?.fileName ?? "" })}
        tone="danger"
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={() => {
          if (!job) return;
          discard.mutate(
            { importId: job.importId },
            {
              onSuccess: () => {
                setConfirmDiscard(false);
                notify.success(t("oversight.settings.boundaries.job.discarded"));
                hide();
              },
              onError: (error) => {
                setConfirmDiscard(false);
                fail(error);
              },
            },
          );
        }}
      />
    </SubSheet>
  );
}

/*
 * The table cells that draw markup are components of their own, defined once here (a component defined
 * inside a screen is a new component on every render). The remove cell takes the right to import and the
 * opener of the confirmation from a small function made per render.
 */

const fileNameOf = (s: BoundarySet) => <Ltr>{s.fileName}</Ltr>;
const boundaryByOf = (s: BoundarySet) => <PersonLine person={s.by} />;

function RemoveCell({
  set,
  canImport,
  waiting,
  onRemove,
}: {
  set: BoundarySet;
  canImport: boolean;
  waiting: boolean;
  onRemove: (set: BoundarySet) => void;
}) {
  const { t } = useI18n();
  return canImport ? (
    <IconButton
      isDisabled={waiting}
      label={t("oversight.settings.boundaries.remove", { name: set.fileName })}
      onPress={() => onRemove(set)}
    >
      <TrashBin aria-hidden className="size-4" />
    </IconButton>
  ) : null;
}
const removeOf =
  (canImport: boolean, waiting: boolean, onRemove: (set: BoundarySet) => void) =>
  (s: BoundarySet) => (
    <RemoveCell canImport={canImport} set={s} waiting={waiting} onRemove={onRemove} />
  );

function List({ view }: { view: BoundariesView }) {
  const { t } = useI18n();
  const { n, date, time } = useFmt();
  const remove = useRemoveBoundaries();
  const wait = useRetryAfter(remove.error);
  const fail = useFail("oversight.settings.error.");
  const stack = useSettingsStack();
  const [removing, setRemoving] = useState<BoundarySet | null>(null);
  const columns: SummaryColumn<BoundarySet>[] = [
    {
      id: "file",
      header: t("oversight.settings.boundaries.col.file"),
      cell: fileNameOf,
    },
    {
      id: "shapes",
      header: t("oversight.settings.boundaries.col.shapes"),
      cell: (s) => n(s.shapes),
    },
    {
      id: "when",
      header: t("oversight.settings.boundaries.col.when"),
      cell: (s) => `${date(s.importedAt)} ${time(s.importedAt)}`,
    },
    {
      id: "by",
      header: t("oversight.settings.boundaries.col.by"),
      cell: boundaryByOf,
    },
    {
      id: "actions",
      header: t("oversight.settings.boundaries.col.actions"),
      align: "end",
      cell: removeOf(view.can.import, wait.waiting, setRemoving),
    },
  ];
  return (
    <>
      <RateLimitNotice error={remove.error} />
      {view.own.length === 0 ? (
        <EmptyState
          action={
            view.can.import ? (
              <Button
                size="sm"
                variant="primary"
                onPress={() => stack.show(<ImportSheet view={view} />)}
              >
                {t("oversight.settings.boundaries.importTitle")}
              </Button>
            ) : undefined
          }
          icon={<Layers aria-hidden className="size-5" />}
          title={t("oversight.settings.boundaries.empty.title")}
          why={t("oversight.settings.boundaries.empty.why", { minCount: n(6) })}
        />
      ) : (
        <Block
          aside={<span className="text-sm text-muted">{n(view.own.length)}</span>}
          title={t("oversight.settings.boundaries.yours")}
        >
          <SummaryTable
            caption={t("oversight.settings.boundaries.yours")}
            columns={columns}
            getRowId={(s) => s.id}
            minWidth={620}
            rows={view.own}
          />
          <p className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>{t("oversight.settings.boundaries.onMap")}</span>
            <ActionLink href="/map">{t("oversight.nav.map")}</ActionLink>
          </p>
        </Block>
      )}
      <OverlayConfirm
        body={t("oversight.settings.boundaries.removeBody")}
        confirmLabel={t("oversight.settings.boundaries.removeConfirm")}
        isOpen={removing !== null}
        isPending={remove.isPending}
        title={t("oversight.settings.boundaries.removeTitle", { name: removing?.fileName ?? "" })}
        tone="danger"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (!removing) return;
          remove.mutate(
            { id: removing.id },
            {
              onSuccess: () => {
                notify.success(t("oversight.settings.boundaries.removed"));
                setRemoving(null);
              },
              onError: (error) => {
                setRemoving(null);
                fail(error);
              },
            },
          );
        }}
      />
    </>
  );
}

export function BoundariesSection({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const stack = useSettingsStack();
  const boundaries = useBoundaries();
  return (
    <SettingsPage
      description={t("oversight.settings.boundaries.description", {
        authority: text(session.authority.name),
      })}
      title={t("oversight.settings.nav.boundaries")}
      actions={
        boundaries.data?.can.import && boundaries.data.own.length > 0 ? (
          <Button
            size="sm"
            variant="primary"
            onPress={() => stack.show(<ImportSheet view={boundaries.data!} />)}
          >
            {t("oversight.settings.boundaries.importTitle")}
          </Button>
        ) : null
      }
    >
      <QueryState query={boundaries} rows={6}>
        {(view) => (
          <>
            <Field label={t("oversight.settings.boundaries.limits")}>
              {t("oversight.settings.boundaries.limitsValue", {
                size: n(view.limits.megabytes),
                shapes: n(view.limits.shapes),
              })}
            </Field>
            <List view={view} />
            <p className="text-sm">
              <ActionLink href="/standards/maps">{t("oversight.gisRules.link")}</ActionLink>
            </p>
          </>
        )}
      </QueryState>
    </SettingsPage>
  );
}
