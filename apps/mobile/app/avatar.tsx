import { isApiError } from "@academorix/api";
import { useAthlete, useSaveAthleteAvatar, useSaveMyAvatar } from "@academorix/api/react";
import {
  AVATAR_BUILDER_STEPS,
  applyAvatarOption,
  avatarAudience,
  avatarBuilderControls,
  avatarBuilderValue,
  avatarCharacter,
  avatarRoleForAny,
  randomAvatarConfig,
  readAvatarConfig,
  storedAvatar,
  type AvatarBuilderControl,
  type AvatarBuilderStep,
  type AvatarConfig,
  type AvatarRole,
  type Id,
} from "@academorix/domain";
import { router, useLocalSearchParams } from "expo-router";
import { Button, Switch } from "heroui-native";
import { Check } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { PressableScale } from "@/components/ui/press";
import { Rise } from "@/components/ui/rise";
import { RoleAvatar } from "@/components/ui/role-avatar";
import { QueryState } from "@/components/ui/screen";
import { ToneGlow } from "@/components/ui/tone-glow";
import { Title } from "@/components/ui/typography";
import * as Haptics from "@/lib/haptics";
import { useT } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";
import { useSignedIn } from "@/lib/session";
import { useToast } from "@/lib/toast";

/**
 * The avatar builder (docs/standards/ui.md, "Avatars"), a sheet over any tab:
 *  - Me › "Your avatar": the member's own character (no params). Look, face, hair and extras;
 *    the outfit follows their role. Saved to their own profile (no user id in the write).
 *  - A child's profile › "Change avatar" (`athleteId`): a guardian builds their child's, and an
 *    athlete with their own login builds their own; the profile shows the button only where the
 *    server says so (`can.editAvatar`) and the server re-checks the write.
 * A large live preview, steps, "Surprise me"; nothing is saved until Save. Presets only.
 */
export default function AvatarSheet() {
  const { athleteId } = useLocalSearchParams<{ athleteId?: string }>();
  return athleteId ? <AthleteAvatar athleteId={athleteId as Id<"athlete">} /> : <MyAvatar />;
}

function MyAvatar() {
  const { me } = useSignedIn();
  const save = useSaveMyAvatar();
  return (
    <Builder
      key={me.user.id}
      name={`${me.user.firstName} ${me.user.lastName}`.trim()}
      role={avatarRoleForAny(me.grants.map((g) => g.role))}
      seed={me.user.id}
      stored={storedAvatar(me.user.avatar)}
      pending={save.isPending}
      onSave={async (avatar) => readAvatarConfig((await save.mutateAsync({ avatar })).avatar)}
    />
  );
}

function AthleteAvatar({ athleteId }: { athleteId: Id<"athlete"> }) {
  const q = useAthlete(athleteId);
  const save = useSaveAthleteAvatar();
  return (
    <QueryState query={q}>
      {(d) => (
        <Builder
          key={d.athlete.id}
          name={d.athlete.firstName}
          role="athlete"
          seed={d.athlete.id}
          sportKey={d.enrollments[0]?.sportKey ?? null}
          stored={storedAvatar(d.athlete.avatar)}
          pending={save.isPending}
          onSave={async (avatar) =>
            readAvatarConfig((await save.mutateAsync({ athleteId, avatar })).avatar)
          }
        />
      )}
    </QueryState>
  );
}

