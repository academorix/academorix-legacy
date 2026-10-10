import { notify } from "@/components/platform/notify";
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
import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useMemo, useState } from "react";

import { useT } from "@/lib/i18n";

import { CreateFlow, defineCreateFlow, type FlowValues } from "../flows";
import { fieldHelp } from "../help/registry";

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
  const t = useT();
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
                ? t("console.ops.notifications.announce.nobody")
                : t("console.ops.notifications.announce.people", { count: p.recipients })}
            </p>
            <p className="text-muted">{p.description}</p>
            {p.recipients > 0 ? (
              <p className="text-muted">
                {(["guardian", "athlete", "coach", "staff"] as const)
                  .filter((k) => p.byPersona[k] > 0)
                  .map((k) =>
                    t(`console.ops.notifications.announce.persona.${k}`, { count: p.byPersona[k] }),
                  )
                  .join(" · ")}
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-muted">{t("console.ops.notifications.announce.counting")}</p>
        )}
      </div>
    </div>
  );
}

function localInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const buildAnnouncementSendFlow = (t: Translate<AcademorixMessageKey>) =>
  defineCreateFlow<AnnouncementFlowValues, AudienceOptions>({
    id: "m10.announcement.send",
    resource: "announcements",
    tier: "focus",
    module: "M10",
    title: t("console.ops.notifications.announce.title"),
    description: t("console.ops.notifications.announce.description"),
    submitLabel: t("console.ops.notifications.announce.title"),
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
        title: t("console.ops.notifications.announce.audience"),
        description: t("console.ops.notifications.announce.audienceHint"),
        fields: (d) => [
          {
            name: "personas",
            help: fieldHelp("announcement", "audience"),
            label: t("console.ops.notifications.announce.who"),
            kind: "multiselect",
            options: d.personas.map((p) => ({ id: p.persona, label: p.label })),
            description: t("console.ops.notifications.announce.whoHint"),
          },
          {
            name: "scopeIds",
            help: fieldHelp("announcement", "scope"),
            label: t("console.ops.notifications.announce.where"),
            kind: "scope",
            multiple: true,
            // Any node above a team (teams have their own field below); ScopePicker's tree.
            allow: (n) => n.type !== "team" && d.scopes.some((s) => s.id === n.id),
          },
          {
            name: "teamIds",
            label: t("console.ops.notifications.announce.teams"),
            kind: "multiselect",
            options: d.teams.map((team) => ({
              id: team.id,
              label: `${team.name} · ${team.branchName}`,
            })),
            description: t("console.ops.notifications.announce.teamsHint"),
          },
        ],
        render: ({ values }) => <AudienceCount values={values} />,
      },
      {
        id: "channels",
        title: t("console.ops.notifications.announce.channels"),
        description: t("console.ops.notifications.announce.channelsHint"),
        fields: () => [
          { name: "push", label: t("console.ops.notifications.announce.push"), kind: "switch" },
          {
            name: "email",
            label: t("console.ops.notifications.channel.email"),
            kind: "switch",
            description: t("console.ops.notifications.announce.emailHint"),
          },
        ],
        render: () => (
          <p className="type-small mt-3 text-muted">
            {t("console.ops.notifications.announce.moreChannelsLater")}
          </p>
        ),
      },
      {
        id: "content",
        title: t("console.ops.notifications.announce.content"),
        fields: () => [
          {
            name: "title",
            label: t("console.ops.notifications.announce.fieldTitle"),
            kind: "text",
            required: true,
            wide: true,
            validate: (v) =>
              typeof v === "string" && v.trim().length > 120
                ? t("console.ops.notifications.announce.max120")
                : null,
          },
          {
            name: "body",
            label: t("console.ops.notifications.announce.message"),
            kind: "textarea",
            required: true,
            validate: (v) =>
              typeof v === "string" && v.trim().length > 4000
                ? t("console.ops.notifications.announce.max4000")
                : null,
          },
          { name: "pinned", label: t("console.ops.notifications.announce.pin"), kind: "switch" },
        ],
      },
      {
        id: "schedule",
        title: t("console.ops.notifications.announce.schedule"),
        fields: () => [
          {
            name: "when",
            label: t("console.ops.notifications.announce.send"),
            kind: "select",
            required: true,
            options: [
              { id: "now", label: t("console.ops.notifications.announce.now") },
              { id: "later", label: t("console.ops.notifications.announce.later") },
            ],
          },
          {
            name: "sendAt",
            help: fieldHelp("announcement", "sendAt"),
            label: t("console.ops.notifications.announce.sendAt"),
            kind: "datetime",
            hidden: (v) => v.when !== "later",
            validate: (v, all) =>
              all.when === "later" && (typeof v !== "string" || new Date(v).getTime() <= Date.now())
                ? t("console.ops.notifications.announce.futureTime")
                : null,
          },
        ],
      },
    ],
  });

export function SendAnnouncementRoute() {
  const t = useT();
  const flow = useMemo(() => buildAnnouncementSendFlow(t), [t]);
  const options = useAdminAudienceOptions();
  const send = useSendAnnouncement();
  const [key] = useState(newIdempotencyKey);
  return (
    <CreateFlow
      data={options.data}
      flow={flow}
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
        for (const team of options.data?.teams ?? []) names[team.id] = team.name;
        notify.success(
          res.status === "sent"
            ? t("console.ops.notifications.announce.sent")
            : t("console.ops.notifications.announce.scheduled"),
          {
            description: t("console.ops.notifications.announce.sentSummary", {
              count: res.recipients,
              audience: describeAudience(audienceOf(v), names),
            }),
          },
        );
      }}
    />
  );
}
