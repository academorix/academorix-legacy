import { type CategoryView, type PreferencePatch, type PreferencesView } from "@academorix/api";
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
import * as Haptics from "@/src/functions/haptics.function";
import { router } from "expo-router";
import { LinkButton, ListGroup, useThemeColor } from "heroui-native";
import { ToggleButton } from "heroui-native-pro";
import { SegmentedControl } from "@/src/components/ui/segmented-control";
import { Lock, Moon } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { useToast } from "@/src/functions/toast.function";
import { FilterChip } from "@/src/components/coach/filter-chip";
import { ChoiceChip } from "@/src/components/ui/choice-chip";
import { CATEGORY_ICON, CHANNEL_SHORT } from "@/src/components/notifications/labels";
import { MarketingConsentSection } from "@/src/components/notifications/marketing-consent";
import { preferenceNeedsSync } from "@/src/components/notifications/preference-sync-model";
import { Icon } from "@/src/components/ui/icon";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Eyebrow } from "@/src/components/ui/typography";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { useNotificationCategoryOffered } from "@/src/functions/modules.function";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { FormField } from "@/src/components/ui/form-field";

const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * Notification preferences: category × channel matrix (mandatory rows locked, with the reason),
 * instant vs daily digest, quiet hours in the user's timezone, and — for guardians — per-child
 * overrides. Each change saves immediately; a failure reverts and says why.
 */
export default function NotificationPreferences() {
  const { t } = useI18n();
  const q = useNotificationPreferences();
  return (
    <Screen onRefresh={() => q.refetch()} contentClassName="gap-8">
      {/* The tone pool behind the top of the body (academy-wide, so the accent). */}
      <View pointerEvents="none" className="absolute -inset-x-4 -top-2">
        <ToneGlow testID="notificationsPrefs.glow" height={240} />
      </View>
      <QueryState query={q} title={t("mobile.queryState.title.preferences")}>
        {(view) => <Editor view={view} />}
      </QueryState>
    </Screen>
  );
}

function Editor({ view }: { view: PreferencesView }) {
  const { t } = useI18n();
  const offered = useNotificationCategoryOffered();
  const save = useUpdateNotificationPreferences();
  const { toast } = useToast();
  const online = useIsOnline();
  const [lockInk] = useThemeColor(["accent-soft-foreground"]);
  const [pref, setPref] = useState<Preference>(view.preference);
  const [child, setChild] = useState<string | null>(null);
  // The working copy follows the saved preference whenever the server hands over a new one
  // (compared with the last one seen, while rendering): not an effect.
  const [seenPreference, setSeenPreference] = useState(view.preference);
  if (preferenceNeedsSync(seenPreference, view.preference)) {
    setSeenPreference(view.preference);
    setPref(view.preference);
  }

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
      toastFailure(toast, t("mobile.notifications.prefs.saveFailed"), e);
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
              <SwitchRow
                testID="notificationsPrefs.pause"
                title={t("mobile.notifications.prefs.pauseTitle", { name: childName ?? "" })}
                description={t("mobile.notifications.prefs.pauseHint")}
                selected={!!childPref?.paused}
                disabled={!online}
                blockRow={!online}
                onRowPress={() => {
                  const next = structuredClone(pref);
                  next.children[child] = { ...childPref, paused: !childPref?.paused };
                  void commit({ children: { [child]: next.children[child]! } }, next);
                }}
                onSelectedChange={(v) => {
                  const next = structuredClone(pref);
                  next.children[child] = { ...childPref, paused: v };
                  void commit({ children: { [child]: next.children[child]! } }, next);
                }}
                accessibilityLabel={t("mobile.notifications.prefs.pauseA11y", {
                  name: childName ?? "",
                })}
              />
              {childPref ? (
                <ListGroup.Item
                  testID="notificationsPrefs.useDefaults"
                  accessibilityRole="button"
                  disabled={!online}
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
        {!online ? (
          <Text
            testID="notificationsPrefs.offlineNote"
            className="px-1 font-body text-xs text-muted"
            accessibilityLiveRegion="polite"
          >
            {t("mobile.offline.needsConnection")}
          </Text>
        ) : null}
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
                      return locked ? (
                        // Always on: the library toggle itself, lit and disabled, with its lock.
                        <ToggleButton
                          key={c.channel}
                          testID={`notificationsPrefs.cell.${cat.category}.${c.channel}`}
                          size="sm"
                          isSelected
                          isDisabled
                          accessibilityRole="checkbox"
                          accessibilityLabel={`${cat.label}, ${c.label}`}
                          accessibilityState={{ selected: true, checked: true, disabled: true }}
                          accessibilityHint={t("mobile.notifications.prefs.alwaysOn")}
                          className="min-h-11 gap-1.5 rounded-full px-4 py-0"
                        >
                          <Icon as={Lock} size={14} rawColor={lockInk} />
                          <ToggleButton.Label className="font-body-semibold text-sm">
                            {t(CHANNEL_SHORT[c.channel])}
                          </ToggleButton.Label>
                        </ToggleButton>
                      ) : (
                        <ChoiceChip
                          key={c.channel}
                          testID={`notificationsPrefs.cell.${cat.category}.${c.channel}`}
                          multiple
                          size="touch"
                          label={t(CHANNEL_SHORT[c.channel])}
                          accessibilityLabel={`${cat.label}, ${c.label}`}
                          selected={on}
                          disabled={paused || save.isPending || !online}
                          onPress={() => toggleCell(cat, c.channel, !on)}
                        />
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
                    <SegmentedControl
                      isDisabled={!online}
                      selectedKey={pref.mode[cat.category]}
                      onSelectionChange={(v) => {
                        const mode = v === "digest" ? "digest" : "instant";
                        const next = structuredClone(pref);
                        next.mode[cat.category] = mode;
                        void commit({ mode: { [cat.category]: mode } }, next);
                      }}
                      items={[
                        { id: "instant", label: t("mobile.notifications.prefs.instant") },
                        { id: "digest", label: t("mobile.notifications.prefs.digest") },
                      ]}
                    />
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
          <Timing pref={pref} online={online} onCommit={commit} />
        </Rise>
      ) : null}

      <LinkButton
        size="sm"
        testID="notificationsPrefs.push"
        accessibilityLabel={pushLabel}
        onPress={() => router.push("/notifications/push")}
        className="h-auto min-h-11 self-start px-1"
      >
        <LinkButton.Label className="font-body-semibold text-sm text-link">
          {pushLabel}
        </LinkButton.Label>
      </LinkButton>
    </>
  );
}

