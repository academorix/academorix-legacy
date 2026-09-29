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
  LEAD_SOURCE_LABELS,
  LEAD_SOURCES,
  LEAD_STAGE_LABELS,
  LOST_REASON_LABELS,
  LOST_REASONS,
  REGISTRY_SPORTS,
  sport,
  TRIAL_OUTCOME_LABELS,
  TRIAL_STATUS_LABELS,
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
import { Button, Chip } from "@heroui/react";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";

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
import { ErrorNote, RowsSkeleton } from "../ui";
import { FollowUpChip, formatDateTime, StatusChip } from "./kit";

/*
 * The lead drawer (/enrollment/leads/:id): who, where they came from, consent, the trial,
 * the stage (every allowed move — the keyboard alternative to dragging), the follow-up and
 * the activity log. Its one volt action logs an activity. /enrollment/leads/new adds a lead.
 */

const ACTIVITY_KINDS = [
  { id: "call", label: "Call" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "email", label: "Email" },
  { id: "meeting", label: "Meeting / visit" },
  { id: "note", label: "Note" },
] as const;

export function LeadDetailRoute() {
  const { id } = useParams();
  return (
    <RouteDrawer ariaLabel="Lead" size="lg">
      <LeadDetail id={id as LeadId} />
    </RouteDrawer>
  );
}

function LeadDetail({ id }: { id: LeadId }) {
  const q = useAdminLead(id);
  const log = useLogLeadActivity();
  const [kind, setKind] = useState<string>("call");
  const [body, setBody] = useState("");
  const [followUp, setFollowUp] = useState<string | null>(null);
  const [shown, setShown] = useState(false);

  if (q.isPending)
    return (
      <ResourceDrawer title="Lead">
        <RowsSkeleton label="Loading the lead" />
      </ResourceDrawer>
    );
  if (q.isError)
    return (
      <ResourceDrawer title="Lead">
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  const { lead: l, activities, registration } = q.data;
  const formId = "lead-activity-form";

  return (
    <ResourceDrawer
      meta={
        <>
          <Chip size="sm" variant="soft">
            <Chip.Label>{LEAD_STAGE_LABELS[l.stage]}</Chip.Label>
          </Chip>
          <FollowUpChip state={l.followUp} />
          {l.consent.marketing ? (
            <StatusChip icon={CircleCheck} label="Marketing consent" tone="success" />
          ) : (
            <StatusChip
              icon={CircleXmark}
              label={l.consent.recordedAt ? "Opted out of marketing" : "No marketing consent"}
              tone="default"
            />
          )}
        </>
      }
      primary={
        l.can.edit
          ? {
              label: "Log activity",
              form: formId,
              isPending: log.isPending,
              access: { resource: "leads", action: "edit" },
            }
          : undefined
      }
      subtitle={`${LEAD_SOURCE_LABELS[l.source]}${l.sourceDetail ? ` · ${l.sourceDetail}` : ""} · added ${formatDate(l.createdAt.slice(0, 10))}`}
      title={`${l.contact.firstName} ${l.contact.lastName}`}
    >
      <div className="space-y-6">
        <DrawerFacts
          items={[
            { label: "Email", value: l.contact.email ?? "—" },
            { label: "Phone", value: l.contact.phone ?? "—" },
            {
              label: "Child",
              value: l.child
                ? `${l.child.firstName}${l.child.dateOfBirth ? ` · born ${formatDate(l.child.dateOfBirth)}` : ""}`
                : "—",
            },
            { label: "Programme", value: l.sportKey ? sport(l.sportKey).name : "—" },
            { label: "Owner", value: l.ownerName ?? "Unassigned" },
            {
              label: "Referred by",
              value: l.referredByName ?? (l.source === "referral" ? (l.sourceDetail ?? "—") : "—"),
            },
            ...(registration
              ? [
                  {
                    label: "Registration",
                    value: (
                      <Link
                        className="text-link underline"
                        to={`/enrollment/registrations/${registration.id}`}
                      >
                        {registration.child.firstName}&apos;s request —{" "}
                        {registration.status.replace("_", " ")}
                      </Link>
                    ),
                    wide: true,
                  },
                ]
              : []),
          ]}
        />
        <StageSection lead={l} />
        <TrialSection lead={l} />
        <ConsentSection lead={l} />
        {l.can.edit ? (
          <DrawerSection title="Log activity">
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
                  "Activity logged",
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
                    label: "What happened",
                    kind: "select",
                    options: ACTIVITY_KINDS,
                  }}
                  value={kind}
                  onChange={(v) => setKind(typeof v === "string" ? v : "call")}
                />
                <Bound
                  field={{
                    name: "followUpOn",
                    label: "Next follow-up",
                    kind: "date",
                    description: "Leave empty to keep the current one",
                  }}
                  value={followUp ?? l.followUpOn ?? ""}
                  onChange={(v) => setFollowUp(typeof v === "string" ? v : "")}
                />
              </div>
              <Bound
                error={shown && !body.trim() ? "Write what happened" : undefined}
                field={{ name: "body", label: "Notes", kind: "textarea", required: true }}
                value={body}
                onChange={(v) => setBody(typeof v === "string" ? v : "")}
              />
            </RouteOverlayForm>
          </DrawerSection>
        ) : null}
        <DrawerSection title="Activity">
          <ol className="space-y-3">
            {activities.map((a) => (
              <li key={a.id} className="border-s-2 border-separator ps-3">
                <p className="type-small text-muted">
                  {formatDateTime(a.at)} ·{" "}
                  {a.kind === "stage"
                    ? "Stage"
                    : a.kind === "system"
                      ? "System"
                      : a.kind.charAt(0).toUpperCase() + a.kind.slice(1)}
                  {a.byName ? ` · ${a.byName}` : ""}
                  {a.purpose ? ` · ${a.purpose === "marketing" ? "Marketing" : "Service"}` : ""}
                </p>
                <p className="text-sm [overflow-wrap:anywhere]">{a.body}</p>
              </li>
            ))}
          </ol>
        </DrawerSection>
      </div>
    </ResourceDrawer>
  );
}

