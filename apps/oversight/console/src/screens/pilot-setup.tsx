import {
  isApiError,
  PILOT_STEPS,
  type OversightSession,
  type PackStart,
  type PilotAcademies,
  type PilotAcademyRow,
  type PilotMeasure,
  type PilotSetup,
  type PilotStepKey,
  type PilotStepState,
} from "@academorix/oversight-api";
import {
  useIntentKey,
  useInvitePilotAcademies,
  usePilotSetup,
  useSavePilotStep,
} from "@academorix/oversight-api/react";
import {
  ArrowDownToLine,
  Check,
  CircleCheck,
  Clock,
  PersonPlus,
  Persons,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Checkbox, CheckboxGroup, Label, ListBox, NumberField } from "@heroui/react";
import { clsx } from "clsx";
import { useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router";

import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { HostingPicker } from "@/components/hosting-picker/hosting-picker";
import { CountValue, Fact, Facts, PersonAvatar, QueryState } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { LockedReason } from "@/components/kit-console/inline-help";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import { KpiTile, KpiTiles } from "@/components/kpi/kpi";
import { Notice } from "@/components/notice/notice";
import { ChoiceCards } from "@/components/fields/fields";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { ActionLink } from "@/components/pressable/pressable";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { SuccessState } from "@/components/success-state/success-state";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { settingsHref } from "@/functions/settings-window.function";

/*
 * Set up Oversight (design canvas, boards CcPilotSetup and CcPilotInvite): the pilot in six
 * steps, saved as you go. A step is one of four things (done, current, passed but not finished,
 * not reached), shown by a number, a mark and a word, never by colour alone. The address names
 * the step (`/pilot/setup/pack`), so a step can be linked to and Back goes where it should.
 * Continue saves the step and opens the next; the officials' step stays "to finish" until it is
 * marked done. Hosting is one choice, shared with the plan. The board draws no page for steps 1
 * and 3: they show the plainest reading (what the set-up holds; who signs in).
 */

const SOON = "/pilot/setup";

function StepMark({ state, index }: { state: PilotStepState; index: number }) {
  const { n } = useFmt();
  return (
    <span
      aria-hidden
      className={clsx(
        "row-span-2 grid size-7 place-items-center rounded-full text-sm font-semibold",
        state === "done" && "bg-success text-success-foreground",
        state === "current" && "bg-accent text-accent-foreground",
        state === "to_finish" && "text-warning-text ring-2 ring-warning ring-inset",
        state === "upcoming" && "bg-surface-secondary text-muted",
      )}
    >
      {state === "done" ? <Check className="size-3.5" /> : n(index + 1)}
    </span>
  );
}

function StepList({ setup, open }: { setup: PilotSetup; open: PilotStepKey }) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const subtitle = (step: PilotStepKey, state: PilotStepState) => {
    const base: Record<PilotStepKey, string> = {
      authority: t("oversight.pilot.step.authority.line", {
        authority: setup.authority.shortName,
        count: n(setup.offices),
      }),
      hosting: t("oversight.pilot.step.hosting.line", { cell: text(setup.hosting.cell) }),
      officials: t("oversight.pilot.step.officials.line", {
        count: setup.officials.total,
        scheme: text(setup.officials.idScheme),
      }),
      pack: t("oversight.pilot.step.pack.line", { version: setup.pack.version }),
      academies: t("oversight.pilot.step.academies.line", {
        count: setup.academiesInPilot,
      }),
      report: t("oversight.pilot.step.report.line", { weeks: setup.report.weeks }),
    };
    return state === "to_finish"
      ? t("oversight.pilot.state.toFinishLine", { line: base[step] })
      : base[step];
  };
  return (
    <section
      aria-labelledby="pilot-steps"
      className="min-w-0 overflow-hidden rounded-surface bg-surface shadow-surface"
    >
      <div className="space-y-0.5 border-b border-separator p-4">
        <h2 className="type-section-title" id="pilot-steps">
          {t("oversight.pilot.title")}
        </h2>
        <p className="text-xs text-muted">
          {t("oversight.pilot.stepOfSaved", {
            step: n(PILOT_STEPS.indexOf(open) + 1),
            of: n(PILOT_STEPS.length),
          })}
        </p>
      </div>
      <ListBox
        aria-label={t("oversight.pilot.title")}
        className="flex flex-col gap-1 p-1.5"
        selectedKeys={[open]}
        selectionMode="single"
      >
        {setup.steps.map((s, i) => (
          <ListBox.Item
            key={s.step}
            className="grid w-full grid-cols-[1.75rem_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5 px-3 py-2.5 text-start"
            href={`${SOON}/${s.step}`}
            id={s.step}
            textValue={t(`oversight.pilot.step.${s.step}`)}
          >
            <StepMark index={i} state={s.state} />
            <span className="text-sm font-semibold">{t(`oversight.pilot.step.${s.step}`)}</span>
            <span className="text-xs text-muted">{subtitle(s.step, s.state)}</span>
            <span className="sr-only">{t(`oversight.pilot.state.${s.state}`)}</span>
          </ListBox.Item>
        ))}
      </ListBox>
    </section>
  );
}

