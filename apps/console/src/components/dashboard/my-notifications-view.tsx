import { isApiError } from "@academorix/api";
import {
  useNotificationPreferences,
  useUpdateNotificationPreferences,
} from "@academorix/api/react";
import {
  channelEnabled,
  type NotificationCategory,
  type NotificationChannel,
} from "@academorix/domain";
import { Lock } from "@gravity-ui/icons";
import { Switch } from "@heroui/react";

import { AudienceNote, notify } from "@/components/platform";
import { useCanOpen } from "@/lib/access";
import { useT } from "@/lib/i18n";

import { PageShell } from "./layout";
import { ErrorNote, Panel, RowsSkeleton } from "./ui";

/*
 * Me › My notifications (/me/notifications, #52 A): the signed-in person's own category ×
 * channel matrix, open to every console role. Mandatory cells are locked on (with the server's
 * reason); every toggle saves at once. Labels are the server's, like the mobile screen.
 */
export function MyNotificationsView() {
  const t = useT();
  const canOpen = useCanOpen();
  const prefs = useNotificationPreferences();
  const save = useUpdateNotificationPreferences();
  const title = t("console.me.notifications.title");

  const toggle = async (c: NotificationCategory, ch: NotificationChannel, on: boolean) => {
    try {
      await save.mutateAsync({
        patch: {
          matrix: { [c]: { [ch]: on } } as Partial<
            Record<NotificationCategory, Partial<Record<NotificationChannel, boolean>>>
          >,
        },
      });
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.me.notifications.saveFailed"));
    }
  };

  let body;
  if (prefs.isPending) body = <RowsSkeleton label={title} rows={6} />;
  else if (prefs.isError)
    body = <ErrorNote error={prefs.error} onRetry={() => void prefs.refetch()} />;
  else {
    const v = prefs.data;
    const channels = v.channels.filter((c) => c.available);
    body = (
      <div className="overflow-x-auto rounded-lg border border-separator">
        <table className="w-full min-w-[420px] text-sm">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr className="border-b border-separator text-muted">
              <th className="px-3 py-2 text-start font-medium" scope="col">
                {t("console.onb.notifications.category")}
              </th>
              {channels.map((ch) => (
                <th key={ch.channel} className="w-24 px-3 py-2 text-center font-medium" scope="col">
                  {ch.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {v.categories.map((cat) => (
              <tr key={cat.category} className="border-b border-separator last:border-0">
                <th className="px-3 py-2 text-start font-normal" scope="row">
                  <span className="block font-medium">{cat.label}</span>
                  {cat.mandatoryReason ? (
                    <span className="type-caption block text-muted">{cat.mandatoryReason}</span>
                  ) : null}
                </th>
                {channels.map((ch) => {
                  const locked = cat.locked.includes(ch.channel);
                  const label = `${cat.label} · ${ch.label}`;
                  return (
                    <td key={ch.channel} className="px-3 py-2 text-center">
                      <span className="inline-flex items-center gap-1">
                        <Switch
                          aria-label={
                            locked ? `${label} — ${t("console.onb.notifications.locked")}` : label
                          }
                          isDisabled={locked || save.isPending}
                          isSelected={
                            locked || channelEnabled(v.preference, cat.category, ch.channel)
                          }
                          size="sm"
                          onChange={(on) => void toggle(cat.category, ch.channel, on)}
                        >
                          <Switch.Content>
                            <Switch.Control>
                              <Switch.Thumb />
                            </Switch.Control>
                          </Switch.Content>
                        </Switch>
                        {locked ? <Lock aria-hidden className="size-3 text-muted" /> : null}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <PageShell
      description={t("console.me.notifications.description")}
      title={title}
      variant="document"
    >
      <AudienceNote
        audience="personal"
        link={
          canOpen("/settings/notifications")
            ? {
                to: "/settings/notifications",
                label: t("console.audience.notifications.openDefaults"),
              }
            : undefined
        }
      >
        {t("console.audience.notifications.personal")}
      </AudienceNote>
      <Panel description={t("console.me.notifications.helper")} title={title}>
        {body}
      </Panel>
    </PageShell>
  );
}
