import {
  isApiError,
  type AiChannelCostLine,
  type AiChannelUsageLine,
  type AiOutsideCallLine,
  type AiUsageChannel,
} from "@academorix/api";
import { useAcademyAiChannelUsage, useMyAiChannelUsage } from "@academorix/api/react";
import { formatMoney, money } from "@academorix/domain";

import { AiMark } from "@/components/platform/ai-mark";
import { PageState } from "@/components/platform/page-states";
import { useI18n } from "@/components/i18n/i18n";

import { SettingsRow, SettingsRows } from "./kit";

/*
 * AI by channel (ACA-2751), on the BillingUsage board's meter rows: where this month's questions
 * and credits came from — the app, WhatsApp, Telegram, email, Apple Messages or the morning
 * brief — the outside assistants (Claude, ChatGPT, Cursor, Codex …) whose calls are counted and
 * never charged, and, for owners / admins, what sending on chat apps and email cost the platform
 * (integer minor units, `formatMoney`). Every figure is the server's ledger; who may see the
 * academy's figures is the server's answer (the view is simply not shown when it refuses). A
 * channel with no use this month has no row, so an academy whose channels are off sees nothing new.
 */

type T = ReturnType<typeof useI18n>["t"];

/** Each channel's name (one word set; never derived from a server string). */
function channelName(t: T, c: AiUsageChannel): string {
  switch (c) {
    case "in_app":
      return t("console.ai.channels.channel.in_app");
    case "whatsapp":
      return t("console.ai.channelPreview.channel.whatsapp");
    case "telegram":
      return t("console.ai.channelPreview.channel.telegram");
    case "email":
      return t("console.ai.channelPreview.channel.email");
    case "apple":
      return t("console.ai.channelPreview.channel.apple");
    case "brief":
      return t("console.ai.channels.channel.brief");
  }
}

function costKindName(t: T, k: AiChannelCostLine["kind"]): string {
  switch (k) {
    case "session":
      return t("console.ai.channels.costs.kind.session");
    case "utility_template":
      return t("console.ai.channels.costs.kind.utility_template");
    case "message":
      return t("console.ai.channels.costs.kind.message");
  }
}

function appName(t: T, line: AiOutsideCallLine): string {
  if (line.clientName) return line.clientName;
  return line.clientId === "personal_token"
    ? t("console.ai.channels.outside.personal")
    : line.clientId;
}

/** One channel's row: its name, the questions (and members), the credits at the end. */
function ChannelRow({ line, members }: { line: AiChannelUsageLine; members: boolean }) {
  const { t } = useI18n();
  const questions = t("console.ai.channels.questions", { count: line.questions });
  return (
    <SettingsRow
      description={
        members
          ? `${questions} · ${t("console.ai.channels.members", { count: line.members })}`
          : questions
      }
      label={channelName(t, line.channel)}
      value={t("console.ai.channels.credits", { count: line.credits })}
    />
  );
}

/** One outside assistant: calls counted, refusals, never a credit. */
function OutsideRow({ line, members }: { line: AiOutsideCallLine; members: boolean }) {
  const { t } = useI18n();
  const parts = [t("console.ai.channels.outside.counted")];
  if (line.refused > 0)
    parts.push(t("console.ai.channels.outside.refused", { count: line.refused }));
  if (members) parts.push(t("console.ai.channels.members", { count: line.members }));
  return (
    <SettingsRow
      description={parts.join(" · ")}
      label={appName(t, line)}
      value={t("console.ai.channels.outside.calls", { count: line.calls })}
    />
  );
}

/** A small heading row inside a card's rows (the board's group line). */
function GroupHeading({ id, children }: { id: string; children: string }) {
  return (
    <li className="border-t border-separator px-4 pb-1 pt-3 first:border-t-0">
      <h3 className="type-small font-semibold text-muted" id={id}>
        {children}
      </h3>
    </li>
  );
}

