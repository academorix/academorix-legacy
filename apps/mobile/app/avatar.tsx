import { isApiError } from "@academorix/api";
import { useSaveMyAvatar } from "@academorix/api/react";
import { avatarChoices, avatarRoleForAny, defaultAvatar } from "@academorix/domain";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { Check } from "lucide-react-native";
import { Pressable, ScrollView, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { RoleAvatar } from "@/components/ui/role-avatar";
import { Title } from "@/components/ui/typography";
import * as Haptics from "@/lib/haptics";
import { useT } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";
import { useSignedIn } from "@/lib/session";
import { useToast } from "@/lib/toast";

/**
 * Me › Change avatar (docs/standards/ui.md, "Avatars"): the member picks one of their role's
 * character faces, or goes back to the one chosen from their id. Only their own: the write has
 * no user id in it, and the server refuses anything off its allow-list. Saving refetches `me`,
 * so the Me tab and the header follow. A sheet route, so it opens over any tab.
 */
export default function AvatarSheet() {
  const t = useT();
  const { me } = useSignedIn();
  const { toast } = useToast();
  const save = useSaveMyAvatar();
  const role = avatarRoleForAny(me.grants.map((g) => g.role));
  const seed = me.user.id;
  const stored = me.user.avatarChoice ?? null;
  const wearing = defaultAvatar({ role, seed, choice: stored }).character.face;
  const name = `${me.user.firstName} ${me.user.lastName}`.trim();

  const pick = (avatarChoice: string | null) => {
    void Haptics.selectionAsync();
    save.mutate(
      { avatarChoice },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({ label: t("avatar.picker.saved") });
        },
        onError: (e) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: isApiError(e) ? e.message : t("avatar.picker.saveFailed"),
          });
        },
      },
    );
  };

  return (
    <ScrollView
      {...verticalScrollProps()}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerClassName="gap-5 px-5 pb-10 pt-6"
      testID="avatar.sheet"
    >
      <View className="gap-1">
        <Title>{t("avatar.picker.title")}</Title>
        <Text className="font-body text-base text-muted">{t("avatar.picker.body")}</Text>
      </View>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t("avatar.picker.group")}
        className="flex-row flex-wrap justify-between gap-y-4"
      >
        {avatarChoices(role).map((c, i) => {
          const selected = c.face === wearing;
          return (
            <Pressable
              key={c.face}
              testID={`avatar.face.${c.face}`}
              accessibilityRole="radio"
              accessibilityLabel={t("avatar.picker.face", { n: i + 1 })}
              accessibilityState={{ selected, checked: selected, disabled: save.isPending }}
              disabled={save.isPending}
              onPress={() => (selected ? undefined : pick(c.face))}
              className={`w-[22%] items-center rounded-md border p-1.5 ${
                selected ? "border-accent bg-accent-soft" : "border-transparent"
              }`}
            >
              <View className="aspect-square w-full">
                <RoleAvatar
                  decorative
                  name={name}
                  role={role}
                  seed={seed}
                  choice={c.face}
                  shape="circle"
                  className="size-full"
                />
                {selected ? (
                  <View className="absolute end-0 bottom-0 size-6 items-center justify-center rounded-full border border-background bg-foreground">
                    <Icon as={Check} size={14} color="background" strokeWidth={3} />
                  </View>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      <View className="gap-2">
        {stored ? (
          <Button variant="secondary" isDisabled={save.isPending} onPress={() => pick(null)}>
            <Button.Label>{t("avatar.picker.useDefault")}</Button.Label>
          </Button>
        ) : null}
        <Button variant="ghost" onPress={() => router.back()}>
          <Button.Label>{t("avatar.picker.done")}</Button.Label>
        </Button>
      </View>
    </ScrollView>
  );
}
