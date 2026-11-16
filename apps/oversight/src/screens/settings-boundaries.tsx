import type {
  BoundariesView,
  BoundaryFileCheck,
  BoundarySet,
  OversightSession,
} from "@academorix/oversight-api";
import {
  useBoundaries,
  useImportBoundaries,
  useInspectBoundaryFile,
  useRemoveBoundaries,
} from "@academorix/oversight-api/react";
import { isApiError } from "@academorix/oversight-api";
import { ArrowUpFromLine, Layers, TrashBin } from "@gravity-ui/icons";
import { Button, Label, Switch } from "@heroui/react";
import { DropZone } from "@heroui-pro/react/drop-zone";
import { useState } from "react";

import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { PersonLine, QueryState } from "@/components/kit";
import { EmptyState } from "@/components/kit-console/empty-state";
import { IconButton } from "@/components/kit-console/icon-button";
import { Notice } from "@/components/notice";
import { OverlayCancel, OverlayConfirm } from "@/components/overlay";
import { Picker } from "@/components/picker";
import { ActionLink } from "@/components/pressable";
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
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { notify } from "@/lib/notify";

/*
 * Settings: boundaries (design canvas, board CcGisImport). The authority brings its own
 * districts, zones or catchment areas as GeoJSON or a zipped shapefile. Choosing a file reads
 * it (name and size: the fixture stands in for the reader) and says in words what it holds
 * before anything is stored; an import adds the outlines inside the official's reach to the
 * map as the "Planning zones" layer. Nothing here is about a person.
 */

/** A chosen file: only its name and size travel. */
interface Picked {
  fileName: string;
  sizeBytes: number;
}

/** The size the sample file reports. */
const SAMPLE_BYTES = 4_300_000;

function useMegabytes() {
  const { t, format } = useI18n();
  return (bytes: number) =>
    t("oversight.settings.boundaries.megabytes", {
      size: format.number(bytes / 1_000_000, { maximumFractionDigits: 1 }),
    });
}

