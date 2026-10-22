import { notify } from "@/components/platform/notify";
import {
  isApiError,
  type AdminNotificationSettings,
  type WhatsAppTemplateStatus,
} from "@academorix/api";
import { useTestNotificationChannel } from "@academorix/api/react";
import type { NotificationChannel } from "@academorix/domain";
import { Button, Chip } from "@heroui/react";
import { useState } from "react";

import { useT } from "@/lib/i18n";

import { SettingsCard } from "../settings/kit";
import { useNotificationLabels } from "./labels";

/*
 * Backlog 13.8: each channel's state, a "Send test" that goes to the signed-in admin only, and
 * the WhatsApp template's approval per language (mirrored hourly from Meta).
 */

const TEMPLATE_TONE: Record<WhatsAppTemplateStatus, "success" | "warning" | "danger" | "default"> =
  {
    APPROVED: "success",
    PENDING: "warning",
    PAUSED: "warning",
    REJECTED: "danger",
    DISABLED: "danger",
    MISSING: "default",
  };

export function ChannelsCard({
  settings,
  readOnly,
}: {
  settings: AdminNotificationSettings;
  readOnly: boolean;
}) {
  const t = useT();
  const labels = useNotificationLabels();
  const test = useTestNotificationChannel();
  const [testing, setTesting] = useState<NotificationChannel | null>(null);

  const onTest = async (channel: NotificationChannel) => {
    setTesting(channel);
    try {
      const r = await test.mutateAsync({ channel });
      if (r.status === "sent")
        notify.success(
          t("console.ops.notifications.settings.testSent", { channel: labels.channel(channel) }),
        );
      else
        notify.warning(
          t("console.ops.notifications.settings.testNotSent", { channel: labels.channel(channel) }),
          { description: r.note ?? undefined },
        );
    } catch (e) {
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
                    <Chip key={l.language} color={TEMPLATE_TONE[l.status]} size="sm" variant="soft">
                      <Chip.Label>
                        {l.language.toUpperCase()} ·{" "}
                        {t(`console.ops.notifications.settings.templateStatus.${l.status}`)}
                      </Chip.Label>
                    </Chip>
                  ))}
                </span>
              ) : null}
            </span>
            <Chip color={c.available ? "success" : "default"} size="sm" variant="soft">
              <Chip.Label>
                {c.available
                  ? t("console.ops.notifications.settings.channelReady")
                  : t("console.ops.notifications.settings.channelNotSetUp")}
              </Chip.Label>
            </Chip>
            {readOnly ? null : (
              <Button
                aria-label={t("console.ops.notifications.settings.testOn", {
                  channel: labels.channel(c.channel),
                })}
                isDisabled={!c.available || (testing !== null && testing !== c.channel)}
                isPending={testing === c.channel}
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
