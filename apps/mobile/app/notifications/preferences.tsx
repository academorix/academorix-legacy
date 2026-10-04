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
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { ListGroup, Switch, TextField, Input, Label, FieldError, useToast } from "heroui-native";
import { Segment } from "heroui-native-pro";
import { Check, Lock } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { FilterChip } from "@/components/coach/filter-chip";
import { CATEGORY_ICON, CHANNEL_SHORT } from "@/components/notifications/labels";
import { MarketingConsentSection } from "@/components/notifications/marketing-consent";
import { Icon } from "@/components/ui/icon";
import { QueryState, Screen } from "@/components/ui/screen";
import { Eyebrow } from "@/components/ui/typography";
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
      <QueryState query={q}>{(view) => <Editor view={view} />}</QueryState>
    </Screen>
  );
}

function Editor({ view }: { view: PreferencesView }) {
  const { t } = useI18n();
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
        label: isApiError(e) ? e.message : "Couldn't save. Try again.",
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

  return (
    <>
      {view.children.length > 0 ? (
        <View className="gap-3">
          <Eyebrow className="px-1">Settings for</Eyebrow>
          <View className="flex-row flex-wrap gap-2">
            <FilterChip
              label="All my children"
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
                accessibilityRole="switch"
                accessibilityLabel={`Pause notifications about ${childName}`}
                accessibilityState={{ checked: !!childPref?.paused }}
                onPress={() => {
                  const next = structuredClone(pref);
                  next.children[child] = { ...childPref, paused: !childPref?.paused };
                  void commit({ children: { [child]: next.children[child]! } }, next);
                }}
              >
                <ListGroup.ItemContent>
                  <ListGroup.ItemTitle className="font-body-semibold">
                    Pause about {childName}
                  </ListGroup.ItemTitle>
                  <ListGroup.ItemDescription className="font-body">
                    Safety, security and failed payments still come through.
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
                    accessibilityLabel={`Pause notifications about ${childName}`}
                  />
                </ListGroup.ItemSuffix>
              </ListGroup.Item>
              {childPref ? (
                <ListGroup.Item
                  accessibilityRole="button"
                  accessibilityLabel={`Reset ${childName} to your defaults`}
                  onPress={() => {
                    const next = structuredClone(pref);
                    delete next.children[child];
                    void commit({ children: { [child]: null } }, next);
                  }}
                >
                  <ListGroup.ItemContent>
                    <ListGroup.ItemTitle className="font-body-semibold text-link">
                      Use my defaults for {childName}
                    </ListGroup.ItemTitle>
                  </ListGroup.ItemContent>
                </ListGroup.Item>
              ) : null}
            </ListGroup>
          ) : null}
        </View>
      ) : null}

      <View className="gap-3">
        <Eyebrow className="px-1">What you get, and where</Eyebrow>
        {/* Marketing is governed by consent (below), not the matrix (spec 048). */}
        {view.categories
          .filter((cat) => cat.category !== "marketing")
          .map((cat) => {
            const paused = !!childPref?.paused && !cat.mandatory;
            return (
              <View
                key={cat.category}
                className={`gap-3 rounded-md border border-border bg-surface p-4 ${paused ? "opacity-50" : ""}`}
              >
                <View className="flex-row gap-3">
                  <Icon as={CATEGORY_ICON[cat.category]} size={20} color="muted" />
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
                      <Pressable
                        key={c.channel}
                        accessibilityRole="switch"
                        accessibilityLabel={`${cat.label}, ${c.label}`}
                        accessibilityState={{ checked: on, disabled: locked || paused }}
                        accessibilityHint={locked ? "Always on" : undefined}
                        disabled={locked || paused || save.isPending}
                        onPress={() => toggleCell(cat, c.channel, !on)}
                        className={`flex-row items-center gap-1.5 rounded-full border px-3 py-1.5 ${
                          on ? "border-foreground bg-foreground" : "border-border bg-surface"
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
                          {CHANNEL_SHORT[c.channel]}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                {cat.mandatoryReason ? (
                  <Text className="font-body text-xs text-muted">
                    {cat.mandatory ? "Always on. " : ""}
                    {cat.mandatoryReason}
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
                          <Segment.Label className="font-body-semibold">Instant</Segment.Label>
                        </Segment.Item>
                        <Segment.Item value="digest">
                          <Segment.Label className="font-body-semibold">Daily digest</Segment.Label>
                        </Segment.Item>
                      </Segment.ScrollView>
                    </Segment.Group>
                  </Segment>
                ) : null}
              </View>
            );
          })}
        {later.length ? (
          <Text className="px-1 font-body text-xs text-muted">
            {later.join(" and ")} are coming later.
          </Text>
        ) : null}
      </View>

      {!child ? <MarketingConsentSection /> : null}

      {!child ? <Timing pref={pref} onCommit={commit} /> : null}

      <Pressable
        accessibilityRole="button"
        onPress={() => router.push("/notifications/push")}
        className="px-1"
      >
        <Text className="font-body-semibold text-sm text-link">
          {view.pushDevices > 0
            ? `Push is on for ${view.pushDevices} device${view.pushDevices === 1 ? "" : "s"}`
            : "Turn on push notifications"}
        </Text>
      </Pressable>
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
      <Eyebrow className="px-1">Timing</Eyebrow>
      <ListGroup className="rounded-md">
        <ListGroup.Item
          accessibilityRole="switch"
          accessibilityLabel="Quiet hours"
          accessibilityState={{ checked: pref.quietHours.enabled }}
          onPress={() => saveQuiet(start, end, !pref.quietHours.enabled)}
        >
          <ListGroup.ItemContent>
            <ListGroup.ItemTitle className="font-body-semibold">Quiet hours</ListGroup.ItemTitle>
            <ListGroup.ItemDescription className="font-body">
              Push and email wait until the morning. Safety and security notices still come through.
            </ListGroup.ItemDescription>
          </ListGroup.ItemContent>
          <ListGroup.ItemSuffix>
            <Switch
              isSelected={pref.quietHours.enabled}
              onSelectedChange={(v) => saveQuiet(start, end, v)}
              accessibilityLabel="Quiet hours"
            />
          </ListGroup.ItemSuffix>
        </ListGroup.Item>
      </ListGroup>
      {pref.quietHours.enabled ? (
        <View className="flex-row gap-3">
          <ClockField
            label="From"
            value={start}
            onChange={setStart}
            onDone={() => saveQuiet()}
            valid={valid(start)}
          />
          <ClockField
            label="Until"
            value={end}
            onChange={setEnd}
            onDone={() => saveQuiet()}
            valid={valid(end)}
          />
        </View>
      ) : null}
      <ClockField
        label="Daily digest at"
        value={digestAt}
        onChange={setDigestAt}
        valid={valid(digestAt)}
        onDone={() => {
          if (valid(digestAt)) void onCommit({ digestAt }, { ...pref, digestAt });
        }}
      />
      <View className="flex-row flex-wrap items-center gap-x-2 px-1">
        <Text className="font-body text-xs text-muted">
          Times are in {pref.timezone.replace("_", " ")}.
        </Text>
        {zone && zone !== pref.timezone ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Use this phone's timezone, ${zone}`}
            onPress={() => void onCommit({ timezone: zone }, { ...pref, timezone: zone })}
          >
            <Text className="font-body-semibold text-xs text-link">
              Use {zone.replace("_", " ")}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function ClockField({
  label,
  value,
  onChange,
  onDone,
  valid,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onDone: () => void;
  valid: boolean;
}) {
  return (
    <TextField isInvalid={!valid} className="flex-1">
      <Label className="font-body-semibold">{label}</Label>
      <Input
        value={value}
        onChangeText={onChange}
        onEndEditing={onDone}
        placeholder="HH:MM"
        keyboardType="numbers-and-punctuation"
        maxLength={5}
        accessibilityLabel={`${label}, 24-hour time`}
      />
      <FieldError>Use 24-hour time, like 07:00</FieldError>
    </TextField>
  );
}