function ImportSheet({ view }: { view: BoundariesView }) {
  const { t } = useI18n();
  const { n, time } = useFmt();
  const mb = useMegabytes();
  const { hide } = useSettingsStack();
  const inspect = useInspectBoundaryFile();
  const run = useImportBoundaries();
  const fail = useFail("oversight.settings.error.");
  const [picked, setPicked] = useState<Picked | null>(null);
  const [check, setCheck] = useState<BoundaryFileCheck | null>(null);
  const [projection, setProjection] = useState<string | null>(null);
  const [column, setColumn] = useState<string | null>(null);
  const [repair, setRepair] = useState(true);
  const [needsProjection, setNeedsProjection] = useState(false);

  const read = (file: Picked) => {
    setPicked(file);
    setCheck(null);
    setProjection(null);
    setNeedsProjection(false);
    inspect.mutate(file, {
      onSuccess: (result) => {
        setCheck(result);
        setColumn(result.nameColumns[0] ?? null);
        setRepair(true);
      },
      onError: (error) => {
        setPicked(null);
        fail(error);
      },
    });
  };

  const fromList = (files: FileList) => {
    const file = files.item(0);
    if (file) read({ fileName: file.name, sizeBytes: file.size });
  };

  const missing = check?.problems.some((p) => p.kind === "projection_missing") ?? false;
  const outside = check?.problems.find((p) => p.kind === "outside");
  const crossing = check?.problems.find((p) => p.kind === "self_crossing");
  const ready = check !== null && check.status !== "rejected" && check.importable > 0;

  const send = () => {
    if (!picked || !check || !ready) return;
    if (missing && projection === null) {
      setNeedsProjection(true);
      return;
    }
    run.mutate(
      {
        fileName: picked.fileName,
        sizeBytes: picked.sizeBytes,
        ...(projection ? { projection } : {}),
        nameColumn: column ?? "",
        repair: crossing ? repair : false,
      },
      {
        onSuccess: (set) => {
          notify.success(t("oversight.settings.boundaries.done", { count: set.shapes }));
          hide();
        },
        onError: (error) => {
          if (isApiError(error, "failed_precondition") && error.reason === "projection_needed")
            setNeedsProjection(true);
          else fail(error);
        },
      },
    );
  };

  return (
    <SubSheet
      dirty={picked !== null}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button
            isDisabled={!ready}
            isPending={run.isPending}
            size="sm"
            variant="primary"
            onPress={send}
          >
            {ready
              ? t("oversight.settings.boundaries.import", { count: check.importable })
              : t("oversight.settings.boundaries.chooseFirst")}
          </Button>
        </>
      }
      kicker={t("oversight.settings.nav.boundaries")}
      title={t("oversight.settings.boundaries.importTitle")}
    >
      <DropZone.Root>
        <DropZone.Area aria-label={t("oversight.settings.boundaries.drop")}>
          <DropZone.Icon>
            <ArrowUpFromLine aria-hidden className="size-5" />
          </DropZone.Icon>
          <DropZone.Label>{t("oversight.settings.boundaries.drop")}</DropZone.Label>
          <DropZone.Description>
            {t("oversight.settings.boundaries.dropHint", { size: n(view.limits.megabytes) })}
          </DropZone.Description>
          <DropZone.Trigger>{t("oversight.settings.boundaries.choose")}</DropZone.Trigger>
        </DropZone.Area>
        <DropZone.Input accept=".geojson,.json,.zip" onSelect={fromList} />
      </DropZone.Root>
      <p className="text-xs text-muted">
        <Button
          size="sm"
          variant="tertiary"
          onPress={() => read({ fileName: view.sampleFile, sizeBytes: SAMPLE_BYTES })}
        >
          {t("oversight.settings.boundaries.sample")}
        </Button>{" "}
        <Ltr>{view.sampleFile}</Ltr>
      </p>

      {inspect.isPending && picked ? (
        <p aria-live="polite" className="text-sm text-muted">
          {t("oversight.settings.boundaries.reading", { name: picked.fileName })}
        </p>
      ) : null}

      {check ? (
        <section aria-live="polite" className="space-y-3">
          <p className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 text-sm">
              <Ltr>{check.fileName}</Ltr>
              <span className="block text-xs text-muted">
                {t("oversight.settings.boundaries.readAt", {
                  size: mb(check.sizeBytes),
                  time: time(check.readAt),
                })}
              </span>
            </span>
            <StateChip
              label={t(`oversight.settings.boundaries.status.${check.status}`)}
              tone={
                check.status === "ready"
                  ? "done"
                  : check.status === "needs_you"
                    ? "waiting"
                    : "problem"
              }
            />
          </p>

          {check.status === "rejected" ? (
            <Notice
              kind="danger"
              title={t(
                check.rejected === "too_large"
                  ? "oversight.settings.boundaries.rejected.tooLarge"
                  : "oversight.settings.boundaries.rejected.format",
                { size: n(view.limits.megabytes) },
              )}
            >
              {t(
                check.rejected === "too_large"
                  ? "oversight.settings.boundaries.rejected.tooLargeWhy"
                  : "oversight.settings.boundaries.rejected.formatWhy",
              )}
            </Notice>
          ) : (
            <>
              <ul className="space-y-2 text-sm">
                {check.parts.length > 0 ? (
                  <li>
                    <StateChip
                      label={t("oversight.settings.boundaries.found", {
                        parts: check.parts.join(" "),
                      })}
                      tone="done"
                    />
                  </li>
                ) : null}
                <li>
                  <StateChip
                    label={t("oversight.settings.boundaries.shapes", { count: check.shapes })}
                    tone="done"
                  />
                </li>
                {missing ? (
                  <li className="space-y-0.5">
                    <StateChip
                      label={t("oversight.settings.boundaries.problem.projection")}
                      tone="waiting"
                    />
                    <span className="block text-xs text-muted">
                      {t("oversight.settings.boundaries.problem.projectionWhy")}
                    </span>
                  </li>
                ) : null}
                {outside && outside.kind === "outside" ? (
                  <li className="space-y-0.5">
                    <StateChip
                      label={t("oversight.settings.boundaries.problem.outside", {
                        count: outside.shapes.length,
                      })}
                      tone="waiting"
                    />
                    <span className="block text-xs text-muted">
                      {t("oversight.settings.boundaries.problem.outsideWhy", {
                        list: outside.shapes.map((s) => n(s)).join(", "),
                      })}
                    </span>
                  </li>
                ) : null}
                {crossing && crossing.kind === "self_crossing" ? (
                  <li className="space-y-0.5">
                    <StateChip
                      label={t("oversight.settings.boundaries.problem.crossing", {
                        count: crossing.shapes.length,
                      })}
                      tone="waiting"
                    />
                    <span className="block text-xs text-muted">
                      {t("oversight.settings.boundaries.problem.crossingWhy", {
                        list: crossing.shapes.map((s) => n(s)).join(", "),
                      })}
                    </span>
                  </li>
                ) : null}
              </ul>

              {missing ? (
                <Picker
                  isRequired
                  description={t("oversight.settings.boundaries.projectionHint", {
                    usual:
                      check.projections.find((p) => p.id === check.usualProjection)?.label ?? "",
                  })}
                  errorMessage={
                    needsProjection ? t("oversight.settings.boundaries.projectionError") : undefined
                  }
                  isInvalid={needsProjection}
                  label={t("oversight.settings.boundaries.projection")}
                  options={check.projections.map((p) => ({ id: p.id, label: p.label }))}
                  placeholder={t("oversight.settings.boundaries.projectionChoose")}
                  value={projection}
                  onChange={(id) => {
                    setProjection(id);
                    setNeedsProjection(false);
                  }}
                />
              ) : null}
              <Picker
                isRequired
                description={
                  check.otherNameColumn
                    ? t("oversight.settings.boundaries.nameOther", {
                        column: check.otherNameColumn,
                      })
                    : t("oversight.settings.boundaries.nameHint")
                }
                label={t("oversight.settings.boundaries.nameFrom")}
                options={check.nameColumns.map((c) => ({ id: c, label: c }))}
                value={column}
                onChange={setColumn}
              />
              {crossing ? (
                <Switch className="w-full" isSelected={repair} onChange={setRepair}>
                  <Switch.Content className="flex w-full items-center justify-between gap-4">
                    <Label className="text-sm font-medium">
                      {t("oversight.settings.boundaries.repair", {
                        count: crossing.kind === "self_crossing" ? crossing.shapes.length : 0,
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
                  importable: check.importable,
                  total: n(check.shapes),
                })}
              </p>
            </>
          )}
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
    </SubSheet>
  );
}

function List({ view }: { view: BoundariesView }) {
  const { t } = useI18n();
  const { n, date, time } = useFmt();
  const remove = useRemoveBoundaries();
  const fail = useFail("oversight.settings.error.");
  const stack = useSettingsStack();
  const [removing, setRemoving] = useState<BoundarySet | null>(null);
  const columns: SummaryColumn<BoundarySet>[] = [
    {
      id: "file",
      header: t("oversight.settings.boundaries.col.file"),
      cell: (s) => <Ltr>{s.fileName}</Ltr>,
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
      cell: (s) => <PersonLine person={s.by} />,
    },
    {
      id: "actions",
      header: t("oversight.settings.boundaries.col.actions"),
      align: "end",
      cell: (s) =>
        view.can.import ? (
          <IconButton
            label={t("oversight.settings.boundaries.remove", { name: s.fileName })}
            onPress={() => setRemoving(s)}
          >
            <TrashBin aria-hidden className="size-4" />
          </IconButton>
        ) : null,
    },
  ];
  return (
    <>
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
