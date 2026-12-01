import { useCommunityHome, useCommunityPost, useCreatePost } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { AudiencePicker } from "@/src/components/community/audience-picker";
import { useReachableAudiences, useRulesGate } from "@/src/components/community/hooks";
import { useCommunityOn } from "@/src/components/community/on";
import { AuthorAvatar } from "@/src/components/community/post-card";
import { errorText } from "@/src/functions/error-text.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { QueryState } from "@/src/components/ui/screen";
import { SheetHeader } from "@/src/components/ui/sheet-header";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { useTrack } from "@academorix/analytics/native";
import { playCommunitySound } from "@/src/functions/community-sound.function";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { programmeOf } from "@/src/functions/programme.function";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useToast } from "@/src/functions/toast.function";
import { FormField } from "@/src/components/ui/form-field";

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
          setError(errorText(t, e));
          toastFailure(toast, t("mobile.feedback.wentWrong"), e);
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
