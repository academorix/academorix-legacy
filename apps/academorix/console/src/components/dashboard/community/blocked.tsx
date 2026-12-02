import type { CommunityPostView } from "@academorix/api";
import { useCommunityBlocks, useSetBlock } from "@academorix/api/react";
import { Button } from "@heroui/react";

import { EmptyState, ErrorState, errorSentence, notify } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { ConfirmDialog } from "../crud";
import { DrawerSection, OverlaySheet, ResourceDrawer } from "../drawer";
import { formatDate } from "../format";
import { RoleAvatar } from "../role-avatar";
import { RowsSkeleton } from "../ui";

/*
 * Blocking (ACA-881). Block a post's author from its menu: their posts and comments leave the
 * caller's lists and they can't comment on the caller's posts; they are never told. The blocked
 * members sheet is the caller's own list, each member named as they were last shown here (the
 * server's answer; a member who never posted or commented here has no name to show), with Unblock.
 */

export function BlockDialog({
  post,
  onClose,
}: {
  post: CommunityPostView | null;
  onClose: () => void;
}) {
  const t = useT();
  const block = useSetBlock();
  const name = post?.author.name ?? "";
  return (
    <ConfirmDialog
      isOpen={post !== null}
      spec={
        post
          ? {
              title: t("console.community.block.title", { name }),
              body: t("console.community.block.body"),
              confirmLabel: t("console.community.block.confirm"),
              tone: "danger",
            }
          : null
      }
      onConfirm={() =>
        post
          ? block
              .mutateAsync({ userId: post.author.userId, on: true })
              .then(() =>
                notify.success(t("console.community.block.done", { name }), {
                  undo: {
                    label: t("console.community.blocked.unblockName", { name }),
                    onUndo: () =>
                      void block
                        .mutateAsync({ userId: post.author.userId, on: false })
                        .catch((e: unknown) => notify.danger(errorSentence(e))),
                  },
                }),
              )
              .catch((e: unknown) => notify.danger(errorSentence(e)))
          : undefined
      }
      onOpenChange={(o) => !o && onClose()}
    />
  );
}

export function BlockedSheet({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.community.blocked.title")}
      isOpen={isOpen}
      size="md"
      onOpenChange={(o) => !o && onClose()}
    >
      {isOpen ? (
        <ResourceDrawer hideCancel title={t("console.community.blocked.title")}>
          <DrawerSection title={t("console.community.blocked.title")}>
            <BlockedList />
          </DrawerSection>
        </ResourceDrawer>
      ) : null}
    </OverlaySheet>
  );
}

function BlockedList() {
  const t = useT();
  const q = useCommunityBlocks();
  const set = useSetBlock();
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <RowsSkeleton label={t("console.community.blocked.loading")} rows={3} />;
  return (
    <div className="space-y-3">
      <p className="type-small text-muted">{t("console.community.blocked.intro")}</p>
      {q.data.length === 0 ? (
        <EmptyState
          illustration="onboarding"
          title={t("console.community.blocked.emptyTitle")}
          why={t("console.community.blocked.emptyBody")}
        />
      ) : (
        <ul className="divide-y divide-separator rounded-surface border border-separator bg-surface">
          {q.data.map((b) => {
            const name = b.name ?? t("console.community.blocked.unknown");
            return (
              <li key={b.userId} className="flex items-center gap-3 px-3 py-2">
                <RoleAvatar
                  className="size-9"
                  name={name}
                  role={
                    b.kind === "staff" ? "coach" : b.kind === "athlete" ? "athlete" : "guardian"
                  }
                  seed={b.userId}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    <bdi>{name}</bdi>
                  </span>
                  <span className="type-small block text-muted">
                    {t("console.community.blocked.since", { date: formatDate(b.at) })}
                  </span>
                </span>
                <Button
                  aria-label={t("console.community.blocked.unblockName", { name })}
                  isPending={set.isPending && set.variables?.userId === b.userId}
                  size="sm"
                  variant="secondary"
                  onPress={() =>
                    set
                      .mutateAsync({ userId: b.userId, on: false })
                      .then(() =>
                        notify.success(t("console.community.blocked.unblocked", { name })),
                      )
                      .catch((e: unknown) => notify.danger(errorSentence(e)))
                  }
                >
                  {t("console.community.blocked.unblock")}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
