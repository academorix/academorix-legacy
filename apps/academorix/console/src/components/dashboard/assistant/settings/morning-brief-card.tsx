import { useTrack } from "@academorix/analytics/react";
import type { MorningBriefChannel } from "@academorix/api";
import { useMorningBrief, useSetMorningBrief } from "@academorix/api/react";
import { Checkbox, CheckboxGroup, Description, Label, Switch } from "@heroui/react";

import { SelectField } from "@/components/dashboard/pickers/select-field";
import { errorSentence, notify } from "@/components/platform/notify";
import { useI18n, useT } from "@/components/i18n/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import {
  BRIEF_TIMES,
  DEFAULT_BRIEF_TIME,
  briefChannelRows,
  briefScheduleOf,
  deviceTimeZone,
} from "./morning-brief-model";

/*
 * The morning brief (ACA-2736; ui.md "The morning brief"): in the Sidekick settings' Me tab, only
 * while the server says it is available here. A switch, then the time (quarter hours, in the
 * device's time zone) and where it goes: the app always, plus email, WhatsApp or Telegram when the
 * server offers them (a channel it doesn't offer is shown disabled with its reason, never hidden).
 * Every change saves at once; switching off is always allowed. Every brief also carries its own
 * opt-out link.
 */

const CHANNEL_LABEL: Record<MorningBriefChannel, AcademorixMessageKey> = {
  email: "console.assistant.settings.morningBrief.email",
  whatsapp: "console.assistant.settings.morningBrief.whatsapp",
  telegram: "console.assistant.settings.morningBrief.telegram",
};

const REASON_LABEL: Record<"flag_off" | "not_linked", AcademorixMessageKey> = {
  flag_off: "console.assistant.settings.morningBrief.flagOff",
  not_linked: "console.assistant.settings.morningBrief.notLinked",
};

const isChannel = (v: string): v is MorningBriefChannel =>
  v === "email" || v === "whatsapp" || v === "telegram";

export function MorningBriefCard() {
  const t = useT();
  const { locale } = useI18n();
  const track = useTrack();
  const q = useMorningBrief();
  const set = useSetMorningBrief();
  const s = q.data;
  if (!s || (!s.available && !s.optedIn)) return null;
  const env = { timeZone: deviceTimeZone(), appLocale: locale };
  const rows = briefChannelRows(s);

  const save = (input: Parameters<typeof set.mutate>[0], value: "on" | "off") =>
    set.mutate(input, {
      onSuccess: () => {
        track("ai_settings_changed", { setting: "brief", value, surface: "console" });
        notify.success(t("console.assistant.settings.prefSaved"));
      },
      onError: (e) => notify.danger(errorSentence(e)),
    });

  return (
    <section
      aria-labelledby="sidekick-morning-brief"
      className="space-y-3 rounded-surface border border-separator px-4 py-3"
      data-testid="sidekick-morning-brief"
    >
      <div className="space-y-1">
        <h3 className="type-small m-0 font-semibold" id="sidekick-morning-brief">
          {t("console.assistant.settings.morningBrief.title")}
        </h3>
        <p className="type-small m-0 text-muted text-pretty">
          {t("console.assistant.settings.morningBrief.hint")}
        </p>
      </div>
      <Switch
        isDisabled={set.isPending || (!s.available && !s.optedIn)}
        isSelected={s.optedIn}
        onChange={(on) =>
          on ? save(briefScheduleOf(s, {}, env), "on") : save({ optedIn: false }, "off")
        }
      >
        <Switch.Content>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <Label>{t("console.assistant.settings.morningBrief.switch")}</Label>
        </Switch.Content>
      </Switch>
      {s.optedIn ? (
        <>
          <SelectField
            description={t("console.assistant.settings.morningBrief.timeZone", {
              zone: s.timeZone ?? env.timeZone,
            })}
            isDisabled={set.isPending || !s.available}
            label={t("console.assistant.settings.morningBrief.time")}
            options={BRIEF_TIMES.map((x) => ({ id: x, label: x }))}
            value={s.time ?? DEFAULT_BRIEF_TIME}
            onChange={(time) => {
              if (time) save(briefScheduleOf(s, { time }, env), "on");
            }}
          />
          <CheckboxGroup
            isDisabled={set.isPending || !s.available}
            value={["in_app", ...rows.filter((r) => r.selected).map((r) => r.channel)]}
            onChange={(keys) =>
              save(briefScheduleOf(s, { channels: keys.filter(isChannel) }, env), "on")
            }
          >
            <Label className="type-label text-muted">
              {t("console.assistant.settings.morningBrief.channels")}
            </Label>
            <Checkbox isDisabled value="in_app">
              <Checkbox.Content>
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <Label>{t("console.assistant.settings.morningBrief.inApp")}</Label>
              </Checkbox.Content>
            </Checkbox>
            {rows.map((r) => (
              <Checkbox key={r.channel} isDisabled={r.disabled} value={r.channel}>
                <Checkbox.Content>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <Label>{t(CHANNEL_LABEL[r.channel])}</Label>
                  {r.reason ? <Description>{t(REASON_LABEL[r.reason])}</Description> : null}
                </Checkbox.Content>
              </Checkbox>
            ))}
          </CheckboxGroup>
        </>
      ) : null}
    </section>
  );
}