function Timing({
  pref,
  online,
  onCommit,
}: {
  pref: Preference;
  online: boolean;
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
      {!online ? (
        <Text className="px-1 font-body text-xs text-muted" accessibilityLiveRegion="polite">
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
      <ListGroup className="rounded-md">
        <SwitchRow
          testID="notificationsPrefs.quietHours"
          title={t("mobile.notifications.prefs.quietHours")}
          description={t("mobile.notifications.prefs.quietHoursHint")}
          selected={pref.quietHours.enabled}
          disabled={!online}
          blockRow={!online}
          onRowPress={() => saveQuiet(start, end, !pref.quietHours.enabled)}
          onSelectedChange={(v) => saveQuiet(start, end, v)}
          accessibilityLabel={t("mobile.notifications.prefs.quietHours")}
        />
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
            disabled={!online}
            valid={valid(start)}
          />
          <ClockField
            id="until"
            label={t("mobile.notifications.prefs.until")}
            value={end}
            onChange={setEnd}
            onDone={() => saveQuiet()}
            disabled={!online}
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
        disabled={!online}
        onDone={() => {
          if (valid(digestAt)) void onCommit({ digestAt }, { ...pref, digestAt });
        }}
      />
      <View className="flex-row flex-wrap items-center gap-x-2 px-1">
        <Text className="font-body text-xs text-muted">
          {t("mobile.notifications.prefs.timesIn", { zone: pref.timezone.replace("_", " ") })}
        </Text>
        {zone && zone !== pref.timezone ? (
          <LinkButton
            size="sm"
            accessibilityLabel={t("mobile.notifications.prefs.useZoneA11y", { zone })}
            onPress={() => void onCommit({ timezone: zone }, { ...pref, timezone: zone })}
            className="h-auto min-h-11 self-start px-0"
            hitSlop={14}
            isDisabled={!online}
            testID="notificationsPrefs.useZone"
          >
            <LinkButton.Label className="font-body-semibold text-xs text-link">
              {t("mobile.notifications.prefs.useZone", { zone: zone.replace("_", " ") })}
            </LinkButton.Label>
          </LinkButton>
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
  disabled = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  onDone: () => void;
  valid: boolean;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  return (
    <FormField
      disabled={disabled}
      label={label}
      className="flex-1"
      invalid={!valid}
      error={t("mobile.notifications.prefs.clockError")}
      testID={`notificationsPrefs.clock.${id}`}
      value={value}
      onChangeText={onChange}
      placeholder={t("mobile.notifications.prefs.clockPlaceholder")}
      accessibilityLabel={t("mobile.notifications.prefs.clockA11y", { label })}
      inputProps={{ onEndEditing: onDone, keyboardType: "numbers-and-punctuation", maxLength: 5 }}
    />
  );
}
