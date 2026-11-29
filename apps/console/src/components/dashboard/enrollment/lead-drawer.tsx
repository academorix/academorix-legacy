import type { LeadView } from "@academorix/api";
import {
  useAdminLead,
  useBookTrial,
  useCreateLead,
  useLogLeadActivity,
  useMoveLead,
  useRecordTrial,
  useTrialSessions,
  useUpdateLead,
} from "@academorix/api/react";
import { isApiError } from "@academorix/api";
import {
  LEAD_SOURCES,
  LOST_REASONS,
  REGISTRY_SPORTS,
  sport,
  TRIAL_OUTCOME_LABELS,
  validateLeadDraft,
  type Id,
  type LeadDraft,
  type LeadId,
  type LeadSource,
  type LeadStage,
  type LostReason,
  type SportKey,
  type TrialBookingId,
  type TrialOutcome,
} from "@academorix/domain";
import { CircleCheck, CircleXmark } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";

import { useI18n } from "@/components/i18n/i18n";

import { Bound } from "../commerce/kit";
import { errorMessage, runWithToast } from "../crud";
import {
  DrawerFacts,
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  RouteOverlayForm,
  useRouteOverlay,
} from "../drawer";
import { formatDate } from "../format";
import { ErrorNote, DetailSkeleton } from "../ui";
import {
  FollowUpChip,
  formatDateTime,
  LeadStageChip,
  StatusChip,
  useEnrollmentLabels,
} from "./kit";
import { fieldHelp } from "../help/registry";
import {
  RecordTimeline,
  type RecordTimelineItem,
} from "@/components/platform/records/record-timeline";
import { nextStepFor, timelineKindOf } from "./lead-record-model";
import { useNow } from "@/hooks/use-now";

/*
 * The lead drawer (/enrollment/leads/:id): who, where they came from, consent, the trial,
 * the stage (every allowed move — the keyboard alternative to dragging), the follow-up and
 * the activity log. Its one volt action logs an activity. /enrollment/leads/new adds a lead.
 */

const ACTIVITY_KINDS = ["call", "whatsapp", "email", "meeting", "note"] as const;

export function LeadDetailRoute() {
  const { id } = useParams();
  const { t } = useI18n();
  return (
    <RouteDrawer kind="lead" ariaLabel={t("console.enrollment.leads.lead")} size="lg">
      <LeadDetail id={id as LeadId} />
    </RouteDrawer>
  );
}

