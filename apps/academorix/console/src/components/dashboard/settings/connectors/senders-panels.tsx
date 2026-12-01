import { useAdminNotificationSettings, useMarketingSettings } from "@academorix/api/react";
import {
  Ban,
  CircleCheck,
  CircleExclamation,
  type CircleInfo,
  CircleXmark,
  Clock,
  CirclePause,
  Comment,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useNavigate } from "react-router";

import { ExternalLink } from "@/components/platform/external-link";
import { PageState } from "@/components/platform/page-states";
import { StatusChip, type StatusTone } from "@/components/platform/status";
import { useT } from "@/components/i18n/i18n";

import { SettingsCard } from "../kit";
import {
  emailSenderSummary,
  smsSenderSummary,
  templateRows,
  templateState,
  whatsappSummary,
  type SenderState,
  type SenderSummary,
  type SmsSenderInput,
  type TemplateStatus,
} from "./senders-model";

/*
 * Own senders (R1-61): the academy's WhatsApp number and templates, its SMS sender ID and its
 * email sending domain. Each shows its state in an icon and a word, the provider's reason as
 * returned, and the one thing to do next. WhatsApp reads the notification settings the server
 * already returns; the SMS sender ID reads the SMS provider; the email sending domain has no
 * server endpoint yet, so it says so plainly and offers no button that would do nothing.
 */

const STATE_LOOK: Record<SenderState, { tone: StatusTone; icon: typeof CircleInfo }> = {
  not_set_up: { tone: "default", icon: Comment },
  pending: { tone: "warning", icon: Clock },
  verified: { tone: "success", icon: CircleCheck },
  paused: { tone: "warning", icon: CirclePause },
  rejected: { tone: "danger", icon: CircleXmark },
};

/** An empty state that says what is missing and why (title + why line). */
const nothingYet = (title: string, why: string) => ({ title, why });

export function SenderStateChip({ state }: { state: SenderState }) {
  const t = useT();
  const { tone, icon } = STATE_LOOK[state];
  return <StatusChip icon={icon} label={t(`console.senders.state.${state}`)} tone={tone} />;
}

const TEMPLATE_ICON: Record<TemplateStatus, typeof CircleInfo> = {
  APPROVED: CircleCheck,
  PENDING: Clock,
  PAUSED: CirclePause,
  REJECTED: CircleXmark,
  DISABLED: Ban,
  MISSING: CircleExclamation,
};

const TEMPLATE_TONE: Record<SenderState, StatusTone> = {
  verified: "success",
  pending: "warning",
  paused: "warning",
  rejected: "danger",
  not_set_up: "default",
};

/** The state, the provider's reason as returned, and what to do next. */
function SenderStatus({ summary }: { summary: SenderSummary }) {
  const t = useT();
  return (
    <dl className="type-small space-y-3">
      {summary.reason ? (
        <div role="alert">
          <dt className="font-semibold">{t("console.senders.reason")}</dt>
          <dd className="text-danger">{summary.reason}</dd>
        </div>
      ) : null}
      <div>
        <dt className="font-semibold">{t("console.senders.nextTitle")}</dt>
        <dd className="text-muted">{t.dynamic(summary.nextKey, summary.nextKey)}</dd>
      </div>
    </dl>
  );
}

const LANGUAGE_NAMES = (language: string) => language.toUpperCase();

