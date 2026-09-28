import { isApiError, type AdminNotificationSettings } from "@academorix/api";
import { useAdminNotificationSettings, useUpdateNotificationDefaults } from "@academorix/api/react";
import {
  parseClock,
  type DeliveryMode,
  type NotificationCategory,
  type NotificationChannel,
} from "@academorix/domain";
import { Envelope, Lock } from "@gravity-ui/icons";
import {
  Checkbox,
  Chip,
  Input,
  Label,
  ListBox,
  Select,
  Switch,
  TextField,
  toast,
} from "@heroui/react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";

import { useT } from "@/lib/i18n";

import { ContextualSaveBar, SettingsCard, SettingsPage } from "../settings/kit";
import { ErrorNote, RowsSkeleton } from "../ui";
import { channelLabel } from "./labels";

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
  const q = useAdminNotificationSettings();
  return (
    <SettingsPage
      description={
        <>
          What families and staff hear about, and how. These are the defaults people start with —
          each person can change their own in the app.{" "}
          <Link className="text-link" to="/notifications/log">
            Delivery log
          </Link>
        </>
      }
      title="Notifications"
    >
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <RowsSkeleton label="Loading notification settings" rows={6} />
      ) : (
        <Editor settings={q.data} />
      )}
    </SettingsPage>
  );
}

function Editor({ settings }: { settings: AdminNotificationSettings }) {
  const t = useT();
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
    if (!clocksValid) return void toast.danger("Use 24-hour times like 07:00");
    try {
      await save.mutateAsync({
        matrix: draft.defaults,
        modes: draft.modes,
        quietHours: draft.quietHours,
        digestAt: draft.digestAt,
      });
      toast.success("Notification defaults saved");
    } catch (e) {
      toast.danger("Couldn't save", { description: isApiError(e) ? e.message : "Try again." });
    }
  };

  return (
    <>
      <SettingsCard
        flush
        helper={
          readOnly
            ? "View only — owners, admins and branch managers can change these."
            : "Safeguarding, account security and failed payments are always sent and can't be turned off."
        }
        title="Category defaults"
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <caption className="sr-only">Default channels per notification category</caption>
            <thead>
              <tr className="border-b border-separator text-start text-xs text-muted">
                <th className="px-4 py-2 text-start font-medium sm:px-5" scope="col">
                  Category
                </th>
                {channels.map((c) => (
                  <th key={c.channel} className="px-2 py-2 text-center font-medium" scope="col">
                    {c.label}
                  </th>
                ))}
                <th className="px-4 py-2 text-start font-medium" scope="col">
                  Delivery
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
                        <Lock aria-label="Always on" className="size-3.5 text-muted" />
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
                          aria-label={`${cat.label} by ${channelLabel(c.channel)}${locked ? ", always on" : ""}`}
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
                      <span className="text-xs text-muted">Instant</span>
                    ) : (
                      <Select
                        aria-label={`${cat.label} delivery`}
                        className="w-32"
                        isDisabled={readOnly}
                        value={draft.modes[cat.category]}
                        onChange={(k) =>
                          setDraft((d) => ({
                            ...d,
                            modes: { ...d.modes, [cat.category]: String(k) as DeliveryMode },
                          }))
                        }
                      >
                        <Select.Trigger>
                          <Select.Value />
                          <Select.Indicator />
                        </Select.Trigger>
                        <Select.Popover>
                          <ListBox>
                            <ListBox.Item id="instant" textValue="Instant">
                              Instant
                              <ListBox.ItemIndicator />
                            </ListBox.Item>
                            <ListBox.Item id="digest" textValue="Daily digest">
                              Daily digest
                              <ListBox.ItemIndicator />
                            </ListBox.Item>
                          </ListBox>
                        </Select.Popover>
                      </Select>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="type-small px-4 py-3 text-muted sm:px-5">
          {settings.channels
            .filter((c) => !c.available)
            .map((c) => c.label)
            .join(" and ")}{" "}
          are coming later.
        </p>
      </SettingsCard>

      <SettingsCard
        helper="Times are in each person's own timezone. Safety and security notices ignore quiet hours."
        title="Quiet hours & digest"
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
              <Label>Quiet hours on by default</Label>
            </Switch.Content>
          </Switch>
          <div className="grid gap-3 sm:grid-cols-3">
            {(
              [
                [
                  "From",
                  draft.quietHours.start,
                  (v: string) =>
                    setDraft((d) => ({ ...d, quietHours: { ...d.quietHours, start: v } })),
                ],
                [
                  "Until",
                  draft.quietHours.end,
                  (v: string) =>
                    setDraft((d) => ({ ...d, quietHours: { ...d.quietHours, end: v } })),
                ],
                [
                  "Daily digest at",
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
                <Input inputMode="numeric" maxLength={5} placeholder="HH:MM" />
              </TextField>
            ))}
          </div>
        </div>
      </SettingsCard>

      <SettingsCard
        flush
        helper="Wording is coded per category; email templates live in @academorix/emails."
        title="Templates"
      >
        <ul>
          {settings.templates.map((t) => (
            <li
              key={t.key}
              className="flex items-center gap-3 border-t border-separator px-4 py-3 first:border-t-0 sm:px-5"
            >
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 font-medium">
                  {t.name}
                  {t.mandatory ? (
                    <Lock aria-label="Always sent" className="size-3.5 text-muted" />
                  ) : null}
                </span>
                <span className="type-small block text-muted">
                  {t.description} · {t.channels.map(channelLabel).join(", ")}
                </span>
              </span>
              {t.emailTemplate ? (
                <Chip size="sm" variant="soft">
                  <Envelope aria-hidden className="size-3" />
                  <Chip.Label>{t.emailTemplate}</Chip.Label>
                </Chip>
              ) : null}
              <span
                className="type-data w-16 text-end text-sm tabular-nums text-muted"
                title="Sent in the last 30 days"
              >
                {t.sent30d}
              </span>
            </li>
          ))}
        </ul>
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
