import type { CommunityPostView } from "@academorix/api";
import {
  useCommunityFollows,
  useDeletePost,
  useSetBlock,
  useSetFollow,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router } from "expo-router";
import { Alert } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

import { useActionMenu } from "./action-menu";

/** Confirm, then block a member (their posts, comments and stories disappear for me). */
export function useBlockMember() {
  const { t } = useI18n();
  const { toast } = useToast();
  const block = useSetBlock();
  const online = useIsOnline();
  return (userId: Id<"user">, name: string) => {
    // A block needs the server: say so instead of starting something that cannot finish.
    if (!online) {
      toast.show({ label: t("mobile.offline.needsConnection") });
      return;
    }
    Alert.alert(t("mobile.community.block.title", { name }), t("mobile.community.block.body"), [
      { text: t("mobile.community.cancel"), style: "cancel" },
      {
        text: t("mobile.community.block.confirm"),
        style: "destructive",
        onPress: () =>
          void block
            .mutateAsync({ userId, on: true })
            .then(() => {
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
              toast.show({ label: t("mobile.community.block.done") });
            })
            .catch((e: unknown) => {
              toastFailure(toast, t("mobile.feedback.wentWrong"), e);
            }),
      },
    ]);
  };
}

/**
 * The actions for one post, the same in the `•••` menu and on long-press. Every entry follows a
 * server flag (`canShare`, `canEdit`, `canDelete`, `canReport`, `canModerate`); blocking is offered
 * for anyone's post but my own. There is no "reply privately" or "message the author" action.
 */
export function usePostMenu() {
  const { t } = useI18n();
  const { toast } = useToast();
  const menu = useActionMenu();
  const del = useDeletePost();
  const block = useBlockMember();
  const follows = useCommunityFollows();
  const setFollow = useSetFollow();
  const online = useIsOnline();

  const open = (post: CommunityPostView) => {
    const id = post.id;
    const isStory = post.kind === "story";
    const options = [
      ...(post.canShare && !isStory
        ? [
            {
              key: "share",
              label: t("mobile.community.menu.share"),
              run: () => router.push({ pathname: "/community/share", params: { postId: id } }),
            },
          ]
        : []),
      ...(post.canEdit && post.mine
        ? [
            {
              key: "edit",
              label: t("mobile.community.menu.edit"),
              run: () => router.push({ pathname: "/community/compose", params: { editId: id } }),
            },
          ]
        : []),
      ...(post.canDelete
        ? [
            {
              key: "delete",
              label: t("mobile.community.menu.delete"),
              destructive: true,
              disabled: !online,
              run: () =>
                Alert.alert(t("mobile.community.delete.title"), t("mobile.community.delete.body"), [
                  { text: t("mobile.community.cancel"), style: "cancel" },
                  {
                    text: t("mobile.community.menu.delete"),
                    style: "destructive",
                    onPress: () =>
                      void del
                        .mutateAsync({ postId: id })
                        .then(() => {
                          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
                          toast.show({ label: t("mobile.community.delete.done") });
                        })
                        .catch((e: unknown) => {
                          toastFailure(toast, t("mobile.feedback.wentWrong"), e);
                        }),
                  },
                ]),
            },
          ]
        : []),
      ...(post.canReport
        ? [
            {
              key: "report",
              label: t("mobile.community.menu.report"),
              destructive: true,
              run: () =>
                router.push({
                  pathname: "/community/report",
                  params: {
                    targetType: "post",
                    targetId: id,
                    kind: post.kind,
                    // Its own photo or clip, or a share of a post that has one (a share of a
                    // text post has none; the server says the same).
                    picture:
                      post.media.length > 0 || (post.sharedPost?.media.length ?? 0) > 0 ? "1" : "0",
                  },
                }),
            },
          ]
        : []),
      ...(follows.data && !isStory
        ? [
            {
              key: "follow",
              label: follows.data.includes(post.audience.scopePath)
                ? t("mobile.community.menu.unfollow", { audience: post.audience.label })
                : t("mobile.community.menu.follow", { audience: post.audience.label }),
              disabled: !online,
              run: () => {
                const on = !follows.data.includes(post.audience.scopePath);
                void setFollow
                  .mutateAsync({ scopePath: post.audience.scopePath, on })
                  .then(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success))
                  .catch((e: unknown) => {
                    toastFailure(toast, t("mobile.feedback.wentWrong"), e);
                  });
              },
            },
          ]
        : []),
      ...(!post.mine
        ? [
            {
              key: "block",
              label: t("mobile.community.menu.block"),
              destructive: true,
              run: () => block(post.author.userId, post.author.name),
            },
          ]
        : []),
      ...(post.canModerate
        ? [
            {
              key: "moderate",
              label: t("mobile.community.menu.moderate"),
              run: () =>
                router.push({
                  pathname: "/community/decide",
                  params: { targetType: "post", targetId: id },
                }),
            },
          ]
        : []),
    ];
    menu.open(t("mobile.community.menu.title"), options);
  };
  return { open, element: menu.element };
}
