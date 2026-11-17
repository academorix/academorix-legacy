import { useCommunityHome, useCommunityPost, useCreatePost } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { AudiencePicker } from "@/components/community/audience-picker";
import { useReachableAudiences, useRulesGate } from "@/components/community/hooks";
import { useCommunityOn } from "@/components/community/on";
import { AuthorAvatar } from "@/components/community/post-card";
import { errorText } from "@/components/safety/labels";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { QueryState } from "@/components/ui/screen";
import { SheetHeader } from "@/components/ui/sheet-header";
import { StripeRow } from "@/components/ui/stripe-row";
import { useTrack } from "@academorix/analytics/native";
import { playCommunitySound } from "@/lib/community-sound";
import { useIsOnline } from "@/lib/connectivity";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { memberText } from "@/lib/member-text";
import { programmeOf } from "@/lib/programme";
import { verticalScrollProps } from "@/lib/scroll";
import { useToast } from "@/lib/toast";
import { FormField } from "@/components/ui/form-field";

/*
 * Share a post inside the academy, to one of the places I may post to. The server refuses a wider
 * audience than the original and says why; its message is shown as is.
 */
export default function ShareSheet() {
  const { t } = useI18n();
  const { toast } = useToast();
  const track = useTrack();
  const guard = useRulesGate();
  const online = useIsOnline();
  const { postId } = useLocalSearchParams<{ postId: string }>();
  const home = useCommunityHome();
  const original = useCommunityPost(postId as Id<"communityPost">, useCommunityOn());
  const create = useCreatePost();
  const postPaths = useReachableAudiences(home.data?.postPaths);
  const [path, setPath] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = (paths: readonly string[], held: boolean) =>
    guard(() => {
      const scopePath = path ?? paths[0];
      if (!scopePath) return;
      setError(null);
      create
        .mutateAsync({
          kind: "post",
          scopePath,
          sharedPostId: postId as Id<"communityPost">,
          ...(body.trim() ? { body: body.trim() } : {}),
        })
        .then((p) => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          playCommunitySound("postSent");
          track("community_post_created", {
            kind: "share",
            audience: p.audience.kind,
            media: "none",
            held: p.state === "held" || held,
          });
          toast.show({
            label:
              p.state === "held"
                ? t("mobile.community.compose.held")
                : t("mobile.community.share.done"),
          });
          router.back();
        })
        .catch((e: unknown) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          const msg = errorText(t, e);
          setError(msg);
          toast.show({ variant: "danger", label: msg });
        });
    });

  return (
    <ScrollView
      {...verticalScrollProps()}
      keyboardShouldPersistTaps="handled"
      contentContainerClassName="gap-4 px-5 pb-10 pt-6"
    >
      <SheetHeader title={t("mobile.community.share.title")} />
      {original.data ? (
        <StripeRow
          testID="community.share.original"
          title={original.data.author.name}
          subtitle={
            original.data.body ? memberText(original.data.body) : original.data.audience.label
          }
          subtitleLines={2}
          leading={<AuthorAvatar author={original.data.author} />}
          {...(original.data.audience.sportKey
            ? { programme: programmeOf(original.data.audience.sportKey) }
            : {})}
        />
      ) : null}
      <QueryState query={home} title={t("mobile.queryState.title.community")}>
        {(h) => (
          <View className="gap-4">
            <AudiencePicker
              paths={postPaths}
              value={path ?? postPaths[0] ?? null}
              onChange={setPath}
            />
            {h.postsHeld ? (
              <Text className="font-body text-sm text-muted">
                {t("mobile.community.compose.heldNote")}
              </Text>
            ) : null}
            <FormField
              label={t("mobile.community.share.note")}
              hideLabel
              multiline
              rows={3}
              testID="community.share.body"
              value={body}
              onChangeText={setBody}
              placeholder={t("mobile.community.share.note")}
              inputClassName="font-body"
              inputProps={{ maxLength: h.limits.postChars }}
            />
            {error ? (
              <Text accessibilityRole="alert" className="font-body-semibold text-sm text-danger">
                {error}
              </Text>
            ) : null}
            <Button
              size="lg"
              isDisabled={create.isPending || postPaths.length === 0 || !online}
              testID="community.share.submit"
              accessibilityLabel={t("mobile.community.share.submit")}
              onPress={() => submit(postPaths, h.postsHeld)}
            >
              {create.isPending ? <ButtonSpinner /> : null}
              <Button.Label className="font-body-semibold">
                {t("mobile.community.share.submit")}
              </Button.Label>
            </Button>
            {!online ? (
              <Text testID="community.share.offline" className="px-1 font-body text-sm text-muted">
                {t("mobile.offline.needsConnection")}
              </Text>
            ) : null}
          </View>
        )}
      </QueryState>
    </ScrollView>
  );
}