function LeadDetail({ id }: { id: LeadId }) {
  const { t } = useI18n();
  const labels = useEnrollmentLabels();
  const q = useAdminLead(id);
  const log = useLogLeadActivity();
  const [kind, setKind] = useState<string>("call");
  const [body, setBody] = useState("");
  const [followUp, setFollowUp] = useState<string | null>(null);
  const [shown, setShown] = useState(false);

  if (q.isPending)
    return (
      <ResourceDrawer title={t("console.enrollment.leads.lead")}>
        <DetailSkeleton label={t("console.enrollment.leads.loading")} />
      </ResourceDrawer>
    );
  if (q.isError)
    return (
      <ResourceDrawer title={t("console.enrollment.leads.lead")}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  const { lead: l, activities, registration } = q.data;
  const formId = "lead-activity-form";
  const kindLabels: Record<string, string> = {
    call: t("console.enrollment.leads.activityKind.call"),
    whatsapp: t("console.enrollment.leads.activityKind.whatsapp"),
    email: t("console.enrollment.leads.activityKind.email"),
    meeting: t("console.enrollment.leads.activityKind.meeting"),
    note: t("console.enrollment.leads.activityKind.note"),
    stage: t("console.enrollment.leads.activityKind.stage"),
    system: t("console.enrollment.leads.activityKind.system"),
  };
  const activityKinds = ACTIVITY_KINDS.map((k) => ({ id: k, label: kindLabels[k]! }));
  const kindLabel = (k: string) => kindLabels[k] ?? k.charAt(0).toUpperCase() + k.slice(1);
  const timeline: RecordTimelineItem[] = activities.map((a) => ({
    id: a.id,
    at: a.at,
    kind: timelineKindOf(a.kind),
    actor: {
      name: a.byName ?? t("console.enrollment.leads.activityKind.system"),
      userId: a.byUserId,
      role: "staff",
    },
    content: (
      <>
        <span className="type-small font-medium">
          {kindLabel(a.kind)}
          {a.purpose
            ? ` · ${a.purpose === "marketing" ? t("console.enrollment.leads.purposeMarketing") : t("console.enrollment.leads.purposeService")}`
            : ""}
        </span>
        <span className="type-small block [overflow-wrap:anywhere]">{a.body}</span>
      </>
    ),
  }));

  return (
    <ResourceDrawer
      meta={
        <>
          <LeadStageChip stage={l.stage} />
          <FollowUpChip state={l.followUp} />
          {l.consent.marketing ? (
            <StatusChip
              icon={CircleCheck}
              label={t("console.enrollment.leads.marketingConsent")}
              tone="success"
            />
          ) : (
            <StatusChip
              icon={CircleXmark}
              label={
                l.consent.recordedAt
                  ? t("console.enrollment.leads.optedOut")
                  : t("console.enrollment.leads.noConsent")
              }
              tone="default"
            />
          )}
        </>
      }
      primary={
        l.can.edit
          ? {
              label: t("console.enrollment.leads.logActivity"),
              form: formId,
              isPending: log.isPending,
              access: { resource: "leads", action: "edit" },
            }
          : undefined
      }
      subtitle={`${labels.leadSource(l.source)}${l.sourceDetail ? ` · ${l.sourceDetail}` : ""} · ${t("console.enrollment.leads.added", { date: formatDate(l.createdAt.slice(0, 10)) })}`}
      title={`${l.contact.firstName} ${l.contact.lastName}`}
    >
      <div className="space-y-6">
        <DrawerFacts
          items={[
            { label: t("console.enrollment.leads.email"), value: l.contact.email ?? "—" },
            { label: t("console.enrollment.leads.phone"), value: l.contact.phone ?? "—" },
            {
              label: t("console.enrollment.leads.child"),
              value: l.child
                ? `${l.child.firstName}${l.child.dateOfBirth ? ` · ${t("console.enrollment.leads.born", { date: formatDate(l.child.dateOfBirth) })}` : ""}`
                : "—",
            },
            {
              label: t("console.enrollment.leads.programme"),
              value: l.sportKey ? sport(l.sportKey).name : "—",
            },
            {
              label: t("console.enrollment.leads.owner"),
              value: l.ownerName ?? t("console.enrollment.leads.unassigned"),
            },
            {
              label: t("console.enrollment.leads.referredBy"),
              value: l.referredByName ?? (l.source === "referral" ? (l.sourceDetail ?? "—") : "—"),
            },
            ...(registration
              ? [
                  {
                    label: t("console.enrollment.leads.registration"),
                    value: (
                      <Link
                        className="text-link underline"
                        to={`/enrollment/registrations/${registration.id}`}
                      >
                        {t("console.enrollment.leads.registrationLink", {
                          name: registration.child.firstName,
                          status: labels.registrationStatus(registration.status),
                        })}
                      </Link>
                    ),
                    wide: true,
                  },
                ]
              : []),
          ]}
        />
        <NextStepSection lead={l} />
        <StageSection lead={l} />
        <TrialSection lead={l} />
        <ConsentSection lead={l} />
        {l.can.edit ? (
          <DrawerSection title={t("console.enrollment.leads.logActivity")}>
            <RouteOverlayForm
              className="space-y-3"
              id={formId}
              isDirty={body.trim().length > 0 && !log.isPending}
              onSubmit={async (e) => {
                e.preventDefault();
                setShown(true);
                if (!body.trim()) return;
                const ok = await runWithToast(
                  () =>
                    log.mutateAsync({
                      leadId: l.id as LeadId,
                      kind: kind as "call",
                      body: body.trim(),
                      ...(followUp !== null ? { followUpOn: followUp || null } : {}),
                    }),
                  t("console.enrollment.leads.activityLogged"),
                );
                if (ok) {
                  setBody("");
                  setFollowUp(null);
                  setShown(false);
                }
              }}
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Bound
                  field={{
                    name: "kind",
                    label: t("console.enrollment.leads.whatHappened"),
                    kind: "select",
                    options: activityKinds,
                  }}
                  value={kind}
                  onChange={(v) => setKind(typeof v === "string" ? v : "call")}
                />
                <Bound
                  field={{
                    name: "followUpOn",
                    label: t("console.enrollment.leads.nextFollowUp"),
                    kind: "date",
                    description: t("console.enrollment.leads.nextFollowUpHint"),
                  }}
                  value={followUp ?? l.followUpOn ?? ""}
                  onChange={(v) => setFollowUp(typeof v === "string" ? v : "")}
                />
              </div>
              <Bound
                error={
                  shown && !body.trim()
                    ? t("console.enrollment.leads.writeWhatHappened")
                    : undefined
                }
                field={{
                  name: "body",
                  label: t("console.enrollment.leads.notes"),
                  kind: "textarea",
                  required: true,
                }}
                value={body}
                onChange={(v) => setBody(typeof v === "string" ? v : "")}
              />
            </RouteOverlayForm>
          </DrawerSection>
        ) : null}
        <DrawerSection title={t("console.enrollment.leads.activity")}>
          <RecordTimeline
            empty={
              <p className="type-small text-muted">{t("console.enrollment.leads.noActivity")}</p>
            }
            items={timeline}
            label={t("console.enrollment.leads.activity")}
          />
        </DrawerSection>
      </div>
    </ResourceDrawer>
  );
}

/** What the lead is waiting on, and the follow-up date in words, from the lead's own record. */
function NextStepSection({ lead: l }: { lead: LeadView }) {
  const { t, format } = useI18n();
  const step = nextStepFor(l.stage);
  const words = {
    firstContact: t("console.enrollment.leads.next.firstContact"),
    bookTrial: t("console.enrollment.leads.next.bookTrial"),
    recordTrial: t("console.enrollment.leads.next.recordTrial"),
    makeOffer: t("console.enrollment.leads.next.makeOffer"),
    chaseOffer: t("console.enrollment.leads.next.chaseOffer"),
  };
  if (!step && !l.followUpOn) return null;
  return (
    <DrawerSection title={t("console.enrollment.leads.nextStep")}>
      <div className="flex flex-wrap items-center gap-2">
        {step ? <p className="type-small font-medium">{words[step]}</p> : null}
        <FollowUpChip state={l.followUp} />
      </div>
      {l.followUpOn ? (
        <p className="type-small text-muted">
          {t("console.enrollment.leads.followUpDate", {
            date: format.dateTime(`${l.followUpOn}T12:00:00`, { dateStyle: "full" }),
          })}
        </p>
      ) : null}
    </DrawerSection>
  );
}

function StageSection({ lead: l }: { lead: LeadView }) {
  const { t } = useI18n();
  const labels = useEnrollmentLabels();
  const move = useMoveLead();
  const [to, setTo] = useState<string>("");
  const [reason, setReason] = useState<string>("");
  if (!l.can.edit || l.moves.length === 0)
    return (
      <DrawerSection title={t("console.enrollment.leads.stage")}>
        <p className="type-small">
          {labels.leadStage(l.stage)}
          {l.stage === "won" ? t("console.enrollment.leads.wonNote") : ""}
        </p>
      </DrawerSection>
    );
  return (
    <DrawerSection title={t("console.enrollment.leads.stage")}>
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-full sm:w-56">
          <Bound
            field={{
              name: "to",
              label: t("console.enrollment.leads.moveTo"),
              kind: "select",
              options: l.moves.map((s) => ({ id: s, label: labels.leadStage(s) })),
            }}
            value={to || null}
            onChange={(v) => setTo(typeof v === "string" ? v : "")}
          />
        </div>
        {to === "lost" ? (
          <div className="w-full sm:w-56">
            <Bound
              field={{
                name: "reason",
                label: t("console.enrollment.leads.whyLost"),
                kind: "select",
                options: LOST_REASONS.map((r) => ({ id: r, label: labels.lostReason(r) })),
              }}
              value={reason || null}
              onChange={(v) => setReason(typeof v === "string" ? v : "")}
            />
          </div>
        ) : null}
        <Button
          isDisabled={!to || (to === "lost" && !reason)}
          isPending={move.isPending}
          variant="secondary"
          onPress={() =>
            void runWithToast(
              () =>
                move.mutateAsync({
                  leadId: l.id as LeadId,
                  to: to as LeadStage,
                  lostReason: to === "lost" ? (reason as LostReason) : undefined,
                }),
              t("console.enrollment.leads.movedTo", { stage: labels.leadStage(to as LeadStage) }),
            ).then((ok) => ok && setTo(""))
          }
        >
          {t("console.enrollment.leads.move")}
        </Button>
      </div>
    </DrawerSection>
  );
}

function TrialSection({ lead: l }: { lead: LeadView }) {
  const openedAt = useNow();
  const { t } = useI18n();
  const labels = useEnrollmentLabels();
  const sessions = useTrialSessions(l.can.edit);
  const book = useBookTrial();
  const record = useRecordTrial();
  const [sessionId, setSessionId] = useState<string>("");
  const [outcome, setOutcome] = useState<string>("recommend");
  const trial = l.trial && l.trial.status !== "cancelled" ? l.trial : null;
  const started = trial ? Date.parse(trial.session.startsAt) <= openedAt : false;
  const bookable = (sessions.data ?? []).filter(
    (s) => !s.blocker && (!l.sportKey || s.sportKey === l.sportKey),
  );
  return (
    <DrawerSection
      action={
        <Link className="type-small text-link underline" to="/teams/trials">
          {t("console.enrollment.leads.trialsInTeams")}
        </Link>
      }
      title={t("console.enrollment.leads.trial")}
    >
      {trial ? (
        <DrawerFacts
          items={[
            { label: t("console.enrollment.leads.session"), value: trial.session.title },
            {
              label: t("console.enrollment.leads.when"),
              value: formatDateTime(trial.session.startsAt),
            },
            { label: t("console.enrollment.leads.where"), value: trial.session.venue },
            {
              label: t("console.enrollment.leads.status"),
              value: `${labels.trialStatus(trial.status)}${trial.outcome ? ` · ${labels.trialOutcome(trial.outcome)}` : ""}`,
            },
            ...(trial.note
              ? [{ label: t("console.enrollment.leads.coachNote"), value: trial.note, wide: true }]
              : []),
          ]}
        />
      ) : (
        <p className="type-small text-muted">{t("console.enrollment.leads.noTrial")}</p>
      )}
      {l.can.edit && trial && trial.status === "booked" && started ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-full sm:w-56">
            <Bound
              field={{
                name: "outcome",
                label: t("console.enrollment.leads.outcome"),
                kind: "select",
                options: (Object.keys(TRIAL_OUTCOME_LABELS) as TrialOutcome[]).map((id) => ({
                  id,
                  label: labels.trialOutcome(id),
                })),
              }}
              value={outcome}
              onChange={(v) => setOutcome(typeof v === "string" ? v : "recommend")}
            />
          </div>
          <Button
            isPending={record.isPending}
            variant="secondary"
            onPress={() =>
              void runWithToast(
                () =>
                  record.mutateAsync({
                    bookingId: trial.id as TrialBookingId,
                    attended: true,
                    outcome: outcome as TrialOutcome,
                  }),
                t("console.enrollment.leads.recordedAttended"),
              )
            }
          >
            {t("console.enrollment.leads.attended")}
          </Button>
          <Button
            isPending={record.isPending}
            variant="ghost"
            onPress={() =>
              void runWithToast(
                () =>
                  record.mutateAsync({ bookingId: trial.id as TrialBookingId, attended: false }),
                t("console.enrollment.leads.recordedNoShow"),
              )
            }
          >
            {t("console.enrollment.leads.didntAttend")}
          </Button>
        </div>
      ) : null}
      {l.can.edit &&
      l.stage !== "won" &&
      l.stage !== "lost" &&
      (!trial || trial.status !== "attended") ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-full sm:w-72">
            <Bound
              field={{
                name: "session",
                label: trial
                  ? t("console.enrollment.leads.rebookOn")
                  : t("console.enrollment.leads.bookTrialSession"),
                kind: "select",
                options: bookable.map((s) => ({
                  id: s.id,
                  label: t("console.enrollment.leads.sessionOption", {
                    title: s.title,
                    when: formatDateTime(s.startsAt),
                    count: s.capacity - s.booked,
                  }),
                })),
              }}
              value={sessionId || null}
              onChange={(v) => setSessionId(typeof v === "string" ? v : "")}
            />
          </div>
          <Button
            isDisabled={!sessionId}
            isPending={book.isPending}
            variant="secondary"
            onPress={() =>
              void runWithToast(
                () =>
                  book.mutateAsync({ leadId: l.id as LeadId, sessionId: sessionId as Id<"event"> }),
                t("console.enrollment.leads.trialBooked"),
              ).then((ok) => ok && setSessionId(""))
            }
          >
            {t("console.enrollment.leads.bookTrial")}
          </Button>
        </div>
      ) : null}
    </DrawerSection>
  );
}

