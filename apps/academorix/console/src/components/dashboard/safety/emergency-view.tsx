import { EmptyState } from "@/components/platform/empty-state";
import {
  type EmergencyBroadcastView,
  type EmergencyCandidate,
  type SentEmergencyBroadcastView,
} from "@academorix/api";
import {
  useCloseEmergencyBroadcast,
  useConfirmEmergencyReached,
  useDiscardEmergencyBroadcast,
  useEmergencyBroadcast,
  useEmergencyBroadcasts,
  useEmergencyCandidates,
  useResendEmergencyBroadcast,
  useSendEmergencyBroadcast,
} from "@academorix/api/react";
import {
  EMERGENCY_KIND_LABELS,
  validateBroadcast,
  type EmergencyKind,
  type EmergencyRecipient,
  type Id,
} from "@academorix/domain";
import {
  BellSlash,
  ChevronRight,
  CircleCheck,
  Clock,
  Handset,
  Megaphone,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Card, Checkbox } from "@heroui/react";
import { notify } from "@/components/platform/notify";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ConfirmDialog, ResourcePageHeader, errorMessage } from "../crud";
import { useT } from "@/components/i18n/i18n";
import { DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatTimeRange } from "../format";
import { ErrorNote, RowsSkeleton } from "../ui";
import {
  alertNotSent,
  alertState,
  allReachedTicked,
  closeNeedsReached,
  handoffState,
  notDelivered,
  notDeliveredReasonKey,
  rollCallGroups,
  sentToast,
} from "./emergency-model";
import { ProgressMeter, ToneChip, formatWhen, useSafetyLabels } from "./kit";
import { fieldHelp } from "../help/registry";
import { Notice } from "@/components/platform";
type Translate = ReturnType<typeof useT>;

/** After an alert went out (a send or "Send again"): the toast, or the sessions left as they were. */
function announceSent(t: Translate, b: SentEmergencyBroadcastView) {
  // Told so far, of everyone: the rest are still being handed off while it reads "Sending".
  const recipients =
    b.handoffCompletedAt === null
      ? t("console.care.safety.emergency.sendingCount", {
          sent: b.handedOff,
          total: b.recipients.length,
        })
      : t("console.care.safety.emergency.recipientCount", { count: b.recipients.length });
  // The alert always goes out first; sessions the server left as they were (none are cancelled
  // while the academy has no active plan) are a warning, never "cancelled"; "sessions cancelled"
  // only for sessions it really cancelled.
  const toast = sentToast(b);
  if (b.cancelPending)
    notify.warning(t("console.care.safety.emergency.cancelPending"), { description: recipients });
  else if (toast.kind === "success")
    notify.success(t("console.care.safety.emergency.alertSent"), {
      description: `${recipients}${toast.sessionsCancelled ? ` · ${t("console.care.safety.emergency.sessionsCancelledCount", { count: toast.sessionsCancelled })}` : ""}`,
    });
  else
    notify.warning(
      t("console.care.safety.emergency.sessionsNotCancelled", { count: toast.count }),
      { description: `${recipients} · ${t(toast.reasonKey)}` },
    );
  // The rest couldn't be queued: say so, the alert keeps "Send to the rest".
  if (b.restQueued === false) notify.warning(t("console.care.safety.emergency.restNotQueued"));
}

/** The alert itself didn't go out: a danger toast; the stored alert waits as "Not sent". */
function announceNotSent(t: Translate, replay: boolean) {
  notify.danger(
    t("console.care.safety.emergency.alertNotSent"),
    replay ? { description: t("console.care.safety.emergency.alertNotSentReplay") } : undefined,
  );
}

/*
 * Emergency broadcasts:
 *   /health/emergency                 open alerts first, then past ones — roll-calls tick live
 *   /health/emergency/new             composer (focus flow): alert → sessions → review → send
 *   /health/emergency/:broadcastId    roll-call drawer: need help first, then pending, then safe
 * Reads poll every 5s while mounted, so acknowledgements arrive without a refresh.
 */

const MESSAGE_MAX = 500;

