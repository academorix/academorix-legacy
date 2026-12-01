import type { WorkforceTaskTemplate, WorkforceTaskTemplateKind } from "@academorix/api";
import {
  useApplyWorkforceTaskTemplateMutation,
  useArchiveWorkforceTaskTemplateMutation,
  useCreateWorkforceTaskTemplateMutation,
  useUpdateWorkforceTaskTemplateMutation,
  useWorkforceShifts,
  useWorkforceTaskTemplates,
} from "@academorix/api/react";
import { Plus } from "@gravity-ui/icons";
import { Button, Input, Label, TextArea, TextField } from "@heroui/react";
import { useMemo, useState } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { ResourceTable, useResource, type ResourceColumn, type RowAction } from "../crud";
import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { PageShell } from "../layout";
import { EntityCombobox, EnumCombobox } from "../pickers";
import { KIND_LABEL, KindTag, shiftLine, useCanManageWorkforce, useVenueNames } from "./kit";

/*
 * Workforce → Task templates (`/workforce/templates`, R1-113 `TaskTemplate`): the academy's reusable
 * lists of task lines — a plain set of tasks, or a venue's opening or closing checklist. A manager
 * writes them, puts one on a shift (one task per line, for whoever is on it; once per shift) and
 * archives what is no longer used. Tasks already on shifts keep their words when a template changes.
 * Venue reach, the venue match and "already on this shift" are the server's answers (toasts).
 */

const TEMPLATE_FORM = "workforce-template";
const APPLY_FORM = "workforce-apply-template";
const LINES_MAX = 30;

type Editing = { mode: "new" } | { mode: "edit"; template: WorkforceTaskTemplate } | null;

export function WorkforceTemplatesView() {
  const t = useT();
  const canManage = useCanManageWorkforce();
  const q = useWorkforceTaskTemplates({ limit: 100 });
  const venues = useVenueNames();
  const archive = useArchiveWorkforceTaskTemplateMutation();
  const [editing, setEditing] = useState<Editing>(null);
  const [applying, setApplying] = useState<WorkforceTaskTemplate | null>(null);

  const resource = useResource({
    noun: t("console.workforce.templates.noun"),
    plural: t("console.workforce.templates.plural"),
    list: {
      data: q.data?.items,
      isPending: q.isPending,
      isError: q.isError,
      error: q.error,
      refetch: q.refetch,
    },
  });

  const columns: ResourceColumn<WorkforceTaskTemplate>[] = [
    {
      id: "name",
      header: t("console.workforce.templates.col.name"),
      value: (r) => r.name,
      isPrimary: true,
    },
    {
      id: "kind",
      header: t("console.workforce.templates.col.kind"),
      value: (r) => t(KIND_LABEL[r.kind]),
      cell: (r) => <KindTag kind={r.kind} />,
    },
    {
      id: "venue",
      header: t("console.workforce.templates.col.venue"),
      value: (r) =>
        r.venueId
          ? (venues.names.get(r.venueId) ?? t("console.workforce.unknownVenue"))
          : t("console.workforce.anyVenue"),
    },
    {
      id: "lines",
      header: t("console.workforce.templates.col.lines"),
      value: (r) => r.items.length,
      align: "end",
    },
  ];

  const rowActions: RowAction<WorkforceTaskTemplate>[] = canManage
    ? [
        {
          id: "apply",
          label: t("console.workforce.templates.apply"),
          onAction: (r) => setApplying(r),
        },
        {
          id: "edit",
          label: t("console.workforce.templates.edit"),
          onAction: (r) => setEditing({ mode: "edit", template: r }),
        },
        {
          id: "archive",
          label: t("console.workforce.templates.archive"),
          tone: "danger",
          confirm: (r) => ({
            title: t("console.workforce.templates.archiveTitle"),
            body: t("console.workforce.templates.archiveBody", { name: r.name }),
            confirmLabel: t("console.workforce.templates.archiveConfirm"),
            tone: "danger",
          }),
          onAction: (r) =>
            archive.mutateAsync({ id: r.id }).then(
              () => notify.success(t("console.workforce.templates.archived")),
              (e: unknown) => notify.apiError(e),
            ),
        },
      ]
    : [];

  return (
    <PageShell
      actions={
        canManage ? (
          <Button variant="primary" onPress={() => setEditing({ mode: "new" })}>
            <Plus aria-hidden className="size-4" />
            {t("console.workforce.templates.new")}
          </Button>
        ) : null
      }
      description={t("console.workforce.templates.hint")}
      title={t("console.workforce.templates.title")}
      variant="list"
    >
      <ResourceTable
        ariaLabel={t("console.workforce.templates.title")}
        columns={columns}
        csvFilename="task-templates"
        empty={{
          title: t("console.workforce.templates.empty"),
          description: t("console.workforce.templates.emptyHint"),
        }}
        getRowId={(r) => r.id}
        resource={resource}
        rowActions={rowActions}
        onView={canManage ? (r) => setEditing({ mode: "edit", template: r }) : undefined}
      />
      <OverlaySheet
        ariaLabel={
          editing?.mode === "edit"
            ? t("console.workforce.templates.editTitle")
            : t("console.workforce.templates.newTitle")
        }
        isOpen={editing !== null}
        size="md"
        onOpenChange={(open) => !open && setEditing(null)}
      >
        {editing ? (
          <TemplateForm
            template={editing.mode === "edit" ? editing.template : null}
            venues={venues.options}
          />
        ) : null}
      </OverlaySheet>
      <OverlaySheet
        ariaLabel={t("console.workforce.templates.applyTitle")}
        isOpen={applying !== null}
        size="md"
        onOpenChange={(open) => !open && setApplying(null)}
      >
        {applying ? <ApplyForm template={applying} venues={venues.names} /> : null}
      </OverlaySheet>
    </PageShell>
  );
}