function ConsentSection({ lead: l }: { lead: LeadView }) {
  const { t } = useI18n();
  const update = useUpdateLead();
  if (!l.can.edit) return null;
  const via = l.consent.via
    ? ` (${t.dynamic(`console.enrollment.leads.consentVia.${l.consent.via}`, l.consent.via.replace("_", " "))})`
    : "";
  return (
    <DrawerSection title={t("console.enrollment.leads.marketingConsent")}>
      <p className="type-small text-muted">
        {l.consent.recordedAt
          ? l.consent.marketing
            ? t("console.enrollment.leads.consentGiven", {
                date: formatDateTime(l.consent.recordedAt),
                via,
              })
            : t("console.enrollment.leads.consentWithdrawn", {
                date: formatDateTime(l.consent.recordedAt),
                via,
              })
          : t("console.enrollment.leads.neverAsked")}{" "}
        {t("console.enrollment.leads.consentHint")}
      </p>
      <Button
        isPending={update.isPending}
        size="sm"
        variant="secondary"
        onPress={() =>
          void runWithToast(
            () =>
              update.mutateAsync({
                leadId: l.id as LeadId,
                patch: { marketingConsent: !l.consent.marketing },
              }),
            l.consent.marketing
              ? t("console.enrollment.leads.withdrawalRecorded")
              : t("console.enrollment.leads.consentRecorded"),
          )
        }
      >
        {l.consent.marketing
          ? t("console.enrollment.leads.recordWithdrawal")
          : t("console.enrollment.leads.recordConsent")}
      </Button>
    </DrawerSection>
  );
}

