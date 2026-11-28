import { AudienceNote } from "@/components/platform/audience-note";
import { ClockField } from "@/components/platform/clock-field";
import { LockedReason } from "@/components/platform/inline-help";
import { notify } from "@/components/platform/notify";
import { isApiError, type AdminNotificationSettings, type FallbackChannel } from "@academorix/api";
import { useAdminNotificationSettings, useUpdateNotificationDefaults } from "@academorix/api/react";
import {
  parseClock,
  textCellOffered,
  type DeliveryMode,
  type NotificationCategory,
  type NotificationChannel,
} from "@academorix/domain";
import { Checkbox, Label, Switch } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { useI18n, useT } from "@/lib/i18n";

import { FrameworkCards } from "../settings/framework/framework-page";
import { ContextualSaveBar, SettingsCard, SettingsPage } from "../settings/kit";
import { ErrorNote, FormSkeleton } from "../ui";
import { useCategoryOffered, useNotificationLabels } from "./labels";
import { EnumCombobox } from "../pickers";
import { ChannelsCard } from "./channels-card";
import { unavailableFallbacks } from "./channels-model";
import { WeeklyDigestsCard } from "./weekly-digests-card";

/*
 * /settings/notifications — the academy's defaults (category × channel, instant vs digest,
 * quiet hours) that new members start from, and the channels (fallback order after a failed
 * WhatsApp send, test sends, WhatsApp template status); the template catalogue is under
 * Communication (/communication/notifications/templates). Mandatory cells are
 * locked on. People change their own copy in the app.
 */

/** Every fallback order the academy can pick: both hops either way, one hop, or none. */
const FALLBACK_ORDERS: readonly (readonly FallbackChannel[])[] = [
  ["sms", "email"],
  ["email", "sms"],
  ["sms"],
  ["email"],
  [],
];
const orderId = (o: readonly FallbackChannel[]) => (o.length ? o.join(",") : "none");

interface Draft {
  defaults: AdminNotificationSettings["defaults"];
  modes: AdminNotificationSettings["modes"];
  quietHours: AdminNotificationSettings["quietHours"];
  digestAt: string;
  fallback: readonly FallbackChannel[];
}

const toDraft = (s: AdminNotificationSettings): Draft => ({
  defaults: structuredClone(s.defaults),
  modes: { ...s.modes },
  quietHours: { ...s.quietHours },
  digestAt: s.digestAt,
  fallback: [...s.fallback],
});

const validClock = (v: string) => {
  try {
    parseClock(v);
    return true;
  } catch {
    return false;
  }
};

export function NotificationSettingsPage() {
  const t = useT();
  const q = useAdminNotificationSettings();
  return (
    <SettingsPage
      description={
        <>
          {t("console.ops.notifications.settings.description")}{" "}
          <Link className="text-link" to="/communication/notifications/templates">
            {t("nav.item.notification-templates")}
          </Link>{" "}
          ·{" "}
          <Link className="text-link" to="/communication/notifications/log">
            {t("console.ops.notifications.deliveryLog")}
          </Link>{" "}
          ·{" "}
          <Link className="text-link" to="/me/notifications">
            {t("console.ops.notifications.mine")}
          </Link>
        </>
      }
      // The academy's defaults (`PATCH /notifications/admin/settings`, no scope).
      editing="academy-wide"
      title={t("console.ops.notifications.settings.title")}
    >
      <AudienceNote
        audience="academy"
        link={{ to: "/me/notifications", label: t("console.ops.notifications.mine") }}
      >
        {t("console.audience.notifications.academy")}
      </AudienceNote>
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <FormSkeleton label={t("console.ops.notifications.settings.loading")} rows={6} />
      ) : (
        <Editor settings={q.data} />
      )}
    </SettingsPage>
  );
}

