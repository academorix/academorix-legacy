import { notify } from "@/components/platform/notify";
import {
  isApiError,
  type AdminNotificationSettings,
  type WhatsAppTemplateStatus,
} from "@academorix/api";
import { useTestNotificationChannel } from "@academorix/api/react";
import type { NotificationChannel } from "@academorix/domain";
import {
  Ban,
  CircleCheck,
  CircleExclamation,
  type CircleInfo,
  CirclePause,
  CircleXmark,
  Clock,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { StatusChip } from "@/components/platform/status";
import { useI18n } from "@/components/i18n/i18n";

import { SettingsCard } from "../settings/kit";
import { blockedLanguages, testOutcome, type TestOutcome } from "./channels-model";
import { useNotificationLabels } from "./labels";

/*
 * Backlog 13.8: each channel's state, a "Send test" that goes to the signed-in admin only, and
 * the WhatsApp template's approval per language (mirrored hourly from Meta).
 */

// Tone + icon per template state (S7); a missing template is a warning, not a grey pill.
const TEMPLATE_STYLE: Record<
  WhatsAppTemplateStatus,
  { tone: "success" | "warning" | "danger"; icon: typeof CircleInfo }
> = {
  APPROVED: { tone: "success", icon: CircleCheck },
  PENDING: { tone: "warning", icon: Clock },
  PAUSED: { tone: "warning", icon: CirclePause },
  REJECTED: { tone: "danger", icon: CircleXmark },
  DISABLED: { tone: "danger", icon: Ban },
  MISSING: { tone: "warning", icon: CircleExclamation },
};

export function ChannelsCard({
  settings,
  readOnly,
}: {
  settings: AdminNotificationSettings;
  readOnly: boolean;
}) {
  const { t, format } = useI18n();
  const labels = useNotificationLabels();
  const test = useTestNotificationChannel();
  const [testing, setTesting] = useState<NotificationChannel | null>(null);
  // The last result per channel stays on the row; a toast alone is gone before it is read.
  const [results, setResults] = useState<Partial<Record<NotificationChannel, TestOutcome>>>({});
  const blocked = blockedLanguages(settings.whatsappTemplate.languages);

  const onTest = async (channel: NotificationChannel) => {
    setTesting(channel);
    try {
      const r = await test.mutateAsync({ channel });
      const outcome = testOutcome(r);
      setResults((m) => ({ ...m, [channel]: outcome }));
      if (outcome === "sent")
        notify.success(
          t("console.ops.notifications.settings.testSent", { channel: labels.channel(channel) }),
        );
      else if (outcome === "skipped")
        notify.warning(
          t("console.ops.notifications.settings.testNotSent", { channel: labels.channel(channel) }),
          { description: r.note ?? undefined },
        );
      else
        notify.danger(
          t("console.ops.notifications.settings.testNotSent", { channel: labels.channel(channel) }),
          { description: r.note ?? t("console.ops.notifications.settings.tryAgain") },
        );
    } catch (e) {
      setResults((m) => ({ ...m, [channel]: "failed" }));
      notify.danger(
        t("console.ops.notifications.settings.testNotSent", { channel: labels.channel(channel) }),
        {
          description: isApiError(e) ? e.message : t("console.ops.notifications.settings.tryAgain"),
        },
      );
    } finally {
      setTesting(null);
    }
  };

  return (
    <SettingsCard
      flush
      helper={t("console.ops.notifications.settings.channelsHint")}
      title={t("console.ops.notifications.settings.channels")}
    >
      {settings.channels.length === 0 ? (
        <p className="type-small px-4 py-3 text-muted sm:px-5">
          {t("console.ops.notifications.settings.channelsEmpty")}
        </p>
      ) : null}
      <ul>
        {settings.channels.map((c) => (
          <li
            key={c.channel}
            className="flex flex-wrap items-center gap-3 border-t border-separator px-4 py-3 first:border-t-0 sm:px-5"
          >
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{labels.channel(c.channel)}</span>
              {c.channel === "whatsapp" ? (
                <span className="mt-1 flex flex-wrap items-center gap-1.5">
                  <span className="type-small text-muted">
                    {t("console.ops.notifications.settings.whatsappTemplate", {
                      name: settings.whatsappTemplate.name,
                    })}
                  </span>
                  {settings.whatsappTemplate.languages.map((l) => (
                    <StatusChip
                      key={l.language}
                      {...TEMPLATE_STYLE[l.status]}
                      label={`${l.language.toUpperCase()} · ${t(`console.ops.notifications.settings.templateStatus.${l.status}`)}`}
                    />
                  ))}
                  {settings.whatsappTemplate.languages.length === 0 ? (
                    <span className="type-small text-muted">
                      {t("console.ops.notifications.settings.templatesNone")}
                    </span>
                  ) : null}
                </span>
              ) : null}
              {c.channel === "whatsapp" && blocked.length > 0 ? (
                <span className="type-small mt-1 block text-muted">
                  {t("console.ops.notifications.settings.templatesBlocked", {
                    languages: format.list(blocked.map((l) => l.toUpperCase())),
                  })}
                </span>
              ) : null}
              {results[c.channel] ? (
                <span className="type-small mt-1 block text-muted" role="status">
                  {t(
                    `console.ops.notifications.settings.testResult.${results[c.channel] ?? "failed"}`,
                  )}
                </span>
              ) : null}
              {!readOnly && !c.available ? (
                <span className="type-small mt-1 block text-muted">
                  {t("console.ops.notifications.settings.testNeedsSetup")}
                </span>
              ) : null}
            </span>
            <StatusChip
              icon={c.available ? CircleCheck : CircleExclamation}
              label={
                c.available
                  ? t("console.ops.notifications.settings.channelReady")
                  : t("console.ops.notifications.settings.channelNotSetUp")
              }
              tone={c.available ? "success" : "warning"}
            />
            {readOnly ? null : (
              <Button
                aria-label={t("console.ops.notifications.settings.testOn", {
                  channel: labels.channel(c.channel),
                })}
                isDisabled={!c.available || (testing !== null && testing !== c.channel)}
                isPending={testing === c.channel}
                className="min-h-11 sm:min-h-0"
                size="sm"
                variant="secondary"
                onPress={() => void onTest(c.channel)}
              >
                {t("console.ops.notifications.settings.sendTest")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </SettingsCard>
  );
}