const splitLines = (text: string): string[] =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

function TemplateForm({
  template,
  venues,
}: {
  template: WorkforceTaskTemplate | null;
  venues: { id: string; label: string }[];
}) {
  const t = useT();
  const layer = useOverlayLayer();
  const create = useCreateWorkforceTaskTemplateMutation();
  const update = useUpdateWorkforceTaskTemplateMutation();
  const [name, setName] = useState(template?.name ?? "");
  const [kind, setKind] = useState<WorkforceTaskTemplateKind>(template?.kind ?? "opening");
  const [venueId, setVenueId] = useState<string | null>(template?.venueId ?? null);
  const [text, setText] = useState((template?.items ?? []).join("\n"));
  const lines = splitLines(text);
  const needsVenue = kind !== "tasks";
  const tooMany = lines.length > LINES_MAX;
  const ready =
    name.trim().length > 0 && lines.length > 0 && !tooMany && (!needsVenue || venueId !== null);
  const busy = create.isPending || update.isPending;
  const dirty =
    name !== (template?.name ?? "") ||
    text !== (template?.items ?? []).join("\n") ||
    venueId !== (template?.venueId ?? null);

  const save = () => {
    if (!ready) return;
    const done = {
      onSuccess: () => {
        notify.success(
          template
            ? t("console.workforce.templates.saved")
            : t("console.workforce.templates.created"),
        );
        layer.forceClose();
      },
      onError: (e: unknown) => notify.apiError(e),
    };
    if (template)
      update.mutate({ id: template.id, name: name.trim(), venueId, items: lines }, done);
    else create.mutate({ name: name.trim(), kind, venueId, items: lines }, done);
  };

  return (
    <ResourceDrawer
      primary={{
        label: template
          ? t("console.workforce.templates.save")
          : t("console.workforce.templates.create"),
        form: TEMPLATE_FORM,
        isPending: busy,
        isDisabled: !ready || busy,
      }}
      title={
        template
          ? t("console.workforce.templates.editTitle")
          : t("console.workforce.templates.newTitle")
      }
    >
      <OverlayForm className="space-y-4" id={TEMPLATE_FORM} isDirty={dirty} onSubmit={save}>
        <TextField isRequired className="w-full" maxLength={80} value={name} onChange={setName}>
          <Label>{t("console.workforce.templates.field.name")}</Label>
          <Input className="w-full" placeholder={t("console.workforce.templates.field.nameHint")} />
        </TextField>
        <EnumCombobox
          clearable={false}
          isDisabled={template !== null}
          label={t("console.workforce.templates.field.kind")}
          options={(["opening", "closing", "tasks"] as const).map((k) => ({
            id: k,
            label: t(KIND_LABEL[k]),
          }))}
          value={kind}
          onChange={(v) =>
            setKind(v === "tasks" ? "tasks" : v === "closing" ? "closing" : "opening")
          }
        />
        <EnumCombobox
          clearable={!needsVenue}
          isRequired={needsVenue}
          label={t("console.workforce.templates.field.venue")}
          options={venues}
          value={venueId}
          onChange={setVenueId}
        />
        <TextField
          isRequired
          className="w-full"
          isInvalid={tooMany}
          value={text}
          onChange={setText}
        >
          <Label>{t("console.workforce.templates.field.lines")}</Label>
          <TextArea className="w-full" rows={8} />
        </TextField>
        <p className={tooMany ? "type-small text-danger" : "type-small text-muted"} role="status">
          {tooMany
            ? t("console.workforce.templates.tooMany", { max: LINES_MAX })
            : t("console.workforce.templates.linesHint", { count: lines.length, max: LINES_MAX })}
        </p>
      </OverlayForm>
    </ResourceDrawer>
  );
}

