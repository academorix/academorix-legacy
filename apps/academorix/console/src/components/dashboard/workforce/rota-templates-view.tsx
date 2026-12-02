import type {
  WorkforceRotaCredential,
  WorkforceRotaSlotInput,
  WorkforceRotaTemplate,
} from "@academorix/api";
import {
  useArchiveWorkforceRotaTemplateMutation,
  useCreateWorkforceRotaTemplateMutation,
  useUpdateWorkforceRotaTemplateMutation,
  useWorkforceRotaTemplates,
} from "@academorix/api/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Plus, TrashBin } from "@gravity-ui/icons";
import { Button, Description, Input, Label, Switch, TextArea, TextField } from "@heroui/react";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { ClockField } from "@/components/platform/clock-field";
import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { ResourceTable, useResource, type ResourceColumn, type RowAction } from "../crud";
import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { PageShell } from "../layout";
import { EnumCombobox } from "../pickers";
import { useCanManageWorkforce, useVenueNames } from "./kit";
import {
  clockToMinutes,
  CREDENTIAL_LABEL,
  CREDENTIALS,
  minutesToClock,
  NOTE_MAX,
  ROLE_MAX,
  roleChoice,
  roleOf,
  shiftsPerWeek,
  SLOT_STAFF_MAX,
  slotProblems,
  sortSlots,
  TEMPLATE_NAME_MAX,
  TEMPLATE_SLOTS_MAX,
  WEEKDAY_LABEL,
  type RoleChoice,
  type SlotProblem,
} from "./rota-model";
import { useRoleLabel } from "./rota-parts";

/*
 * Workforce → Shift templates (`/workforce/shift-templates`, ACA-2485, board RotaPlan "Build a day
 * from a template"): the academy's weekly patterns for one venue ("A normal Saturday"). Each line
 * is a weekday, a local start and end, a duty, how many people and, optionally, the credential the
 * duty needs. A manager writes them, builds a period of the rota from one (draft shifts, previewed
 * first, on the Duty rota) and archives what is no longer used; shifts already made stay. The
 * editor has an address: `?template=<id>` or `?template=new`. Venue reach, the venue and every
 * limit are checked again by the server; its refusals are toasts in its words.
 */

const FORM = "workforce-rota-template";

interface SlotDraft {
  key: string;
  weekday: number;
  start: string;
  end: string;
  choice: RoleChoice;
  other: string;
  staff: number;
  credential: WorkforceRotaCredential | null;
  offSite: boolean;
  remote: boolean;
}

let draftSeq = 0;
const nextKey = () => {
  draftSeq += 1;
  return `slot-${draftSeq}`;
};

const draftOf = (s: WorkforceRotaSlotInput): SlotDraft => ({
  key: nextKey(),
  weekday: s.weekday,
  start: minutesToClock(s.startMinute),
  end: minutesToClock(s.endMinute),
  choice: roleChoice(s.role),
  other: roleChoice(s.role) === "other" ? s.role : "",
  staff: s.requiredStaff ?? 1,
  credential: s.requiredCredential ?? null,
  offSite: s.offSite ?? false,
  remote: s.remoteAllowed ?? false,
});

/** The slot to send; minutes are -1 while a clock is empty, which `slotProblems` reports. */
const inputOf = (d: SlotDraft): WorkforceRotaSlotInput => ({
  weekday: d.weekday,
  startMinute: clockToMinutes(d.start) ?? -1,
  endMinute: clockToMinutes(d.end) ?? -1,
  role: roleOf(d.choice, d.other),
  requiredStaff: d.staff,
  requiredCredential: d.credential,
  offSite: d.offSite,
  remoteAllowed: d.remote,
});

const PROBLEM_TEXT: Record<SlotProblem, AcademorixMessageKey> = {
  role: "console.workforce.rotaTemplates.problem.role",
  roleTooLong: "console.workforce.rotaTemplates.problem.roleTooLong",
  times: "console.workforce.rotaTemplates.problem.times",
  staff: "console.workforce.rotaTemplates.problem.staff",
};