/** The academy's month by channel, outside assistants and sending costs (Plan and billing). */
export function AiChannelRows() {
  const { t } = useI18n();
  const q = useAcademyAiChannelUsage();
  // The server decides who sees the academy's figures; a refusal is the owner-only line, not an error.
  if (isApiError(q.error, "permission_denied"))
    return <p className="type-small px-4 py-4 text-muted sm:px-5">{t("console.plan.ownerOnly")}</p>;
  return (
    <PageState
      error={q.error}
      isPending={q.isPending}
      label={t("console.settings.loading")}
      onRetry={() => void q.refetch()}
      rows={2}
    >
      {q.data ? <AcademyBody /> : null}
    </PageState>
  );
}

function AcademyBody() {
  const { t, locale } = useI18n();
  const q = useAcademyAiChannelUsage();
  if (!q.data) return null;
  const v = q.data;
  const costs = v.messageCosts;
  const empty = !v.byChannel.length && !v.outside.byClient.length && !costs.lines.length;
  if (empty)
    return (
      <p className="type-small px-4 py-4 text-muted sm:px-5" data-testid="ai-channels-empty">
        {t("console.ai.channels.none")}
      </p>
    );
  const amount = (minor: number) => formatMoney(money(minor, costs.currency), locale);
  return (
    <div data-testid="ai-channels-academy">
      <SettingsRows>
        {v.byChannel.map((line) => (
          <ChannelRow key={line.channel} line={line} members />
        ))}
        {v.outside.byClient.length ? (
          <GroupHeading id="ai-channels-outside">
            {t("console.ai.channels.outside.title")}
          </GroupHeading>
        ) : null}
        {v.outside.byClient.map((line) => (
          <OutsideRow key={line.clientId} line={line} members />
        ))}
        {costs.lines.length ? (
          <GroupHeading id="ai-channels-costs">{t("console.ai.channels.costs.title")}</GroupHeading>
        ) : null}
        {costs.lines.map((line) => (
          <SettingsRow
            key={`${line.channel}-${line.kind}`}
            description={t("console.ai.channels.costs.messages", { count: line.messages })}
            label={`${channelName(t, line.channel)} · ${costKindName(t, line.kind)}`}
            value={amount(line.amountMinor)}
          />
        ))}
        {costs.lines.length ? (
          <SettingsRow
            description={t("console.ai.channels.costs.note")}
            label={t("console.ai.channels.costs.total")}
            value={amount(costs.totalMinor)}
          />
        ) : null}
      </SettingsRows>
    </div>
  );
}

/** The person's own month by channel and outside assistants (Settings → AI, the Usage tab). */
export function MyAiChannelUsage() {
  const { t } = useI18n();
  const q = useMyAiChannelUsage();
  const v = q.data;
  // Nothing on any channel or outside assistant this month: nothing new to show.
  if (!v || (!v.byChannel.length && !v.outside.byClient.length)) return null;
  return (
    <section
      aria-labelledby="ai-channels-me"
      className="space-y-2 rounded-surface border border-separator px-4 py-3"
      data-testid="ai-channels-me"
    >
      <h2 className="flex items-center gap-1.5 font-semibold" id="ai-channels-me">
        <AiMark size={16} />
        {t("console.ai.channels.me.title")}
      </h2>
      {v.byChannel.length ? (
        <ul className="type-small space-y-0.5">
          {v.byChannel.map((line) => (
            <li key={line.channel} className="flex flex-wrap justify-between gap-2">
              <span>
                {channelName(t, line.channel)}
                <span className="text-muted">
                  {" · "}
                  {t("console.ai.channels.questions", { count: line.questions })}
                </span>
              </span>
              <span className="tabular-nums">
                {t("console.ai.channels.credits", { count: line.credits })}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {v.outside.byClient.length ? (
        <div className="space-y-1">
          <h3 className="type-small font-semibold">{t("console.ai.channels.outside.title")}</h3>
          <p className="type-small text-muted">{t("console.ai.channels.outside.counted")}</p>
          <ul className="type-small space-y-0.5">
            {v.outside.byClient.map((line) => (
              <li key={line.clientId} className="flex flex-wrap justify-between gap-2">
                <span dir="auto">{appName(t, line)}</span>
                <span className="tabular-nums">
                  {t("console.ai.channels.outside.calls", { count: line.calls })}
                  {line.refused > 0
                    ? ` · ${t("console.ai.channels.outside.refused", { count: line.refused })}`
                    : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
