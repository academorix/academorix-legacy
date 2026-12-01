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
import { Button } from "heroui-native";
import { RadioButtonGroup } from "heroui-native-pro";
import { Check } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import {
  AskAgainCard,
  CharacterPickerBody,
  CharacterPoster,
  type CharacterPerson,
} from "@/src/components/onboarding/character-picker";
import {
  characterRenderer,
  useCharacterOptions,
} from "@/src/components/onboarding/character-options";
import { useCharacterPick } from "@/src/components/onboarding/use-character-pick";
import { Icon } from "@/src/components/ui/icon";
import { Rise } from "@/src/components/ui/rise";
import { RoleAvatar } from "@/src/components/ui/role-avatar";
import { QueryState } from "@/src/components/ui/screen";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Title } from "@/src/components/ui/typography";
import { ViewSegment } from "@/src/components/ui/view-segment";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { toastFailure } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { useAvatarPage } from "@/src/components/avatar-page/avatar-page";
import { characterPickerStatus } from "@/src/functions/character.function";
import { CHARACTER_PICKER_AVAILABLE } from "@/src/functions/character-art.function";
import { characterWrite, pickedCharacter } from "@/src/functions/character-pack.function";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useT } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useSignedIn } from "@/src/components/session/session";
import { useToast } from "@/src/functions/toast.function";

