import type { PersonalisationFieldInfo } from "@academorix/api";
import {
  AB_METRICS,
  AB_VARIANT_KEYS,
  validateAbTest,
  validateContent,
  type AbTest,
  type AbVariant,
  type MarketingChannel,
  type MarketingContent,
} from "@academorix/domain";
import { Button, Label, Switch } from "@heroui/react";

import { Notice } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { EnumCombobox } from "#components/dashboard/pickers/index";
import { ContentEditor } from "../content-editor";
import { ChannelsStep, useChannelAvailability } from "./steps";

/*
 * The A/B step (row 2.74): off by default. On, variant A is the campaign's own message and
 * channels; B (and optionally C) change the message, the channels or both. The share, metric
 * and wait are the test's; the server re-checks everything (`validateAbTest`) and picks the
 * winner — this screen never computes it.
 */

const SHARES = [10, 20, 30, 40, 50] as const;
const WAITS = [1, 2, 4, 8, 12, 24, 48, 72] as const;

export const DEFAULT_AB: AbTest = {
  variants: [{ key: "a" }, { key: "b", content: null, channels: null }],
  testPercent: 20,
  metric: "clicked",
  waitHours: 4,
};

/** Whether the step's A/B setup can be saved (the server checks again). */
export function abTestOk(ab: AbTest | null, channels: readonly MarketingChannel[]): boolean {
  if (!ab) return true;
  if (validateAbTest(ab).length) return false;
  return ab.variants.every(
    (v) =>
      (!v.content || validateContent(v.content).length === 0) &&
      (v.channels ?? channels).length > 0,
  );
}

export function AbTestStep({
  value,
  onChange,
  channels,
  content,
  fields,
  academyName,
}: {
  value: AbTest | null;
  onChange: (next: AbTest | null) => void;
  /** Variant A's channels (the campaign's own). */
  channels: readonly MarketingChannel[];
  /** Variant A's message (the starting copy for a new variant). */
  content: MarketingContent;
  fields: readonly PersonalisationFieldInfo[];
  academyName: string;
}) {
  const t = useT();
  const availability = useChannelAvailability();
  const setVariant = (key: AbVariant["key"], patch: Partial<AbVariant>) =>
    value &&
    onChange({
      ...value,
      variants: value.variants.map((v) => (v.key === key ? { ...v, ...patch } : v)),
    });

  return (
    <div className="space-y-5">
      <Switch
        isSelected={value !== null}
        onChange={(on) => onChange(on ? structuredClone(DEFAULT_AB) : null)}
      >
        <Switch.Content>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <Label>{t("marketing.ab.enable")}</Label>
        </Switch.Content>
      </Switch>
      <p className="type-small text-muted">{t("marketing.ab.hint")}</p>

      {value ? (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <EnumCombobox
              label={t("marketing.ab.share")}
              description={t("marketing.ab.shareHint")}
              options={SHARES.map((p) => ({
                id: String(p),
                label: t("marketing.ab.percent", { n: p }),
              }))}
              value={String(value.testPercent)}
              onChange={(id) => id && onChange({ ...value, testPercent: Number(id) })}
            />
            <EnumCombobox
              label={t("marketing.ab.metric")}
              options={AB_METRICS.map((m) => ({ id: m, label: t(`marketing.ab.metricName.${m}`) }))}
              value={value.metric}
              onChange={(id) => id && onChange({ ...value, metric: id as AbTest["metric"] })}
            />
            <EnumCombobox
              label={t("marketing.ab.wait")}
              options={WAITS.map((h) => ({
                id: String(h),
                label: t("marketing.ab.hours", { n: h }),
              }))}
              value={String(value.waitHours)}
              onChange={(id) => id && onChange({ ...value, waitHours: Number(id) })}
            />
          </div>
          {value.metric === "opened" || value.metric === "clicked" ? (
            <p className="type-small text-muted">{t("marketing.ab.trackingNote")}</p>
          ) : null}

          <p className="type-small">{t("marketing.ab.variantA")}</p>

          {value.variants.slice(1).map((v) => {
            const own = v.channels ?? null;
            return (
              <section
                key={v.key}
                aria-label={t("marketing.ab.variant", { key: v.key.toUpperCase() })}
                className="space-y-4 rounded-surface border border-separator p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">
                    {t("marketing.ab.variant", { key: v.key.toUpperCase() })}
                  </h3>
                  {v.key === "c" ? (
                    <Button
                      className="min-h-11 sm:min-h-8"
                      size="sm"
                      variant="tertiary"
                      onPress={() =>
                        onChange({
                          ...value,
                          variants: value.variants.filter((x) => x.key !== "c"),
                        })
                      }
                    >
                      {t("marketing.ab.removeVariant")}
                    </Button>
                  ) : null}
                </div>
                <Switch
                  isSelected={!!v.content}
                  onChange={(on) =>
                    setVariant(v.key, { content: on ? structuredClone(content) : null })
                  }
                >
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    <Label>{t("marketing.ab.changeMessage")}</Label>
                  </Switch.Content>
                </Switch>
                {v.content ? (
                  <ContentEditor
                    academyName={academyName}
                    channels={own ?? channels}
                    fields={fields}
                    value={v.content}
                    onChange={(c) => setVariant(v.key, { content: c })}
                  />
                ) : null}
                <Switch
                  isSelected={own !== null}
                  onChange={(on) =>
                    setVariant(v.key, {
                      channels: on ? channels.filter((c) => availability[c].available) : null,
                    })
                  }
                >
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    <Label>{t("marketing.ab.changeChannels")}</Label>
                  </Switch.Content>
                </Switch>
                {own ? (
                  <ChannelsStep value={own} onChange={(c) => setVariant(v.key, { channels: c })} />
                ) : null}
              </section>
            );
          })}

          {value.variants.length < AB_VARIANT_KEYS.length ? (
            <Button
              className="min-h-11 sm:min-h-8"
              size="sm"
              variant="secondary"
              onPress={() =>
                onChange({
                  ...value,
                  variants: [...value.variants, { key: "c", content: null, channels: null }],
                })
              }
            >
              {t("marketing.ab.addVariant")}
            </Button>
          ) : null}

          {value.variants.slice(1).some((v) => !v.content && !v.channels?.length) ? (
            <Notice kind="danger" role="alert">
              {t("marketing.ab.mustChange")}
            </Notice>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
