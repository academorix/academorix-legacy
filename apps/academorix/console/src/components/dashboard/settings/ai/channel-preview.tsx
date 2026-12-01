import type { AiChannelFormKind, ChannelEmail } from "@academorix/domain";
import { useFlag } from "@academorix/api/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useTenant } from "@academorix/tenancy";
import { useState } from "react";

import { ViewSegment } from "@/components/dashboard/layout/view-segment";
import { AiMark } from "@/components/platform/ai-mark";
import { useI18n } from "@/components/i18n/i18n";

import {
  channelPreview,
  previewChannels,
  sampleAnswer,
  type PreviewBubble,
  type PreviewGroup,
} from "./channel-preview-model";

/*
 * Settings → AI, "How answers look in chat apps" (ACA-2731; apps/academorix/docs/src/internal/standards/ui.md "Channel
 * previews"). Owners and admins (the page shows it only with the server's `canManage`) see a
 * sample answer as each chat app that is switched on receives it (`ai.channels.*`, off in
 * production). Drawn from the channel kit the server sends with, on the stage, with no controls:
 * the reply buttons, keys, rows and list-picker items are drawn as outlined items in a list,
 * never as buttons, because nothing here can be pressed or sent.
 */

const CHANNEL_LABEL: Record<AiChannelFormKind, AcademorixMessageKey> = {
  whatsapp: "console.ai.channelPreview.channel.whatsapp",
  telegram: "console.ai.channelPreview.channel.telegram",
  apple: "console.ai.channelPreview.channel.apple",
  email: "console.ai.channelPreview.channel.email",
};

const LIMITS: Record<AiChannelFormKind, AcademorixMessageKey> = {
  whatsapp: "console.ai.channelPreview.limits.whatsapp",
  telegram: "console.ai.channelPreview.limits.telegram",
  apple: "console.ai.channelPreview.limits.apple",
  email: "console.ai.channelPreview.limits.email",
};

const GROUP_LABEL: Record<PreviewGroup["kind"], AcademorixMessageKey> = {
  buttons: "console.ai.channelPreview.buttons",
  rows: "console.ai.channelPreview.rows",
  keys: "console.ai.channelPreview.keys",
  items: "console.ai.channelPreview.items",
};

export function AiChannelPreviewCard() {
  const { t, locale } = useI18n();
  const whatsapp = useFlag("ai.channels.whatsapp");
  const telegram = useFlag("ai.channels.telegram");
  const apple = useFlag("ai.channels.apple");
  const email = useFlag("ai.channels.email");
  const channels = previewChannels({ whatsapp, telegram, apple, email });
  const [picked, setPicked] = useState<AiChannelFormKind | null>(null);
  const channel = picked && channels.includes(picked) ? picked : (channels[0] ?? null);
  // The React Compiler memoizes these; they are cheap and pure.
  const answer = sampleAnswer({
    text: t("console.ai.channelPreview.sample.text"),
    overdue: t("console.ai.channelPreview.sample.overdue"),
    attendance: t("console.ai.channelPreview.sample.attendance"),
    listTitle: t("console.ai.channelPreview.sample.listTitle"),
    child: t("console.ai.channelPreview.sample.child"),
    team: t("console.ai.channelPreview.sample.team"),
    squad: t("console.ai.channelPreview.sample.squad"),
  });
  const preview = channel ? channelPreview(channel, answer, locale) : null;
  if (!channel || !preview) return null;

  return (
    <section
      aria-labelledby="ai-channel-preview"
      className="space-y-4 rounded-surface border border-separator px-4 py-3"
      data-testid="ai-channel-preview"
    >
      <div className="space-y-1">
        <h2 className="flex items-center gap-1.5 font-semibold" id="ai-channel-preview">
          <AiMark size={16} />
          {t("console.ai.channelPreview.title")}
        </h2>
        <p className="type-small text-muted">{t("console.ai.channelPreview.description")}</p>
      </div>

      {channels.length > 1 ? (
        <ViewSegment
          ariaLabel={t("console.ai.channelPreview.segment")}
          options={channels.map((c) => ({ id: c, label: t(CHANNEL_LABEL[c]) }))}
          value={channel}
          onChange={setPicked}
        />
      ) : null}

      {/* The stage (5e "Frames"): the form at its real size on the page's own theme. */}
      <div
        aria-label={t(CHANNEL_LABEL[channel])}
        className="space-y-2 rounded-surface border border-separator bg-surface p-4"
        data-testid={`ai-channel-preview-${channel}`}
        role="group"
      >
        {preview.channel === "email" ? (
          <EmailPreview
            email={preview.email}
            preheader={preview.preheader}
            subject={preview.subject}
          />
        ) : (
          preview.bubbles.map((b, i) => <Bubble key={i} bubble={b} />)
        )}
      </div>

      <p className="type-small text-muted">
        {t(LIMITS[channel])}
        {preview.omitted
          ? ` · ${t("console.ai.channelPreview.omitted", { count: preview.omitted })}`
          : ""}
      </p>
      <p className="type-small text-muted">{t("console.ai.channelPreview.footnote")}</p>
    </section>
  );
}