export function WorkforceRotaTemplatesView() {
  const t = useT();
  const navigate = useNavigate();
  const canManage = useCanManageWorkforce();
  const [params, setParams] = useSearchParams();
  const showArchived = params.get("archived") === "1";
  const q = useWorkforceRotaTemplates({ includeArchived: showArchived });
  const venues = useVenueNames();
  const archive = useArchiveWorkforceRotaTemplateMutation();
  const editingId = canManage ? params.get("template") : null;
  const editing =
    editingId === "new" ? null : (q.data?.items.find((x) => x.id === editingId) ?? undefined);

  const setParam = (key: string, value: string | null) =>
    setParams(
      (p) => {
        const out = new URLSearchParams(p);
        if (value) out.set(key, value);
        else out.delete(key);
        return out;
      },
      { replace: true },
    );

  const resource = useResource({
    noun: t("console.workforce.rotaTemplates.noun"),
    plural: t("console.workforce.rotaTemplates.plural"),
    list: {
      data: q.data?.items,
      isPending: q.isPending,
      isError: q.isError,
      error: q.error,
      refetch: q.refetch,
    },
  });

  const columns: ResourceColumn<WorkforceRotaTemplate>[] = [
    {
      id: "name",
      header: t("console.workforce.rotaTemplates.col.name"),
      value: (r) => r.name,
      isPrimary: true,
    },
    {
      id: "venue",
      header: t("console.workforce.rotaTemplates.col.venue"),
      value: (r) => venues.names.get(r.venueId) ?? t("console.workforce.unknownVenue"),
    },
    {
      id: "lines",
      header: t("console.workforce.rotaTemplates.col.lines"),
      value: (r) => r.slots.length,
      align: "end",
    },
    {
      id: "shifts",
      header: t("console.workforce.rotaTemplates.col.shifts"),
      value: (r) => shiftsPerWeek(r.slots),
      align: "end",
    },
    {
      id: "state",
      header: t("console.workforce.rotaTemplates.col.state"),
      value: (r) =>
        r.archivedAt
          ? t("console.workforce.rotaTemplates.archivedWord")
          : t("console.workforce.rotaTemplates.inUse"),
    },
  ];

  const rowActions: RowAction<WorkforceRotaTemplate>[] = canManage
    ? [
        {
          id: "build",
          label: t("console.workforce.rotaTemplates.build"),
          onAction: (r) =>
            void navigate(`/workforce/rota?layer=apply&template=${encodeURIComponent(r.id)}`),
        },
        {
          id: "edit",
          label: t("console.workforce.rotaTemplates.edit"),
          onAction: (r) => setParam("template", r.id),
        },
        {
          id: "archive",
          label: t("console.workforce.rotaTemplates.archive"),
          tone: "danger",
          confirm: (r) => ({
            title: t("console.workforce.rotaTemplates.archiveTitle"),
            body: t("console.workforce.rotaTemplates.archiveBody", { name: r.name }),
            confirmLabel: t("console.workforce.rotaTemplates.archiveConfirm"),
            tone: "danger",
          }),
          onAction: (r) =>
            archive.mutateAsync({ id: r.id }).then(
              () => notify.success(t("console.workforce.rotaTemplates.archived")),
              (e: unknown) => notify.apiError(e),
            ),
        },
      ]
    : [];

  return (
    <PageShell
      actions={
        canManage ? (
          <Button variant="primary" onPress={() => setParam("template", "new")}>
            <Plus aria-hidden className="size-4" />
            {t("console.workforce.rotaTemplates.new")}
          </Button>
        ) : null
      }
      description={t("console.workforce.rotaTemplates.hint")}
      title={t("console.workforce.rotaTemplates.title")}
      variant="list"
    >
      <div className="space-y-4">
        <Switch isSelected={showArchived} onChange={(on) => setParam("archived", on ? "1" : null)}>
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Label>{t("console.workforce.rotaTemplates.showArchived")}</Label>
          </Switch.Content>
        </Switch>
        <ResourceTable
          ariaLabel={t("console.workforce.rotaTemplates.title")}
          columns={columns}
          csvFilename="shift-templates"
          empty={{
            title: t("console.workforce.rotaTemplates.empty"),
            description: t("console.workforce.rotaTemplates.emptyHint"),
          }}
          getRowId={(r) => r.id}
          resource={resource}
          rowActions={rowActions}
          onView={canManage ? (r) => setParam("template", r.id) : undefined}
        />
      </div>
      <OverlaySheet
        ariaLabel={
          editingId === "new"
            ? t("console.workforce.rotaTemplates.newTitle")
            : t("console.workforce.rotaTemplates.editTitle")
        }
        isOpen={editingId === "new" || editing !== undefined}
        size="lg"
        onOpenChange={(open) => !open && setParam("template", null)}
      >
        {editingId === "new" ? (
          <TemplateForm template={null} venues={venues.options} />
        ) : editing ? (
          <TemplateForm key={editing.id} template={editing} venues={venues.options} />
        ) : null}
      </OverlaySheet>
    </PageShell>
  );
}