/** WhatsApp: channel readiness and Meta's approval of the message template, per language. */
export function WhatsAppSenderPanel() {
  const t = useT();
  const q = useAdminNotificationSettings();
  const data = q.data;
  const channelReady = data?.channels.find((c) => c.channel === "whatsapp")?.available ?? false;
  const rows = data ? templateRows(data.whatsappTemplate.languages) : [];
  const summary = data ? whatsappSummary(channelReady, data.whatsappTemplate.languages) : null;
  return (
    <>
      <SettingsCard
        action={summary ? <SenderStateChip state={summary.state} /> : null}
        helper={t("console.senders.whatsapp.helper")}
        title={t("console.senders.whatsapp.number")}
      >
        <PageState
          empty={nothingYet(
            t("console.senders.whatsapp.number"),
            t("console.senders.whatsapp.numberEmptyWhy"),
          )}
          error={q.error}
          isPending={q.isPending}
          onRetry={() => void q.refetch()}
        >
          {summary ? (
            <div className="space-y-4">
              <SenderStatus summary={summary} />
              <ExternalLink href="https://business.facebook.com/wa/manage/home/">
                {t("console.senders.whatsapp.manager")}
              </ExternalLink>
            </div>
          ) : null}
        </PageState>
      </SettingsCard>
      <SettingsCard
        flush
        helper={
          data
            ? t("console.senders.whatsapp.templatesHelper", { name: data.whatsappTemplate.name })
            : undefined
        }
        title={t("console.senders.whatsapp.templates")}
      >
        <PageState
          count={data ? rows.length : undefined}
          empty={nothingYet(
            t("console.senders.whatsapp.templatesEmpty"),
            t("console.senders.whatsapp.templatesEmptyWhy"),
          )}
          error={q.error}
          isPending={q.isPending}
          onRetry={() => void q.refetch()}
        >
          <ul
            aria-label={t("console.senders.whatsapp.templates")}
            className="divide-y divide-separator"
          >
            {rows.map((l) => (
              <li key={l.language} className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="font-medium" dir="ltr" lang={l.language}>
                  {LANGUAGE_NAMES(l.language)}
                </span>
                <StatusChip
                  icon={TEMPLATE_ICON[l.status]}
                  label={t(`console.ops.notifications.settings.templateStatus.${l.status}`)}
                  tone={TEMPLATE_TONE[templateState(l.status)]}
                />
              </li>
            ))}
          </ul>
        </PageState>
      </SettingsCard>
    </>
  );
}

/** SMS sender ID: its state from the provider's verification; registration happens at the provider. */
export function SmsSenderIdCard({ view }: { view: SmsSenderInput }) {
  const t = useT();
  const summary = smsSenderSummary(view);
  return (
    <SettingsCard
      action={<SenderStateChip state={summary.state} />}
      helper={t("console.senders.sms.helper")}
      title={t("console.senders.sms.title")}
    >
      <div className="space-y-4">
        <p className="type-small">
          <span className="text-muted">{t("console.senders.sms.sender")}: </span>
          {view.sender?.trim() ? (
            <code dir="ltr">{view.sender}</code>
          ) : (
            <span className="text-muted">{t("console.senders.sms.senderNone")}</span>
          )}
        </p>
        <SenderStatus summary={summary} />
        <p className="type-small text-muted">{t("console.senders.sms.gap")}</p>
      </div>
    </SettingsCard>
  );
}

/** Email: the sender the academy already sets, and the sending domain, which has no endpoint yet. */
export function EmailSenderPanel() {
  const t = useT();
  const q = useMarketingSettings();
  const navigate = useNavigate();
  const summary = emailSenderSummary();
  return (
    <SettingsCard
      action={<SenderStateChip state={summary.state} />}
      helper={t("console.senders.email.helper")}
      title={t("console.senders.email.title")}
    >
      <PageState
        empty={nothingYet(t("console.senders.email.title"), t("console.senders.email.emptyWhy"))}
        error={q.error}
        isPending={q.isPending}
        onRetry={() => void q.refetch()}
      >
        <div className="space-y-4">
          <dl className="type-small grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-muted">{t("console.senders.email.fromName")}</dt>
              <dd className="font-medium">{q.data?.emailFromName}</dd>
            </div>
            <div>
              <dt className="text-muted">{t("console.senders.email.replyTo")}</dt>
              <dd className="font-medium" dir="ltr">
                {q.data?.emailReplyTo || t("console.senders.email.replyToNone")}
              </dd>
            </div>
          </dl>
          <SenderStatus summary={summary} />
          <p className="type-small text-muted">{t("console.senders.email.gap")}</p>
          <Button
            size="sm"
            variant="secondary"
            onPress={() => void navigate("/marketing/settings")}
          >
            {t("console.senders.email.open")}
          </Button>
        </div>
      </PageState>
    </SettingsCard>
  );
}
