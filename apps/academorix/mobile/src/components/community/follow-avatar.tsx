import type { CommunityAuthor, CommunityAudience } from "@academorix/api";
import { useCommunityFollows, useSetFollow } from "@academorix/api/react";
import { Check, Plus } from "lucide-react-native";
import { View } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

import { AuthorAvatar } from "./post-card";

/**
 * The author's avatar with a small "+" that follows the post's TEAM (never a person): it turns to a
 * check once followed. Following a team only shapes the "Following" tab; nobody is told.
 */
export function FollowAvatar({
  author,
  audience,
  testID,
}: {
  author: CommunityAuthor;
  audience: CommunityAudience;
  testID: string;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const follows = useCommunityFollows();
  const set = useSetFollow();
  const online = useIsOnline();
  const following = follows.data?.includes(audience.scopePath) ?? false;
  const toggle = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    set.mutateAsync({ scopePath: audience.scopePath, on: !following }).catch((e: unknown) => {
      toastFailure(toast, t("mobile.feedback.wentWrong"), e);
    });
  };
  return (
    <View className="size-14 items-center justify-center">
      <View className="rounded-full border-2 border-white/80">
        <AuthorAvatar author={author} className="size-11" />
      </View>
      <PressableScale
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={
          following
            ? t("mobile.community.follow.remove", { team: audience.label })
            : t("mobile.community.follow.add", { team: audience.label })
        }
        accessibilityState={{ selected: following }}
        hitSlop={10}
        disabled={set.isPending || follows.data === undefined || !online}
        onPress={toggle}
        className={`absolute -bottom-1 size-6 items-center justify-center rounded-full border-2 border-black ${
          following ? "bg-success" : "bg-accent"
        }`}
      >
        <Icon as={following ? Check : Plus} size={14} rawColor={following ? "white" : "black"} />
      </PressableScale>
    </View>
  );
}