function TemplateForm({
  template,
  venues,
}: {
  template: WorkforceRotaTemplate | null;
  venues: { id: string; label: string }[];
}) {
  const t = useT();
  const layer = useOverlayLayer();
  const create = useCreateWorkforceRotaTemplateMutation();
  const update = useUpdateWorkforceRotaTemplateMutation();
  const [name, setName] = useState(template?.name ?? "");
  const [venueId, setVenueId] = useState<string | null>(template?.venueId ?? null);
  const [note, setNote] = useState(template?.note ?? "");
  const [slots, setSlots] = useState<SlotDraft[]>(() =>
    template ? sortSlots(template.slots).map(draftOf) : [],
  );
  const [touched, setTouched] = useState(false);
  const [tried, setTried] = useState(false);
  const inputs = slots.map(inputOf);
  const problems = inputs.map(slotProblems);
  const slotsOk =
    slots.length > 0 && slots.length <= TEMPLATE_SLOTS_MAX && problems.every((p) => p.length === 0);
  const nameOk = name.trim().length > 0 && name.trim().length <= TEMPLATE_NAME_MAX;
  const ready = nameOk && venueId !== null && slotsOk && note.length <= NOTE_MAX;
  const busy = create.isPending || update.isPending;
  const dirty =
    touched ||
    name !== (template?.name ?? "") ||
    note !== (template?.note ?? "") ||
    venueId !== (template?.venueId ?? null);

  const change = (key: string, patch: Partial<SlotDraft>) => {
    setTouched(true);
    setSlots((list) => list.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  };
  const add = () => {
    setTouched(true);
    setSlots((list) => {
      const last = list[list.length - 1];
      return [
        ...list,
        last
          ? { ...last, key: nextKey(), weekday: (last.weekday + 1) % 7 }
          : {
              key: nextKey(),
              weekday: 6,
              start: "",
              end: "",
              choice: "other",
              other: "",
              staff: 1,
              credential: null,
              offSite: false,
              remote: false,
            },
      ];
    });
  };
  const remove = (key: string) => {
    setTouched(true);
    setSlots((list) => list.filter((s) => s.key !== key));
  };

  const save = () => {
    setTried(true);
    if (!ready || !venueId) return;
    const done = {
      onSuccess: () => {
        notify.success(
          template
            ? t("console.workforce.rotaTemplates.saved")
            : t("console.workforce.rotaTemplates.created"),
        );
        layer.forceClose();
      },
      onError: (e: unknown) => notify.apiError(e),
    };
    if (template)
      update.mutate(
        {
          id: template.id,
          name: name.trim(),
          note: note.trim() || null,
          ...(touched ? { slots: inputs } : {}),
        },
        done,
      );
    else
      create.mutate({ venueId, name: name.trim(), note: note.trim() || null, slots: inputs }, done);
  };

  return (
    <ResourceDrawer
      primary={{
        label: template
          ? t("console.workforce.rotaTemplates.save")
          : t("console.workforce.rotaTemplates.create"),
        form: FORM,
        isPending: busy,
        isDisabled: busy,
      }}
      subtitle={t("console.workforce.rotaTemplates.perWeek", { count: shiftsPerWeek(inputs) })}
      title={
        template
          ? t("console.workforce.rotaTemplates.editTitle")
          : t("console.workforce.rotaTemplates.newTitle")
      }
    >
      <OverlayForm className="space-y-4" id={FORM} isDirty={dirty} onSubmit={save}>
        {tried && !ready ? (
          <Notice kind="danger" title={t("console.workforce.rotaTemplates.fixFirst")}>
            {slots.length === 0
              ? t("console.workforce.rotaTemplates.needsLine")
              : t("console.workforce.rotaTemplates.fixFirstHint")}
          </Notice>
        ) : null}
        <TextField
          isRequired
          className="w-full"
          isInvalid={tried && !nameOk}
          maxLength={TEMPLATE_NAME_MAX}
          value={name}
          onChange={setName}
        >
          <Label>{t("console.workforce.rotaTemplates.field.name")}</Label>
          <Input
            className="w-full"
            placeholder={t("console.workforce.rotaTemplates.field.nameExample")}
          />
        </TextField>
        <EnumCombobox
          isRequired
          clearable={false}
          description={template ? t("console.workforce.rotaTemplates.venueFixed") : undefined}
          errorMessage={tried && !venueId ? t("console.workforce.shift.venueRequired") : undefined}
          isDisabled={template !== null}
          label={t("console.workforce.venue")}
          options={venues}
          value={venueId}
          onChange={setVenueId}
        />
        <TextField className="w-full" maxLength={NOTE_MAX} value={note} onChange={setNote}>
          <Label>{t("console.workforce.rotaTemplates.field.noteOptional")}</Label>
          <TextArea className="w-full" rows={2} />
          <Description>{t("console.workforce.shift.noteHint")}</Description>
        </TextField>

        <section aria-labelledby="template-lines" className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="type-label" id="template-lines">
              {t("console.workforce.rotaTemplates.lines")}
            </h3>
            <p className="type-small text-muted">
              {t("console.workforce.rotaTemplates.linesCount", {
                count: slots.length,
                max: TEMPLATE_SLOTS_MAX,
              })}
            </p>
          </div>
          {slots.length === 0 ? (
            <p className="type-small text-muted">{t("console.workforce.rotaTemplates.noLines")}</p>
          ) : (
            <ol className="space-y-3">
              {slots.map((s, i) => (
                <SlotRow
                  key={s.key}
                  index={i}
                  problems={tried ? (problems[i] ?? []) : []}
                  slot={s}
                  onChange={(patch) => change(s.key, patch)}
                  onRemove={() => remove(s.key)}
                />
              ))}
            </ol>
          )}
          <Button
            isDisabled={slots.length >= TEMPLATE_SLOTS_MAX}
            size="sm"
            variant="secondary"
            onPress={add}
          >
            <Plus aria-hidden className="size-4" />
            {t("console.workforce.rotaTemplates.addLine")}
          </Button>
        </section>
      </OverlayForm>
    </ResourceDrawer>
  );
}

function SlotRow({
  slot: s,
  index,
  problems,
  onChange,
  onRemove,
}: {
  slot: SlotDraft;
  index: number;
  problems: readonly SlotProblem[];
  onChange: (patch: Partial<SlotDraft>) => void;
  onRemove: () => void;
}) {
  const t = useT();
  const roleLabel = useRoleLabel();
  const n = index + 1;
  const role = roleOf(s.choice, s.other);
  return (
    <li
      aria-label={t("console.workforce.rotaTemplates.lineA11y", {
        n,
        day: t(WEEKDAY_LABEL[s.weekday] ?? "console.workforce.weekday.0"),
        role: role ? roleLabel(role) : t("console.workforce.rotaTemplates.noDuty"),
      })}
      className="space-y-3 rounded-surface border border-separator bg-surface-secondary p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="type-label">{t("console.workforce.rotaTemplates.lineN", { n })}</span>
        <Button
          isIconOnly
          aria-label={t("console.workforce.rotaTemplates.removeLine", { n })}
          size="sm"
          variant="ghost"
          onPress={onRemove}
        >
          <TrashBin aria-hidden className="size-4" />
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <EnumCombobox
          clearable={false}
          label={t("console.workforce.rotaTemplates.field.weekday")}
          options={WEEKDAY_LABEL.map((k, d) => ({ id: String(d), label: t(k) }))}
          value={String(s.weekday)}
          onChange={(v) => onChange({ weekday: Number(v ?? s.weekday) })}
        />
        <ClockField
          isRequired
          isInvalid={problems.includes("times")}
          label={t("console.workforce.shift.start")}
          value={s.start}
          onChange={(v) => onChange({ start: v })}
        />
        <ClockField
          isRequired
          isInvalid={problems.includes("times")}
          label={t("console.workforce.shift.end")}
          value={s.end}
          onChange={(v) => onChange({ end: v })}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <EnumCombobox
          clearable={false}
          label={t("console.workforce.role.label")}
          options={[
            { id: "other", label: t("console.workforce.role.other") },
            { id: "first_aider", label: t("console.workforce.role.firstAider") },
            { id: "safeguarding_lead", label: t("console.workforce.role.safeguardingLead") },
          ]}
          value={s.choice}
          onChange={(v) =>
            onChange({
              choice: v === "first_aider" ? "first_aider" : v === "safeguarding_lead" ? v : "other",
            })
          }
        />
        {s.choice === "other" ? (
          <TextField
            isRequired
            className="w-full"
            isInvalid={problems.includes("role") || problems.includes("roleTooLong")}
            maxLength={ROLE_MAX}
            value={s.other}
            onChange={(v) => onChange({ other: v })}
          >
            <Label>{t("console.workforce.role.name")}</Label>
            <Input className="w-full" placeholder={t("console.workforce.role.nameExample")} />
          </TextField>
        ) : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <EnumCombobox
          clearable={false}
          errorMessage={
            problems.includes("staff")
              ? t("console.workforce.rotaTemplates.problem.staff", { max: SLOT_STAFF_MAX })
              : undefined
          }
          label={t("console.workforce.rotaTemplates.field.people")}
          options={Array.from({ length: SLOT_STAFF_MAX }, (_, k) => ({
            id: String(k + 1),
            label: String(k + 1),
          }))}
          value={String(s.staff)}
          onChange={(v) => onChange({ staff: Number(v ?? s.staff) })}
        />
        <EnumCombobox
          allLabel={t("console.workforce.rotaTemplates.noCredential")}
          label={t("console.workforce.rotaTemplates.field.credential")}
          options={CREDENTIALS.map((c) => ({ id: c, label: t(CREDENTIAL_LABEL[c]) }))}
          value={s.credential ?? "all"}
          onChange={(v) => onChange({ credential: CREDENTIALS.find((c) => c === v) ?? null })}
        />
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Switch isSelected={s.offSite} onChange={(on) => onChange({ offSite: on })}>
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Label>{t("console.workforce.shift.offSite")}</Label>
          </Switch.Content>
        </Switch>
        <Switch isSelected={s.remote} onChange={(on) => onChange({ remote: on })}>
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Label>{t("console.workforce.shift.remote")}</Label>
          </Switch.Content>
        </Switch>
      </div>
      {problems.length > 0 ? (
        <ul className="type-small space-y-0.5 text-danger" role="status">
          {problems.map((p) => (
            <li key={p}>
              {t(PROBLEM_TEXT[p], { max: p === "staff" ? SLOT_STAFF_MAX : ROLE_MAX })}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