/** One message as the chat app shows it: its text as sent, then what sits under it. */
function Bubble({ bubble }: { bubble: PreviewBubble }) {
  const { t } = useI18n();
  return (
    <div className="max-w-md space-y-2 rounded-surface bg-surface-secondary px-3 py-2">
      {bubble.text ? (
        <p className="whitespace-pre-wrap text-sm" dir="auto">
          {bubble.text}
        </p>
      ) : null}
      {bubble.footer ? (
        <p className="type-small text-muted" dir="auto">
          {bubble.footer}
        </p>
      ) : null}
      {bubble.groups.map((g, i) => (
        <div key={i} className="space-y-1">
          {g.title ? (
            <p className="type-small font-medium text-muted" dir="auto">
              {g.title}
            </p>
          ) : null}
          <ul aria-label={g.title ?? t(GROUP_LABEL[g.kind])} className="space-y-1">
            {g.rows.map((row, r) => (
              <li key={r} className="flex gap-1">
                {row.map((e, k) => (
                  <span
                    key={k}
                    className="flex-1 rounded-control border border-separator px-2 py-1 text-center text-sm"
                    dir="auto"
                  >
                    {e.title}
                    {e.description ? (
                      <span className="block type-small text-muted">{e.description}</span>
                    ) : null}
                  </span>
                ))}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** The email frame: sender, subject and preheader above the message (5e "Frames"). */
function EmailPreview(p: { email: ChannelEmail; subject: string; preheader: string }) {
  const { t } = useI18n();
  const academy = useTenant().tenant?.name ?? "";
  const e = p.email;
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 type-small">
        <dt className="text-muted">{t("console.ai.channelPreview.from")}</dt>
        <dd dir="auto">{t("console.ai.channelPreview.fromValue", { academy })}</dd>
        <dt className="text-muted">{t("console.ai.channelPreview.subject")}</dt>
        <dd className="font-medium" dir="auto">
          {p.subject}
        </dd>
        <dt className="text-muted">{t("console.ai.channelPreview.preheader")}</dt>
        <dd dir="auto">{p.preheader}</dd>
      </dl>
      <div className="space-y-3 rounded-surface bg-surface-secondary p-4">
        {e.notices.map((n, i) => (
          <p key={`n${i}`} className="type-small font-medium" dir="auto">
            {n}
          </p>
        ))}
        {e.paragraphs.map((text, i) => (
          <p key={`p${i}`} className="text-sm" dir="auto">
            {text}
          </p>
        ))}
        {e.facts.length ? (
          <dl className="space-y-1 text-sm">
            {e.facts.map((f, i) => (
              <div key={i} className="flex justify-between gap-3">
                <dt className="text-muted">{f.label}</dt>
                <dd className="font-medium tabular-nums" dir="auto">
                  {f.value}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
        {e.lists.map((l, i) => (
          <div key={`l${i}`} className="space-y-1">
            <p className="text-sm font-semibold" dir="auto">
              {l.title}
            </p>
            <ul aria-label={l.title} className="space-y-1">
              {l.rows.map((r) => (
                <li key={r.id} className="flex justify-between gap-3 text-sm">
                  <span dir="auto">{r.title}</span>
                  {r.description ? (
                    <span className="text-muted" dir="auto">
                      {r.description}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ))}
        {e.actions.length ? (
          <ul aria-label={t("console.ai.channelPreview.actions")} className="space-y-1">
            {e.actions.map((a) => (
              <li key={a.id} className="text-sm text-link underline" dir="auto">
                {a.label}
              </li>
            ))}
          </ul>
        ) : null}
        {e.closing.map((line, i) => (
          <p key={`c${i}`} className="type-small text-muted" dir="auto">
            {line}
          </p>
        ))}
      </div>
    </div>
  );
}
