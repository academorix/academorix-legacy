import type { EmergencyBroadcastView, EmergencyCandidate } from "@academorix/api";
import {
  useCloseEmergencyBroadcast,
  useEmergencyBroadcast,
  useEmergencyBroadcasts,
  useEmergencyCandidates,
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
  ChevronRight,
  CircleCheck,
  Clock,
  Megaphone,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Card, toast } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { ConfirmDialog, ResourcePageHeader, errorMessage } from "../crud";
import { DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatTimeRange } from "../format";
import { EmptyNote, ErrorNote, RowsSkeleton } from "../ui";
import { ProgressMeter, ToneChip, formatWhen } from "./kit";

/*
 * Emergency broadcasts:
 *   /health/emergency                 open alerts first, then past ones — roll-calls tick live
 *   /health/emergency/new             composer (focus flow): alert → sessions → review → send
 *   /health/emergency/:broadcastId    roll-call drawer: need help first, then pending, then safe
 * Reads poll every 5s while mounted, so acknowledgements arrive without a refresh.
 */

const MESSAGE_MAX = 500;

function RollCallSummary({ b }: { b: EmergencyBroadcastView }) {
  const r = b.rollCall;
  return (
    <div className="space-y-1.5">
      <p aria-live="polite" className="flex flex-wrap items-baseline gap-x-2 text-sm">
        <span className="type-data font-semibold">
          {r.acknowledged} / {r.total}
        </span>
        <span className="text-muted">acknowledged</span>
        {r.needHelp ? (
          <span className="inline-flex items-center gap-1 font-semibold text-danger">
            <TriangleExclamation aria-hidden className="size-3.5" />
            {r.needHelp} need help
          </span>
        ) : null}
      </p>
      <ProgressMeter
        label={`${b.title} roll-call`}
        tone={r.acknowledged === r.total ? "success" : "mark"}
        total={r.total}
        value={r.acknowledged}
        valueText={`${r.acknowledged} of ${r.total} acknowledged`}
      />
    </div>
  );
}

