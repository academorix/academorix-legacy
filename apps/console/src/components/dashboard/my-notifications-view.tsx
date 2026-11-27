import { isApiError } from "@academorix/api";
import {
  useNotificationPreferences,
  useUpdateNotificationPreferences,
} from "@academorix/api/react";
import {
  channelEnabled,
  textCellOffered,
  type NotificationCategory,
  type NotificationChannel,
} from "@academorix/domain";
import { Lock } from "@gravity-ui/icons";
import { Button, Switch } from "@heroui/react";
import { useEffect } from "react";

import { EmptyState } from "@/components/platform/empty-state";
import { AudienceNote } from "@/components/platform/audience-note";
import { OPEN_ACCOUNT_EVENT } from "@/components/platform/events";
import { notify } from "@/components/platform/notify";
import { useUndoCopy } from "@/components/platform/settings-window/undoable-save";
import { useCanOpen } from "@/lib/access";
import { useT } from "@/lib/i18n";

import { PageShell } from "./layout";
import { useCategoryOffered } from "./notifications/labels";
import { ErrorNote, RowsSkeleton } from "./ui";

/*
 * My notifications (#52 A, UX backlog B4): the signed-in person's own category x channel matrix,
 * open to every console role, shown as a view of the account drawer. Mandatory cells are locked on
 * (with the server's reason); every toggle saves at once. Labels are the server's, like the mobile
 * screen. The academy's defaults live in Settings; these are personal (E13).
 */
export function MyNotificationsPanel({
  onOpenDefaults,
}: {
  /** Leaves the drawer for the academy's defaults (Settings › Notifications). */
  onOpenDefaults?: (to: string) => void;
} = {}) {
  const t = useT();
  const canOpen = useCanOpen();
  const offered = useCategoryOffered();
  const prefs = useNotificationPreferences();
  const save = useUpdateNotificationPreferences();
  const title = t("console.me.notifications.title");

  const undoCopy = useUndoCopy();
  const write = async (c: NotificationCategory, ch: NotificationChannel, on: boolean) => {
    try {
      await save.mutateAsync({
        patch: {
          matrix: { [c]: { [ch]: on } } as Partial<
            Record<NotificationCategory, Partial<Record<NotificationChannel, boolean>>>
          >,
        },
      });
      return true;
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.me.notifications.saveFailed"));
      return false;
    }
  };
  // Saved at once; the toast offers Undo, which writes the previous cell back (R1-06).
  const toggle = async (
    c: NotificationCategory,
    ch: NotificationChannel,
    on: boolean,
    previous: boolean,
  ) => {
    if (on === previous || !(await write(c, ch, on))) return;
    notify.success(undoCopy.saved, {
      action: {
        label: undoCopy.undo,
        ariaLabel: t("console.me.notifications.undoA11y"),
        onPress: () => void write(c, ch, previous),
      },
    });
  };

  let body;
  if (prefs.isPending) body = <RowsSkeleton label={title} rows={6} />;
  else if (prefs.isError)
    body = <ErrorNote error={prefs.error} onRetry={() => void prefs.refetch()} />;
  else {
    const v = prefs.data;
    const channels = v.channels.filter((c) => c.available);
    const shown = v.categories.filter((cat) => offered(cat.category));
    body =
      shown.length === 0 ? (
        <EmptyState
          why={t("console.settings.r178.notifications.emptyBody")}
          title={t("console.settings.r178.notifications.emptyTitle")}
        />
      ) : (
        <div className="overflow-x-auto rounded-surface border border-separator bg-surface">
          <table className="w-full min-w-[420px] type-small">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr className="border-b border-separator text-muted">
                <th className="px-3 py-2 text-start font-medium" scope="col">
                  {t("console.onb.notifications.category")}
                </th>
                {channels.map((ch) => (
                  <th
                    key={ch.channel}
                    className="w-24 px-3 py-2 text-center font-medium"
                    scope="col"
                  >
                    {ch.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {v.categories
                .filter((cat) => offered(cat.category))
                .map((cat) => (
                  <tr key={cat.category} className="border-b border-separator last:border-0">
                    <th className="px-3 py-2 text-start font-normal" scope="row">
                      <span className="block font-medium">{cat.label}</span>
                      {cat.mandatoryReason ? (
                        <span className="type-caption block text-muted">{cat.mandatoryReason}</span>
                      ) : null}
                    </th>
                    {channels.map((ch) => {
                      const label = `${cat.label} · ${ch.label}`;
                      // FOLLOWUP-G: SMS / WhatsApp only where a kind of the category may use them.
                      if (!textCellOffered(cat.category, ch.channel))
                        return (
                          <td key={ch.channel} className="px-3 py-2 text-center text-muted">
                            <span aria-hidden>–</span>
                            <span className="sr-only">
                              {t("console.me.notifications.notOffered", { label })}
                            </span>
                          </td>
                        );
                      const locked = cat.locked.includes(ch.channel);
                      return (
                        <td key={ch.channel} className="px-3 py-2 text-center">
                          <span className="inline-flex items-center gap-1">
                            <Switch
                              aria-label={
                                locked
                                  ? `${label} — ${t("console.onb.notifications.locked")}`
                                  : label
                              }
                              isDisabled={locked || save.isPending}
                              isSelected={
                                locked || channelEnabled(v.preference, cat.category, ch.channel)
                              }
                              size="sm"
                              onChange={(on) =>
                                void toggle(
                                  cat.category,
                                  ch.channel,
                                  on,
                                  channelEnabled(v.preference, cat.category, ch.channel),
                                )
                              }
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
    <div className="flex flex-col gap-3" data-testid="my-notifications-view">
      <AudienceNote
        audience="personal"
        link={
          canOpen("/settings/notifications")
            ? {
                label: t("console.audience.notifications.openDefaults"),
                ...(onOpenDefaults
                  ? { onPress: () => onOpenDefaults("/settings/notifications") }
                  : { to: "/settings/notifications" }),
              }
            : undefined
        }
      >
        {t("console.audience.notifications.personal")}
      </AudienceNote>
      <p className="type-small text-muted">{t("console.me.notifications.helper")}</p>
      {body}
    </div>
  );
}

/**
 * /me/notifications stays a deep link: it opens the account drawer on this view (the page behind
 * keeps the title and a button, so a closed drawer is never a dead end).
 */
function openNotificationsDrawer() {
  window.dispatchEvent(new CustomEvent(OPEN_ACCOUNT_EVENT, { detail: { view: "notifications" } }));
}

export function MyNotificationsView() {
  const t = useT();
  const open = openNotificationsDrawer;
  // After the shell's own effects have attached their listener (children's effects run first).
  useEffect(() => {
    const id = setTimeout(openNotificationsDrawer, 0);
    return () => clearTimeout(id);
  }, []);
  return (
    <PageShell
      description={t("console.me.notifications.description")}
      title={t("console.me.notifications.title")}
      variant="document"
    >
      <Button variant="secondary" onPress={open}>
        {t("console.me.hub.open")}
      </Button>
    </PageShell>
  );
}