function Facts2({ children }: { children: ReactNode }) {
  return <div className="rounded-surface bg-surface-secondary p-4">{children}</div>;
}

/* ------------------------------------------------------------------------------- the steps */

function AuthorityStep({ setup }: { setup: PilotSetup }) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  return (
    <Facts2>
      <Facts>
        <Fact label={t("oversight.pilot.authority.name")}>{text(setup.authority.name)}</Fact>
        <Fact label={t("oversight.pilot.authority.offices")}>{n(setup.offices)}</Fact>
        <Fact label={t("oversight.pilot.authority.pilotOffice")}>
          {text(setup.pilotOffice.name)}
        </Fact>
        <Fact label={t("oversight.pilot.authority.academies")}>{n(setup.academiesInPilot)}</Fact>
        <Fact label={t("oversight.pilot.authority.region")}>{text(setup.hosting.region)}</Fact>
      </Facts>
    </Facts2>
  );
}

function HostingStep({
  hosting,
  onChoose,
}: {
  hosting: PilotSetup["hosting"];
  onChoose: (c: "shared" | "dedicated") => void;
}) {
  const { t, text } = useI18n();
  const region = text(hosting.region);
  return (
    <>
      <HostingPicker hosting={hosting} onChange={onChoose} />
      <section aria-labelledby="pilot-means" className="space-y-2">
        <h3 className="text-sm font-semibold" id="pilot-means">
          {t("oversight.pilot.hosting.means")}
        </h3>
        <Facts2>
          <Facts>
            <Fact label={t("oversight.pilot.hosting.yourData")}>
              {t("oversight.pilot.hosting.yourDataBody", { region })}
            </Fact>
            <Fact label={t("oversight.pilot.hosting.academiesData")}>
              {t("oversight.pilot.hosting.academiesDataBody")}
            </Fact>
            <Fact label={t("oversight.pilot.hosting.assistant")}>
              {t("oversight.pilot.hosting.assistantBody", { region })}
            </Fact>
            <Fact label={t("oversight.pilot.hosting.contract")}>
              {t("oversight.pilot.hosting.contractBody")}
            </Fact>
          </Facts>
        </Facts2>
      </section>
    </>
  );
}

function OfficialsStep({ setup }: { setup: PilotSetup }) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const waiting = setup.officials.total - setup.officials.approved;
  return (
    <div className="space-y-3">
      <Facts2>
        <Facts>
          <Fact label={t("oversight.pilot.officials.total")}>{n(setup.officials.total)}</Fact>
          <Fact label={t("oversight.pilot.officials.approved")}>
            {t("oversight.pilot.officials.approvedOf", {
              approved: n(setup.officials.approved),
              total: n(setup.officials.total),
            })}
          </Fact>
          <Fact label={t("oversight.pilot.officials.signIn")}>
            {text(setup.officials.idScheme)}
          </Fact>
        </Facts>
      </Facts2>
      {waiting > 0 ? (
        <Notice kind="warning" title={t("oversight.pilot.officials.waiting", { count: waiting })} />
      ) : null}
      <ActionLink
        href={settingsHref("officials")}
        icon={<Persons aria-hidden className="size-4" />}
      >
        {t("oversight.pilot.officials.open")}
      </ActionLink>
    </div>
  );
}