export function EmergencyView() {
  const q = useEmergencyBroadcasts();
  const navigate = useNavigate();
  const open = (q.data ?? []).filter((b) => !b.closedAt);
  const past = (q.data ?? []).filter((b) => b.closedAt);

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={q.data?.length}
        description="Weather, lightning, facility or security alerts to everyone at the affected sessions. Every recipient confirms they're safe — or that they need help."
        module="M11"
        primary={{ label: "New alert", onPress: () => void navigate("new"), module: "M11" }}
        status="live"
        title="Emergency alerts"
      />
      {q.isError ? (
        <Card>
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </Card>
      ) : q.isPending ? (
        <Card className="p-4">
          <RowsSkeleton label="Loading alerts" rows={4} />
        </Card>
      ) : q.data.length === 0 ? (
        <Card>
          <EmptyNote title="No alerts sent">
            Send one when weather or a facility problem affects today&apos;s sessions.
          </EmptyNote>
        </Card>
      ) : (
        <>
          <section aria-label="Open alerts" className="space-y-3">
            <h2 className="type-h3">Open</h2>
            {open.length === 0 ? (
              <p className="type-small text-muted">No open alerts.</p>
            ) : (
              <ul className="space-y-3">
                {open.map((b) => (
                  <BroadcastCard key={b.id} b={b} />
                ))}
              </ul>
            )}
          </section>
          {past.length ? (
            <section aria-label="Past alerts" className="space-y-3">
              <h2 className="type-h3">Past</h2>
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
  return (
    <li>
      <Link
        aria-label={`${b.title} — ${b.rollCall.acknowledged} of ${b.rollCall.total} acknowledged${b.closedAt ? ", closed" : ""}`}
        className="block rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        to={b.id}
      >
        <Card className="gap-3 p-4 hover:bg-surface-secondary">
          <div className="flex flex-wrap items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2">
                <span className="type-h3">{b.title}</span>
                <ToneChip
                  icon={b.closedAt ? CircleCheck : Megaphone}
                  label={b.closedAt ? "Closed" : "Open"}
                  tone={b.closedAt ? "default" : "danger"}
                />
                <span className="type-small text-muted">{EMERGENCY_KIND_LABELS[b.kind]}</span>
              </p>
              <p className="type-small mt-0.5 text-muted">
                Sent by {b.sentByName} · {formatWhen(b.sentAt)} · {b.sessions.length}{" "}
                {b.sessions.length === 1 ? "session" : "sessions"}
              </p>
            </div>
            <ChevronRight
              aria-hidden
              className="mt-1 size-4 shrink-0 text-muted rtl:-scale-x-100"
            />
          </div>
          <RollCallSummary b={b} />
        </Card>
      </Link>
    </li>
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

const sessionLabel = (c: EmergencyCandidate) =>
  `${c.session.title} · ${c.session.teamName} · ${formatWhen(c.session.startsAt).split(" · ")[0]} ${formatTimeRange(c.session.startsAt, c.session.endsAt)} — ${c.recipients} ${c.recipients === 1 ? "recipient" : "recipients"}`;

const recipientsOf = (ids: readonly string[], data: readonly EmergencyCandidate[]) =>
  data.filter((c) => ids.includes(c.session.id)).reduce((n, c) => n + c.recipients, 0);

const broadcastFlow = defineCreateFlow<BroadcastValues, readonly EmergencyCandidate[]>({
  id: "safety.emergency-broadcast",
  resource: "emergency-broadcasts",
  tier: "focus",
  module: "M11",
  title: "New emergency alert",
  description:
    "Goes out as a push to guardians and staff at the chosen sessions; each must acknowledge.",
  submitLabel: "Send alert",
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
      title: "Alert",
      description: "Say what's happening and what families should do.",
      fields: (_d, v) => [
        {
          kind: "select",
          name: "kind",
          label: "Kind",
          required: true,
          options: Object.entries(EMERGENCY_KIND_LABELS).map(([id, label]) => ({ id, label })),
        },
        {
          kind: "text",
          name: "title",
          label: "Title",
          required: true,
          placeholder: "e.g. Lightning — all outdoor sessions stopped",
          validate: (x) =>
            typeof x === "string" && x.trim().length < 4 ? "Give the alert a short title" : null,
        },
        {
          kind: "textarea",
          name: "message",
          label: "Message",
          required: true,
          description: `${v.message.length} / ${MESSAGE_MAX} characters — it goes out as a push.`,
          validate: (x) => {
            const s = typeof x === "string" ? x : "";
            if (s.trim().length < 10) return "Say what's happening and what families should do";
            if (s.length > MESSAGE_MAX) return `Keep it under ${MESSAGE_MAX} characters`;
            return null;
          },
        },
      ],
    },
    {
      id: "sessions",
      title: "Sessions",
      description: "Everyone at these sessions — guardians and staff — receives the alert.",
      fields: (d) => [
        {
          kind: "multiselect",
          name: "eventIds",
          label: "Affected sessions",
          required: true,
          options: d.map((c) => ({ id: c.session.id, label: sessionLabel(c) })),
        },
        {
          kind: "switch",
          name: "cancelSessions",
          label: "Also cancel these sessions",
          description: "The alert title is recorded as the cancellation reason.",
        },
      ],
      render: ({ values, data }) =>
        data.length === 0 ? (
          <p className="type-small text-muted">No sessions in the next two days.</p>
        ) : (
          <p aria-live="polite" className="type-small rounded-md bg-surface-secondary px-3 py-2">
            Up to <strong className="type-data">{recipientsOf(values.eventIds, data)}</strong>{" "}
            recipients across {values.eventIds.length}{" "}
            {values.eventIds.length === 1 ? "session" : "sessions"}.
          </p>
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
          label: "Recipients",
          value: <span className="type-data">Up to {recipientsOf(v.eventIds, d)}</span>,
        },
      ],
    },
  ],
});

export function EmergencyCreateRoute() {
  const candidates = useEmergencyCandidates();
  const send = useSendEmergencyBroadcast();
  return (
    <CreateFlow
      data={candidates.data}
      flow={broadcastFlow}
      onSubmit={async (v) => {
        const b = await send.mutateAsync({
          kind: v.kind as EmergencyKind,
          title: v.title.trim(),
          message: v.message.trim(),
          eventIds: v.eventIds as Id<"event">[],
          cancelSessions: v.cancelSessions,
        });
        toast.success("Alert sent", {
          description: `${b.rollCall.total} recipients${v.cancelSessions ? " · sessions cancelled" : ""}`,
        });
        return { to: `/health/emergency/${b.id}` };
      }}
    />
  );
}

// --- roll-call --------------------------------------------------------------------------

export function EmergencyRollCallRoute() {
  const { broadcastId } = useParams();
  return (
    <RouteDrawer ariaLabel="Roll-call" size="lg">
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
  if (items.length === 0) return <p className="type-small text-muted">{empty}</p>;
  return (
    <ul aria-label={label} className="divide-y divide-separator rounded-lg border border-separator">
      {items.map((r) => (
        <li key={r.userId} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-3 py-2">
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{r.name}</span>
            <span className="type-small block text-muted capitalize">{r.role}</span>
            {r.ack?.note ? <span className="mt-0.5 block text-sm">“{r.ack.note}”</span> : null}
          </span>
          {r.ack ? (
            <span className="type-small text-muted">
              {r.ack.status === "need_help" ? "Needs help" : "Safe"} · {formatWhen(r.ack.at)}
            </span>
          ) : (
            <span className="type-small inline-flex items-center gap-1 text-muted">
              <Clock aria-hidden className="size-3.5" />
              Waiting
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function RollCall({ id }: { id: string | null }) {
  const q = useEmergencyBroadcast(id);
  const close = useCloseEmergencyBroadcast();
  const [confirm, setConfirm] = useState(false);

  const groups = useMemo(() => {
    const rs = q.data?.recipients ?? [];
    return {
      help: rs.filter((r) => r.ack?.status === "need_help"),
      pending: rs.filter((r) => !r.ack),
      safe: rs.filter((r) => r.ack?.status === "safe"),
    };
  }, [q.data]);

  if (q.isError)
    return (
      <ResourceDrawer cancelLabel="Close" title="Roll-call">
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  const b = q.data;
  if (!b)
    return (
      <ResourceDrawer cancelLabel="Close" title="Roll-call">
        <RowsSkeleton label="Loading roll-call" rows={6} />
      </ResourceDrawer>
    );

  return (
    <>
      <ResourceDrawer
        cancelLabel="Close"
        meta={
          <>
            <ToneChip
              icon={b.closedAt ? CircleCheck : Megaphone}
              label={b.closedAt ? `Closed ${formatWhen(b.closedAt)}` : "Open · updating live"}
              tone={b.closedAt ? "default" : "danger"}
            />
            <span className="type-small text-muted">{EMERGENCY_KIND_LABELS[b.kind]}</span>
          </>
        }
        primary={
          b.closedAt
            ? undefined
            : {
                label: "Close alert",
                onPress: () => setConfirm(true),
                access: { resource: "emergency-broadcasts", action: "edit" },
              }
        }
        subtitle={`Sent by ${b.sentByName} · ${formatWhen(b.sentAt)}`}
        title={b.title}
      >
        <div className="space-y-6">
          <p className="max-w-prose text-sm whitespace-pre-line">{b.message}</p>
          <RollCallSummary b={b} />
          <DrawerSection title={`Need help (${groups.help.length})`}>
            {groups.help.length ? (
              <div className="rounded-lg border border-danger/50 bg-danger-soft/40 p-1">
                <RecipientList empty="" items={groups.help} label="Need help" />
              </div>
            ) : (
              <p className="type-small text-muted">Nobody has asked for help.</p>
            )}
          </DrawerSection>
          <DrawerSection title={`Waiting (${groups.pending.length})`}>
            <RecipientList empty="Everyone has answered." items={groups.pending} label="Waiting" />
          </DrawerSection>
          <DrawerSection title={`Safe (${groups.safe.length})`}>
            <RecipientList empty="No one yet." items={groups.safe} label="Safe" />
          </DrawerSection>
          <DrawerSection title={`Sessions (${b.sessions.length})`}>
            <ul className="space-y-1 text-sm">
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
          title: "Close this alert?",
          body: `${b.rollCall.total - b.rollCall.acknowledged} people haven't answered yet. Closing stops new acknowledgements; the roll-call is kept.`,
          confirmLabel: "Close alert",
          tone: "default",
        }}
        onConfirm={async () => {
          try {
            await close.mutateAsync({ id: b.id });
            toast.success("Alert closed");
          } catch (e) {
            toast.danger("Couldn't close the alert", { description: errorMessage(e) });
          }
        }}
        onOpenChange={setConfirm}
      />
    </>
  );
}
