import {
  isApiError,
  type CategoryView,
  type PreferencePatch,
  type PreferencesView,
} from "@academorix/api";
import {
  useNotificationPreferences,
  useUpdateNotificationPreferences,
} from "@academorix/api/react";
import {
  channelEnabled,
  parseClock,
  type NotificationChannel,
  type Preference,
} from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router } from "expo-router";
import { ListGroup, Switch, TextField, Input, Label, FieldError } from "heroui-native";
import { Segment } from "heroui-native-pro";
import { Check, Lock, Moon } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { FilterChip } from "@/components/coach/filter-chip";
import { CATEGORY_ICON, CHANNEL_SHORT } from "@/components/notifications/labels";
import { MarketingConsentSection } from "@/components/notifications/marketing-consent";
import { Icon } from "@/components/ui/icon";
import { PressableScale } from "@/components/ui/press";
import { Rise } from "@/components/ui/rise";
import { QueryState, Screen } from "@/components/ui/screen";
import { ToneGlow } from "@/components/ui/tone-glow";
import { Eyebrow } from "@/components/ui/typography";
import { useNotificationCategoryOffered } from "@/lib/modules";
import { useI18n } from "@/lib/i18n";

const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * Notification preferences: category × channel matrix (mandatory rows locked, with the reason),
 * instant vs daily digest, quiet hours in the user's timezone, and — for guardians — per-child
 * overrides. Each change saves immediately; a failure reverts and says why.
 */
export default function NotificationPreferences() {
  const q = useNotificationPreferences();
  return (
    <Screen onRefresh={() => q.refetch()} contentClassName="gap-8">
      {/* The tone pool behind the top of the body (academy-wide, so the accent). */}
      <View pointerEvents="none" className="absolute -inset-x-4 -top-2">
        <ToneGlow testID="notificationsPrefs.glow" height={240} />
      </View>
      <QueryState query={q}>{(view) => <Editor view={view} />}</QueryState>
    </Screen>
  );
}