function RollCallSummary({ b }: { b: EmergencyBroadcastView }) {
  const t = useT();
  const r = b.rollCall;
  return (
    <div className="space-y-1.5">
      <p aria-live="polite" className="flex flex-wrap items-baseline gap-x-2 type-small">
        <span className="type-data font-semibold">
          {r.acknowledged} / {r.total}
        </span>
        <span className="text-muted">{t("console.care.safety.emergency.acknowledged")}</span>
        {r.needHelp ? (
          <span className="inline-flex items-center gap-1 font-semibold text-danger">
            <TriangleExclamation aria-hidden className="size-3.5" />
            {t("console.care.safety.emergency.needHelpCount", { count: r.needHelp })}
          </span>
        ) : null}
        {r.notDelivered ? (
          // ACA-2251: people the alert could not reach (staff phone them); icon and words.
          <span className="inline-flex items-center gap-1 font-semibold text-warning">
            <BellSlash aria-hidden className="size-3.5" />
            {t("console.care.safety.emergency.notDeliveredCount", { count: r.notDelivered })}
          </span>
        ) : null}
      </p>
      <ProgressMeter
        label={t("console.care.safety.emergency.rollCallOf", { title: b.title })}
        tone={r.acknowledged === r.total ? "success" : "mark"}
        total={r.total}
        value={r.acknowledged}
        valueText={t("console.care.safety.emergency.acknowledgedOf", {
          acknowledged: r.acknowledged,
          total: r.total,
        })}
      />
    </div>
  );
}