/**
 * The avatar sheet (apps/academorix/help/src/internal/standards/ui.md, "Avatars"), over any tab:
 *  - Me › "Your avatar": the member's own character builder (no params). Look, face, hair and
 *    extras; the outfit follows their role. A large live preview, steps, "Surprise me"; nothing is
 *    saved until Save. Saved to their own profile (no user id in the write). Presets only.
 *  - A child's profile › "Change avatar" and the first run (`athleteId`): an athlete never builds a
 *    character (AC-8), they pick a ready-made one (AC-6, ACA-1302). A guardian picks their child's
 *    and an athlete with their own login picks their own, only where the server says so
 *    (`can.editAvatar`); the server re-checks the write. Until the image pack is in the app the
 *    picker says so and the child's default cast character stays (never initials).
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
  const t = useT();
  const q = useAthlete(athleteId);
  return (
    <QueryState query={q} title={t("mobile.queryState.title.player")}>
      {(d) => (
        <AthleteCharacterSheet
          key={d.athlete.id}
          athleteId={athleteId}
          person={{
            id: d.athlete.id,
            firstName: d.athlete.firstName,
            lastName: d.athlete.lastName,
            programme: d.enrollments[0]?.sportKey ?? null,
            character: pickedCharacter(d.athlete.avatar),
          }}
          canEdit={d.can.editAvatar === true}
        />
      )}
    </QueryState>
  );
}

/** One child's character: the poster, then the library grid (or the state it is in). */
function AthleteCharacterSheet({
  athleteId,
  person,
  canEdit,
}: {
  athleteId: Id<"athlete">;
  person: CharacterPerson;
  canEdit: boolean;
}) {
  const t = useT();
  const online = useIsOnline();
  const save = useSaveAthleteAvatar();
  const options = useCharacterOptions();
  const render = characterRenderer();
  const picking = useCharacterPick(async (_id, key) => {
    await save.mutateAsync({
      athleteId,
      avatar: characterWrite(pickedCharacter({ character: key })),
    });
  });
  const stored = person.character;
  const status = characterPickerStatus({
    available: CHARACTER_PICKER_AVAILABLE,
    online,
    loading: false,
    saving: picking.saving,
    failed: picking.failed !== null,
    optionCount: options.length,
  });
  return (
    <View className="flex-1">
      <ToneGlow programme={person.programme} height={260} testID="avatar.glow" />
      <ScrollView
        {...verticalScrollProps()}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        testID="avatar.sheet"
      >
        <Rise index={0}>
          <CharacterPoster person={person} value={stored} renderCharacter={render} />
        </Rise>
        <Text className="font-body text-base text-muted">
          {t("avatar.characters.body", { name: memberText(person.firstName) })}
        </Text>
        {canEdit ? (
          <CharacterPickerBody
            status={status}
            people={[person]}
            personId={person.id}
            onSelectPerson={() => undefined}
            options={options}
            value={stored}
            onPick={(key) => picking.pick(person.id, stored, key)}
            renderCharacter={render}
            onRetry={() => picking.failed && void picking.save(person.id, picking.failed.key)}
          />
        ) : null}
        {picking.asking ? (
          <AskAgainCard
            name={person.firstName}
            onChange={() => picking.asking && void picking.save(person.id, picking.asking.key)}
            onKeep={picking.clear}
          />
        ) : null}
        <Button
          variant="ghost"
          testID="avatar.done"
          className="min-h-11"
          onPress={() => router.back()}
        >
          <Button.Label>{t("avatar.picker.done")}</Button.Label>
        </Button>
      </ScrollView>
    </View>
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
  const online = useIsOnline();
  const audience = avatarAudience(role);
  const [draft, setDraft] = useState<AvatarConfig | null>(stored);
  const [saved, setSaved] = useState<AvatarConfig | null>(stored);
  const [step, setStep] = useState<AvatarBuilderStep>("look");
  const character = avatarCharacter({ role, seed, sportKey, avatar: draft });
  // The club colours are offered only while the academy has them on and a theme to draw them in.
  const { club } = useAvatarPage();
  const controls = avatarBuilderControls(audience, character, {
    club: !!club && club.enabled !== false,
  }).filter((c) => c.step === step);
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
      toastFailure(toast, t("avatar.picker.saveFailed"), e, {
        fallback: t("mobile.feedback.wentWrong"),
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
              ? t("avatar.builder.childTitle", { name: memberText(name) })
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

        <ViewSegment<AvatarBuilderStep>
          testID="avatar.steps"
          accessibilityLabel={t("avatar.builder.steps")}
          value={step}
          onChange={setStep}
          options={AVATAR_BUILDER_STEPS.map((s) => ({
            value: s,
            label: t(`avatar.step.${s}` as never),
            testID: `avatar.step.${s}`,
          }))}
        />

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
              <SwitchRow
                key={c.id}
                variant="plain"
                titleClassName="font-body text-base text-foreground"
                title={label}
                switchTestID={`avatar.${c.id}`}
                accessibilityLabel={label}
                disabled={pending}
                selected={value === "on"}
                onSelectedChange={(on) => pick(c, on ? "on" : "off")}
              />
            );
          return (
            <View key={c.id} className="gap-2">
              <Text className="font-body-semibold text-sm text-foreground">{label}</Text>
              <RadioButtonGroup
                accessibilityLabel={label}
                className="flex-row flex-wrap gap-3"
                isDisabled={pending}
                value={value}
                onValueChange={(v: string) => {
                  if (v !== value) pick(c, v);
                }}
              >
                {c.options.map((o) => {
                  const text = optionLabel(o);
                  return (
                    <RadioButtonGroup.Item
                      key={o.id}
                      testID={`avatar.${c.id}.${o.id}`}
                      value={o.id}
                      accessibilityLabel={text}
                      className="min-h-11 w-[22%] flex-col justify-start gap-1 p-1.5"
                    >
                      {({ isSelected }: { isSelected: boolean }) => (
                        <>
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
                            {isSelected ? (
                              <View className="absolute end-0 bottom-0 size-6 items-center justify-center rounded-full border border-background bg-foreground">
                                <Icon as={Check} size={14} color="background" strokeWidth={3} />
                              </View>
                            ) : null}
                          </View>
                          <Text numberOfLines={1} className="font-body text-xs text-muted">
                            {text}
                          </Text>
                        </>
                      )}
                    </RadioButtonGroup.Item>
                  );
                })}
              </RadioButtonGroup>
            </View>
          );
        })}

        <View className="gap-2">
          <Button
            testID="avatar.save"
            className="min-h-11"
            isDisabled={!dirty || pending || !online}
            onPress={() => void commit(draft)}
          >
            {pending ? <ButtonSpinner /> : null}
            <Button.Label>{t("avatar.builder.save")}</Button.Label>
          </Button>
          {!online && (dirty || saved) ? (
            <Text testID="avatar.offline" className="font-body text-sm text-muted">
              {t("mobile.offline.needsConnection")}
            </Text>
          ) : null}
          <Button
            variant="secondary"
            testID="avatar.surprise"
            className="min-h-11"
            isDisabled={pending}
            onPress={() => {
              void Haptics.selectionAsync();
              setDraft(randomAvatarConfig(audience, Math.random, draft));
            }}
          >
            <Button.Label>{t("avatar.builder.surprise")}</Button.Label>
          </Button>
          {saved ? (
            <Button
              variant="ghost"
              testID="avatar.reset"
              className="min-h-11"
              isDisabled={pending || !online}
              onPress={() => void commit(null)}
            >
              <Button.Label>{t("avatar.builder.reset")}</Button.Label>
            </Button>
          ) : null}
          <Button
            variant="ghost"
            testID="avatar.done"
            className="min-h-11"
            onPress={() => router.back()}
          >
            <Button.Label>{t("avatar.picker.done")}</Button.Label>
          </Button>
        </View>
      </ScrollView>
    </View>
  );
}