function Editor({ view }: { view: PreferencesView }) {
  const { t } = useI18n();
  const offered = useNotificationCategoryOffered();
  const save = useUpdateNotificationPreferences();
  const { toast } = useToast();
  const [pref, setPref] = useState<Preference>(view.preference);
  const [child, setChild] = useState<string | null>(null);
  useEffect(() => setPref(view.preference), [view.preference]);

  const channels = view.channels.filter((c) => c.available);
  const later = view.channels.filter((c) => !c.available).map((c) => c.label);

  const commit = async (patch: PreferencePatch, optimistic: Preference) => {
    const before = pref;
    setPref(optimistic);
    void Haptics.selectionAsync();
    try {
      await save.mutateAsync({ patch });
    } catch (e) {
      setPref(before);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({
        variant: "danger",
        label: isApiError(e) ? e.message : t("mobile.notifications.prefs.saveFailed"),
      });
    }
  };

  const toggleCell = (cat: CategoryView, ch: NotificationChannel, on: boolean) => {
    const next = structuredClone(pref);
    if (child) {
      const c = next.children[child] ?? {};
      c.matrix = { ...c.matrix, [cat.category]: { ...c.matrix?.[cat.category], [ch]: on } };
      next.children[child] = c;
      void commit({ children: { [child]: c } }, next);
    } else {
      next.matrix[cat.category][ch] = on;
      void commit({ matrix: { [cat.category]: { [ch]: on } } }, next);
    }
  };

  const childPref = child ? pref.children[child] : undefined;
  const childName = view.children.find((c) => c.athleteId === child)?.name.split(" ")[0];
  const pushLabel =
    view.pushDevices > 0
      ? t("mobile.notifications.prefs.pushOn", { count: view.pushDevices })
      : t("mobile.notifications.prefs.turnOnPush");

  return (
    <>
      {view.children.length > 0 ? (
        <Rise index={0} className="gap-3">
          <Eyebrow className="px-1">{t("mobile.notifications.prefs.settingsFor")}</Eyebrow>
          <View className="flex-row flex-wrap gap-2">
            <FilterChip
              label={t("mobile.notifications.prefs.allChildren")}
              selected={child === null}
              onPress={() => setChild(null)}
            />
            {view.children.map((c) => (
              <FilterChip
                key={c.athleteId}
                label={c.name.split(" ")[0] ?? c.name}
                selected={child === c.athleteId}
                onPress={() => setChild(c.athleteId)}
              />
            ))}
          </View>
          {child ? (
            <ListGroup className="rounded-md">
              <ListGroup.Item
                testID="notificationsPrefs.pause"
                accessibilityRole="switch"
                accessibilityLabel={t("mobile.notifications.prefs.pauseA11y", {
                  name: childName ?? "",
                })}
                accessibilityState={{ checked: !!childPref?.paused }}
                onPress={() => {
                  const next = structuredClone(pref);
                  next.children[child] = { ...childPref, paused: !childPref?.paused };
                  void commit({ children: { [child]: next.children[child]! } }, next);
                }}
              >
                <ListGroup.ItemContent>
                  <ListGroup.ItemTitle className="font-body-semibold">
                    {t("mobile.notifications.prefs.pauseTitle", { name: childName ?? "" })}
                  </ListGroup.ItemTitle>
                  <ListGroup.ItemDescription className="font-body">
                    {t("mobile.notifications.prefs.pauseHint")}
                  </ListGroup.ItemDescription>
                </ListGroup.ItemContent>
                <ListGroup.ItemSuffix>
                  <Switch
                    isSelected={!!childPref?.paused}
                    onSelectedChange={(v) => {
                      const next = structuredClone(pref);
                      next.children[child] = { ...childPref, paused: v };
                      void commit({ children: { [child]: next.children[child]! } }, next);
                    }}
                    accessibilityLabel={t("mobile.notifications.prefs.pauseA11y", {
                      name: childName ?? "",
                    })}
                  />
                </ListGroup.ItemSuffix>
              </ListGroup.Item>
              {childPref ? (
                <ListGroup.Item
                  testID="notificationsPrefs.useDefaults"
                  accessibilityRole="button"
                  accessibilityLabel={t("mobile.notifications.prefs.resetA11y", {
                    name: childName ?? "",
                  })}
                  onPress={() => {
                    const next = structuredClone(pref);
                    delete next.children[child];
                    void commit({ children: { [child]: null } }, next);
                  }}
                >
                  <ListGroup.ItemContent>
                    <ListGroup.ItemTitle className="font-body-semibold text-link">
                      {t("mobile.notifications.prefs.useDefaults", { name: childName ?? "" })}
                    </ListGroup.ItemTitle>
                  </ListGroup.ItemContent>
                </ListGroup.Item>
              ) : null}
            </ListGroup>
          ) : null}
        </Rise>
      ) : null}

      <Rise index={1} className="gap-3">
        <Eyebrow className="px-1">{t("mobile.notifications.prefs.whatYouGet")}</Eyebrow>
        {/* Marketing is governed by consent (below), not the matrix (spec 048). */}
        {/* shortcut: staff tasks hidden for everyone until the staff persona's Me screen (spec 054 6.6) shows them. */}
        {view.categories
          .filter(
            (cat) =>
              cat.category !== "marketing" && cat.category !== "staff" && offered(cat.category),
          )
          .map((cat, i) => {
            const paused = !!childPref?.paused && !cat.mandatory;
            return (
              <Rise
                key={cat.category}
                index={Math.min(i + 2, 6)}
                className="rounded-lg border border-border bg-surface p-4"
              >
                {/* Dimmed here, not on the Rise: its animated opacity would override the class. */}
                <View className={`gap-3 ${paused ? "opacity-50" : ""}`}>
                  <View className="flex-row gap-3">
                    <View className="size-10 items-center justify-center rounded-full bg-surface-secondary">
                      <Icon as={CATEGORY_ICON[cat.category]} size={20} />
                    </View>
                    <View className="flex-1 gap-0.5">
                      <View className="flex-row items-center gap-1.5">
                        <Text className="font-body-semibold text-base text-foreground">
                          {t(`notifications.category.${cat.category}`)}
                        </Text>
                        {cat.mandatory ? <Icon as={Lock} size={14} color="muted" /> : null}
                      </View>
                      <Text className="font-body text-sm text-muted">
                        {t(`notifications.category.${cat.category}.description`)}
                      </Text>
                    </View>
                  </View>
                  <View className="flex-row flex-wrap gap-2" accessibilityRole="none">
                    {channels.map((c) => {
                      const locked = cat.locked.includes(c.channel);
                      const on = locked || channelEnabled(pref, cat.category, c.channel, child);
                      return (
                        <PressableScale
                          key={c.channel}
                          testID={`notificationsPrefs.cell.${cat.category}.${c.channel}`}
                          accessibilityRole="switch"
                          accessibilityLabel={`${cat.label}, ${c.label}`}
                          accessibilityState={{ checked: on, disabled: locked || paused }}
                          accessibilityHint={
                            locked ? t("mobile.notifications.prefs.alwaysOn") : undefined
                          }
                          disabled={locked || paused || save.isPending}
                          onPress={() => toggleCell(cat, c.channel, !on)}
                          className={`min-h-11 flex-row items-center gap-1.5 rounded-full border px-4 ${
                            on
                              ? "border-foreground bg-foreground"
                              : "border-border bg-surface-secondary"
                          }`}
                        >
                          {locked ? (
                            <Icon as={Lock} size={12} color="background" />
                          ) : on ? (
                            <Icon as={Check} size={12} color="background" strokeWidth={2.5} />
                          ) : null}
                          <Text
                            className={`font-body-semibold text-xs ${on ? "text-background" : "text-muted"}`}
                          >
                            {t(CHANNEL_SHORT[c.channel])}
                          </Text>
                        </PressableScale>
                      );
                    })}
                  </View>
                  {cat.mandatoryReason ? (
                    <Text className="font-body text-xs text-muted">
                      {cat.mandatory
                        ? t("mobile.notifications.prefs.alwaysOnReason", {
                            reason: cat.mandatoryReason,
                          })
                        : cat.mandatoryReason}
                    </Text>
                  ) : null}
                  {!cat.mandatory && !child ? (
                    <Segment
                      value={pref.mode[cat.category]}
                      onValueChange={(v: string) => {
                        const mode = v === "digest" ? "digest" : "instant";
                        const next = structuredClone(pref);
                        next.mode[cat.category] = mode;
                        void commit({ mode: { [cat.category]: mode } }, next);
                      }}
                    >
                      <Segment.Group>
                        <Segment.ScrollView>
                          <Segment.Indicator />
                          <Segment.Item value="instant">
                            <Segment.Label className="font-body-semibold">
                              {t("mobile.notifications.prefs.instant")}
                            </Segment.Label>
                          </Segment.Item>
                          <Segment.Item value="digest">
                            <Segment.Label className="font-body-semibold">
                              {t("mobile.notifications.prefs.digest")}
                            </Segment.Label>
                          </Segment.Item>
                        </Segment.ScrollView>
                      </Segment.Group>
                    </Segment>
                  ) : null}
                </View>
              </Rise>
            );
          })}
        {later.length ? (
          <Text className="px-1 font-body text-xs text-muted">
            {t("mobile.notifications.prefs.comingLater", {
              channels: later.join(t("mobile.notifications.prefs.listAnd")),
            })}
          </Text>
        ) : null}
      </Rise>

      {!child ? (
        <Rise index={6}>
          <MarketingConsentSection />
        </Rise>
      ) : null}

      {!child ? (
        <Rise index={6}>
          <Timing pref={pref} onCommit={commit} />
        </Rise>
      ) : null}

      <PressableScale
        testID="notificationsPrefs.push"
        accessibilityRole="button"
        accessibilityLabel={pushLabel}
        onPress={() => router.push("/notifications/push")}
        className="min-h-11 justify-center px-1"
      >
        <Text className="font-body-semibold text-sm text-link">{pushLabel}</Text>
      </PressableScale>
    </>
  );
}