// --- add a lead ------------------------------------------------------------------------------------

export function LeadCreateRoute() {
  const { t } = useI18n();
  return (
    <RouteDrawer kind="lead-add" ariaLabel={t("console.enrollment.leads.addLead")} size="md">
      <LeadCreate />
    </RouteDrawer>
  );
}

const EMPTY = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  source: "walk_in",
  sourceDetail: "",
  childFirstName: "",
  childDob: "",
  sportKey: "",
  marketingConsent: false,
  followUpOn: "",
  note: "",
};
type Values = typeof EMPTY;

/** `?name=Full Name` pre-fills the contact; `?trial=1` asks for a trial session too (Reception). */
function initialValues(params: URLSearchParams): Values {
  const [first = "", ...rest] = (params.get("name") ?? "").trim().split(/\s+/);
  return { ...EMPTY, firstName: first, lastName: rest.join(" ") };
}

function LeadCreate() {
  const { t } = useI18n();
  const labels = useEnrollmentLabels();
  const create = useCreateLead();
  const book = useBookTrial();
  const overlay = useRouteOverlay();
  const [params] = useSearchParams();
  const withTrial = params.get("trial") === "1";
  const sessions = useTrialSessions();
  const [start] = useState<Values>(() => initialValues(params));
  const [v, setV] = useState<Values>(start);
  const [sessionId, setSessionId] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set =
    <K extends keyof Values>(k: K) =>
    (x: unknown) =>
      setV((p) => ({ ...p, [k]: x as Values[K] }));
  const draft = (): LeadDraft => ({
    source: v.source as LeadSource,
    sourceDetail: v.sourceDetail || null,
    contact: {
      firstName: v.firstName,
      lastName: v.lastName,
      email: v.email || null,
      phone: v.phone || null,
    },
    child: v.childFirstName
      ? { firstName: v.childFirstName, dateOfBirth: v.childDob || null }
      : null,
    sportKey: (v.sportKey || null) as SportKey | null,
    marketingConsent: v.marketingConsent,
    followUpOn: v.followUpOn || null,
    note: v.note || null,
  });
  const byField = (list: readonly { field: string; message: string }[]) =>
    Object.fromEntries(list.map((e) => [e.field, e.message]));
  const dirty = JSON.stringify(v) !== JSON.stringify(start) || !!sessionId;
  const id = "lead-create-form";

  return (
    <ResourceDrawer
      primary={{
        label:
          withTrial || sessionId
            ? t("console.enrollment.leads.addLeadAndBook")
            : t("console.enrollment.leads.addLead"),
        form: id,
        isPending: create.isPending || book.isPending,
        access: { resource: "leads", action: "create" },
      }}
      subtitle={
        withTrial
          ? t("console.enrollment.leads.createTrialSubtitle")
          : t("console.enrollment.leads.createSubtitle")
      }
      title={
        withTrial ? t("console.enrollment.leads.bookATrial") : t("console.enrollment.leads.addLead")
      }
    >
      <RouteOverlayForm
        className="grid grid-cols-1 gap-4 sm:grid-cols-2"
        id={id}
        isDirty={dirty && !create.isPending}
        onSubmit={async (e) => {
          e.preventDefault();
          const d = draft();
          const local = validateLeadDraft(d);
          setErrors(byField(local));
          if (local.length) return;
          try {
            if (withTrial && !sessionId) {
              setErrors({ session: t("console.enrollment.leads.pickSession") });
              return;
            }
            const lead = await create.mutateAsync(d);
            if (sessionId) {
              try {
                await book.mutateAsync({
                  leadId: lead.id as LeadId,
                  sessionId: sessionId as Id<"event">,
                });
              } catch (err) {
                // The lead exists; say why the booking failed and let them rebook from its drawer.
                setErrors({
                  "": t("console.enrollment.leads.addedNotBooked", { error: errorMessage(err) }),
                });
                overlay.handleSuccess(`/enrollment/leads/${lead.id}`);
                return;
              }
            }
            overlay.handleSuccess(`/enrollment/leads/${lead.id}`);
          } catch (err) {
            if (isApiError(err, "invalid_argument") && err.details.length)
              setErrors(byField(err.details));
            else setErrors({ "": errorMessage(err) });
          }
        }}
      >
        <Bound
          error={errors["contact.firstName"]}
          field={{
            name: "firstName",
            label: t("console.enrollment.leads.firstName"),
            kind: "text",
            required: true,
          }}
          value={v.firstName}
          onChange={set("firstName")}
        />
        <Bound
          error={errors["contact.lastName"]}
          field={{
            name: "lastName",
            label: t("console.enrollment.leads.lastName"),
            kind: "text",
            required: true,
          }}
          value={v.lastName}
          onChange={set("lastName")}
        />
        <Bound
          error={errors["contact.email"]}
          field={{ name: "email", label: t("console.enrollment.leads.email"), kind: "email" }}
          value={v.email}
          onChange={set("email")}
        />
        <Bound
          error={errors["contact.phone"]}
          field={{ name: "phone", label: t("console.enrollment.leads.phone"), kind: "phone" }}
          value={v.phone}
          onChange={set("phone")}
        />
        <Bound
          error={errors.source}
          field={{
            name: "source",
            help: fieldHelp("lead", "source"),
            label: t("console.enrollment.leads.source"),
            kind: "select",
            required: true,
            options: LEAD_SOURCES.map((s) => ({ id: s, label: labels.leadSource(s) })),
          }}
          value={v.source}
          onChange={set("source")}
        />
        <Bound
          error={errors.sourceDetail}
          field={{
            name: "sourceDetail",
            label:
              v.source === "referral"
                ? t("console.enrollment.leads.referredBy")
                : t("console.enrollment.leads.sourceDetail"),
            kind: "text",
            required: v.source === "referral",
          }}
          value={v.sourceDetail}
          onChange={set("sourceDetail")}
        />
        <Bound
          error={errors["child.firstName"]}
          field={{
            name: "childFirstName",
            label: t("console.enrollment.leads.childFirstName"),
            kind: "text",
          }}
          value={v.childFirstName}
          onChange={set("childFirstName")}
        />
        <Bound
          field={{ name: "childDob", label: t("console.enrollment.leads.childDob"), kind: "date" }}
          value={v.childDob}
          onChange={set("childDob")}
        />
        <Bound
          field={{
            name: "sportKey",
            label: t("console.enrollment.leads.programme"),
            kind: "select",
            options: REGISTRY_SPORTS.map((k) => ({ id: k, label: sport(k).name })),
          }}
          value={v.sportKey || null}
          onChange={set("sportKey")}
        />
        <Bound
          field={{
            name: "followUpOn",
            help: fieldHelp("lead", "followUpOn"),
            label: t("console.enrollment.leads.followUpOn"),
            kind: "date",
          }}
          value={v.followUpOn}
          onChange={set("followUpOn")}
        />
        <div className="sm:col-span-2">
          <Bound
            field={{
              name: "marketingConsent",
              help: fieldHelp("lead", "marketingConsent"),
              label: t("console.enrollment.leads.consentSwitch"),
              kind: "switch",
              description: t("console.enrollment.leads.consentSwitchHint"),
            }}
            value={v.marketingConsent}
            onChange={set("marketingConsent")}
          />
        </div>
        <div className="sm:col-span-2">
          <Bound
            error={errors.session}
            field={{
              name: "session",
              label: withTrial
                ? t("console.enrollment.leads.trialSession")
                : t("console.enrollment.leads.bookTrialOptional"),
              kind: "select",
              required: withTrial,
              options: (sessions.data ?? [])
                .filter((x) => !x.blocker && (!v.sportKey || x.sportKey === v.sportKey))
                .map((x) => ({
                  id: x.id,
                  label: t("console.enrollment.leads.sessionOption", {
                    title: x.title,
                    when: formatDateTime(x.startsAt),
                    count: x.capacity - x.booked,
                  }),
                })),
            }}
            value={sessionId || null}
            onChange={(x) => setSessionId(typeof x === "string" ? x : "")}
          />
        </div>
        <div className="sm:col-span-2">
          <Bound
            field={{ name: "note", label: t("console.enrollment.leads.note"), kind: "textarea" }}
            value={v.note}
            onChange={set("note")}
          />
        </div>
        {errors[""] ? (
          <p className="type-small text-danger sm:col-span-2" role="alert">
            {errors[""]}
          </p>
        ) : null}
      </RouteOverlayForm>
    </ResourceDrawer>
  );
}