function Builder({
  name,
  role,
  seed,
  sportKey,
  stored,
  pending,
  onSave,
}: {
  name: string;
  role: AvatarRole;
  seed: string;
  sportKey?: string | null;
  stored: AvatarConfig | null;
  pending: boolean;
  onSave: (avatar: AvatarConfig | null) => Promise<AvatarConfig | null>;
}) {
  const t = useT();
  const { toast } = useToast();
  const audience = avatarAudience(role);
  const [draft, setDraft] = useState<AvatarConfig | null>(stored);
  const [saved, setSaved] = useState<AvatarConfig | null>(stored);
  const [step, setStep] = useState<AvatarBuilderStep>("look");
  const character = avatarCharacter({ role, seed, sportKey, avatar: draft });
  const controls = avatarBuilderControls(audience, character).filter((c) => c.step === step);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const art = { role, seed, sportKey, name };

  const pick = (c: AvatarBuilderControl, option: string) => {
    void Haptics.selectionAsync();
    setDraft(applyAvatarOption(draft, c, option));
  };

  const commit = async (avatar: AvatarConfig | null) => {
    try {
      const next = await onSave(avatar);
      setDraft(next);
      setSaved(next);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ label: t("avatar.picker.saved") });
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({
        variant: "danger",
        label: isApiError(e) ? e.message : t("avatar.picker.saveFailed"),
      });
    }
  };

  const optionLabel = (o: AvatarBuilderControl["options"][number]) =>
    o.n ? t(o.label as never, { n: o.n }) : t(o.label as never);

  return (
    <View className="flex-1">
      <ToneGlow programme={sportKey} height={260} testID="avatar.glow" />
      <ScrollView
        {...verticalScrollProps()}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        testID="avatar.sheet"
      >
        <Rise index={0} className="gap-1">
          <Title>
            {audience === "athlete"
              ? t("avatar.builder.childTitle", { name })
              : t("avatar.builder.title")}
          </Title>
          <Text className="font-body text-base text-muted">{t("avatar.builder.body")}</Text>
        </Rise>

        <Rise index={1} className="items-center gap-2">
          <RoleAvatar
            {...art}
            avatar={draft}
            name={t("avatar.builder.preview")}
            className="size-44"
            size={176}
          />
          {dirty ? (
            <Text className="font-body text-sm text-muted">{t("avatar.builder.unsaved")}</Text>
          ) : null}
        </Rise>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          accessibilityRole="tablist"
          accessibilityLabel={t("avatar.builder.steps")}
          contentContainerClassName="gap-2"
        >
          {AVATAR_BUILDER_STEPS.map((s) => {
            const selected = s === step;
            return (
              <PressableScale
                key={s}
                testID={`avatar.step.${s}`}
                accessibilityRole="tab"
                accessibilityLabel={t(`avatar.step.${s}` as never)}
                accessibilityState={{ selected }}
                onPress={() => setStep(s)}
                className={`min-h-11 justify-center rounded-full border px-4 ${
                  selected ? "border-accent bg-accent-soft" : "border-border"
                }`}
              >
                <Text
                  className={`font-body-semibold text-sm ${selected ? "text-foreground" : "text-muted"}`}
                >
                  {t(`avatar.step.${s}` as never)}
                </Text>
              </PressableScale>
            );
          })}
        </ScrollView>

        {step === "outfit" ? (
          <Text className="font-body text-sm text-muted">
            {t(audience === "athlete" ? "avatar.outfit.sport" : "avatar.outfit.role")}
          </Text>
        ) : null}

        {controls.map((c) => {
          const value = avatarBuilderValue(c, draft, character);
          const label = t(`avatar.field.${c.id}` as never);
          if (c.kind === "switch")
            return (
              <View key={c.id} className="flex-row items-center justify-between gap-3">
                <Text className="flex-1 font-body text-base text-foreground">{label}</Text>
                <Switch
                  testID={`avatar.${c.id}`}
                  accessibilityLabel={label}
                  isDisabled={pending}
                  isSelected={value === "on"}
                  onSelectedChange={(on) => pick(c, on ? "on" : "off")}
                />
              </View>
            );
          return (
            <View key={c.id} className="gap-2">
              <Text className="font-body-semibold text-sm text-foreground">{label}</Text>
              <View
                accessibilityRole="radiogroup"
                accessibilityLabel={label}
                className="flex-row flex-wrap gap-3"
              >
                {c.options.map((o) => {
                  const selected = o.id === value;
                  const text = optionLabel(o);
                  return (
                    <PressableScale
                      key={o.id}
                      testID={`avatar.${c.id}.${o.id}`}
                      accessibilityRole="radio"
                      accessibilityLabel={text}
                      accessibilityState={{ selected, checked: selected, disabled: pending }}
                      disabled={pending}
                      onPress={() => (selected ? undefined : pick(c, o.id))}
                      className={`min-h-11 w-[22%] items-center gap-1 rounded-md border p-1.5 ${
                        selected ? "border-accent bg-accent-soft" : "border-transparent"
                      }`}
                    >
                      <View className="aspect-square w-full">
                        <RoleAvatar
                          {...art}
                          decorative
                          avatar={applyAvatarOption(draft, c, o.id)}
                          season={null}
                          badge={null}
                          shape="circle"
                          className="size-full"
                          size={64}
                        />
                        {selected ? (
                          <View className="absolute end-0 bottom-0 size-6 items-center justify-center rounded-full border border-background bg-foreground">
                            <Icon as={Check} size={14} color="background" strokeWidth={3} />
                          </View>
                        ) : null}
                      </View>
                      <Text numberOfLines={1} className="font-body text-xs text-muted">
                        {text}
                      </Text>
                    </PressableScale>
                  );
                })}
              </View>
            </View>
          );
        })}

        <View className="gap-2">
          <Button isDisabled={!dirty || pending} onPress={() => void commit(draft)}>
            <Button.Label>{t("avatar.builder.save")}</Button.Label>
          </Button>
          <Button
            variant="secondary"
            isDisabled={pending}
            onPress={() => {
              void Haptics.selectionAsync();
              setDraft(randomAvatarConfig(audience, Math.random, draft));
            }}
          >
            <Button.Label>{t("avatar.builder.surprise")}</Button.Label>
          </Button>
          {saved ? (
            <Button variant="ghost" isDisabled={pending} onPress={() => void commit(null)}>
              <Button.Label>{t("avatar.builder.reset")}</Button.Label>
            </Button>
          ) : null}
          <Button variant="ghost" onPress={() => router.back()}>
            <Button.Label>{t("avatar.picker.done")}</Button.Label>
          </Button>
        </View>
      </ScrollView>
    </View>
  );
}