function Timing({
  pref,
  onCommit,
}: {
  pref: Preference;
  onCommit: (patch: PreferencePatch, next: Preference) => Promise<void>;
}) {
  const { t } = useI18n();
  const [start, setStart] = useState(pref.quietHours.start);
  const [end, setEnd] = useState(pref.quietHours.end);
  const [digestAt, setDigestAt] = useState(pref.digestAt);
  const valid = (v: string) => {
    try {
      parseClock(v);
      return true;
    } catch {
      return false;
    }
  };
  const zone = deviceZone();

  const saveQuiet = (s = start, e = end, enabled = pref.quietHours.enabled) => {
    if (!valid(s) || !valid(e)) return;
    const quietHours = { enabled, start: s, end: e };
    void onCommit({ quietHours }, { ...pref, quietHours });
  };

  return (
    <View className="gap-3">
      <Eyebrow className="px-1">{t("mobile.notifications.prefs.timing")}</Eyebrow>
      <ListGroup className="rounded-md">
        <ListGroup.Item
          testID="notificationsPrefs.quietHours"
          accessibilityRole="switch"
          accessibilityLabel={t("mobile.notifications.prefs.quietHours")}
          accessibilityState={{ checked: pref.quietHours.enabled }}
          onPress={() => saveQuiet(start, end, !pref.quietHours.enabled)}
        >
          <ListGroup.ItemContent>
            <ListGroup.ItemTitle className="font-body-semibold">
              {t("mobile.notifications.prefs.quietHours")}
            </ListGroup.ItemTitle>
            <ListGroup.ItemDescription className="font-body">
              {t("mobile.notifications.prefs.quietHoursHint")}
            </ListGroup.ItemDescription>
          </ListGroup.ItemContent>
          <ListGroup.ItemSuffix>
            <Switch
              isSelected={pref.quietHours.enabled}
              onSelectedChange={(v) => saveQuiet(start, end, v)}
              accessibilityLabel={t("mobile.notifications.prefs.quietHours")}
            />
          </ListGroup.ItemSuffix>
        </ListGroup.Item>
      </ListGroup>
      {pref.quietHours.enabled ? (
        <View className="flex-row items-center gap-2 px-1">
          <Icon as={Moon} size={16} color="muted" />
          <Text
            testID="notificationsPrefs.quietWindow"
            className="font-body-medium text-sm text-muted"
          >
            {t("mobile.notifications.prefs.quietWindow", {
              start: pref.quietHours.start,
              end: pref.quietHours.end,
            })}
          </Text>
        </View>
      ) : null}
      {pref.quietHours.enabled ? (
        <View className="flex-row gap-3">
          <ClockField
            id="from"
            label={t("mobile.notifications.prefs.from")}
            value={start}
            onChange={setStart}
            onDone={() => saveQuiet()}
            valid={valid(start)}
          />
          <ClockField
            id="until"
            label={t("mobile.notifications.prefs.until")}
            value={end}
            onChange={setEnd}
            onDone={() => saveQuiet()}
            valid={valid(end)}
          />
        </View>
      ) : null}
      <ClockField
        id="digestAt"
        label={t("mobile.notifications.prefs.digestAt")}
        value={digestAt}
        onChange={setDigestAt}
        valid={valid(digestAt)}
        onDone={() => {
          if (valid(digestAt)) void onCommit({ digestAt }, { ...pref, digestAt });
        }}
      />
      <View className="flex-row flex-wrap items-center gap-x-2 px-1">
        <Text className="font-body text-xs text-muted">
          {t("mobile.notifications.prefs.timesIn", { zone: pref.timezone.replace("_", " ") })}
        </Text>
        {zone && zone !== pref.timezone ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("mobile.notifications.prefs.useZoneA11y", { zone })}
            onPress={() => void onCommit({ timezone: zone }, { ...pref, timezone: zone })}
            hitSlop={12}
            testID="notificationsPrefs.useZone"
          >
            <Text className="font-body-semibold text-xs text-link">
              {t("mobile.notifications.prefs.useZone", { zone: zone.replace("_", " ") })}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function ClockField({
  id,
  label,
  value,
  onChange,
  onDone,
  valid,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  onDone: () => void;
  valid: boolean;
}) {
  const { t } = useI18n();
  return (
    <TextField isInvalid={!valid} className="flex-1">
      <Label className="font-body-semibold">{label}</Label>
      <Input
        testID={`notificationsPrefs.clock.${id}`}
        value={value}
        onChangeText={onChange}
        onEndEditing={onDone}
        placeholder={t("mobile.notifications.prefs.clockPlaceholder")}
        keyboardType="numbers-and-punctuation"
        maxLength={5}
        accessibilityLabel={t("mobile.notifications.prefs.clockA11y", { label })}
      />
      <FieldError>{t("mobile.notifications.prefs.clockError")}</FieldError>
    </TextField>
  );
}
