import type {
  AppealOutcome,
  AppealRegisterLine,
  AppealView,
  OversightSession,
} from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import {
  useAppeal,
  useAppealEffect,
  useConfirmAppealDecision,
  useDecideLateAppeal,
  useIntentKey,
  useProposeAppealDecision,
  useScheduleAppealHearing,
} from "@academorix/oversight-api/react";
import { Check, CircleCheck, Clock, ScalesBalanced } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";
import { useParams } from "react-router";

import { CaseStepChip, Ltr, OfficialLine, useCaseWords } from "@/components/case-kit/case-kit";
import { useEditGuard } from "@/components/conflict-guard/conflict-guard";
import { ChoiceCards, ClockField, CountedText, DayField } from "@/components/fields/fields";
import { EntityLink } from "@/components/entity-link/entity-link";
import { LicenceChip, Loading, Panel, PersonAvatar } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { ErrorState } from "@/components/kit-console/error-state";
import { PageShell } from "@/components/kit-console/page-header";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import { Notice } from "@/components/notice/notice";
import { ActionLink } from "@/components/pressable/pressable";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { isPersonRefusal } from "@/functions/person.function";
import { useTextRef } from "@/functions/text-ref.function";
import { TextBlock } from "@/components/text-block/text-block";

/*
 * One appeal (design canvas, board CcAppeal): the academy's grounds and documents, the step
 * appealed, the committee and its hearing, and the decision. A late filing waits for the
 * committee chair; a decision stands when two of three agree and then moves the case, the public
 * register and the academy's Activity. Who may do what is the server's answer (`can`), never the
 * role. Nothing here names a child.
 */

const REASONS_MAX = 700;
const LATE_MAX = 500;

function useStatusChip() {
  const { t } = useI18n();
  return (status: AppealView["status"]) => {
    const tone =
      status === "decided"
        ? "success"
        : status === "late_waiting" || status === "declined_late"
          ? "warning"
          : "accent";
    const icon =
      status === "decided"
        ? CircleCheck
        : status === "late_waiting" || status === "declined_late"
          ? Clock
          : ScalesBalanced;
    return <StatusChip icon={icon} label={t(`oversight.appeal.status.${status}`)} tone={tone} />;
  };
}

/** One line of the public register as the public sees it: the licence word, a measure, an appeal. */
function RegisterLine({ academy, line }: { academy: string; line: AppealRegisterLine }) {
  const { t } = useI18n();
  const words = useCaseWords();
  return (
    <div className="space-y-1.5 rounded-control bg-surface-secondary p-3 text-sm">
      <p className="font-semibold">{academy}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <LicenceChip status={line.licenceStatus} />
      </div>
      {line.measure ? <p>{words.measure(line.measure)}</p> : null}
      {line.appealInProgress ? <p className="text-muted">{t("oversight.academy.appeal")}</p> : null}
    </div>
  );
}

function Header({ view }: { view: AppealView }) {
  const { t, text } = useI18n();
  const { date } = useFmt();
  const chip = useStatusChip();
  const words = useCaseWords();
  const heading =
    view.against.step === "measure" && view.against.measure
      ? t(`oversight.appeal.heading.measure.${view.against.measure.kind}`)
      : t("oversight.appeal.heading.warning");
  return (
    <header className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {chip(view.status)}
        {view.hearing ? (
          <span>
            {t(
              view.hearing.held ? "oversight.appeal.hearing.held" : "oversight.appeal.hearing.set",
              {
                date: date(view.hearing.date),
                time: view.hearing.time,
              },
            )}
          </span>
        ) : null}
        {view.status === "in_progress" || view.status === "decision_proposed" ? (
          <span className="text-muted">
            {t("oversight.appeal.decisionDue", { date: date(view.decisionDue) })}
          </span>
        ) : null}
      </div>
      <p className="type-section-title text-lg">{heading}</p>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
        <EntityLink entity={{ kind: "academy", id: view.academy.id }}>
          {text(view.academy.name)}
        </EntityLink>
        <span>·</span>
        <span>
          {t("oversight.appeal.filedLine", { date: date(view.filed.on), time: view.filed.at })}
        </span>
        <span>·</span>
        <span>{words.title(view.caseTitleKey)}</span>
        <span>·</span>
        <EntityLink entity={{ kind: "case", id: view.caseId }}>
          <Ltr>{view.caseId}</Ltr>
        </EntityLink>
      </p>
      <p className="text-sm text-muted">
        {view.window.onTime
          ? t("oversight.appeal.window.onTime", {
              days: view.window.days,
              date: date(view.window.endsOn),
            })
          : t("oversight.appeal.window.late", { days: view.window.daysLate })}
      </p>
    </header>
  );
}

