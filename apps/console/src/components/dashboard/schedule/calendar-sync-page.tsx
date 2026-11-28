import { newIdempotencyKey, type CalendarSyncState } from "@academorix/api";
import {
  CALENDAR_PROVIDERS,
  PROVIDER_LABEL,
  type CalendarProvider,
  type Id,
} from "@academorix/domain";
import { Button, Chip, Label, Switch } from "@heroui/react";
import { notify } from "@/components/platform/notify";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";

import { useI18n, useT } from "@/lib/i18n";

import { SettingsCard, SettingsPage, SettingsRow, SettingsRows } from "../settings/kit";
import { ErrorNote, FormSkeleton } from "../ui";
import { LifecycleChip } from "@/components/platform/status";
import { ConfirmDialog } from "../crud";
import { feedState } from "../notifications/r183-model";
import { useFeeds, useScheduleCommand, useSync } from "./data";
import { SubscribeDrawer } from "./subscribe-drawer";

/*
 * Settings → Calendar sync.
 *  1. ICS subscription links (one-way, any calendar app) — the Subscribe drawer.
 *  2. Two-way staff sync with Google Calendar / Microsoft Outlook: we write sessions
 *     into the coach's calendar and read FREE/BUSY ONLY (never titles or attendees).
 *     OAuth per coach (a client secret is an application secret a human sets); over
 *     http "Connect" sends the coach to the provider's consent page.
 *  3. The console's free/busy overlay toggle.
 *
 * Connecting from here asks the backend to return to this page (`returnTo: "console"`, a name
 * from its allow-list): the callback lands on `/settings/calendar?provider=…&state=…[&error=…]`.
 * `useOAuthReturn` reports the outcome once, refreshes the state and drops the query.
 */

/** Why a provider round trip came back without a connection, in words. */
function returnError(code: string, t: ReturnType<typeof useT>): string {
  if (code === "access_denied" || code === "cancelled")
    return t("console.ops.schedule.sync.cancelled");
  return t("console.ops.schedule.sync.connectFailed");
}

function useOAuthReturn(onReturn: () => void) {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const provider = params.get("provider");
  const error = params.get("error");
  const returned = params.has("state") && provider !== null;
  useEffect(() => {
    if (!returned) return;
    const known = CALENDAR_PROVIDERS.find((x) => x === provider);
    const label = known ? PROVIDER_LABEL[known] : t("console.ops.schedule.sync.calendar");
    if (error) notify.danger(`${label}: ${returnError(error, t)}`);
    else notify.success(t("console.ops.schedule.sync.connected", { provider: label }));
    onReturn();
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        for (const k of ["provider", "state", "error"]) next.delete(k);
        return next;
      },
      { replace: true },
    );
  }, [returned, provider, error, onReturn, setParams, t]);
}

function SyncSwitch({
  label,
  isSelected,
  onChange,
  isDisabled,
}: {
  label: string;
  isSelected: boolean;
  onChange: (v: boolean) => void;
  isDisabled?: boolean;
}) {
  return (
    <Switch isDisabled={isDisabled} isSelected={isSelected} onChange={onChange}>
      <Switch.Content>
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
        <Label className="type-small">{label}</Label>
      </Switch.Content>
    </Switch>
  );
}

