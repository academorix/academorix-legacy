import type { CalendarFeedCreated, FeedOwnerOption } from "@academorix/api";
import {
  useCalendarFeeds,
  useCreateCalendarFeed,
  useRevokeCalendarFeed,
} from "@academorix/api/react";
import * as Haptics from "@/src/functions/haptics.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { Button, Radio } from "heroui-native";
import { RadioButtonGroup } from "heroui-native-pro";
import { CalendarX, Share2 } from "lucide-react-native";
import { useState } from "react";
import { Linking, ScrollView, Share, Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { ExternalLink } from "@/src/components/ui/external-mark";
import { Icon } from "@/src/components/ui/icon";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, usePullRefresh } from "@/src/components/ui/screen";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Eyebrow, Title } from "@/src/components/ui/typography";
import { Empty } from "@/src/components/ui/empty";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";

/**
 * "Subscribe to calendar" (formSheet). Creates a one-way ICS link for the family, one
 * child, the coach or a team, then hands it to the share sheet or the phone's calendar
 * (webcal://). The link is secret and shown once; a new link replaces the old one and
 * any link can be revoked here. Feeds carry first names only. A link still used in its old
 * path form (subscribed before trace leak f2) says "Update your calendar link" until the old
 * form stops on 31 January 2027.
 *
 * Per-event "Add to calendar" needs expo-calendar (a native module) — a follow-up.
 */