export function EmergencyView() {
  const t = useT();
  const q = useEmergencyBroadcasts();
  const navigate = useNavigate();
  const open = (q.data ?? []).filter((b) => !b.closedAt);
  const past = (q.data ?? []).filter((b) => b.closedAt);

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={q.data?.length}
        description={t("console.care.safety.emergency.description")}
        module="M11"
        primary={{
          label: t("console.care.safety.emergency.newAlert"),
          onPress: () => void navigate("new"),
          module: "M11",
        }}
        status="live"
        title={t("console.care.safety.emergency.title")}
      />
      {q.isError ? (
        <Card>
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </Card>
      ) : q.isPending ? (
        <Card className="p-4">
          <RowsSkeleton label={t("console.care.safety.emergency.loadingAlerts")} rows={4} />
        </Card>
      ) : q.data.length === 0 ? (
        <Card>
          <EmptyState
            title={t("console.care.safety.emergency.noAlerts")}
            why={t("console.care.safety.emergency.noAlertsHint")}
          />
        </Card>
      ) : (
        <>
          <section aria-label={t("console.care.safety.emergency.openAlerts")} className="space-y-3">
            <h2 className="type-h3">{t("console.care.safety.emergency.open")}</h2>
            {open.length === 0 ? (
              <p className="type-small text-muted">
                {t("console.care.safety.emergency.noOpenAlerts")}
              </p>
            ) : (
              <ul className="space-y-3">
                {open.map((b) => (
                  <BroadcastCard key={b.id} b={b} />
                ))}
              </ul>
            )}
          </section>
          {past.length ? (
            <section
              aria-label={t("console.care.safety.emergency.pastAlerts")}
              className="space-y-3"
            >
              <h2 className="type-h3">{t("console.care.safety.emergency.past")}</h2>
              <ul className="space-y-3">
                {past.map((b) => (
                  <BroadcastCard key={b.id} b={b} />
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

function BroadcastCard({ b }: { b: EmergencyBroadcastView }) {
  const t = useT();
  const labels = useSafetyLabels();
  return (
    <li>
      <Link
        aria-label={`${b.title} — ${t("console.care.safety.emergency.acknowledgedOf", {
          acknowledged: b.rollCall.acknowledged,
          total: b.rollCall.total,
        })}${b.closedAt ? `, ${t("console.care.safety.emergency.closedLower")}` : ""}`}
        className="block rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        to={b.id}
      >
        <Card className="gap-3 p-4 hover:bg-surface-row-hover">
          <div className="flex flex-wrap items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2">
                <span className="type-h3">{b.title}</span>
                <StateChip b={b} />
                <span className="type-small text-muted">{labels.emergencyKind(b.kind)}</span>
              </p>
              <p className="type-small mt-0.5 text-muted">
                {t("console.care.safety.emergency.sentBy", { name: b.sentByName })} ·{" "}
                {formatWhen(b.sentAt)} ·{" "}
                {t("console.care.safety.emergency.sessionCount", { count: b.sessions.length })}
              </p>
            </div>
            <ChevronRight
              aria-hidden
              className="mt-1 size-4 shrink-0 text-muted rtl:-scale-x-100"
            />
          </div>
          {alertState(b) === "not_sent" ? (
            <p className="type-small text-warning">
              {t("console.care.safety.emergency.notSentHint")}
            </p>
          ) : alertState(b) === "discarded" ? null : (
            <>
              {alertState(b) === "sending" ? (
                <p className="type-small text-warning">
                  {t("console.care.safety.emergency.sendingHint", {
                    sent: b.handedOff,
                    total: b.recipients.length,
                  })}
                </p>
              ) : null}
              <RollCallSummary b={b} />
            </>
          )}
        </Card>
      </Link>
    </li>
  );
}

/** The alert's state as a chip with an icon and words (never colour alone). */
function StateChip({ b, long = false }: { b: EmergencyBroadcastView; long?: boolean }) {
  const t = useT();
  const state = alertState(b);
  if (state === "not_sent")
    return (
      <ToneChip
        icon={TriangleExclamation}
        label={t("console.care.safety.emergency.notSent")}
        tone="warning"
      />
    );
  if (state === "sending")
    return (
      <ToneChip
        icon={Clock}
        label={t("console.care.safety.emergency.sendingCount", {
          sent: b.handedOff,
          total: b.recipients.length,
        })}
        tone="warning"
      />
    );
  if (state === "discarded")
    return (
      <ToneChip
        icon={CircleCheck}
        label={t("console.care.safety.emergency.discarded")}
        tone="default"
      />
    );
  if (state === "closed")
    return (
      <ToneChip
        icon={CircleCheck}
        label={
          // Closed before everyone was told: say how far it got.
          b.notifiedAt && b.handoffCompletedAt === null
            ? t("console.care.safety.emergency.closedPartial", {
                sent: b.handedOff,
                total: b.recipients.length,
              })
            : long && b.closedAt
              ? t("console.care.safety.emergency.closedAt", { when: formatWhen(b.closedAt) })
              : t("console.care.safety.emergency.closed")
        }
        tone="default"
      />
    );
  return (
    <ToneChip
      icon={Megaphone}
      label={
        long ? t("console.care.safety.emergency.openLive") : t("console.care.safety.emergency.open")
      }
      tone="danger"
    />
  );
}

// --- composer ---------------------------------------------------------------------------

type BroadcastValues = {
  kind: string | null;
  title: string;
  message: string;
  eventIds: readonly string[];
  cancelSessions: boolean;
};

const sessionLabel = (t: Translate, c: EmergencyCandidate) =>
  `${c.session.title} · ${c.session.teamName} · ${formatWhen(c.session.startsAt).split(" · ")[0]} ${formatTimeRange(c.session.startsAt, c.session.endsAt)} — ${t("console.care.safety.emergency.recipientCount", { count: c.recipients })}`;

const recipientsOf = (ids: readonly string[], data: readonly EmergencyCandidate[]) =>
  data.filter((c) => ids.includes(c.session.id)).reduce((n, c) => n + c.recipients, 0);

const broadcastFlow = (t: Translate, labels: ReturnType<typeof useSafetyLabels>) =>
  defineCreateFlow<BroadcastValues, readonly EmergencyCandidate[]>({
    id: "safety.emergency-broadcast",
    resource: "emergency-broadcasts",
    tier: "focus",
    module: "M11",
    title: t("console.care.safety.emergency.flowTitle"),
    description: t("console.care.safety.emergency.flowDescription"),
    submitLabel: t("console.care.safety.emergency.sendAlert"),
    review: true,
    draft: false,
    initialValues: () => ({
      kind: "weather",
      title: "",
      message: "",
      eventIds: [],
      cancelSessions: false,
    }),
    steps: [
      {
        id: "alert",
        title: t("console.care.safety.emergency.stepAlert"),
        description: t("console.care.safety.emergency.stepAlertDescription"),
        fields: (_d, v) => [
          {
            kind: "select",
            name: "kind",
            label: t("console.care.safety.emergency.kind"),
            required: true,
            options: (Object.keys(EMERGENCY_KIND_LABELS) as EmergencyKind[]).map((id) => ({
              id,
              label: labels.emergencyKind(id),
            })),
          },
          {
            kind: "text",
            name: "title",
            label: t("console.care.safety.emergency.titleField"),
            required: true,
            placeholder: t("console.care.safety.emergency.titlePlaceholder"),
            validate: (x) =>
              typeof x === "string" && x.trim().length < 4
                ? t("console.care.safety.emergency.titleError")
                : null,
          },
          {
            kind: "textarea",
            name: "message",
            label: t("console.care.safety.emergency.message"),
            required: true,
            description: t("console.care.safety.emergency.messageCounter", {
              length: v.message.length,
              max: MESSAGE_MAX,
            }),
            validate: (x) => {
              const s = typeof x === "string" ? x : "";
              if (s.trim().length < 10)
                return t("console.care.safety.emergency.stepAlertDescriptionError");
              if (s.length > MESSAGE_MAX)
                return t("console.care.safety.emergency.messageTooLong", { max: MESSAGE_MAX });
              return null;
            },
          },
        ],
      },
      {
        id: "sessions",
        title: t("console.care.safety.emergency.stepSessions"),
        description: t("console.care.safety.emergency.stepSessionsDescription"),
        fields: (d) => [
          {
            kind: "multiselect",
            name: "eventIds",
            label: t("console.care.safety.emergency.affectedSessions"),
            required: true,
            options: d.map((c) => ({ id: c.session.id, label: sessionLabel(t, c) })),
          },
          {
            kind: "switch",
            name: "cancelSessions",
            help: fieldHelp("emergency", "cancelSessions"),
            label: t("console.care.safety.emergency.alsoCancel"),
            description: t("console.care.safety.emergency.alsoCancelHint"),
          },
        ],
        render: ({ values, data }) =>
          data.length === 0 ? (
            <p className="type-small text-muted">{t("console.care.safety.emergency.noSessions")}</p>
          ) : (
            <Notice kind="info">
              {t("console.care.safety.emergency.upTo")}{" "}
              <strong className="type-data">{recipientsOf(values.eventIds, data)}</strong>{" "}
              {t("console.care.safety.emergency.recipientsAcross", {
                count: recipientsOf(values.eventIds, data),
                sessions: values.eventIds.length,
              })}
            </Notice>
          ),
        validate: (v, d) => {
          const why = validateBroadcast({
            title: v.title,
            message: v.message,
            recipientCount: recipientsOf(v.eventIds, d),
          });
          return why ? { eventIds: why } : ({} as Record<string, string>);
        },
        summarize: (v, d) => [
          {
            label: t("console.care.safety.emergency.recipients"),
            value: (
              <span className="type-data">
                {t("console.care.safety.emergency.upToCount", {
                  count: recipientsOf(v.eventIds, d),
                })}
              </span>
            ),
          },
        ],
      },
    ],
  });

export function EmergencyCreateRoute() {
  const t = useT();
  const labels = useSafetyLabels();
  const flow = useMemo(() => broadcastFlow(t, labels), [t, labels]);
  const candidates = useEmergencyCandidates();
  const send = useSendEmergencyBroadcast();
  return (
    <CreateFlow
      data={candidates.data}
      flow={flow}
      onSubmit={async (v, { idempotencyKey }) => {
        const b = await send
          .mutateAsync({
            idempotencyKey,
            kind: v.kind as EmergencyKind,
            title: v.title.trim(),
            message: v.message.trim(),
            eventIds: v.eventIds as Id<"event">[],
            cancelSessions: v.cancelSessions,
          })
          .catch((e: unknown) => {
            // The alert itself didn't go out: say so loudly; the form stays for a retry, which
            // sends the stored alert (so edits made now don't apply to it).
            if (alertNotSent(e)) announceNotSent(t, true);
            throw e;
          });
        announceSent(t, b);
        return { to: `/health/emergency/${b.id}` };
      }}
    />
  );
}

// --- roll-call --------------------------------------------------------------------------

export function EmergencyRollCallRoute() {
  const t = useT();
  const { broadcastId } = useParams();
  return (
    <RouteDrawer kind="roll-call" ariaLabel={t("console.care.safety.emergency.rollCall")} size="lg">
      <RollCall id={broadcastId ?? null} />
    </RouteDrawer>
  );
}

function RecipientList({
  items,
  empty,
  label,
}: {
  items: readonly EmergencyRecipient[];
  empty: string;
  label: string;
}) {
  const t = useT();
  if (items.length === 0) return <p className="type-small text-muted">{empty}</p>;
  return (
    <ul
      aria-label={label}
      className="divide-y divide-separator rounded-surface border border-separator"
    >
      {items.map((r) => {
        // ACA-2251: not delivered (and why), or reached another way (and by whom).
        const undelivered = r.delivery === "not_delivered";
        const reached = r.ack?.status === "reached";
        const Icon = undelivered
          ? BellSlash
          : !r.ack
            ? Clock
            : r.ack.status === "need_help"
              ? TriangleExclamation
              : reached
                ? Handset
                : CircleCheck;
        const word = undelivered
          ? t("console.care.safety.emergency.notDelivered")
          : !r.ack
            ? t("console.care.safety.emergency.waiting")
            : r.ack.status === "need_help"
              ? t("console.care.safety.emergency.needsHelp")
              : reached
                ? t("console.care.safety.emergency.reachedOtherwise")
                : t("console.care.safety.emergency.safe");
        return (
          <li
            key={r.userId}
            className="flex min-h-14 flex-wrap items-start gap-x-3 gap-y-1 px-3 py-3"
          >
            <span className="min-w-0 flex-1">
              <span className="block type-body font-medium">{r.name}</span>
              <span className="type-small block text-muted capitalize">{r.role}</span>
              {r.ack?.note ? <span className="mt-0.5 block type-small">“{r.ack.note}”</span> : null}
            </span>
            <span
              className={`type-small inline-flex flex-wrap items-center gap-1.5 font-semibold ${r.ack?.status === "need_help" ? "text-danger" : undelivered ? "text-warning" : "text-muted"}`}
            >
              <Icon aria-hidden className="size-4" />
              {word}
              {undelivered ? (
                <span className="font-normal text-muted">
                  {" "}
                  · {t(notDeliveredReasonKey(r.deliveryReason))}
                </span>
              ) : null}
              {r.ack ? (
                <span className="font-normal text-muted"> · {formatWhen(r.ack.at)}</span>
              ) : null}
              {reached && r.ack?.byName ? (
                <span className="font-normal text-muted">
                  {" "}
                  · {t("console.care.safety.emergency.reachedBy", { name: r.ack.byName })}
                </span>
              ) : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The close confirmation's list (ACA-2251): everyone the alert could not reach, each with a
 * "Reached another way" tick and why it did not arrive. Close stays disabled until all are ticked.
 */
function ReachedChecklist({
  people,
  ticked,
  onChange,
}: {
  people: readonly EmergencyRecipient[];
  ticked: ReadonlySet<string>;
  onChange: (userId: string, on: boolean) => void;
}) {
  const t = useT();
  const done = people.filter((r) => ticked.has(r.userId)).length;
  return (
    <div className="space-y-3">
      <p>{t("console.care.safety.emergency.closeUndeliveredBody", { count: people.length })}</p>
      <ul
        aria-label={t("console.care.safety.emergency.notDelivered")}
        className="max-h-72 space-y-1 overflow-y-auto"
      >
        {people.map((r) => (
          <li key={r.userId}>
            <Checkbox isSelected={ticked.has(r.userId)} onChange={(on) => onChange(r.userId, on)}>
              <Checkbox.Content>
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <span className="type-small">
                  <span className="block font-medium text-foreground">{r.name}</span>
                  <span className="block text-muted">
                    {t(notDeliveredReasonKey(r.deliveryReason))} ·{" "}
                    {t("console.care.safety.emergency.reachedOtherwise")}
                  </span>
                </span>
              </Checkbox.Content>
            </Checkbox>
          </li>
        ))}
      </ul>
      <p aria-live="polite" className="type-data">
        {t("console.care.safety.emergency.reachedTickedCount", {
          ticked: done,
          total: people.length,
        })}
      </p>
    </div>
  );
}

/** The hand-off of the alert to everyone it was sent to, as the server reports it. */
function HandoffSection({ b }: { b: EmergencyBroadcastView }) {
  const t = useT();
  const state = handoffState(b);
  const Icon =
    state === "done" ? CircleCheck : state === "in_progress" ? Clock : TriangleExclamation;
  const text =
    state === "done"
      ? t("console.care.safety.emergency.handoffDone", { count: b.recipients.length })
      : state === "in_progress"
        ? t("console.care.safety.emergency.handoffProgress", {
            sent: b.handedOff,
            total: b.recipients.length,
          })
        : t("console.care.safety.emergency.handoffNone");
  return (
    <DrawerSection title={t("console.care.safety.emergency.handoff")}>
      <p aria-live="polite" className="flex items-center gap-2 type-body">
        <Icon aria-hidden className="size-5 shrink-0" />
        {text}
      </p>
    </DrawerSection>
  );
}

function RollCall({ id }: { id: string | null }) {
  const t = useT();
  const labels = useSafetyLabels();
  const q = useEmergencyBroadcast(id);
  const close = useCloseEmergencyBroadcast();
  const confirmReached = useConfirmEmergencyReached();
  const resend = useResendEmergencyBroadcast();
  const discard = useDiscardEmergencyBroadcast();
  const [confirm, setConfirm] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // ACA-2251: who staff ticked "reached another way" in the close confirmation.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());

  const groups = useMemo(() => rollCallGroups(q.data?.recipients ?? []), [q.data]);
  const undelivered = useMemo(() => notDelivered(q.data?.recipients ?? []), [q.data]);

  if (q.isError)
    return (
      <ResourceDrawer
        cancelLabel={t("console.care.safety.emergency.close")}
        title={t("console.care.safety.emergency.rollCall")}
      >
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  const b = q.data;
  if (!b)
    return (
      <ResourceDrawer
        cancelLabel={t("console.care.safety.emergency.close")}
        title={t("console.care.safety.emergency.rollCall")}
      >
        <RowsSkeleton label={t("console.care.safety.emergency.loadingRollCall")} rows={6} />
      </ResourceDrawer>
    );
  const state = alertState(b);
  // Nobody was told about an unsent or discarded alert: no roll-call groups to show.
  const told = state === "sent" || state === "sending" || state === "closed";

  return (
    <>
      <ResourceDrawer
        cancelLabel={t("console.care.safety.emergency.close")}
        meta={
          <>
            <StateChip b={b} long />
            <span className="type-small text-muted">{labels.emergencyKind(b.kind)}</span>
          </>
        }
        primary={
          state === "not_sent" || state === "sending"
            ? {
                label:
                  state === "sending"
                    ? t("console.care.safety.emergency.sendToRest")
                    : t("console.care.safety.emergency.sendAgain"),
                isPending: resend.isPending,
                onPress: () => {
                  resend
                    .mutateAsync({ id: b.id })
                    .then((sent) => announceSent(t, sent))
                    .catch((e: unknown) => {
                      if (alertNotSent(e)) announceNotSent(t, false);
                      else notify.apiError(e);
                    });
                },
                access: { resource: "emergency-broadcasts", action: "edit" },
              }
            : state === "sent"
              ? {
                  label: t("console.care.safety.emergency.closeAlert"),
                  onPress: () => setConfirm(true),
                  access: { resource: "emergency-broadcasts", action: "edit" },
                }
              : undefined
        }
        secondary={
          state === "not_sent"
            ? [
                {
                  label: t("console.care.safety.emergency.discard"),
                  variant: "danger-soft",
                  onPress: () => setConfirmDiscard(true),
                  access: { resource: "emergency-broadcasts", action: "edit" },
                },
              ]
            : b.cancelPending
              ? [
                  {
                    // Only offer a retry when no other run holds the cancel lease.
                    label: b.cancelRunning
                      ? t("console.care.safety.emergency.cancelRunning")
                      : t("console.care.safety.emergency.cancelSessionsNow"),
                    isDisabled: b.cancelRunning,
                    isPending: resend.isPending,
                    onPress: () => {
                      resend
                        .mutateAsync({ id: b.id })
                        .then((sent) => announceSent(t, sent))
                        .catch((e: unknown) => notify.apiError(e));
                    },
                    access: { resource: "emergency-broadcasts", action: "edit" },
                  },
                ]
              : undefined
        }
        subtitle={`${t("console.care.safety.emergency.sentBy", { name: b.sentByName })} · ${formatWhen(b.sentAt)}`}
        title={b.title}
      >
        <div className="space-y-6">
          <p className="max-w-prose type-body whitespace-pre-line">{b.message}</p>
          {state === "not_sent" ? (
            <p className="max-w-prose type-small text-warning">
              {t("console.care.safety.emergency.notSentHint")}
            </p>
          ) : null}
          {state === "sending" ? (
            <p className="max-w-prose type-small text-warning">
              {t("console.care.safety.emergency.sendingHint", {
                sent: b.handedOff,
                total: b.recipients.length,
              })}
            </p>
          ) : null}
          {told ? <RollCallSummary b={b} /> : null}
          <HandoffSection b={b} />
          {told ? (
            <>
              <DrawerSection
                title={`${t("console.care.safety.emergency.needHelp")} (${groups.help.length})`}
              >
                {groups.help.length ? (
                  <div className="rounded-surface border border-danger/50 bg-danger-soft/40 p-1">
                    <RecipientList
                      empty=""
                      items={groups.help}
                      label={t("console.care.safety.emergency.needHelp")}
                    />
                  </div>
                ) : (
                  <p className="type-small text-muted">
                    {t("console.care.safety.emergency.nobodyHelp")}
                  </p>
                )}
              </DrawerSection>
              <DrawerSection
                title={`${t("console.care.safety.emergency.waiting")} (${groups.pending.length})`}
              >
                <RecipientList
                  empty={t("console.care.safety.emergency.everyoneAnswered")}
                  items={groups.pending}
                  label={t("console.care.safety.emergency.waiting")}
                />
              </DrawerSection>
              <DrawerSection
                title={`${t("console.care.safety.emergency.safe")} (${groups.safe.length})`}
              >
                <RecipientList
                  empty={t("console.care.safety.emergency.noOneYet")}
                  items={groups.safe}
                  label={t("console.care.safety.emergency.safe")}
                />
              </DrawerSection>
              {groups.reached.length ? (
                <DrawerSection
                  title={`${t("console.care.safety.emergency.reachedOtherwise")} (${groups.reached.length})`}
                >
                  <RecipientList
                    empty=""
                    items={groups.reached}
                    label={t("console.care.safety.emergency.reachedOtherwise")}
                  />
                </DrawerSection>
              ) : null}
            </>
          ) : null}
          <DrawerSection
            title={`${t("console.care.safety.emergency.stepSessions")} (${b.sessions.length})`}
          >
            <ul className="space-y-1 type-small">
              {b.sessions.map((s) => (
                <li key={s.id}>
                  {s.title} · {s.teamName}{" "}
                  <span className="text-muted">
                    · {formatWhen(s.startsAt)} · {s.venue}
                  </span>
                </li>
              ))}
            </ul>
          </DrawerSection>
        </div>
      </ResourceDrawer>
      <ConfirmDialog
        isOpen={confirm}
        spec={{
          title: t("console.care.safety.emergency.closeTitle"),
          // ACA-2251: anyone the alert could not reach is ticked "reached another way" first; the
          // tick is their acknowledgement (recorded with the closer's name), then Close.
          body: undelivered.length ? (
            <ReachedChecklist
              people={undelivered}
              ticked={ticked}
              onChange={(userId, on) =>
                setTicked((prev) => {
                  const next = new Set(prev);
                  if (on) next.add(userId);
                  else next.delete(userId);
                  return next;
                })
              }
            />
          ) : (
            t("console.care.safety.emergency.closeBody", {
              count: b.rollCall.total - b.rollCall.acknowledged,
            })
          ),
          confirmLabel: t("console.care.safety.emergency.closeAlert"),
          confirmDisabled: !allReachedTicked(undelivered, ticked),
          tone: "default",
        }}
        onConfirm={async () => {
          try {
            const reachedIds = undelivered.filter((r) => ticked.has(r.userId)).map((r) => r.userId);
            if (reachedIds.length)
              await confirmReached.mutateAsync({ id: b.id, userIds: reachedIds });
            await close.mutateAsync({ id: b.id });
            setTicked(new Set());
            notify.success(t("console.care.safety.emergency.alertClosed"));
          } catch (e) {
            notify.danger(t("console.care.safety.emergency.closeFailed"), {
              description: closeNeedsReached(e)
                ? t("console.care.safety.emergency.closeNeedsReached")
                : errorMessage(e),
            });
          }
        }}
        onOpenChange={(open) => {
          setConfirm(open);
          if (!open) setTicked(new Set());
        }}
      />
      <ConfirmDialog
        isOpen={confirmDiscard}
        spec={{
          title: t("console.care.safety.emergency.discardTitle"),
          body: t("console.care.safety.emergency.discardBody"),
          confirmLabel: t("console.care.safety.emergency.discard"),
          tone: "danger",
        }}
        onConfirm={async () => {
          try {
            await discard.mutateAsync({ id: b.id });
            notify.success(t("console.care.safety.emergency.alertDiscarded"));
          } catch (e) {
            notify.apiError(e);
          }
        }}
        onOpenChange={setConfirmDiscard}
      />
    </>
  );
}