export function CalendarSyncSettingsPage() {
  const { t, format } = useI18n();
  const sync = useSync();
  const command = useScheduleCommand<CalendarSyncState>();
  const [subscribe, setSubscribe] = useState(false);
  const feeds = useFeeds(true);
  // Disconnecting stops sessions being written to that person's calendar: ask first.
  const [disconnecting, setDisconnecting] = useState<{
    linkId: string;
    provider: string;
  } | null>(null);
  const s = sync.data;
  useOAuthReturn(sync.refetch);

  const run = async (url: string, values: object, ok: string) => {
    try {
      const res = await command.mutateAsync({
        url,
        method: "post",
        values,
        meta: { idempotencyKey: newIdempotencyKey() },
        successNotification: false,
        errorNotification: false,
      });
      // Over http connecting is a real OAuth round trip: the provider's consent page comes
      // back as `authorizeUrl` and the connection completes server-side after the redirect.
      const consent = res?.data?.authorizeUrl;
      if (consent) {
        window.location.assign(consent);
        return;
      }
      notify.success(ok);
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <SettingsPage
      description={t("console.ops.schedule.sync.description")}
      // Only the signed-in person's own calendar links, connections and overlay
      // (`/calendar/feeds`, `/calendar-sync/…`): no academy or scope setting is saved here.
      editing="none"
      title={t("console.ops.schedule.sync.title")}
    >
      <SettingsCard
        action={
          <Button size="sm" variant="secondary" onPress={() => setSubscribe(true)}>
            {t("console.ops.schedule.subscribe")}
          </Button>
        }
        helper={t("console.ops.schedule.sync.linksHint")}
        title={t("console.ops.schedule.sync.linksTitle")}
      >
        {feeds.data && feeds.data.feeds.length > 0 ? (
          <ul className="divide-y divide-separator">
            {feeds.data.feeds.map((f) => {
              const st = feedState(f);
              return (
                <li key={f.id} className="flex items-center justify-between gap-3 px-1 py-2">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{f.label}</span>
                    <span className="type-data block type-caption text-muted">
                      {f.ownerName} · ••••{f.tokenHint}
                    </span>
                  </span>
                  <LifecycleChip
                    label={
                      st === "in_use"
                        ? t("console.ops.schedule.feed.inUse")
                        : st === "not_opened"
                          ? t("console.ops.schedule.feed.notOpened")
                          : t("console.ops.schedule.feed.revokedState")
                    }
                    status={
                      st === "in_use" ? "active" : st === "not_opened" ? "pending" : "inactive"
                    }
                  />
                </li>
              );
            })}
          </ul>
        ) : null}
      </SettingsCard>

      {sync.isError ? (
        <ErrorNote error={sync.error} onRetry={() => void sync.refetch()} />
      ) : !s ? (
        <FormSkeleton label={t("console.ops.schedule.sync.loading")} rows={3} />
      ) : (
        <>
          <SettingsCard
            flush
            helper={t("console.ops.schedule.sync.staffHint")}
            title={t("console.ops.schedule.sync.staffTitle")}
          >
            <SettingsRows>
              {s.providers.map(({ provider, label }) => {
                const mine = s.links.find((l) => l.provider === provider && s.canConnect);
                return (
                  <SettingsRow
                    key={provider}
                    description={
                      s.canConnect
                        ? mine?.status === "connected"
                          ? t("console.ops.schedule.sync.connectedAs", {
                              account: mine.accountHint,
                            })
                          : t("console.ops.schedule.sync.connectOwn")
                        : t("console.ops.schedule.sync.coachesOnly")
                    }
                    label={label}
                    trailing={
                      s.canConnect ? (
                        mine?.status === "connected" ? (
                          <Button
                            isPending={command.mutation.isPending}
                            size="sm"
                            variant="tertiary"
                            onPress={() => setDisconnecting({ linkId: mine.id, provider: label })}
                          >
                            {t("console.ops.schedule.sync.disconnect")}
                          </Button>
                        ) : (
                          <Button
                            isPending={command.mutation.isPending}
                            size="sm"
                            variant="secondary"
                            onPress={() =>
                              void run(
                                "schedule/sync/connect",
                                { provider: provider as CalendarProvider },
                                t("console.ops.schedule.sync.connected", { provider: label }),
                              )
                            }
                          >
                            {t("console.ops.schedule.sync.connect")}
                          </Button>
                        )
                      ) : null
                    }
                  />
                );
              })}
            </SettingsRows>
          </SettingsCard>

          <SettingsCard
            flush
            helper={t("console.ops.schedule.sync.coachesHint")}
            title={t("console.ops.schedule.sync.coachesTitle")}
          >
            <SettingsRows>
              {s.links.length === 0 ? (
                <SettingsRow
                  description={t("console.ops.schedule.sync.nobodyHint")}
                  label={t("console.ops.schedule.sync.nobody")}
                />
              ) : (
                s.links.map((l) => (
                  <SettingsRow
                    key={l.id}
                    description={`${PROVIDER_LABEL[l.provider]} · ${l.accountHint}${l.lastSyncedAt ? ` · ${t("console.ops.schedule.sync.syncedAt", { time: format.dateTime(l.lastSyncedAt) })}` : ""}`}
                    label={l.staffName}
                    trailing={
                      <span className="flex flex-wrap items-center gap-2">
                        <Chip
                          color={
                            l.status === "connected"
                              ? "success"
                              : l.status === "needs_reauth"
                                ? "warning"
                                : "default"
                          }
                          size="sm"
                          variant="soft"
                        >
                          <Chip.Label>
                            {l.status === "connected"
                              ? t("console.ops.schedule.sync.statusConnected")
                              : l.status === "needs_reauth"
                                ? t("console.ops.schedule.sync.statusReconnect")
                                : t("console.ops.schedule.sync.statusOff")}
                          </Chip.Label>
                        </Chip>
                        {s.canConnect && l.status === "connected" ? (
                          <>
                            <SyncSwitch
                              isSelected={l.pushSessions}
                              label={t("console.ops.schedule.sync.addSessions")}
                              onChange={(v) =>
                                void run(
                                  "schedule/sync/prefs",
                                  { linkId: l.id as Id<"calendarLink">, pushSessions: v },
                                  v
                                    ? t("console.ops.schedule.sync.sessionsOn")
                                    : t("console.ops.schedule.sync.sessionsOff"),
                                )
                              }
                            />
                            <SyncSwitch
                              isSelected={l.readFreeBusy}
                              label={t("console.ops.schedule.sync.shareFreeBusy")}
                              onChange={(v) =>
                                void run(
                                  "schedule/sync/prefs",
                                  { linkId: l.id as Id<"calendarLink">, readFreeBusy: v },
                                  v
                                    ? t("console.ops.schedule.sync.availabilityOn")
                                    : t("console.ops.schedule.sync.availabilityOff"),
                                )
                              }
                            />
                          </>
                        ) : null}
                      </span>
                    }
                  />
                ))
              )}
            </SettingsRows>
          </SettingsCard>

          <SettingsCard
            action={
              <SyncSwitch
                isSelected={s.overlayEnabled}
                label={t("console.ops.schedule.sync.showOnSchedule")}
                onChange={(v) =>
                  void run(
                    "schedule/sync/prefs",
                    { overlayEnabled: v },
                    v
                      ? t("console.ops.schedule.sync.overlayOn")
                      : t("console.ops.schedule.sync.overlayOff"),
                  )
                }
              />
            }
            helper={t("console.ops.schedule.sync.overlayHint")}
            title={t("console.ops.schedule.sync.overlayTitle")}
          />
        </>
      )}
      <SubscribeDrawer isOpen={subscribe} onOpenChange={setSubscribe} />
      <ConfirmDialog
        isOpen={disconnecting !== null}
        spec={{
          title: t("console.notify.r183.cal.disconnectTitle", {
            provider: disconnecting?.provider ?? "",
          }),
          body: t("console.notify.r183.cal.disconnectBody", {
            provider: disconnecting?.provider ?? "",
          }),
          confirmLabel: t("console.ops.schedule.sync.disconnect"),
        }}
        onConfirm={async () => {
          if (!disconnecting) return;
          await run(
            "schedule/sync/disconnect",
            { linkId: disconnecting.linkId },
            t("console.ops.schedule.sync.disconnected", { provider: disconnecting.provider }),
          );
        }}
        onOpenChange={(open) => {
          if (!open) setDisconnecting(null);
        }}
      />
    </SettingsPage>
  );
}