export default function CalendarSubscribe() {
  const { t } = useI18n();
  const tn = useTn();
  const feeds = useCalendarFeeds();
  const refresh = usePullRefresh(() => feeds.refetch());
  const create = useCreateCalendarFeed();
  const revoke = useRevokeCalendarFeed();
  const { toast } = useToast();
  const online = useIsOnline();
  const [choice, setChoice] = useState<string | null>(null);
  const [created, setCreated] = useState<CalendarFeedCreated | null>(null);
  const key = (o: FeedOwnerOption) => JSON.stringify(o.owner);

  const make = async (opt: FeedOwnerOption) => {
    try {
      const res = await create.mutateAsync({ owner: opt.owner });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setCreated(res);
    } catch (e) {
      toastFailure(toast, t("mobile.calendar.createFailed"), e);
    }
  };

  const unlink = async (feedId: string) => {
    try {
      await revoke.mutateAsync({ feedId });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: t("mobile.calendar.revoked") });
    } catch (e) {
      toastFailure(toast, t("mobile.calendar.revokeFailed"), e);
    }
  };

  return (
    <ScrollView
      {...refresh}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerClassName="gap-5 px-5 pb-10 pt-6"
    >
      <ToneGlow testID="calendar.glow" height={220} />
      <Rise index={0} className="gap-1">
        <Title>{t("mobile.header.subscribeCalendar")}</Title>
        <Text className="font-body text-sm text-muted">{t("mobile.calendar.intro")}</Text>
      </Rise>

      <QueryState query={feeds} title={t("mobile.queryState.title.calendarFeeds")}>
        {(data) =>
          created ? (
            <Rise index={1} className="gap-4" testID="calendar.created">
              <View className="flex-row items-center gap-3">
                <SuccessTick
                  size={48}
                  label={t("mobile.calendar.ready", { label: created.feed.label })}
                />
                <Text className="flex-1 font-body-semibold text-base text-foreground">
                  {t("mobile.calendar.ready", { label: created.feed.label })}
                </Text>
              </View>
              <Text className="font-body text-sm text-muted">{t("mobile.calendar.shareNow")}</Text>
              <Button
                testID="calendar.open"
                className="min-h-11"
                accessibilityLabel={t("mobile.calendar.openA11y")}
                onPress={() =>
                  void Linking.openURL(created.webcalUrl).catch((e: unknown) =>
                    toastFailure(toast, t("mobile.calendar.openFailed"), e, {
                      fallback: t("mobile.feedback.wentWrong"),
                    }),
                  )
                }
              >
                <Button.Label className="font-body-semibold">
                  {t("mobile.calendar.open")}
                </Button.Label>
              </Button>
              <Button
                variant="secondary"
                testID="calendar.share"
                className="min-h-11"
                accessibilityLabel={t("mobile.calendar.shareA11y")}
                onPress={() => void Share.share({ message: created.url, url: created.url })}
              >
                <Icon as={Share2} size={16} />
                <Button.Label className="font-body-semibold">
                  {t("mobile.calendar.share")}
                </Button.Label>
              </Button>
              <ExternalLink
                testID="calendar.google"
                label={t("mobile.calendar.google")}
                url={created.googleUrl}
              />
            </Rise>
          ) : (
            <Rise index={1} className="gap-4">
              <Eyebrow accessibilityRole="header">{t("mobile.calendar.which")}</Eyebrow>
              {data.options.length === 0 ? (
                <Empty
                  compact
                  testID="calendar.noOptions"
                  icon={CalendarX}
                  title={t("mobile.studio.state.calendarNoOptionsTitle")}
                  description={t("mobile.studio.state.calendarNoOptionsBody")}
                />
              ) : null}
              <RadioButtonGroup
                className="gap-2"
                value={choice ?? (data.options[0] ? key(data.options[0]) : undefined)}
                onValueChange={(v: string) => {
                  void Haptics.selectionAsync();
                  setChoice(v);
                }}
              >
                {data.options.map((o, i) => (
                  <RadioButtonGroup.Item
                    key={key(o)}
                    testID={`calendar.option.${i}`}
                    value={key(o)}
                    accessibilityLabel={
                      o.feedId
                        ? t("mobile.calendar.optionSubscribedA11y", { label: o.label })
                        : o.label
                    }
                    className="min-h-14 px-3 py-3"
                  >
                    <RadioButtonGroup.ItemContent className="flex-1">
                      <Text className="font-body-semibold text-sm text-foreground">{o.label}</Text>
                      {o.feedId ? (
                        <Text className="font-body text-xs text-muted">
                          {t("mobile.calendar.subscribed")}
                        </Text>
                      ) : i === 0 ? (
                        <Text className="font-body text-xs text-muted">
                          {t("mobile.calendar.recommended")}
                        </Text>
                      ) : null}
                    </RadioButtonGroup.ItemContent>
                    <Radio />
                  </RadioButtonGroup.Item>
                ))}
              </RadioButtonGroup>
              <Button
                testID="calendar.create"
                className="min-h-11"
                isDisabled={create.isPending || data.options.length === 0 || !online}
                onPress={() => {
                  const opt = data.options.find((o) => key(o) === choice) ?? data.options[0];
                  if (opt) void make(opt);
                }}
              >
                {create.isPending ? <ButtonSpinner /> : null}
                <Button.Label className="font-body-semibold">
                  {t("mobile.calendar.create")}
                </Button.Label>
              </Button>
              {!online ? (
                <Text testID="calendar.offline" className="font-body text-sm text-muted">
                  {t("mobile.offline.needsConnection")}
                </Text>
              ) : null}
              <Text className="font-body text-xs text-muted">{tn("mobile.calendar.privacy")}</Text>

              {data.feeds.some((f) => f.active) ? (
                <View className="gap-2">
                  <Eyebrow accessibilityRole="header">{t("mobile.calendar.yourLinks")}</Eyebrow>
                  {data.feeds
                    .filter((f) => f.active)
                    .map((f) => (
                      <View
                        key={f.id}
                        className="flex-row items-center gap-3 rounded-md border border-border bg-surface px-3 py-2.5"
                      >
                        <View className="flex-1">
                          <Text className="font-body-semibold text-sm text-foreground">
                            {f.label}
                          </Text>
                          <Text
                            className="font-body text-xs text-muted"
                            style={{ fontVariant: ["tabular-nums"] }}
                          >
                            {t("mobile.calendar.linkMeta", {
                              hint: f.tokenHint,
                              used: f.lastFetchedAt ? "true" : "false",
                            })}
                          </Text>
                          {f.oldLink ? (
                            // ACA-2952 trace leak f2: this link is the old path form, which stops
                            // after 31 January 2027 (the CTO's calendar window). Words, not colour.
                            <Text
                              testID={`calendar.oldLink.${f.id}`}
                              className="mt-1 font-body-semibold text-xs text-warning"
                            >
                              {t("mobile.calendar.oldLink")}
                            </Text>
                          ) : null}
                        </View>
                        <Button
                          size="sm"
                          variant="danger-soft"
                          testID={`calendar.revoke.${f.id}`}
                          accessibilityLabel={t("mobile.calendar.revokeA11y", { label: f.label })}
                          className="min-h-11"
                          isDisabled={revoke.isPending || !online}
                          onPress={() => void unlink(f.id)}
                        >
                          {revoke.isPending && revoke.variables?.feedId === f.id ? (
                            <ButtonSpinner />
                          ) : null}
                          <Button.Label className="font-body-semibold">
                            {t("mobile.calendar.revoke")}
                          </Button.Label>
                        </Button>
                      </View>
                    ))}
                </View>
              ) : null}
            </Rise>
          )
        }
      </QueryState>
    </ScrollView>
  );
}
