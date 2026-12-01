import type { WorkforceRotaApply, WorkforceRotaTemplate, WorkforceShift } from "@academorix/api";
import {
  useApplyWorkforceRotaTemplateMutation,
  useAssignWorkforceShiftMutation,
  useCreateWorkforceShiftMutation,
  usePublishWorkforceRotaMutation,
  useWorkforcePlanCheck,
  useWorkforceRotaTemplates,
} from "@academorix/api/react";
import { zonedWallToUtc } from "@academorix/domain";
import {
  Button,
  Chip,
  Description,
  Input,
  Label,
  Switch,
  TextArea,
  TextField,
} from "@heroui/react";
import { useMemo, useState } from "react";

import { ClockField } from "@/components/platform/clock-field";
import { DayField } from "@/components/platform/day-field";
import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { academyToday, deviceZone, formatDate, formatTimeRange, getAcademyZone } from "../datetime";
import { OverlayForm, ResourceDrawer, useOverlayLayer } from "../drawer";
import { EntityCombobox, EnumCombobox } from "../pickers";
import { useStaffOptions } from "./kit";
import {
  daysInPeriod,
  NOTE_MAX,
  OVERRIDE_TEXT,
  PERIOD_MAX_DAYS,
  periodOk,
  publishGate,
  REASON_MAX,
  REASON_MIN,
  ROLE_MAX,
  roleOf,
  shiftDate,
  shiftWindow,
  type RoleChoice,
} from "./rota-model";
import { SeverityChip, useFindingText, useRoleLabel, type FindingContext } from "./rota-parts";

/*
 * The duty rota planner's drawers (ACA-2485, board RotaPlan):
 *
 *   AddShiftForm     a draft shift at a venue on one day (and, optionally, the person on it)
 *   ApplyTemplateForm  build a period from a shift template: preview (a dry run) then make the drafts
 *   PublishForm      publish the period's drafts: the plan check decides; a BLOCK finding is never
 *                    published past, warnings need a reason of 10 to 500 characters (audited)
 *
 * Times are the academy's wall clock (its zone), sent as instants. Every refusal is the server's
 * answer, shown as a toast in its words; nothing here decides who may work or what may be published.
 */

const zone = () => getAcademyZone() ?? deviceZone();

/** A wall time "YYYY-MM-DDTHH:MM" in the academy's zone, as an ISO instant. */
const instantOf = (wall: string) => zonedWallToUtc(wall, zone()).toISOString();

// --- the role picker ----------------------------------------------------------------------------

function RoleFields({
  choice,
  other,
  onChoice,
  onOther,
}: {
  choice: RoleChoice;
  other: string;
  onChoice: (c: RoleChoice) => void;
  onOther: (v: string) => void;
}) {
  const t = useT();
  const tooLong = other.trim().length > ROLE_MAX;
  return (
    <>
      <EnumCombobox
        clearable={false}
        description={t("console.workforce.role.hint")}
        label={t("console.workforce.role.label")}
        options={[
          { id: "other", label: t("console.workforce.role.other") },
          { id: "first_aider", label: t("console.workforce.role.firstAider") },
          { id: "safeguarding_lead", label: t("console.workforce.role.safeguardingLead") },
        ]}
        value={choice}
        onChange={(v) =>
          onChoice(v === "first_aider" ? "first_aider" : v === "safeguarding_lead" ? v : "other")
        }
      />
      {choice === "other" ? (
        <TextField
          isRequired
          className="w-full"
          isInvalid={tooLong}
          maxLength={ROLE_MAX}
          value={other}
          onChange={onOther}
        >
          <Label>{t("console.workforce.role.name")}</Label>
          <Input className="w-full" placeholder={t("console.workforce.role.nameExample")} />
          <Description>{t("console.workforce.role.nameHint", { max: ROLE_MAX })}</Description>
        </TextField>
      ) : null}
    </>
  );
}