function WeightsSheet({
  setup,
  onClose,
  onSave,
  isPending,
}: {
  setup: PilotSetup;
  onClose: () => void;
  onSave: (weights: Record<string, number>) => void;
  isPending: boolean;
}) {
  const { t, td } = useI18n();
  const { n } = useFmt();
  const [weights, setWeights] = useState<Record<string, number>>(
    Object.fromEntries(setup.pack.pillars.map((p) => [p.key, p.weight])),
  );
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  const dirty = setup.pack.pillars.some((p) => weights[p.key] !== p.weight);
  return (
    <OverlaySheet
      dirty={dirty}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button
            isDisabled={total !== 100}
            isPending={isPending}
            size="sm"
            variant="primary"
            onPress={() => onSave(weights)}
          >
            {t("oversight.pilot.pack.weights.save")}
          </Button>
        </>
      }
      kicker={t("oversight.pilot.step.pack")}
      title={t("oversight.pilot.pack.weights.title")}
      onClose={onClose}
    >
      <div className="space-y-3">
        {setup.pack.pillars.map((p) => (
          <NumberField
            key={p.key}
            className="w-full"
            maxValue={100}
            minValue={0}
            value={weights[p.key] ?? 0}
            onChange={(v) => setWeights((w) => ({ ...w, [p.key]: Number.isFinite(v) ? v : 0 }))}
          >
            <Label>{td(`oversight.pillar.${p.key}`, p.key)}</Label>
            <NumberField.Group>
              <NumberField.DecrementButton />
              <NumberField.Input className="text-base sm:text-sm" />
              <NumberField.IncrementButton />
            </NumberField.Group>
          </NumberField>
        ))}
        <p className="text-sm" role="status">
          <span className={total === 100 ? "text-muted" : "font-semibold text-danger"}>
            {t("oversight.pilot.pack.weights.total", { total: n(total), of: n(100) })}
          </span>
          {total !== 100 ? (
            <TriangleExclamation aria-hidden className="ms-1.5 inline size-3.5 text-danger" />
          ) : null}
        </p>
      </div>
    </OverlaySheet>
  );
}