function StageSection({ lead: l }: { lead: LeadView }) {
  const move = useMoveLead();
  const [to, setTo] = useState<string>("");
  const [reason, setReason] = useState<string>("");
  if (!l.can.edit || l.moves.length === 0)
    return (
      <DrawerSection title="Stage">
        <p className="text-sm">
          {LEAD_STAGE_LABELS[l.stage]}
          {l.stage === "won" ? " — this family registered." : ""}
        </p>
      </DrawerSection>
    );
  return (
    <DrawerSection title="Stage">
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-full sm:w-56">
          <Bound
            field={{
              name: "to",
              label: "Move to",
              kind: "select",
              options: l.moves.map((s) => ({ id: s, label: LEAD_STAGE_LABELS[s] })),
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
                label: "Why was it lost?",
                kind: "select",
                options: LOST_REASONS.map((r) => ({ id: r, label: LOST_REASON_LABELS[r] })),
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
              `Moved to ${LEAD_STAGE_LABELS[to as LeadStage]}`,
            ).then((ok) => ok && setTo(""))
          }
        >
          Move
        </Button>
      </div>
    </DrawerSection>
  );
}

function TrialSection({ lead: l }: { lead: LeadView }) {
  const sessions = useTrialSessions(l.can.edit);
  const book = useBookTrial();
  const record = useRecordTrial();
  const [sessionId, setSessionId] = useState<string>("");
  const [outcome, setOutcome] = useState<string>("recommend");
  const t = l.trial && l.trial.status !== "cancelled" ? l.trial : null;
  const started = t ? Date.parse(t.session.startsAt) <= Date.now() : false;
  const bookable = (sessions.data ?? []).filter(
    (s) => !s.blocker && (!l.sportKey || s.sportKey === l.sportKey),
  );
  return (
    <DrawerSection
      action={
        <Link className="type-small text-link underline" to="/teams/trials">
          Trials in Teams
        </Link>
      }
      title="Trial"
    >
      {t ? (
        <DrawerFacts
          items={[
            { label: "Session", value: t.session.title },
            { label: "When", value: formatDateTime(t.session.startsAt) },
            { label: "Where", value: t.session.venue },
            {
              label: "Status",
              value: `${TRIAL_STATUS_LABELS[t.status]}${t.outcome ? ` · ${TRIAL_OUTCOME_LABELS[t.outcome]}` : ""}`,
            },
            ...(t.note ? [{ label: "Coach note", value: t.note, wide: true }] : []),
          ]}
        />
      ) : (
        <p className="type-small text-muted">No trial booked.</p>
      )}
      {l.can.edit && t && t.status === "booked" && started ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-full sm:w-56">
            <Bound
              field={{
                name: "outcome",
                label: "Outcome",
                kind: "select",
                options: Object.entries(TRIAL_OUTCOME_LABELS).map(([id, label]) => ({ id, label })),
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
                    bookingId: t.id as TrialBookingId,
                    attended: true,
                    outcome: outcome as TrialOutcome,
                  }),
                "Trial recorded as attended",
              )
            }
          >
            Attended
          </Button>
          <Button
            variant="ghost"
            onPress={() =>
              void runWithToast(
                () => record.mutateAsync({ bookingId: t.id as TrialBookingId, attended: false }),
                "Recorded as a no-show",
              )
            }
          >
            Didn&apos;t attend
          </Button>
        </div>
      ) : null}
      {l.can.edit && l.stage !== "won" && l.stage !== "lost" && (!t || t.status !== "attended") ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-full sm:w-72">
            <Bound
              field={{
                name: "session",
                label: t ? "Rebook on" : "Book a trial session",
                kind: "select",
                options: bookable.map((s) => ({
                  id: s.id,
                  label: `${s.title} · ${formatDateTime(s.startsAt)} (${s.capacity - s.booked} left)`,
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
                "Trial booked",
              ).then((ok) => ok && setSessionId(""))
            }
          >
            Book trial
          </Button>
        </div>
      ) : null}
    </DrawerSection>
  );
}

