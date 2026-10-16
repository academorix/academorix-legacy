import { notify } from "@/components/platform/notify";
import { isApiError, type AdminNotificationSettings, type ChannelTestChannel } from "@academorix/api";
import {
  useAdminNotificationSettings,
  useSendChannelTest,
  useUpdateNotificationDefaults,
} from "@academorix/api/react";
import {
  parseClock,
  type DeliveryMode,
  type NotificationCategory,
  type NotificationChannel,
} from "@academorix/domain";
import { Envelope, Lock } from "@gravity-ui/icons";
import { Button, Checkbox, Chip, Input, Label, Switch, TextField } from "@heroui/react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";

import { useI18n, useT } from "@/lib/i18n";

import { ContextualSaveBar, SettingsCard, SettingsPage } from "../settings/kit";
import { ErrorNote, FormSkeleton } from "../ui";
import { useNotificationLabels } from "./labels";
import { EnumCombobox } from "../pickers";

/*
 * /settings/notifications — the academy's defaults (category × channel, instant vs digest,
 * quiet hours) that new members start from, and the template list. Mandatory cells are
 * locked on. People change their own copy in the app.
 */

interface Draft {
  defaults: AdminNotificationSettings["defaults"];
  modes: AdminNotificationSettings["modes"];
  quietHours: AdminNotificationSettings["quietHours"];
  digestAt: string;
}

const toDraft = (s: AdminNotificationSettings): Draft => ({
  defaults: structuredClone(s.defaults),
  modes: { ...s.modes },
  quietHours: { ...s.quietHours },
  digestAt: s.digestAt,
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
          <Link className="text-link" to="/communication/notifications/log">
            {t("console.ops.notifications.deliveryLog")}
          </Link>
        </>
      }
      title={t("console.ops.notifications.title")}
    >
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
  const save = useUpdateNotificationDefaults();
  const initial = useMemo(() => toDraft(settings), [settings]);
  const [draft, setDraft] = useState<Draft>(initial);
  useEffect(() => setDraft(initial), [initial]);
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
          <table className="w-full min-w-[560px] text-sm">
            <caption className="sr-only">
              {t("console.ops.notifications.settings.tableCaption")}
            </caption>
            <thead>
              <tr className="border-b border-separator text-start text-xs text-muted">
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
              {settings.categories.map((cat) => (
                <tr key={cat.category} className="border-b border-separator last:border-b-0">
                  <th className="px-4 py-2.5 text-start font-normal sm:px-5" scope="row">
                    <span className="flex items-center gap-1.5 font-medium">
                      {t(`notifications.category.${cat.category}`)}
                      {cat.mandatory ? (
                        <Lock
                          aria-label={t("console.ops.notifications.settings.alwaysOn")}
                          className="size-3.5 text-muted"
                        />
                      ) : null}
                    </span>
                    <span className="type-small block text-muted">
                      {cat.mandatoryReason ??
                        t(`notifications.category.${cat.category}.description`)}
                    </span>
                  </th>
                  {channels.map((c) => {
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
                      <span className="text-xs text-muted">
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
                          { id: "instant", label: t("console.ops.notifications.settings.instant") },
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
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Switch.Content>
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
              <TextField
                key={label}
                isDisabled={readOnly}
                isInvalid={!validClock(value)}
                value={value}
                onChange={onChange}
              >
                <Label>{label}</Label>
                <Input
                  inputMode="numeric"
                  maxLength={5}
                  placeholder={t("console.ops.notifications.settings.clockPlaceholder")}
                />
              </TextField>
            ))}
          </div>
        </div>
      </SettingsCard>

      <SettingsCard
        flush
        helper={t("console.ops.notifications.settings.templatesHint")}
        title={t("console.ops.notifications.settings.templates")}
      >
        <ul>
          {settings.templates.map((tpl) => (
            <li
              key={tpl.key}
              className="flex items-center gap-3 border-t border-separator px-4 py-3 first:border-t-0 sm:px-5"
            >
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 font-medium">
                  {tpl.name}
                  {tpl.mandatory ? (
                    <Lock
                      aria-label={t("console.ops.notifications.settings.alwaysSent")}
                      className="size-3.5 text-muted"
                    />
                  ) : null}
                </span>
                <span className="type-small block text-muted">
                  {tpl.description} · {tpl.channels.map(labels.channel).join(", ")}
                </span>
              </span>
              {tpl.emailTemplate ? (
                <Chip size="sm" variant="soft">
                  <Envelope aria-hidden className="size-3" />
                  <Chip.Label>{tpl.emailTemplate}</Chip.Label>
                </Chip>
              ) : null}
              <span
                className="type-data w-16 text-end text-sm tabular-nums text-muted"
                title={t("console.ops.notifications.settings.sent30d")}
              >
                {tpl.sent30d}
              </span>
            </li>
          ))}
        </ul>
      </SettingsCard>

      {readOnly ? null : <ChannelTests channels={channels.map((c) => c.channel)} />}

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

const TESTABLE: readonly ChannelTestChannel[] = ["email", "sms", "whatsapp", "push"];

/** One test message per channel, to the signed-in admin only (backlog 13.8). */
function ChannelTests({ channels }: { channels: readonly NotificationChannel[] }) {
  const t = useT();
  const labels = useNotificationLabels();
  const send = useSendChannelTest();
  const [busy, setBusy] = useState<ChannelTestChannel | null>(null);
  const testable = TESTABLE.filter((c) => channels.includes(c));
  if (testable.length === 0) return null;

  const run = async (channel: ChannelTestChannel) => {
    setBusy(channel);
    try {
      const r = await send.mutateAsync({ channel });
      const name = labels.channel(channel);
      if (r.status === "sent")
        notify.success(t("console.ops.notifications.settings.testSent", { channel: name }));
      else
        notify.danger(t("console.ops.notifications.settings.testNotSent", { channel: name }), {
          description: r.note ?? undefined,
        });
    } catch (e) {
      notify.danger(t("console.ops.notifications.settings.testFailed"), {
        description: isApiError(e) ? e.message : t("console.ops.notifications.settings.tryAgain"),
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <SettingsCard
      helper={t("console.ops.notifications.settings.testHint")}
      title={t("console.ops.notifications.settings.testTitle")}
    >
      <div className="flex flex-wrap gap-2">
        {testable.map((c) => (
          <Button
            key={c}
            isPending={busy === c}
            isDisabled={busy !== null}
            size="sm"
            variant="secondary"
            onPress={() => void run(c)}
          >
            {t("console.ops.notifications.settings.testSend", { channel: labels.channel(c) })}
          </Button>
        ))}
      </div>
    </SettingsCard>
  );
}