function Grounds({ view }: { view: AppealView }) {
  const { t, text } = useI18n();
  const { date, time } = useFmt();
  const sentence = useTextRef();
  const words = useCaseWords();
  return (
    <div className="space-y-4">
      <Panel title={t("oversight.appeal.grounds")}>
        <blockquote className="rounded-control bg-surface-secondary px-3 py-2 text-sm whitespace-pre-wrap">
          {view.grounds.text ??
            (view.grounds.ref ? sentence("oversight.appeal.groundsText.", view.grounds.ref) : "")}
        </blockquote>
        <p className="mt-2 text-xs text-muted">
          {t("oversight.appeal.groundsBy", { date: date(view.filed.on), time: view.filed.at })}
        </p>
      </Panel>
      <Panel title={t("oversight.appeal.documents")}>
        {view.documents.length ? (
          <ul className="space-y-3 text-sm">
            {view.documents.map((d, i) => (
              <li key={`${d.kind}-${i}`} className="space-y-0.5">
                <p className="font-medium">
                  {d.kind === "coach_checks" || d.kind === "session_counts"
                    ? t(`oversight.appeal.document.${d.kind}`)
                    : t(`oversight.case.document.${d.kind}`, { pages: d.pages ?? 0 })}
                  {d.pages && d.kind !== "appeal_grounds" ? (
                    <span className="text-muted">
                      {" · "}
                      {t("oversight.appeal.pages", { pages: d.pages })}
                    </span>
                  ) : null}
                  {d.maskedReference ? (
                    <span className="text-muted">
                      {" · "}
                      {t("oversight.people.refEnding")} <Ltr>{d.maskedReference}</Ltr>
                    </span>
                  ) : null}
                </p>
                <p className="text-xs text-muted">
                  {t("oversight.appeal.document.sent", {
                    type: t("oversight.appeal.documentOpensLogged"),
                    date: date(d.on),
                  })}
                </p>
                {d.note ? (
                  <p className="text-xs text-muted">{sentence("oversight.appealNote.", d.note)}</p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{t("oversight.appeal.documents.none")}</p>
        )}
      </Panel>
      <Panel title={t("oversight.appeal.step.title")}>
        <div className="space-y-2 text-sm">
          <p className="flex flex-wrap items-center gap-2">
            <CaseStepChip step={view.against.step} />
            {view.against.measure ? <span>{words.measure(view.against.measure)}</span> : null}
          </p>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            {view.against.entry.by.kind === "official" ? (
              <OfficialLine
                official={view.against.entry.by.official}
                role={`${t("oversight.appeal.step.issuedBy")} · ${date(view.against.issuedOn)}`}
              />
            ) : null}
            {view.against.entry.approvedBy ? (
              <OfficialLine
                official={view.against.entry.approvedBy}
                role={t("oversight.case.approved")}
              />
            ) : null}
          </p>
          <p className="text-muted">
            {t("oversight.case.legalPack", {
              pack: text(view.against.legal.pack),
              version: view.against.legal.packVersion,
            })}{" "}
            · {text(view.against.legal.article)}
          </p>
          {view.against.onRegisterSince ? (
            <p className="text-muted">
              {t("oversight.appeal.step.onRegister", {
                when: `${date(view.against.onRegisterSince)} ${time(view.against.onRegisterSince)}`,
              })}
            </p>
          ) : null}
        </div>
      </Panel>
    </div>
  );
}

/** The third seat's words: the member's role and, for an inspector, their office stays implicit. */
function Committee({ view }: { view: AppealView }) {
  const { t, text } = useI18n();
  const { list } = useFmt();
  return (
    <Panel title={t("oversight.appeal.committee")}>
      <ul className="space-y-2.5 text-sm">
        {view.committee.members.map((m) => (
          <li key={m.official.id} className="flex items-center gap-2.5">
            <PersonAvatar person={m.official} size="md" />
            <span className="min-w-0">
              <span className="block font-medium">{text(m.official.name)}</span>
              <span className="block text-xs text-muted">
                {t(
                  m.seat === "chair"
                    ? "oversight.appeal.committee.chair"
                    : "oversight.appeal.committee.member",
                )}
                {" · "}
                {t(`oversight.role.${m.roleKey}`)}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted">
        {t("oversight.appeal.committee.rule", {
          names: list(view.committee.left.map((l) => text(l.official.name))),
        })}
      </p>
    </Panel>
  );
}

/**
 * Moving the hearing: the form opens on the appeal as it stands and sends the revision it opened
 * on, so an appeal another member changed meanwhile is "This changed while you were editing" (the
 * day and time kept), and a retry after a lost answer replays the first attempt (one intent).
 */
function HearingForm({ view, onDone }: { view: AppealView; onDone: () => void }) {
  const { t } = useI18n();
  const schedule = useScheduleAppealHearing();
  const intent = useIntentKey();
  const record = useAppeal(view.caseId);
  const guard = useEditGuard({
    revision: view.revision,
    reload: async () => (await record.refetch()).data?.revision,
    intent,
  });
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [errors, setErrors] = useState<readonly string[]>([]);
  const save = () => {
    setErrors([]);
    schedule.mutate(
      { caseId: view.caseId, date: day, time, ...guard.field },
      {
        intentKey: intent,
        onSuccess: onDone,
        onError: (error) => {
          if (guard.failed(error)) return;
          if (isApiError(error, "invalid_argument")) setErrors(error.details.map((d) => d.field));
          else notify.error(t("oversight.appeal.late.error.generic"));
        },
      },
    );
  };
  return (
    <form
      noValidate
      className="mt-4 space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      {guard.notice}
      <DayField
        isRequired
        description={t("oversight.appeal.hearing.note")}
        errorMessage={
          errors.includes("date") ? t("oversight.appeal.hearing.error.date") : undefined
        }
        label={t("oversight.appeal.hearing.day")}
        onChange={setDay}
      />
      <ClockField
        isRequired
        errorMessage={
          errors.includes("time") ? t("oversight.appeal.hearing.error.time") : undefined
        }
        label={t("oversight.appeal.hearing.time")}
        onChange={setTime}
      />
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onPress={onDone}>
          {t("oversight.plan.cancel")}
        </Button>
        <Button
          isDisabled={guard.changed}
          isPending={schedule.isPending}
          size="sm"
          type="submit"
          variant="primary"
        >
          {t("oversight.appeal.hearing.save")}
        </Button>
      </div>
    </form>
  );
}

function Hearing({ view }: { view: AppealView }) {
  const { t, text } = useI18n();
  const { date } = useFmt();
  const [moving, setMoving] = useState(false);
  const h = view.hearing;
  return (
    <Panel
      aside={
        view.can.scheduleHearing && !moving ? (
          <Button size="sm" variant="ghost" onPress={() => setMoving(true)}>
            {t("oversight.appeal.hearing.move")}
          </Button>
        ) : undefined
      }
      title={t("oversight.appeal.hearing")}
    >
      {h ? (
        <div className="space-y-1 text-sm">
          <p className="font-medium">
            {t(h.held ? "oversight.appeal.hearing.held" : "oversight.appeal.hearing.set", {
              date: date(h.date),
              time: h.time,
            })}
          </p>
          <p className="text-muted">{text(h.place)}</p>
          {h.academyAttended ? <p>{t("oversight.appeal.hearing.attended")}</p> : null}
        </div>
      ) : (
        <p className="text-sm text-muted">{t("oversight.appeal.hearing.none")}</p>
      )}
      {moving ? <HearingForm view={view} onDone={() => setMoving(false)} /> : null}
    </Panel>
  );
}

/** The chair's choice on a late filing (board CcAppeal, "Accept the late appeal?"). */
function LateRuling({ view }: { view: AppealView }) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const decide = useDecideLateAppeal();
  // One intent per open form: a retry after a lost answer replays the first attempt.
  const intent = useIntentKey();
  const [outcome, setOutcome] = useState<"accepted" | "declined" | null>(null);
  const [reason, setReason] = useState("");
  const [bad, setBad] = useState(false);
  const [person, setPerson] = useState(false);
  const chair = view.committee.members.find((m) => m.seat === "chair");
  if (!view.can.decideLate)
    return (
      <Notice kind="warning" title={t("oversight.appeal.late.title")}>
        {chair ? t("oversight.appeal.late.waiting", { name: text(chair.official.name) }) : null}
      </Notice>
    );
  return (
    <Panel title={t("oversight.appeal.late.title")}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          setBad(false);
          setPerson(false);
          decide.mutate(
            { caseId: view.caseId, outcome: outcome ?? ("" as "accepted"), reason },
            {
              intentKey: intent,
              onError: (error) => {
                if (isPersonRefusal(error)) setPerson(true);
                else if (isApiError(error, "invalid_argument")) setBad(true);
                else if (isApiError(error, "permission_denied"))
                  notify.error(t("oversight.appeal.late.error.permission_denied"));
                else notify.error(t("oversight.appeal.late.error.generic"));
              },
            },
          );
        }}
      >
        <p className="text-xs text-muted">{t("oversight.appeal.late.chair")}</p>
        <ChoiceCards
          label={t("oversight.appeal.late.title")}
          options={[
            {
              id: "accepted",
              label: t("oversight.appeal.late.accepted"),
              description: t("oversight.appeal.late.acceptedHint"),
            },
            {
              id: "declined",
              label: t("oversight.appeal.late.declined"),
              description: t("oversight.appeal.late.declinedHint"),
            },
          ]}
          value={outcome}
          onChange={setOutcome}
        />
        <CountedText
          counter={t("oversight.issue.counter", { count: n(reason.length), max: n(LATE_MAX) })}
          description={t("oversight.appeal.late.note")}
          errorMessage={
            person
              ? t("oversight.person.refused")
              : bad
                ? t("oversight.appeal.late.error.reason")
                : undefined
          }
          label={t("oversight.appeal.late.reason")}
          max={LATE_MAX}
          rows={3}
          value={reason}
          onChange={(v) => {
            setReason(v);
            setPerson(false);
          }}
        />
        <div className="flex justify-end">
          <Button isPending={decide.isPending} size="sm" type="submit" variant="primary">
            {t("oversight.appeal.late.record")}
          </Button>
        </div>
      </form>
    </Panel>
  );
}

function Confirmations({ view }: { view: AppealView }) {
  const { t, text } = useI18n();
  const { time } = useFmt();
  const d = view.decision;
  const confirm = useConfirmAppealDecision();
  // One intent per confirmation: a retry after a lost answer replays the first attempt.
  const intent = useIntentKey();
  if (!d) return null;
  const go = (method: "passkey" | "sign_in") =>
    confirm.mutate(
      { caseId: view.caseId, method },
      {
        intentKey: intent,
        onError: () => notify.error(t("oversight.appeal.confirm.error.generic")),
      },
    );
  return (
    <div className="space-y-3">
      <ul className="space-y-2 text-sm">
        {d.confirmations.map((c) => (
          <li key={c.official.id} className="flex items-start gap-2.5">
            <PersonAvatar person={c.official} size="sm" />
            <span className="min-w-0">
              <span className="block font-medium">
                {t("oversight.appeal.agrees", { name: text(c.official.name) })}
              </span>
              <span className="flex items-center gap-1.5 text-xs text-muted">
                {c.status === "confirmed" && c.method && c.at ? (
                  <>
                    <Check aria-hidden className="size-3.5" />
                    {t(`oversight.appeal.confirm.${c.method}`, { time: time(c.at) })}
                  </>
                ) : (
                  <>
                    <Clock aria-hidden className="size-3.5" />
                    {t("oversight.appeal.confirm.waiting", { needed: d.needed, of: d.of })}
                  </>
                )}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {view.can.confirm ? (
        <div className="flex flex-wrap gap-2">
          <Button
            isPending={confirm.isPending}
            size="sm"
            variant="primary"
            onPress={() => go("passkey")}
          >
            {t("oversight.appeal.confirm.withPasskey")}
          </Button>
          <Button
            isPending={confirm.isPending}
            size="sm"
            variant="secondary"
            onPress={() => go("sign_in")}
          >
            {t("oversight.appeal.confirm.withSignIn")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** What a decision would change, before it is recorded (and after, in the same words). */
function Effect({
  view,
  outcome,
  newEnd,
}: {
  view: AppealView;
  outcome: AppealOutcome | null;
  newEnd: string;
}) {
  const { t, text } = useI18n();
  const { date } = useFmt();
  const effect = useAppealEffect(
    outcome ? { caseId: view.caseId, outcome, ...(newEnd ? { newEnd } : {}) } : null,
  );
  const e = effect.data;
  if (!outcome || !e) return null;
  const valid = e.problems.length === 0;
  return (
    <Panel title={t("oversight.appeal.changes")}>
      {view.against.step === "measure" ? (
        <div className="space-y-3">
          <p className="text-xs font-semibold text-muted">
            {t("oversight.appeal.changes.register")}
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <p className="text-xs text-muted">{t("oversight.appeal.changes.before")}</p>
              <RegisterLine academy={text(view.academy.name)} line={e.register.before} />
            </div>
            <div className="space-y-1">
              <p className="text-xs text-muted">{t("oversight.appeal.changes.after")}</p>
              {valid ? (
                <RegisterLine academy={text(view.academy.name)} line={e.register.after} />
              ) : (
                <p className="text-sm text-muted">—</p>
              )}
            </div>
          </div>
          {valid ? (
            <p className="text-xs text-muted">
              {e.register.after.measure && e.measureEndsOn
                ? t("oversight.appeal.changes.leavesBy", { date: date(e.measureEndsOn) })
                : t("oversight.appeal.changes.goneNow")}{" "}
              {t("oversight.appeal.changes.appealRemoved")}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-muted">{t("oversight.appeal.changes.noRegister")}</p>
      )}
      <p className="mt-3 text-xs text-muted">{t("oversight.appeal.changes.academy")}</p>
    </Panel>
  );
}

/** "Final under the pack's article": where the committee's power to decide comes from. */
function FinalLine({ view }: { view: AppealView }) {
  const { t, text } = useI18n();
  return (
    <p className="text-xs text-muted">
      {t("oversight.appeal.decision.final", {
        pack: t("oversight.case.legalPack", {
          pack: text(view.against.legal.pack),
          version: view.against.legal.packVersion,
        }),
        article: text(view.against.legal.article),
      })}
    </p>
  );
}

function DecisionForm({ view }: { view: AppealView }) {
  const { t, td } = useI18n();
  const { n, date } = useFmt();
  const propose = useProposeAppealDecision();
  // One intent per open form: a retry after a lost answer replays the first attempt.
  const intent = useIntentKey();
  const [outcome, setOutcome] = useState<AppealOutcome | null>(null);
  const [newEnd, setNewEnd] = useState("");
  const [reasons, setReasons] = useState("");
  const [person, setPerson] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const measure = view.against.step === "measure";
  const effect = useAppealEffect(
    outcome === "vary" ? { caseId: view.caseId, outcome, ...(newEnd ? { newEnd } : {}) } : null,
  );
  const options: AppealOutcome[] = measure
    ? ["uphold", "vary", "set_aside"]
    : ["uphold", "set_aside"];
  return (
    <div className="space-y-4">
      <Panel title={t("oversight.appeal.decision.title")}>
        <form
          noValidate
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            setFields({});
            setPerson(false);
            propose.mutate(
              {
                caseId: view.caseId,
                outcome: outcome ?? ("" as AppealOutcome),
                ...(outcome === "vary" ? { newEnd } : {}),
                reasons,
              },
              {
                intentKey: intent,
                onError: (error) => {
                  if (isPersonRefusal(error)) setPerson(true);
                  else if (isApiError(error, "invalid_argument"))
                    setFields(Object.fromEntries(error.details.map((d) => [d.field, d.message])));
                  else if (isApiError(error, "permission_denied"))
                    notify.error(t("oversight.appeal.decision.error.permission_denied"));
                  else notify.error(t("oversight.appeal.decision.error.generic"));
                },
              },
            );
          }}
        >
          <FinalLine view={view} />
          <ChoiceCards
            columns={measure ? 3 : 2}
            label={t("oversight.appeal.decision.outcomeLabel")}
            options={options.map((o) => ({
              id: o,
              label: t(`oversight.appeal.outcome.${o}`),
              description:
                o === "set_aside"
                  ? t(`oversight.appeal.hint.set_aside.${measure ? "measure" : "warning"}`)
                  : t(`oversight.appeal.hint.${o}`),
            }))}
            value={outcome}
            onChange={setOutcome}
          />
          {fields.outcome ? (
            <p className="text-sm text-danger" role="alert">
              {t("oversight.appeal.decision.error.outcome")}
            </p>
          ) : null}
          {outcome === "vary" ? (
            <DayField
              isRequired
              description={
                effect.data?.latestEnd
                  ? t("oversight.appeal.decision.newEndHint", { date: date(effect.data.latestEnd) })
                  : undefined
              }
              errorMessage={
                fields.newEnd
                  ? td(
                      `oversight.appeal.decision.error.newEnd.${fields.newEnd}`,
                      t("oversight.appeal.decision.error.generic"),
                    )
                  : undefined
              }
              label={t("oversight.appeal.decision.newEnd")}
              onChange={setNewEnd}
            />
          ) : null}
          <CountedText
            counter={t("oversight.issue.counter", {
              count: n(reasons.length),
              max: n(REASONS_MAX),
            })}
            description={t("oversight.appeal.decision.reasonsNote")}
            errorMessage={
              person
                ? t("oversight.person.refused")
                : fields.reasons
                  ? t("oversight.appeal.decision.error.reasons")
                  : undefined
            }
            label={t("oversight.appeal.decision.reasons")}
            max={REASONS_MAX}
            value={reasons}
            onChange={(v) => {
              setReasons(v);
              setPerson(false);
            }}
          />
          <div className="flex justify-end">
            <Button isPending={propose.isPending} size="sm" type="submit" variant="primary">
              {t("oversight.appeal.decision.record")}
            </Button>
          </div>
        </form>
      </Panel>
      <Effect newEnd={newEnd} outcome={outcome} view={view} />
    </div>
  );
}

function DecisionPanel({ view, decisionDays }: { view: AppealView; decisionDays: number }) {
  const { t, text } = useI18n();
  const { date, time, list } = useFmt();
  const d = view.decision;
  const words = useCaseWords();
  if (view.status === "late_waiting") return <LateRuling view={view} />;
  if (view.status === "declined_late")
    return (
      <Notice kind="warning" title={t("oversight.appeal.status.declined_late")}>
        {view.lateRuling ? (
          <>
            <span className="block">{t("oversight.appeal.declined.body")}</span>
            <span className="mt-1 block whitespace-pre-wrap">{view.lateRuling.reason}</span>
          </>
        ) : null}
      </Notice>
    );
  if (view.status === "in_progress" && view.can.recordDecision) return <DecisionForm view={view} />;
  if (!d)
    return (
      <Panel title={t("oversight.appeal.decision.title")}>
        <p className="text-sm text-muted">
          {t("oversight.appeal.decisionWithin", { days: decisionDays })}
        </p>
        <FinalLine view={view} />
      </Panel>
    );
  return (
    <Panel
      aside={
        <StatusChip
          icon={d.decidedAt ? CircleCheck : Clock}
          label={t(`oversight.appeal.outcome.${d.outcome}`)}
          tone={d.decidedAt ? "success" : "accent"}
        />
      }
      title={t("oversight.appeal.decision.title")}
    >
      <div className="space-y-3 text-sm">
        {d.newEnd && view.against.measure ? (
          <p className="font-medium">
            {words.measure({ kind: view.against.measure.kind, until: d.newEnd })}
          </p>
        ) : null}
        <TextBlock>{d.reasons}</TextBlock>
        <Confirmations view={view} />
        {d.decidedAt ? (
          <div className="space-y-1 text-xs text-muted">
            <p>
              {t("oversight.appeal.decided.title", {
                date: date(d.decidedAt),
                time: time(d.decidedAt),
              })}
            </p>
            {d.reference ? (
              <p>{t("oversight.appeal.decided.reference", { reference: d.reference })}</p>
            ) : null}
            <p>
              {t("oversight.appeal.decided.byMembers", {
                names: list(view.committee.members.map((m) => text(m.official.name))),
              })}
            </p>
            <p>{t("oversight.appeal.decided.recorded")}</p>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}

function AfterDecision({ view }: { view: AppealView }) {
  const { t, text } = useI18n();
  const { date } = useFmt();
  const after = view.register.afterDecision;
  if (view.status !== "decision_proposed" && view.status !== "decided") return null;
  if (view.against.step !== "measure") return null;
  const shown = view.register.now;
  return (
    <Panel title={t("oversight.appeal.changes")}>
      <div className="grid gap-2 sm:grid-cols-2">
        {view.status === "decision_proposed" ? (
          <div className="space-y-1">
            <p className="text-xs text-muted">{t("oversight.appeal.changes.before")}</p>
            <RegisterLine academy={text(view.academy.name)} line={shown} />
          </div>
        ) : null}
        <div className="space-y-1">
          <p className="text-xs text-muted">
            {view.status === "decided"
              ? t("oversight.appeal.changes.register")
              : t("oversight.appeal.changes.after")}
          </p>
          <RegisterLine academy={text(view.academy.name)} line={after ?? shown} />
        </div>
      </div>
      {(after ?? shown).measure ? (
        <p className="mt-3 text-xs text-muted">
          {t("oversight.appeal.changes.leavesBy", { date: date((after ?? shown).measure!.until) })}
        </p>
      ) : null}
      <p className="mt-2 text-xs text-muted">{t("oversight.appeal.changes.academy")}</p>
    </Panel>
  );
}

export function AppealScreen({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const caseId = useParams().caseId ?? "";
  const query = useAppeal(caseId || null);
  const { date } = useFmt();

  if (query.data === undefined) {
    if (query.isError)
      return (
        <PageShell variant="list">
          <SubPageHeader
            fallback={`/cases/${encodeURIComponent(caseId)}`}
            title={t("oversight.appeal.title")}
          />
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        </PageShell>
      );
    return <Loading rows={8} />;
  }
  const view = query.data;
  return (
    <PageShell variant="list">
      <SubPageHeader
        actions={
          <ActionLink href={`/cases/${encodeURIComponent(view.caseId)}`}>
            {t("oversight.appeal.backToCase")}
          </ActionLink>
        }
        fallback={`/cases/${encodeURIComponent(view.caseId)}`}
        title={view.id}
      />
      <Header view={view} />
      {view.status === "late_waiting" ? (
        <Notice kind="warning" title={t("oversight.appeal.lateNotice.title")}>
          <span className="block">
            {t("oversight.appeal.lateNotice.body", {
              window: view.window.days,
              date: date(view.window.endsOn),
            })}
          </span>
        </Notice>
      ) : null}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Grounds view={view} />
        <div className="space-y-4">
          <DecisionPanel decisionDays={session.profile.appealDecisionDays} view={view} />
          <Committee view={view} />
          <Hearing view={view} />
          <AfterDecision view={view} />
          {view.fineNotPart ? (
            <p className="text-xs text-muted">
              {t("oversight.appeal.fineNotPart", { reference: view.fineNotPart.reference })}
            </p>
          ) : null}
        </div>
      </div>
      <p className="text-xs text-muted">{t("oversight.appeal.neverAChild")}</p>
    </PageShell>
  );
}
