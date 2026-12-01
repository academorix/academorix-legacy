import { notify } from "@/components/platform/notify";
import { RichTextEditor } from "@/components/platform/rich-text";
import type { AudienceOptions } from "@academorix/api";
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
import { Chip } from "@heroui/react";
import { useEffect, useMemo, useState } from "react";

import { AiDraftLabel } from "@/components/platform/ai-draft-label";

import { useT } from "@/components/i18n/i18n";

import { CreateFlow, defineCreateFlow, type FlowValues } from "../flows";
import type { StepRenderProps } from "../flows/types";
import { fieldHelp } from "../help/registry";
import {
  cleanTranslations,
  translationStatus,
  type TranslationDraft,
} from "./announcement-translations";
import {
  clearAnnouncementHandOff,
  peekAnnouncementHandOff,
  type AnnouncementPrefill,
} from "./announcement-handoff";

/*
 * /announcements/new — "Send announcement", a focus CreateFlow:
 *   Audience (scope / team / persona, live recipient count) → Channels → Content →
 *   Schedule → Review. Recipients' own preferences and quiet hours still apply per person;
 *   in-app is always included.
 * "Use" under an assistant message draft (ACA-2434) opens it prefilled from the hand-off
 * (announcement-handoff.ts): the title, body, audience and channels the AI suggested, labelled
 * as an AI draft until the person changes the text. It never restores an older local draft over
 * it, and nothing is sent until the person presses Send.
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
  translations: Record<"ar" | "ru", TranslationDraft>;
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
    // oxlint-disable-next-line react-hooks/exhaustive-deps, react/memo-dependencies -- only the three audience fields matter: an edit to the message keeps the same audience (and its count query)
    [values.personas, values.scopeIds, values.teamIds],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useAudiencePreview(audience);
  const p = q.data;
  return (
    <div
      aria-live="polite"
      className="mt-4 flex items-start gap-3 rounded-surface border border-separator bg-surface p-3"
    >
      <Persons aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
      <div className="min-w-0 type-small">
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

function TranslationsStep({ values, set }: StepRenderProps<AnnouncementFlowValues, unknown>) {
  const t = useT();
  const [tab, setTab] = useState<"default" | "ar" | "ru">("default");

  const statusOf = (locale: "ar" | "ru") => {
    const draft = values.translations[locale];
    return draft ? translationStatus(draft) : "empty";
  };

  const statusColor = (status: "empty" | "partial" | "complete") => {
    switch (status) {
      case "complete":
        return "success";
      case "partial":
        return "warning";
      default:
        return "default";
    }
  };

  return (
    <div>
      {/* Tab selector */}
      <div
        aria-label={t("console.ops.notifications.announce.translation.hint")}
        className="mb-4 flex gap-2"
        role="tablist"
      >
        <button
          aria-selected={tab === "default"}
          role="tab"
          type="button"
          className={`rounded-control px-3 py-2 type-small font-medium transition-colors focus-visible:outline-2 focus-visible:outline-focus active:opacity-80 ${
            tab === "default"
              ? "bg-accent text-on-accent"
              : "bg-surface-secondary text-muted hover:bg-surface"
          }`}
          onClick={() => setTab("default")}
        >
          {t("console.ops.notifications.announce.translation.tab.default")}
        </button>
        {(["ar", "ru"] as const).map((locale) => {
          const status = statusOf(locale);
          return (
            <button
              key={locale}
              aria-selected={tab === locale}
              role="tab"
              type="button"
              className={`flex items-center gap-2 rounded-control px-3 py-2 type-small font-medium transition-colors focus-visible:outline-2 focus-visible:outline-focus active:opacity-80 ${
                tab === locale
                  ? "bg-accent text-on-accent"
                  : "bg-surface-secondary text-muted hover:bg-surface"
              }`}
              onClick={() => setTab(locale)}
            >
              {t(`console.ops.notifications.announce.translation.tab.${locale}`)}
              <Chip size="sm" variant="soft" color={statusColor(status)} className="type-caption">
                {t(`console.ops.notifications.announce.translation.status.${status}`)}
              </Chip>
            </button>
          );
        })}
      </div>

      {/* Tab content */}
      {tab === "default" ? (
        <div>
          {/* Default content is rendered by the fields system */}
          <p className="type-small text-muted">
            {t("console.ops.notifications.announce.fieldTitle")}
          </p>
        </div>
      ) : (
        <div className="space-y-4" dir={tab === "ar" ? "rtl" : undefined}>
          {/* Title field */}
          <div>
            <label className="mb-2 block type-small font-medium">
              {t("console.ops.notifications.announce.fieldTitle")}
            </label>
            <input
              type="text"
              className="w-full rounded-control border border-separator bg-surface px-3 py-2 type-small focus:border-mark focus:outline-none"
              value={values.translations[tab].title}
              onChange={(e) => set(`translations.${tab}.title` as const, e.target.value)}
              placeholder={tab === "ar" ? "العنوان بالعربية" : "Заголовок на русском"}
              maxLength={120}
            />
          </div>
          {/* Body field */}
          <RichTextEditor
            capabilities={{ tokens: false, mentions: false }}
            dir={tab === "ar" ? "rtl" : "ltr"}
            label={t("console.ops.notifications.announce.message")}
            lang={tab}
            limit={{ kind: "characters", max: 4000, hard: true }}
            placeholder={tab === "ar" ? "الرسالة بالعربية" : "Сообщение на русском"}
            rows={5}
            value={values.translations[tab].body}
            onChange={(v) => set(`translations.${tab}.body` as const, v)}
          />
          {/* Hint */}
          <p className="type-small text-muted">
            {t("console.ops.notifications.announce.translation.hint")}
          </p>
        </div>
      )}
    </div>
  );
}

