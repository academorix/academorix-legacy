import type { AudienceOptions } from "@academorix/api";
import { newIdempotencyKey } from "@academorix/api";
import {
  useAdminAudienceOptions,
  useAudiencePreview,
  useSendAnnouncement,
} from "@academorix/api/react";
import {
  describeAudience,
  type AnnouncementAudience,
  type AnnouncementPersona,
  type NotificationChannel,
} from "@academorix/domain";
import { Persons } from "@gravity-ui/icons";
import { useMemo, useState } from "react";

import { notify } from "@/components/platform/notify";

import { CreateFlow, defineCreateFlow, type FlowValues } from "../flows";

/*
 * /announcements/new — "Send announcement", a focus CreateFlow:
 *   Audience (scope / team / persona, live recipient count) → Channels → Content →
 *   Schedule → Review. Recipients' own preferences and quiet hours still apply per person;
 *   in-app is always included.
 */

export interface AnnouncementFlowValues extends FlowValues {
  personas: string[];
  scopeIds: string[];
  teamIds: string[];
  push: boolean;
  email: boolean;
  title: string;
  body: string;
  pinned: boolean;
  when: string;
  sendAt: string;
}

const audienceOf = (v: AnnouncementFlowValues): AnnouncementAudience => ({
  personas: v.personas as AnnouncementPersona[],
  scopeIds: v.scopeIds,
  teamIds: v.teamIds,
});

function AudienceCount({ values }: { values: AnnouncementFlowValues }) {
  const audience = useMemo(
    () => audienceOf(values),
    [values.personas, values.scopeIds, values.teamIds],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useAudiencePreview(audience);
  const p = q.data;
  return (
    <div
      aria-live="polite"
      className="mt-4 flex items-start gap-3 rounded-[var(--radius)] border border-separator bg-surface-secondary p-3"
    >
      <Persons aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
      <div className="min-w-0 text-sm">
        {p ? (
          <>
            <p className="font-semibold">
              {p.recipients === 0
                ? "Nobody matches this audience"
                : `${p.recipients} ${p.recipients === 1 ? "person" : "people"}`}
            </p>
            <p className="text-muted">{p.description}</p>
            {p.recipients > 0 ? (
              <p className="text-muted">
                {(["guardian", "athlete", "coach", "staff"] as const)
                  .filter((k) => p.byPersona[k] > 0)
                  .map((k) => `${p.byPersona[k]} ${k}${p.byPersona[k] === 1 ? "" : "s"}`)
                  .join(" · ")}
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-muted">Counting recipients…</p>
        )}
      </div>
    </div>
  );
}

function localInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const announcementSendFlow = defineCreateFlow<AnnouncementFlowValues, AudienceOptions>({
  id: "m10.announcement.send",
  resource: "announcements",
  tier: "focus",
  module: "M10",
  title: "Send announcement",
  description: "Reach families, athletes, coaches or staff — by branch, team or role.",
  submitLabel: "Send announcement",
  review: true,
  initialValues: () => ({
    personas: ["guardian"],
    scopeIds: [],
    teamIds: [],
    push: true,
    email: true,
    title: "",
    body: "",
    pinned: false,
    when: "now",
    sendAt: localInputValue(new Date(Date.now() + 60 * 60_000)),
  }),
  steps: [
    {
      id: "audience",
      title: "Audience",
      description: "Leave branches and teams empty to reach the whole academy.",
      fields: (d) => [
        {
          name: "personas",
          label: "Who",
          kind: "multiselect",
          options: d.personas.map((p) => ({ id: p.persona, label: p.label })),
          description: "None selected = everyone.",
        },
        {
          name: "scopeIds",
          label: "Where",
          kind: "scope",
          multiple: true,
          // Any node above a team (teams have their own field below); ScopePicker's tree.
          allow: (n) => n.type !== "team" && d.scopes.some((s) => s.id === n.id),
        },
        {
          name: "teamIds",
          label: "Teams",
          kind: "multiselect",
          options: d.teams.map((t) => ({ id: t.id, label: `${t.name} · ${t.branchName}` })),
          description: "Narrows to these teams' athletes, their guardians and coaches.",
        },
      ],
      render: ({ values }) => <AudienceCount values={values} />,
    },
    {
      id: "channels",
      title: "Channels",
      description:
        "In-app is always included. Each person's preferences and quiet hours still apply.",
      fields: () => [
        { name: "push", label: "Push notification", kind: "switch" },
        {
          name: "email",
          label: "Email",
          kind: "switch",
          description: "Uses the Announcement email template.",
        },
      ],
      render: () => (
        <p className="type-small mt-3 text-muted">SMS and WhatsApp are coming later.</p>
      ),
    },
    {
      id: "content",
      title: "Content",
      fields: () => [
        {
          name: "title",
          label: "Title",
          kind: "text",
          required: true,
          wide: true,
          validate: (v) =>
            typeof v === "string" && v.trim().length > 120 ? "120 characters at most." : null,
        },
        {
          name: "body",
          label: "Message",
          kind: "textarea",
          required: true,
          validate: (v) =>
            typeof v === "string" && v.trim().length > 4000 ? "4,000 characters at most." : null,
        },
        { name: "pinned", label: "Pin to the top of Announcements", kind: "switch" },
      ],
    },
    {
      id: "schedule",
      title: "Schedule",
      fields: () => [
        {
          name: "when",
          label: "Send",
          kind: "select",
          required: true,
          options: [
            { id: "now", label: "Now" },
            { id: "later", label: "At a set time" },
          ],
        },
        {
          name: "sendAt",
          label: "Send at",
          kind: "datetime",
          hidden: (v) => v.when !== "later",
          validate: (v, all) =>
            all.when === "later" && (typeof v !== "string" || new Date(v).getTime() <= Date.now())
              ? "Pick a time in the future."
              : null,
        },
      ],
    },
  ],
});

export function SendAnnouncementRoute() {
  const options = useAdminAudienceOptions();
  const send = useSendAnnouncement();
  const [key] = useState(newIdempotencyKey);
  return (
    <CreateFlow
      data={options.data}
      flow={announcementSendFlow}
      onSubmit={async (v) => {
        const channels: NotificationChannel[] = [
          "in_app",
          ...(v.push ? (["push"] as const) : []),
          ...(v.email ? (["email"] as const) : []),
        ];
        const res = await send.mutateAsync({
          idempotencyKey: key,
          audience: audienceOf(v),
          channels,
          title: v.title.trim(),
          body: v.body.trim(),
          pinned: v.pinned,
          sendAt: v.when === "later" ? new Date(v.sendAt).toISOString() : null,
        });
        const names: Record<string, string> = {};
        for (const s of options.data?.scopes ?? []) names[s.id] = s.name;
        for (const t of options.data?.teams ?? []) names[t.id] = t.name;
        notify.success(res.status === "sent" ? "Announcement sent" : "Announcement scheduled", {
          description: `${res.recipients} recipients · ${describeAudience(audienceOf(v), names)}`,
        });
      }}
    />
  );
}