function PackStep({
  setup,
  start,
  onStart,
  onWeights,
  weightsPending,
  weightsWaiting,
}: {
  setup: PilotSetup;
  start: PackStart;
  onStart: (s: PackStart) => void;
  onWeights: (w: Record<string, number>) => void;
  weightsPending: boolean;
  weightsWaiting: boolean;
}) {
  const { t, td, text } = useI18n();
  const { n, date } = useFmt();
  const [editing, setEditing] = useState(false);
  const { pack } = setup;
  const optionLine = (o: PilotSetup["pack"]["options"][number]) => {
    if (o.id === "establishment")
      return t("oversight.pilot.pack.establishment.body", {
        standards: n(o.standards ?? 0),
        pillars: n(o.pillars ?? 0),
        gates: n(o.gates ?? 0),
        model: text(pack.modelledOn),
        fromRecords: n(o.fromRecords ?? 0),
      });
    if (o.id === "specialist")
      return t("oversight.pilot.pack.specialist.body", { standards: n(o.standards ?? 0) });
    return t("oversight.pilot.pack.empty.body");
  };
  const check = (done: boolean) => (
    <StatusChip
      icon={done ? CircleCheck : Clock}
      label={t(done ? "oversight.pilot.pack.done" : "oversight.pilot.pack.toCheck")}
      tone={done ? "success" : "warning"}
    />
  );
  return (
    <>
      <ChoiceCards
        columns={3}
        label={t("oversight.pilot.pack.startFrom")}
        options={pack.options.map((o) => ({
          id: o.id,
          label: t(`oversight.pilot.pack.${o.id}.title`),
          description: optionLine(o),
        }))}
        value={start}
        onChange={onStart}
      />
      <section aria-labelledby="pilot-weights" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold" id="pilot-weights">
            {t("oversight.pilot.pack.pillars")}
          </h3>
          <Button
            isDisabled={weightsWaiting}
            size="sm"
            variant="secondary"
            onPress={() => setEditing(true)}
          >
            {t("oversight.pilot.pack.weights.change")}
          </Button>
        </div>
        <ul className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          {pack.pillars.map((p) => (
            <li key={p.key} className="flex items-baseline justify-between gap-3">
              <span>{td(`oversight.pillar.${p.key}`, p.key)}</span>
              <span className="text-muted">
                <b className="text-foreground">{n(p.weight)}</b>{" "}
                {t("oversight.pilot.pack.ofHundred", { total: n(100) })}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="pilot-before" className="space-y-2">
        <h3 className="text-sm font-semibold" id="pilot-before">
          {t("oversight.pilot.pack.before")}
        </h3>
        <ul className="space-y-2 text-sm">
          <li className="flex items-center justify-between gap-3">
            <span>{t("oversight.pilot.pack.legal")}</span>
            {check(pack.checks.legalReference === "done")}
          </li>
          <li className="flex items-center justify-between gap-3">
            <span>
              {t("oversight.pilot.pack.second", {
                name: text(pack.checks.secondApprover.official.name),
              })}
            </span>
            {check(pack.checks.secondApprover.set)}
          </li>
          <li className="flex items-center justify-between gap-3">
            <span>
              {t("oversight.pilot.pack.appliesFrom", { date: date(pack.checks.appliesFrom) })}
            </span>
            {check(pack.checks.appliesFromState === "done")}
          </li>
        </ul>
      </section>
      {editing ? (
        <WeightsSheet
          isPending={weightsPending}
          setup={setup}
          onClose={() => setEditing(false)}
          onSave={(w) => {
            onWeights(w);
            setEditing(false);
          }}
        />
      ) : null}
    </>
  );
}

function InviteSheet({
  academies,
  onClose,
  onInvite,
  isPending,
}: {
  academies: PilotAcademies;
  onClose: () => void;
  onInvite: (ids: string[]) => void;
  isPending: boolean;
}) {
  const { t, text } = useI18n();
  const [chosen, setChosen] = useState<string[]>([]);
  return (
    <OverlaySheet
      dirty={chosen.length > 0}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button
            isDisabled={chosen.length === 0}
            isPending={isPending}
            size="sm"
            variant="primary"
            onPress={() => onInvite(chosen)}
          >
            {t("oversight.pilot.academies.invite.send", { count: chosen.length })}
          </Button>
        </>
      }
      kicker={t("oversight.pilot.step.academies")}
      title={t("oversight.pilot.academies.invite.title")}
      onClose={onClose}
    >
      {academies.invitable.length === 0 ? (
        <p className="text-sm text-muted">{t("oversight.pilot.academies.invite.none")}</p>
      ) : (
        <CheckboxGroup value={chosen} onChange={setChosen}>
          <Label>{t("oversight.pilot.academies.invite.which")}</Label>
          <div className="space-y-1.5">
            {academies.invitable.map((a) => (
              <Checkbox key={a.id} value={a.id}>
                <Checkbox.Content>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <Label>{text(a.name)}</Label>
                </Checkbox.Content>
              </Checkbox>
            ))}
          </div>
        </CheckboxGroup>
      )}
      <p className="text-xs text-muted">{t("oversight.pilot.academies.invite.note")}</p>
    </OverlaySheet>
  );
}

function LinkLine({ row }: { row: PilotAcademyRow }) {
  const { t, text } = useI18n();
  const { day, date } = useFmt();
  switch (row.link) {
    case "accepted":
      return (
        <span className="block min-w-0">
          <span className="block">
            {t("oversight.pilot.academies.link.accepted", { date: row.on ? day(row.on) : "" })}
          </span>
          {row.owner ? (
            <span className="flex items-center gap-1.5 text-xs text-muted">
              <PersonAvatar person={row.owner} size="sm" />
              {t("oversight.pilot.academies.link.owner", { name: text(row.owner.name) })}
            </span>
          ) : null}
        </span>
      );
    case "waiting":
      return (
        <span className="block">
          {t("oversight.pilot.academies.link.waiting")}
          <span className="block text-xs text-muted">
            {row.next
              ? t("oversight.pilot.academies.link.invitedReminder", {
                  date: row.on ? day(row.on) : "",
                  reminder: day(row.next),
                })
              : t("oversight.pilot.academies.link.invited", { date: row.on ? day(row.on) : "" })}
          </span>
        </span>
      );
    case "portal_set_up":
      return (
        <span className="block">
          {t("oversight.pilot.academies.link.portalSetUp")}
          <span className="block text-xs text-muted">
            {row.next
              ? t("oversight.pilot.academies.link.firstReport", { date: date(row.next) })
              : ""}
          </span>
        </span>
      );
    case "portal_invited":
      return (
        <span className="block">
          {t("oversight.pilot.academies.link.portalInvited")}
          <span className="block text-xs text-muted">
            {t("oversight.pilot.academies.link.opened", { date: row.on ? day(row.on) : "" })}
          </span>
        </span>
      );
    case "api_key":
      return (
        <span className="block">
          {t("oversight.pilot.academies.link.apiKey")}
          <span className="block text-xs text-muted">
            {t("oversight.pilot.academies.link.sends")}
          </span>
        </span>
      );
  }
}

function useReminder(academies: PilotAcademies) {
  const { t } = useI18n();
  const { day } = useFmt();
  const next = academies.rows.find((r) => r.link === "waiting" && r.next)?.next;
  return next ? t("oversight.pilot.academies.reminderOn", { date: day(next) }) : undefined;
}

/*
 * The academies table's cells that draw markup are components of their own, defined once here (a component
 * defined inside a screen is a new component on every render). Each cell reads its words where it is drawn.
 */

function PilotAcademyCell({ row }: { row: PilotAcademyRow }) {
  const { t, text } = useI18n();
  return (
    <span className="block min-w-0">
      <span className="block font-medium">{text(row.academy.name)}</span>
      <span className="block text-xs font-normal text-muted">
        {row.places.map((p) => text(p)).join(", ")}
        {row.athletes ? (
          <>
            {" · "}
            <CountValue value={row.athletes} /> {t("oversight.pilot.academies.athletes")}
          </>
        ) : null}
      </span>
    </span>
  );
}
const pilotAcademyOf = (r: PilotAcademyRow) => <PilotAcademyCell row={r} />;
const pilotLinkOf = (r: PilotAcademyRow) => <LinkLine row={r} />;

function AcademiesStep({
  academies,
  onInvite,
  invitePending,
  inviteWaiting,
  canEdit,
}: {
  academies: PilotAcademies;
  onInvite: (ids: string[]) => void;
  invitePending: boolean;
  inviteWaiting: boolean;
  canEdit: boolean;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const [inviting, setInviting] = useState(false);
  const reminder = useReminder(academies);
  const columns: SummaryColumn<PilotAcademyRow>[] = [
    {
      id: "academy",
      header: t("oversight.pilot.academies.col.academy"),
      cell: pilotAcademyOf,
    },
    {
      id: "through",
      header: t("oversight.pilot.academies.col.through"),
      cell: (r) => t(`oversight.pilot.academies.through.${r.reportsThrough}`),
    },
    {
      id: "link",
      header: t("oversight.pilot.academies.col.link"),
      cell: pilotLinkOf,
    },
  ];
  const rows = academies.rows;
  return (
    <>
      <KpiTiles label={t("oversight.pilot.academies.counts")}>
        <KpiTile
          hint={t("oversight.pilot.academies.onAcademorix")}
          label={t("oversight.pilot.academies.accepted")}
          value={n(academies.counts.accepted)}
        />
        <KpiTile
          hint={reminder}
          label={t("oversight.pilot.academies.waiting")}
          value={n(academies.counts.waiting)}
        />
        <KpiTile
          hint={t("oversight.pilot.academies.portalHint", {
            setUp: n(academies.counts.portalSetUp),
            invited: n(academies.counts.portalInvited),
          })}
          label={t("oversight.pilot.academies.portal")}
          value={n(academies.counts.portal)}
        />
        <KpiTile
          hint={t("oversight.pilot.academies.keyAccepted")}
          label={t("oversight.pilot.academies.importApi")}
          value={n(academies.counts.importApi)}
        />
      </KpiTiles>
      <SummaryTable
        caption={t("oversight.pilot.academies.caption")}
        columns={columns}
        getRowId={(r) => r.academy.id}
        minWidth={620}
        rows={rows}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {t("oversight.pilot.academies.of", {
            invited: n(academies.invited),
            total: n(academies.inPilot),
            more: n(academies.notInvited),
          })}
        </p>
        {canEdit ? (
          <Button
            isDisabled={inviteWaiting}
            size="sm"
            variant="secondary"
            onPress={() => setInviting(true)}
          >
            <PersonPlus aria-hidden className="size-4" />
            {t("oversight.pilot.academies.inviteMore")}
          </Button>
        ) : null}
      </div>
      {inviting ? (
        <InviteSheet
          academies={academies}
          isPending={invitePending}
          onClose={() => setInviting(false)}
          onInvite={(ids) => {
            onInvite(ids);
            setInviting(false);
          }}
        />
      ) : null}
    </>
  );
}

function MeasureRow({ m, scheme }: { m: PilotMeasure; scheme: string }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const value =
    m.of === null ? n(m.value) : t("oversight.pilot.report.of", { value: n(m.value), of: n(m.of) });
  const hint =
    m.key === "linked"
      ? t("oversight.pilot.report.target.by", { target: n(m.target) })
      : m.key === "inspections_on_tablet"
        ? t("oversight.pilot.report.target.pilot", { target: n(m.target) })
        : m.key === "officials_signed_in"
          ? t("oversight.pilot.report.target.approved")
          : t("oversight.pilot.report.target.pct", { pct: n(m.pct ?? 0), target: n(m.target) });
  return (
    <KpiTile
      hint={
        <span className="inline-flex items-center gap-1">
          {m.met ? (
            <CircleCheck aria-hidden className="size-3.5 text-success" />
          ) : (
            <Clock aria-hidden className="size-3.5 text-warning-text" />
          )}
          {hint}
        </span>
      }
      label={t(`oversight.pilot.report.measure.${m.key}`, { scheme })}
      value={value}
    />
  );
}

function ReportStep({ setup }: { setup: PilotSetup }) {
  const { t, td, text } = useI18n();
  const { day, date, n } = useFmt();
  const { report } = setup;
  return (
    <>
      <section aria-labelledby="pilot-report" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold" id="pilot-report">
              {t("oversight.pilot.report.heading", { weeks: report.weeks })}
            </h3>
            <p className="text-xs text-muted">
              {t("oversight.pilot.report.period", {
                from: day(report.period.from),
                to: date(report.period.to),
                next: day(report.nextOn),
              })}
            </p>
          </div>
          <span className="flex items-center gap-2">
            <Button isDisabled size="sm" variant="secondary">
              <ArrowDownToLine aria-hidden className="size-4" />
              {t("oversight.pilot.report.download")}
            </Button>
            <LockedReason
              label={t("oversight.pilot.report.download")}
              reason={t("oversight.pilot.report.downloadWhy")}
              title={t("oversight.pilot.report.downloadTitle")}
            />
          </span>
        </div>
        <KpiTiles
          className="@min-[560px]:grid-cols-2 @min-[1100px]:grid-cols-3"
          label={t("oversight.pilot.report.heading", { weeks: report.weeks })}
          layout="grid"
        >
          {report.measures.map((m) => (
            <MeasureRow key={m.key} m={m} scheme={text(setup.officials.idScheme)} />
          ))}
        </KpiTiles>
      </section>
      <section aria-labelledby="pilot-recipients" className="space-y-2">
        <h3 className="text-sm font-semibold" id="pilot-recipients">
          {t("oversight.pilot.report.who")}
        </h3>
        <ul className="space-y-2">
          {report.recipients.map((r) => (
            <li key={r.id} className="flex items-center gap-2.5">
              <PersonAvatar person={r} size="sm" />
              <p className="min-w-0 text-sm leading-tight">
                <span className="block font-medium">{text(r.name)}</span>
                <span className="block text-muted">
                  {t("oversight.pilot.report.recipient", {
                    role: td(`oversight.role.${r.role}`, r.role),
                  })}
                </span>
              </p>
            </li>
          ))}
        </ul>
      </section>
      <p className="text-xs text-muted">
        {t("oversight.pilot.report.floor", { floor: n(report.floor) })}
      </p>
    </>
  );
}

/* ---------------------------------------------------------------------------- the journey */

function Journey({ setup, open }: { setup: PilotSetup; open: PilotStepKey }) {
  const { t, text } = useI18n();
  const { n, time } = useFmt();
  const navigate = useNavigate();
  const save = useSavePilotStep();
  const invite = useInvitePilotAcademies();
  // The sheets close when they send, so a refusal that named a wait is counted down here, in the
  // step, and the actions that run the refused write wait for it.
  const saveWait = useRetryAfter(save.error);
  const inviteWait = useRetryAfter(invite.error);
  // One intent per kind of write while the step is open (a success renews it): a retry after a lost
  // answer replays the first attempt, so a set of invitations goes out once.
  const saveKey = useIntentKey();
  const inviteKey = useIntentKey();
  const [hosting, setHosting] = useState<"shared" | "dedicated" | null>(null);
  const [start, setStart] = useState<PackStart | null>(null);
  const index = PILOT_STEPS.indexOf(open);
  const prev = PILOT_STEPS[index - 1];
  const next = PILOT_STEPS[index + 1];
  const last = open === "report";
  const canEdit = setup.can.edit;
  const state = setup.steps.find((s) => s.step === open)?.state ?? "upcoming";

  const fail = (error: unknown) =>
    notify.error(
      isApiError(error, "invalid_argument")
        ? t("oversight.pilot.error.weights", { total: n(100) })
        : t("oversight.state.error.title"),
    );

  const go = (step: PilotStepKey) => void navigate(`${SOON}/${step}`);

  const proceed = () => {
    // The officials' step is finished elsewhere: passing it leaves it "to finish".
    const done = open !== "officials";
    save.mutate(
      {
        step: open,
        done,
        next: next ?? open,
        ...(open === "hosting" && hosting ? { hosting } : {}),
        ...(open === "pack" && start ? { pack: { start } } : {}),
      },
      {
        intentKey: saveKey,
        onSuccess: () => {
          if (next) go(next);
        },
        onError: fail,
      },
    );
  };

  const choiceHosting = hosting ?? (setup.hosting.choice === "dedicated" ? "dedicated" : "shared");
  const packStart = start ?? setup.pack.start;

  if (setup.finished && last)
    return (
      <section className="space-y-4 rounded-surface bg-surface p-5 shadow-surface sm:p-6">
        <SuccessState
          links={[
            { label: t("oversight.pilot.finished.overview"), href: "/overview" },
            { label: t("oversight.pilot.finished.academies"), href: "/academies" },
          ]}
          next={t("oversight.pilot.finished.next")}
          title={t("oversight.pilot.finished.title")}
        />
      </section>
    );

  return (
    <section
      aria-labelledby="pilot-step"
      className="flex min-w-0 flex-col gap-5 rounded-surface bg-surface p-5 shadow-surface sm:p-6"
    >
      <div className="space-y-1">
        <p className="text-xs text-muted">
          {t("oversight.pilot.stepOf", { step: n(index + 1), of: n(PILOT_STEPS.length) })}
        </p>
        <h2 className="type-section-title text-xl" id="pilot-step">
          {open === "pack"
            ? t("oversight.pilot.pack.heading", { version: setup.pack.version })
            : t(`oversight.pilot.step.${open}`)}
        </h2>
        <p className="max-w-prose text-sm text-muted">
          {t(`oversight.pilot.intro.${open}`, {
            authority: setup.authority.shortName,
            region: text(setup.hosting.region),
            days: n(setup.pack.checks.noticeDays),
          })}
        </p>
      </div>

      {open === "authority" ? <AuthorityStep setup={setup} /> : null}
      {open === "hosting" ? (
        <HostingStep hosting={{ ...setup.hosting, choice: choiceHosting }} onChoose={setHosting} />
      ) : null}
      {open === "officials" ? <OfficialsStep setup={setup} /> : null}
      {open === "pack" ? (
        <PackStep
          setup={setup}
          start={packStart}
          weightsPending={save.isPending}
          weightsWaiting={saveWait.waiting}
          onStart={setStart}
          onWeights={(weights) =>
            save.mutate(
              { step: "pack", done: false, pack: { weights } },
              {
                intentKey: saveKey,
                onSuccess: () => notify.success(t("oversight.pilot.pack.weights.saved")),
                onError: fail,
              },
            )
          }
        />
      ) : null}
      {open === "academies" ? (
        <AcademiesStep
          academies={setup.academies}
          canEdit={canEdit}
          invitePending={invite.isPending}
          inviteWaiting={inviteWait.waiting}
          onInvite={(ids) =>
            invite.mutate(
              { academyIds: ids },
              {
                intentKey: inviteKey,
                onSuccess: () =>
                  notify.success(t("oversight.pilot.academies.invite.done", { count: ids.length })),
                onError: fail,
              },
            )
          }
        />
      ) : null}
      {open === "report" ? <ReportStep setup={setup} /> : null}

      <RateLimitNotice error={save.error} />
      <RateLimitNotice error={invite.error} />

      <footer className="flex flex-wrap items-center gap-2 border-t border-separator pt-4">
        {prev ? (
          <Button size="sm" variant="ghost" onPress={() => go(prev)}>
            {t("oversight.pilot.back")}
          </Button>
        ) : null}
        <span className="grow" />
        {setup.savedAt ? (
          <span className="text-xs text-muted">
            {t("oversight.pilot.saved", { time: time(setup.savedAt) })}
          </span>
        ) : null}
        {open === "officials" ? (
          <Button
            isDisabled={!canEdit || state === "done" || saveWait.waiting}
            isPending={save.isPending}
            size="sm"
            variant="secondary"
            onPress={() =>
              save.mutate(
                { step: "officials", done: true, next: "pack" },
                { intentKey: saveKey, onSuccess: () => go("pack"), onError: fail },
              )
            }
          >
            {t("oversight.pilot.officials.markDone")}
          </Button>
        ) : null}
        {open === "pack" ? (
          <ActionLink href="/standards">{t("oversight.pilot.pack.preview")}</ActionLink>
        ) : null}
        {canEdit ? (
          <Button
            isDisabled={saveWait.waiting}
            isPending={save.isPending}
            size="sm"
            variant="primary"
            onPress={proceed}
          >
            {last ? t("oversight.pilot.finish") : t("oversight.pilot.continue")}
          </Button>
        ) : null}
      </footer>
    </section>
  );
}

export function PilotSetupScreen({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const params = useParams<{ step?: string }>();
  const setup = usePilotSetup();
  return (
    <PageShell variant="list">
      <QueryState query={setup} rows={10}>
        {(data) => {
          const asked = PILOT_STEPS.find((s) => s === params.step);
          const open = asked ?? data.current;
          return (
            <>
              <PageHeader
                description={t("oversight.pilot.subtitle", {
                  authority: session.authority.shortName,
                  office: text(data.pilotOffice.name),
                  count: data.academiesInPilot,
                })}
                title={t("oversight.pilot.title")}
              />
              <div className="grid items-start gap-4 lg:grid-cols-[17.5rem_minmax(0,1fr)]">
                <StepList open={open} setup={data} />
                <Journey open={open} setup={data} />
              </div>
            </>
          );
        }}
      </QueryState>
    </PageShell>
  );
}