function ConsentSection({ lead: l }: { lead: LeadView }) {
  const update = useUpdateLead();
  if (!l.can.edit) return null;
  return (
    <DrawerSection title="Marketing consent">
      <p className="type-small text-muted">
        {l.consent.recordedAt
          ? `${l.consent.marketing ? "Given" : "Withdrawn"} ${formatDateTime(l.consent.recordedAt)}${l.consent.via ? ` (${l.consent.via.replace("_", " ")})` : ""}.`
          : "Never asked."}{" "}
        Record a change only when the family tells you — it&apos;s logged.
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
            l.consent.marketing ? "Consent withdrawal recorded" : "Marketing consent recorded",
          )
        }
      >
        {l.consent.marketing ? "Record withdrawal" : "Record consent"}
      </Button>
    </DrawerSection>
  );
}

// --- add a lead ------------------------------------------------------------------------------------

export function LeadCreateRoute() {
  return (
    <RouteDrawer ariaLabel="Add lead" size="md">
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
        label: withTrial || sessionId ? "Add lead and book trial" : "Add lead",
        form: id,
        isPending: create.isPending || book.isPending,
        access: { resource: "leads", action: "create" },
      }}
      subtitle={
        withTrial
          ? "Add the family and book their child's trial in one go."
          : "An enquiry before there's a registration: a walk-in, a call, a referral."
      }
      title={withTrial ? "Book a trial" : "Add lead"}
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
              setErrors({ session: "Pick a trial session" });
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
                setErrors({ "": `Lead added, but the trial wasn't booked: ${errorMessage(err)}` });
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
          field={{ name: "firstName", label: "First name", kind: "text", required: true }}
          value={v.firstName}
          onChange={set("firstName")}
        />
        <Bound
          error={errors["contact.lastName"]}
          field={{ name: "lastName", label: "Last name", kind: "text", required: true }}
          value={v.lastName}
          onChange={set("lastName")}
        />
        <Bound
          error={errors["contact.email"]}
          field={{ name: "email", label: "Email", kind: "email" }}
          value={v.email}
          onChange={set("email")}
        />
        <Bound
          error={errors["contact.phone"]}
          field={{ name: "phone", label: "Phone", kind: "phone" }}
          value={v.phone}
          onChange={set("phone")}
        />
        <Bound
          error={errors.source}
          field={{
            name: "source",
            label: "Where they came from",
            kind: "select",
            required: true,
            options: LEAD_SOURCES.map((s) => ({ id: s, label: LEAD_SOURCE_LABELS[s] })),
          }}
          value={v.source}
          onChange={set("source")}
        />
        <Bound
          error={errors.sourceDetail}
          field={{
            name: "sourceDetail",
            label: v.source === "referral" ? "Referred by" : "Detail (campaign, event)",
            kind: "text",
            required: v.source === "referral",
          }}
          value={v.sourceDetail}
          onChange={set("sourceDetail")}
        />
        <Bound
          error={errors["child.firstName"]}
          field={{ name: "childFirstName", label: "Child's first name", kind: "text" }}
          value={v.childFirstName}
          onChange={set("childFirstName")}
        />
        <Bound
          field={{ name: "childDob", label: "Child's date of birth", kind: "date" }}
          value={v.childDob}
          onChange={set("childDob")}
        />
        <Bound
          field={{
            name: "sportKey",
            label: "Programme",
            kind: "select",
            options: REGISTRY_SPORTS.map((k) => ({ id: k, label: sport(k).name })),
          }}
          value={v.sportKey || null}
          onChange={set("sportKey")}
        />
        <Bound
          field={{ name: "followUpOn", label: "Follow up on", kind: "date" }}
          value={v.followUpOn}
          onChange={set("followUpOn")}
        />
        <div className="sm:col-span-2">
          <Bound
            field={{
              name: "marketingConsent",
              label: "They agreed to marketing messages",
              kind: "switch",
              description:
                "Only if they said yes. Without it they get replies to their enquiry, never campaigns.",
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
              label: withTrial ? "Trial session" : "Book a trial (optional)",
              kind: "select",
              required: withTrial,
              options: (sessions.data ?? [])
                .filter((x) => !x.blocker && (!v.sportKey || x.sportKey === v.sportKey))
                .map((x) => ({
                  id: x.id,
                  label: `${x.title} · ${formatDateTime(x.startsAt)} (${x.capacity - x.booked} left)`,
                })),
            }}
            value={sessionId || null}
            onChange={(x) => setSessionId(typeof x === "string" ? x : "")}
          />
        </div>
        <div className="sm:col-span-2">
          <Bound
            field={{ name: "note", label: "Note", kind: "textarea" }}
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