function Editor({ settings }: { settings: AdminNotificationSettings }) {
  const { t, format } = useI18n();
  const labels = useNotificationLabels();
  const offered = useCategoryOffered();
  const save = useUpdateNotificationDefaults();
  const initial = useMemo(() => toDraft(settings), [settings]);
  const [draft, setDraft] = useState<Draft>(initial);
  // New saved settings replace the draft (adjusted while rendering, not in an effect).
  const [seenInitial, setSeenInitial] = useState(initial);
  if (seenInitial !== initial) {
    setSeenInitial(initial);
    setDraft(initial);
  }
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const channels = settings.channels.filter((c) => c.available);
  const readOnly = !settings.canEdit;
  const clocksValid =
    validClock(draft.quietHours.start) &&
    validClock(draft.quietHours.end) &&
    validClock(draft.digestAt);

  const setCell = (cat: NotificationCategory, ch: NotificationChannel, on: boolean) =>
    setDraft((d) => ({
      ...d,
      defaults: { ...d.defaults, [cat]: { ...d.defaults[cat], [ch]: on } },
    }));

  const onSave = async () => {
    if (!clocksValid)
      return void notify.danger(t("console.ops.notifications.settings.clockInvalid"));
    try {
      await save.mutateAsync({
        matrix: draft.defaults,
        modes: draft.modes,
        quietHours: draft.quietHours,
        digestAt: draft.digestAt,
        fallback: draft.fallback,
      });
      notify.success(t("console.ops.notifications.settings.saved"));
    } catch (e) {
      notify.danger(t("console.ops.notifications.settings.saveFailed"), {
        description: isApiError(e) ? e.message : t("console.ops.notifications.settings.tryAgain"),
      });
    }
  };

  return (
    <>
      <SettingsCard
        flush
        helper={
          readOnly
            ? t("console.ops.notifications.settings.viewOnly")
            : t("console.ops.notifications.settings.mandatoryHint")
        }
        title={t("console.ops.notifications.settings.categoryDefaults")}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] type-small">
            <caption className="sr-only">
              {t("console.ops.notifications.settings.tableCaption")}
            </caption>
            <thead>
              <tr className="border-b border-separator text-start type-caption text-muted">
                <th className="px-4 py-2 text-start font-medium sm:px-5" scope="col">
                  {t("console.ops.notifications.log.category")}
                </th>
                {channels.map((c) => (
                  <th key={c.channel} className="px-2 py-2 text-center font-medium" scope="col">
                    {labels.channel(c.channel)}
                  </th>
                ))}
                <th className="px-4 py-2 text-start font-medium" scope="col">
                  {t("console.ops.notifications.settings.delivery")}
                </th>
              </tr>
            </thead>
            <tbody>
              {settings.categories
                .filter((cat) => offered(cat.category))
                .map((cat) => (
                  <tr key={cat.category} className="border-b border-separator last:border-b-0">
                    <th className="px-4 py-2.5 text-start font-normal sm:px-5" scope="row">
                      <span className="flex items-center gap-1.5 font-medium">
                        {t(`notifications.category.${cat.category}`)}
                        {cat.mandatory ? (
                          <LockedReason
                            label={t(`notifications.category.${cat.category}`)}
                            reason={
                              cat.mandatoryReason ?? t("console.onb.notifications.lockedHint")
                            }
                            title={t("console.ops.notifications.settings.alwaysOn")}
                          />
                        ) : null}
                      </span>
                      <span className="type-small block text-muted">
                        {cat.mandatoryReason ??
                          t(`notifications.category.${cat.category}.description`)}
                      </span>
                    </th>
                    {channels.map((c) => {
                      // FOLLOWUP-G: SMS / WhatsApp only where a kind of the category may use them.
                      if (!textCellOffered(cat.category, c.channel))
                        return (
                          <td key={c.channel} className="px-2 py-2.5 text-center text-muted">
                            <span aria-hidden>–</span>
                            <span className="sr-only">
                              {t("console.ops.notifications.settings.notOffered", {
                                category: labels.category(cat.category),
                                channel: labels.channel(c.channel),
                              })}
                            </span>
                          </td>
                        );
                      const locked = cat.locked.includes(c.channel);
                      const on = locked || draft.defaults[cat.category][c.channel];
                      return (
                        <td key={c.channel} className="px-2 py-2.5 text-center">
                          <Checkbox
                            aria-label={t(
                              locked
                                ? "console.ops.notifications.settings.cellLocked"
                                : "console.ops.notifications.settings.cell",
                              {
                                category: labels.category(cat.category),
                                channel: labels.channel(c.channel),
                              },
                            )}
                            className="inline-flex"
                            isDisabled={locked || readOnly}
                            isSelected={on}
                            onChange={(v) => setCell(cat.category, c.channel, v)}
                          >
                            <Checkbox.Content>
                              <Checkbox.Control>
                                <Checkbox.Indicator />
                              </Checkbox.Control>
                            </Checkbox.Content>
                          </Checkbox>
                        </td>
                      );
                    })}
                    <td className="px-4 py-2.5">
                      {cat.mandatory ? (
                        <span className="type-caption text-muted">
                          {t("console.ops.notifications.settings.instant")}
                        </span>
                      ) : (
                        <EnumCombobox
                          className="w-36"
                          hideLabel
                          isDisabled={readOnly}
                          label={t("console.ops.notifications.settings.deliveryOf", {
                            category: labels.category(cat.category),
                          })}
                          options={[
                            {
                              id: "instant",
                              label: t("console.ops.notifications.settings.instant"),
                            },
                            { id: "digest", label: t("console.ops.notifications.settings.digest") },
                          ]}
                          value={draft.modes[cat.category]}
                          onChange={(k) =>
                            k &&
                            setDraft((d) => ({
                              ...d,
                              modes: { ...d.modes, [cat.category]: k as DeliveryMode },
                            }))
                          }
                        />
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        <p className="type-small px-4 py-3 text-muted sm:px-5">
          {t("console.ops.notifications.settings.comingLater", {
            channels: format.list(
              settings.channels.filter((c) => !c.available).map((c) => labels.channel(c.channel)),
            ),
          })}
        </p>
      </SettingsCard>

      <SettingsCard
        helper={t("console.ops.notifications.settings.quietHint")}
        title={t("console.ops.notifications.settings.quietTitle")}
      >
        <div className="space-y-4">
          <Switch
            isDisabled={readOnly}
            isSelected={draft.quietHours.enabled}
            onChange={(on) =>
              setDraft((d) => ({ ...d, quietHours: { ...d.quietHours, enabled: on } }))
            }
          >
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Label>{t("console.ops.notifications.settings.quietDefault")}</Label>
            </Switch.Content>
          </Switch>
          <div className="grid gap-3 sm:grid-cols-3">
            {(
              [
                [
                  t("console.ops.notifications.settings.from"),
                  draft.quietHours.start,
                  (v: string) =>
                    setDraft((d) => ({ ...d, quietHours: { ...d.quietHours, start: v } })),
                ],
                [
                  t("console.ops.notifications.settings.until"),
                  draft.quietHours.end,
                  (v: string) =>
                    setDraft((d) => ({ ...d, quietHours: { ...d.quietHours, end: v } })),
                ],
                [
                  t("console.ops.notifications.settings.digestAt"),
                  draft.digestAt,
                  (v: string) => setDraft((d) => ({ ...d, digestAt: v })),
                ],
              ] as const
            ).map(([label, value, onChange]) => (
              <ClockField
                key={label}
                isDisabled={readOnly}
                isInvalid={!validClock(value)}
                label={label}
                value={value}
                onChange={onChange}
              />
            ))}
          </div>
        </div>
      </SettingsCard>

      <WeeklyDigestsCard />

      {/* FOLLOWUP-B and NS11: academy switches kept in the settings framework. */}
      <FrameworkCards
        groups={["urgentNotices", "familyInvites"]}
        page="notifications"
        scope="tenant"
      />

      <SettingsCard
        helper={t("console.ops.notifications.settings.fallbackHint")}
        title={t("console.ops.notifications.settings.fallbackTitle")}
      >
        <EnumCombobox
          className="max-w-xs"
          isDisabled={readOnly}
          label={t("console.ops.notifications.settings.fallbackLabel")}
          options={FALLBACK_ORDERS.map((o) => ({
            id: orderId(o),
            label:
              o.length === 0
                ? t("console.ops.notifications.settings.fallbackNone")
                : o.length === 1
                  ? labels.channel(o[0]!)
                  : t("console.ops.notifications.settings.fallbackThen", {
                      first: labels.channel(o[0]!),
                      second: labels.channel(o[1]!),
                    }),
          }))}
          value={orderId(draft.fallback)}
          onChange={(k) => {
            const next = FALLBACK_ORDERS.find((o) => orderId(o) === k);
            if (next) setDraft((d) => ({ ...d, fallback: next }));
          }}
        />
        {unavailableFallbacks(draft.fallback, settings.channels).length > 0 ? (
          <p className="type-small mt-3 text-warning" role="status">
            {t("console.ops.notifications.settings.fallbackUnavailable", {
              channels: format.list(
                unavailableFallbacks(draft.fallback, settings.channels).map((c) =>
                  labels.channel(c),
                ),
              ),
            })}
          </p>
        ) : null}
        {settings.channels.find((c) => c.channel === "whatsapp")?.available === false ? (
          <p className="type-small mt-3 text-muted">
            {t("console.ops.notifications.settings.fallbackWhatsappOff")}
          </p>
        ) : null}
        {readOnly ? (
          <p className="type-small mt-3 text-muted">
            {t("console.ops.notifications.settings.viewOnly")}
          </p>
        ) : null}
      </SettingsCard>

      <ChannelsCard readOnly={readOnly} settings={settings} />

      {/* The email preview moved to Branding → Email (backlog E14). */}
      <SettingsCard
        action={
          <Link
            className="type-small font-medium text-link underline-offset-2 hover:underline"
            to="/settings/branding/email"
          >
            {t("console.ops.notifications.emailBranding.open")}
          </Link>
        }
        helper={t("console.ops.notifications.emailBranding.movedHelper")}
        title={t("console.ops.notifications.emailBranding.title")}
      >
        <p className="type-small text-muted">
          {t("console.ops.notifications.emailBranding.movedBody")}
        </p>
      </SettingsCard>

      {readOnly ? null : (
        <ContextualSaveBar
          dirty={dirty}
          saving={save.isPending}
          onDiscard={() => setDraft(initial)}
          onSave={() => void onSave()}
        />
      )}
    </>
  );
}