function ApplyForm({
  template,
  venues,
}: {
  template: WorkforceTaskTemplate;
  venues: ReadonlyMap<string, string>;
}) {
  const t = useT();
  const layer = useOverlayLayer();
  const apply = useApplyWorkforceTaskTemplateMutation();
  const [shiftId, setShiftId] = useState<string | null>(null);
  // The next two weeks of the rota (the server refuses an ended or cancelled shift anyway).
  const [range] = useState(() => {
    const now = Date.now();
    return {
      from: new Date(now).toISOString(),
      to: new Date(now + 14 * 86_400_000).toISOString(),
    };
  });
  const shifts = useWorkforceShifts({
    ...range,
    venueId: template.venueId ?? undefined,
    limit: 100,
  });
  const options = useMemo(
    () =>
      (shifts.data?.items ?? [])
        .filter((s) => s.status !== "cancelled")
        .map((s) => ({ id: s.id, label: shiftLine(s, venues) })),
    [shifts.data, venues],
  );

  const save = () => {
    if (!shiftId) return;
    apply.mutate(
      { id: template.id, shiftId },
      {
        onSuccess: (r) => {
          notify.success(t("console.workforce.templates.applied", { count: r.tasks.length }));
          layer.forceClose();
        },
        onError: (e) => notify.apiError(e),
      },
    );
  };

  return (
    <ResourceDrawer
      primary={{
        label: t("console.workforce.templates.applySave"),
        form: APPLY_FORM,
        isPending: apply.isPending,
        isDisabled: !shiftId || apply.isPending,
      }}
      subtitle={template.name}
      title={t("console.workforce.templates.applyTitle")}
    >
      <OverlayForm className="space-y-4" id={APPLY_FORM} isDirty={shiftId !== null} onSubmit={save}>
        <EntityCombobox
          isRequired
          emptyLabel={t("console.workforce.templates.noShifts")}
          isLoading={shifts.isPending}
          label={t("console.workforce.tasks.field.shift")}
          options={options}
          value={shiftId}
          onChange={setShiftId}
        />
        <p className="type-small text-muted">
          {t("console.workforce.templates.applyNote", { count: template.items.length })}
        </p>
        <ol className="type-small list-decimal space-y-1 ps-5">
          {template.items.map((line, i) => (
            <li key={`${i}:${line}`}>{line}</li>
          ))}
        </ol>
      </OverlayForm>
    </ResourceDrawer>
  );
}