export const buildAnnouncementSendFlow = (
  t: Translate<AcademorixMessageKey>,
  prefill: AnnouncementPrefill | null = null,
) =>
  defineCreateFlow<AnnouncementFlowValues, AudienceOptions>({
    id: "m10.announcement.send",
    resource: "announcements",
    tier: "focus",
    module: "M10",
    title: t("console.ops.notifications.announce.title"),
    description: t("console.ops.notifications.announce.description"),
    submitLabel: t("console.ops.notifications.announce.title"),
    review: true,
    // A hand-off (an AI draft, or words typed in ⌘K) starts the composer afresh: no older local
    // draft is restored over it.
    ...(prefill ? { draft: false } : {}),
    initialValues: () => ({
      personas: prefill?.personas ?? ["guardian"],
      scopeIds: [],
      teamIds: [],
      push: prefill?.push ?? true,
      email: prefill?.email ?? true,
      title: prefill?.title ?? "",
      body: prefill?.body ?? "",
      pinned: false,
      when: "now",
      sendAt: localInputValue(new Date(Date.now() + 60 * 60_000)),
      translations: {
        ar: { title: "", body: "" },
        ru: { title: "", body: "" },
      },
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
        validate: (values) => {
          const errors: Record<string, string> = {};
          // Check for partial translations
          for (const locale of ["ar", "ru"] as const) {
            const draft = values.translations[locale];
            if (draft && translationStatus(draft) === "partial") {
              errors[`translations.${locale}`] = t(
                "console.ops.notifications.announce.translation.partialError",
                { locale: t(`console.ops.notifications.announce.translation.tab.${locale}`) },
              );
            }
          }
          return errors;
        },
        render: (p) => (
          <>
            {/* The AI draft label stays until the person changes the text (ui.md, AI point 6). */}
            {prefill?.fromAssistant &&
            p.values.title === prefill.title &&
            p.values.body === prefill.body ? (
              <AiDraftLabel className="mb-3" />
            ) : null}
            <TranslationsStep {...p} />
          </>
        ),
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
  // The assistant's draft or ⌘K's typed title, read once when the composer opens (then forgotten).
  const [prefill] = useState(() => peekAnnouncementHandOff());
  useEffect(() => clearAnnouncementHandOff(), []);
  const flow = useMemo(() => buildAnnouncementSendFlow(t, prefill), [t, prefill]);
  const options = useAdminAudienceOptions();
  const send = useSendAnnouncement();
  return (
    <CreateFlow
      data={options.data}
      flow={flow}
      onSubmit={async (v, { idempotencyKey }) => {
        const channels: NotificationChannel[] = [
          "in_app",
          ...(v.push ? (["push"] as const) : []),
          ...(v.email ? (["email"] as const) : []),
        ];

        // Clean translations for sending
        const translations = cleanTranslations(v.translations);

        const res = await send.mutateAsync({
          idempotencyKey,
          audience: audienceOf(v),
          channels,
          title: v.title.trim(),
          body: v.body.trim(),
          translations,
          pinned: v.pinned,
          sendAt: v.when === "later" ? new Date(v.sendAt).toISOString() : null,
        });

        const names: Record<string, string> = {};
        for (const s of options.data?.scopes ?? []) names[s.id] = s.name;
        for (const team of options.data?.teams ?? []) names[team.id] = team.name;
        const audience = describeAudience(audienceOf(v), names);
        // ACA-2120: the server answers at once and fans out in the background; the
        // announcements list shows the progress. One idempotency key per create, and the
        // flow's submit is disabled while in flight, so a double press can't send twice.
        if (res.status === "sending")
          notify.success(t("console.ops.notifications.announce.sending"), {
            description: t("console.ops.notifications.announce.sendingSummary", {
              count: res.recipients,
              audience,
            }),
          });
        else
          notify.success(
            res.status === "sent"
              ? t("console.ops.notifications.announce.sent")
              : t("console.ops.notifications.announce.scheduled"),
            {
              description: t("console.ops.notifications.announce.sentSummary", {
                count: res.recipients,
                audience,
              }),
            },
          );
      }}
    />
  );
}
