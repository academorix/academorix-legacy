import { newIdempotencyKey, type CalendarSyncState } from "@academorix/api";
import {
  CALENDAR_PROVIDERS,
  PROVIDER_LABEL,
  type CalendarProvider,
  type Id,
} from "@academorix/domain";
import { Button, Chip, Label, Switch, toast } from "@heroui/react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";

import { describeError } from "../refine/http-error";
import { SettingsCard, SettingsPage, SettingsRow, SettingsRows } from "../settings/kit";
import { ErrorNote, RowsSkeleton } from "../ui";
import { useScheduleCommand, useSync } from "./data";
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
function returnError(code: string): string {
  if (code === "access_denied" || code === "cancelled") return "You cancelled the connection.";
  return "The calendar couldn't be connected. Try again.";
}

function useOAuthReturn(onReturn: () => void) {
  const [params, setParams] = useSearchParams();
  const provider = params.get("provider");
  const error = params.get("error");
  const returned = params.has("state") && provider !== null;
  useEffect(() => {
    if (!returned) return;
    const known = CALENDAR_PROVIDERS.find((x) => x === provider);
    const label = known ? PROVIDER_LABEL[known] : "Calendar";
    if (error) toast.danger(`${label}: ${returnError(error)}`);
    else toast.success(`${label} connected`);
    onReturn();
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        for (const k of ["provider", "state", "error"]) next.delete(k);
        return next;
      },
      { replace: true },
    );
  }, [returned, provider, error, onReturn, setParams]);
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
      <Switch.Control>
        <Switch.Thumb />
      </Switch.Control>
      <Switch.Content>
        <Label className="text-sm">{label}</Label>
      </Switch.Content>
    </Switch>
  );
}

export function CalendarSyncSettingsPage() {
  const sync = useSync();
  const command = useScheduleCommand<CalendarSyncState>();
  const [subscribe, setSubscribe] = useState(false);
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
      toast.success(ok);
    } catch (e) {
      toast.danger(describeError(e));
    }
  };

  return (
    <SettingsPage
      description="Put sessions in the calendars people already use, and check coaches' availability before booking."
      title="Calendar sync"
    >
      <SettingsCard
        action={
          <Button size="sm" variant="secondary" onPress={() => setSubscribe(true)}>
            Subscribe to calendar
          </Button>
        }
        helper="One-way links for Google, Apple and Outlook. Each link has its own secret and can be revoked. Feeds carry team, time and venue — never athletes' names beyond a family's own children's first names."
        title="Calendar links (iCal)"
      />

      {sync.isError ? (
        <ErrorNote error={sync.error} onRetry={() => void sync.refetch()} />
      ) : !s ? (
        <RowsSkeleton label="Loading calendar sync" rows={3} />
      ) : (
        <>
          <SettingsCard
            flush
            helper="Coaches connect their own calendar. We add their sessions to it and read free/busy only — event titles and attendees never leave their calendar."
            title="Staff calendars (two-way)"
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
                          ? `Connected as ${mine.accountHint}`
                          : "Connect your own calendar"
                        : "Only staff with a coaching profile connect a calendar"
                    }
                    label={label}
                    trailing={
                      s.canConnect ? (
                        mine?.status === "connected" ? (
                          <Button
                            size="sm"
                            variant="tertiary"
                            onPress={() =>
                              void run(
                                "schedule/sync/disconnect",
                                { linkId: mine.id },
                                `${label} disconnected`,
                              )
                            }
                          >
                            Disconnect
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            onPress={() =>
                              void run(
                                "schedule/sync/connect",
                                { provider: provider as CalendarProvider },
                                `${label} connected`,
                              )
                            }
                          >
                            Connect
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
            helper="Who shares availability. Accounts are masked."
            title="Connected coaches"
          >
            <SettingsRows>
              {s.links.length === 0 ? (
                <SettingsRow
                  description="No coach has connected a calendar yet."
                  label="Nobody yet"
                />
              ) : (
                s.links.map((l) => (
                  <SettingsRow
                    key={l.id}
                    description={`${PROVIDER_LABEL[l.provider]} · ${l.accountHint}${l.lastSyncedAt ? ` · synced ${new Date(l.lastSyncedAt).toLocaleString()}` : ""}`}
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
                              ? "Connected"
                              : l.status === "needs_reauth"
                                ? "Reconnect"
                                : "Off"}
                          </Chip.Label>
                        </Chip>
                        {s.canConnect && l.status === "connected" ? (
                          <>
                            <SyncSwitch
                              isSelected={l.pushSessions}
                              label="Add sessions"
                              onChange={(v) =>
                                void run(
                                  "schedule/sync/prefs",
                                  { linkId: l.id as Id<"calendarLink">, pushSessions: v },
                                  v ? "Sessions will be added" : "Sessions won't be added",
                                )
                              }
                            />
                            <SyncSwitch
                              isSelected={l.readFreeBusy}
                              label="Share free/busy"
                              onChange={(v) =>
                                void run(
                                  "schedule/sync/prefs",
                                  { linkId: l.id as Id<"calendarLink">, readFreeBusy: v },
                                  v ? "Availability shared" : "Availability hidden",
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
                label="Show on the schedule"
                onChange={(v) =>
                  void run(
                    "schedule/sync/prefs",
                    { overlayEnabled: v },
                    v ? "Availability overlay on" : "Availability overlay off",
                  )
                }
              />
            }
            helper="Shows connected coaches' busy times as hatched blocks on the Schedule (coach filter and resource lanes), and warns when a session lands on one."
            title="Free/busy overlay"
          />
        </>
      )}
      <SubscribeDrawer isOpen={subscribe} onOpenChange={setSubscribe} />
    </SettingsPage>
  );
}