function ToggleRow({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <Switch isSelected={value} onChange={onChange}>
      <Switch.Content>
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
        <div className="space-y-0.5">
          <Label>{label}</Label>
          <p className="type-small text-muted">{hint}</p>
        </div>
      </Switch.Content>
    </Switch>
  );
}

// --- add a shift --------------------------------------------------------------------------------

const ADD_FORM = "workforce-add-shift";

export function AddShiftForm({
  day: firstDay,
  venueId: firstVenue,
  venues,
  names,
}: {
  day: string;
  venueId: string | null;
  venues: { id: string; label: string }[];
  names: ReadonlyMap<string, string>;
}) {
  const t = useT();
  const layer = useOverlayLayer();
  const staff = useStaffOptions();
  const create = useCreateWorkforceShiftMutation();
  const assign = useAssignWorkforceShiftMutation();
  const [venueId, setVenueId] = useState<string | null>(firstVenue);
  const [day, setDay] = useState(firstDay);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [choice, setChoice] = useState<RoleChoice>("other");
  const [other, setOther] = useState("");
  const [staffId, setStaffId] = useState<string | null>(null);
  const [offSite, setOffSite] = useState(false);
  const [remote, setRemote] = useState(false);
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const win = shiftWindow(day, start, end);
  const role = roleOf(choice, other);
  const timesBad = start !== "" && end !== "" && win === null;
  const ready =
    venueId !== null &&
    win !== null &&
    role.length > 0 &&
    role.length <= ROLE_MAX &&
    note.length <= NOTE_MAX;
  const busy = create.isPending || assign.isPending;
  const dirty =
    start !== "" ||
    end !== "" ||
    other !== "" ||
    staffId !== null ||
    note !== "" ||
    day !== firstDay;

  const save = async () => {
    setTried(true);
    if (!ready || !venueId || !win) return;
    try {
      const made = await create.mutateAsync({
        venueId,
        role,
        startsAt: instantOf(win.start),
        endsAt: instantOf(win.end),
        offSite,
        remoteAllowed: remote,
        note: note.trim() || null,
      });
      if (staffId) {
        try {
          await assign.mutateAsync({ id: made.id, staffId });
          notify.success(
            t("console.workforce.shift.addedFor", {
              name: names.get(staffId) ?? t("console.workforce.someone"),
            }),
          );
        } catch (e) {
          // The shift stands as an open draft; the person could not take it (leave, away, overlap).
          notify.success(t("console.workforce.shift.addedOpen"));
          notify.apiError(e);
        }
      } else notify.success(t("console.workforce.shift.added"));
      layer.forceClose();
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <ResourceDrawer
      primary={{
        label: t("console.workforce.shift.addSave"),
        form: ADD_FORM,
        isPending: busy,
        isDisabled: busy,
      }}
      subtitle={t("console.workforce.shift.addSubtitle")}
      title={t("console.workforce.shift.addTitle")}
    >
      <OverlayForm className="space-y-4" id={ADD_FORM} isDirty={dirty} onSubmit={() => void save()}>
        {tried && !ready ? (
          <Notice kind="danger" title={t("console.workforce.shift.fixFirst")}>
            {t("console.workforce.shift.fixFirstHint")}
          </Notice>
        ) : null}
        <EnumCombobox
          isRequired
          clearable={false}
          errorMessage={tried && !venueId ? t("console.workforce.shift.venueRequired") : undefined}
          label={t("console.workforce.venue")}
          options={venues}
          value={venueId}
          onChange={setVenueId}
        />
        <DayField
          isRequired
          label={t("console.workforce.shift.day")}
          value={day}
          onChange={setDay}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <ClockField
            isRequired
            isInvalid={timesBad || (tried && start === "")}
            label={t("console.workforce.shift.start")}
            value={start}
            onChange={setStart}
          />
          <ClockField
            isRequired
            errorMessage={timesBad ? t("console.workforce.shift.endAfterStart") : undefined}
            isInvalid={timesBad || (tried && end === "")}
            label={t("console.workforce.shift.end")}
            value={end}
            onChange={setEnd}
          />
        </div>
        <RoleFields choice={choice} other={other} onChoice={setChoice} onOther={setOther} />
        <EntityCombobox
          description={t("console.workforce.shift.personHint")}
          emptyLabel={t("console.workforce.shift.noStaff")}
          isLoading={staff.isLoading}
          label={t("console.workforce.shift.personOptional")}
          options={staff.options}
          value={staffId}
          onChange={setStaffId}
        />
        <ToggleRow
          hint={t("console.workforce.shift.offSiteHint")}
          label={t("console.workforce.shift.offSite")}
          value={offSite}
          onChange={setOffSite}
        />
        <ToggleRow
          hint={t("console.workforce.shift.remoteHint")}
          label={t("console.workforce.shift.remote")}
          value={remote}
          onChange={setRemote}
        />
        <TextField className="w-full" maxLength={NOTE_MAX} value={note} onChange={setNote}>
          <Label>{t("console.workforce.shift.noteOptional")}</Label>
          <TextArea className="w-full" rows={3} />
          <Description>{t("console.workforce.shift.noteHint")}</Description>
        </TextField>
      </OverlayForm>
    </ResourceDrawer>
  );
}

// --- build from a template ----------------------------------------------------------------------

const APPLY_FORM = "workforce-apply-rota-template";

export function ApplyTemplateForm({
  from: firstFrom,
  templateId: firstTemplate,
}: {
  from: string;
  templateId: string | null;
}) {
  const t = useT();
  const layer = useOverlayLayer();
  const roleLabel = useRoleLabel();
  const templates = useWorkforceRotaTemplates();
  const apply = useApplyWorkforceRotaTemplateMutation();
  const [templateId, setTemplateId] = useState<string | null>(firstTemplate);
  const [from, setFrom] = useState(firstFrom);
  const [to, setTo] = useState(shiftDate(firstFrom, 6));
  const [preview, setPreview] = useState<{ key: string; result: WorkforceRotaApply } | null>(null);
  const key = `${templateId ?? ""}|${from}|${to}`;
  const shown = preview && preview.key === key ? preview.result : null;
  const okPeriod = periodOk(from, to);
  const options = useMemo(
    () =>
      (templates.data?.items ?? [])
        .filter((tpl) => tpl.archivedAt === null)
        .map((tpl) => ({
          id: tpl.id,
          label: tpl.name,
          description: t("console.workforce.rotaTemplates.slotCount", { count: tpl.slots.length }),
        })),
    [templates.data, t],
  );
  const template: WorkforceRotaTemplate | undefined = templates.data?.items.find(
    (x) => x.id === templateId,
  );

  const run = (dryRun: boolean) => {
    if (!templateId || !okPeriod) return;
    apply.mutate(
      { id: templateId, fromDate: from, toDate: to, dryRun },
      {
        onSuccess: (r) => {
          if (dryRun) {
            setPreview({ key, result: r });
            return;
          }
          notify.success(
            r.created > 0
              ? t("console.workforce.apply.made", { count: r.created })
              : t("console.workforce.apply.nothingMade"),
          );
          layer.forceClose();
        },
        onError: (e) => notify.apiError(e),
      },
    );
  };

  const stateWord = (s: "new" | "exists" | "past") =>
    s === "new"
      ? t("console.workforce.apply.state.new")
      : s === "exists"
        ? t("console.workforce.apply.state.exists")
        : t("console.workforce.apply.state.past");

  return (
    <ResourceDrawer
      primary={{
        label: shown
          ? t("console.workforce.apply.make", { count: shown.created })
          : t("console.workforce.apply.preview"),
        form: APPLY_FORM,
        isPending: apply.isPending,
        isDisabled:
          !templateId || !okPeriod || apply.isPending || (shown !== null && shown.created === 0),
      }}
      subtitle={template?.name}
      title={t("console.workforce.apply.title")}
    >
      <OverlayForm
        className="space-y-4"
        id={APPLY_FORM}
        isDirty={templateId !== firstTemplate || from !== firstFrom}
        onSubmit={() => run(shown === null)}
      >
        <EntityCombobox
          isRequired
          emptyLabel={t("console.workforce.apply.noTemplates")}
          isLoading={templates.isPending}
          label={t("console.workforce.apply.template")}
          options={options}
          value={templateId}
          onChange={setTemplateId}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <DayField
            isRequired
            label={t("console.workforce.apply.from")}
            value={from}
            onChange={setFrom}
          />
          <DayField
            isRequired
            errorMessage={
              okPeriod
                ? undefined
                : t("console.workforce.apply.periodBad", { max: PERIOD_MAX_DAYS })
            }
            isInvalid={!okPeriod}
            label={t("console.workforce.apply.to")}
            minValue={from}
            value={to}
            onChange={setTo}
          />
        </div>
        <p className="type-small text-muted">
          {t("console.workforce.apply.note", { days: daysInPeriod(from, to) })}
        </p>
        {shown ? (
          <section aria-labelledby="apply-preview" aria-live="polite" className="space-y-3">
            <h3 className="type-label" id="apply-preview">
              {t("console.workforce.apply.previewTitle")}
            </h3>
            <p className="type-small">
              {t("console.workforce.apply.summary", {
                created: shown.created,
                existing: shown.skippedExisting,
                past: shown.skippedPast,
              })}
            </p>
            {shown.items.length === 0 ? (
              <p className="type-small text-muted">{t("console.workforce.apply.empty")}</p>
            ) : (
              <ul className="divide-y divide-separator rounded-surface border border-separator bg-surface">
                {shown.items.map((it) => (
                  <li
                    key={`${it.templateSlotId}:${it.seat}:${it.startsAt}`}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                  >
                    <span className="type-small min-w-0">
                      <span className="type-data">
                        {formatDate(academyToday(new Date(it.startsAt)))}
                      </span>{" "}
                      · {formatTimeRange(it.startsAt, it.endsAt)} · {roleLabel(it.role)}
                    </span>
                    <Chip
                      className="rounded-control"
                      color={it.state === "new" ? "success" : "default"}
                      size="sm"
                      variant={it.state === "new" ? "soft" : "tertiary"}
                    >
                      <Chip.Label>{stateWord(it.state)}</Chip.Label>
                    </Chip>
                  </li>
                ))}
              </ul>
            )}
            <Button size="sm" variant="tertiary" onPress={() => setPreview(null)}>
              {t("console.workforce.apply.again")}
            </Button>
          </section>
        ) : null}
      </OverlayForm>
    </ResourceDrawer>
  );
}

// --- publish ------------------------------------------------------------------------------------

const PUBLISH_FORM = "workforce-publish-rota";

export function PublishForm({
  from,
  to,
  venueId,
  drafts,
  findingContext,
}: {
  from: string;
  to: string;
  venueId: string | null;
  /** The period's draft shifts (live, not published yet). */
  drafts: readonly WorkforceShift[];
  findingContext: FindingContext;
}) {
  const t = useT();
  const layer = useOverlayLayer();
  const check = useWorkforcePlanCheck({ from, to, venueId: venueId ?? undefined });
  const publish = usePublishWorkforceRotaMutation();
  const findingText = useFindingText();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const plan = check.data;
  const gate = plan ? publishGate(plan, drafts.length, reason) : null;
  const tooShort = gate?.kind === "override" && !gate.ok;
  const canPress = gate !== null && (gate.kind === "ready" || gate.kind === "override");

  const save = () => {
    setTried(true);
    if (!gate || !canPress || (gate.kind === "override" && !gate.ok)) return;
    const force = gate.kind === "override";
    publish.mutate(
      {
        fromDate: from,
        toDate: to,
        venueId: venueId ?? undefined,
        force: force || undefined,
        reason: force ? reason.trim() : undefined,
      },
      {
        onSuccess: (r) => {
          notify.success(
            r.published > 0
              ? t("console.workforce.publish.done", {
                  count: r.published,
                  people: r.notifiedStaff,
                })
              : t("console.workforce.publish.nothingNew"),
          );
          layer.forceClose();
        },
        onError: (e) => {
          notify.apiError(e);
          // The plan may have changed since it was read: read it again.
          void check.refetch();
        },
      },
    );
  };

  return (
    <ResourceDrawer
      primary={{
        label: t("console.workforce.publish.save", { count: drafts.length }),
        form: PUBLISH_FORM,
        isPending: publish.isPending,
        isDisabled: !canPress || publish.isPending,
      }}
      subtitle={t("console.workforce.publish.period", {
        from: formatDate(from),
        to: formatDate(to),
      })}
      title={t("console.workforce.publish.title")}
    >
      <OverlayForm className="space-y-4" id={PUBLISH_FORM} isDirty={reason !== ""} onSubmit={save}>
        {check.isPending ? (
          <Notice kind="loading">{t("console.workforce.publish.checking")}</Notice>
        ) : check.error ? (
          <Notice
            actions={
              <Button size="sm" variant="secondary" onPress={() => void check.refetch()}>
                {t("console.workforce.publish.retry")}
              </Button>
            }
            kind="danger"
            title={t("console.workforce.publish.checkFailed")}
          >
            {t("console.workforce.publish.checkFailedHint")}
          </Notice>
        ) : gate?.kind === "nothing" ? (
          <Notice kind="info" title={t("console.workforce.publish.nothing")}>
            {t("console.workforce.publish.nothingHint")}
          </Notice>
        ) : gate?.kind === "blocked" ? (
          <Notice
            kind="danger"
            title={t("console.workforce.publish.blocked", { count: plan?.blocks ?? 0 })}
          >
            {plan && !plan.credentialsChecked && plan.blocks === 0
              ? t("console.workforce.publish.uncheckedHint")
              : t("console.workforce.publish.blockedHint")}
          </Notice>
        ) : gate?.kind === "override" ? (
          <Notice
            kind="warning"
            title={t("console.workforce.publish.warnings", { count: plan?.warnings ?? 0 })}
          >
            {t("console.workforce.publish.warningsHint")}
          </Notice>
        ) : gate?.kind === "ready" ? (
          <Notice kind="success" title={t("console.workforce.publish.ready")}>
            {t("console.workforce.publish.readyHint", { count: drafts.length })}
          </Notice>
        ) : null}

        {plan && plan.findings.length > 0 ? (
          <section aria-labelledby="publish-findings" className="space-y-2">
            <h3 className="type-label" id="publish-findings">
              {t("console.workforce.plan.checksTitle")}
            </h3>
            <ul className="space-y-2">
              {plan.findings.map((f, i) => (
                <li
                  key={`${f.kind}:${f.shiftId ?? ""}:${f.staffId ?? ""}:${i}`}
                  className="space-y-1 rounded-surface border border-separator bg-surface p-3"
                >
                  <SeverityChip severity={f.severity} />
                  <p className="type-small">{findingText(f, findingContext)}</p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {gate?.kind === "override" && plan ? (
          <>
            <p className="type-small">
              {t("console.workforce.publish.overrides", {
                kinds: plan.overridable
                  .map((k) => {
                    const key = OVERRIDE_TEXT[k];
                    return key ? t(key) : k;
                  })
                  .join(", "),
              })}
            </p>
            <TextField
              isRequired
              className="w-full"
              isInvalid={tried && tooShort}
              maxLength={REASON_MAX}
              value={reason}
              onChange={setReason}
            >
              <Label>{t("console.workforce.publish.reason")}</Label>
              <TextArea className="w-full" rows={3} />
              <Description>
                {tried && tooShort
                  ? t("console.workforce.publish.reasonShort", { min: REASON_MIN, max: REASON_MAX })
                  : t("console.workforce.publish.reasonHint", { min: REASON_MIN, max: REASON_MAX })}
              </Description>
            </TextField>
          </>
        ) : null}

        {drafts.length > 0 ? (
          <p className="type-small text-muted">
            {t("console.workforce.publish.tells", { count: drafts.length })}
          </p>
        ) : null}
      </OverlayForm>
    </ResourceDrawer>
  );
}
