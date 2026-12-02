import type { CommunityModerationItem } from "@academorix/api";
import { useCommunityHome, useModerationQueue } from "@academorix/api/react";
import { ShieldAlert } from "lucide-react-native";
import { useMemo } from "react";
import { Text, View } from "react-native";

import { ModerationContact } from "@/src/components/community/contact";
import { HOLD_TEXT, REASON_TEXT } from "@/src/components/community/labels";
import { MediaCarousel } from "@/src/components/community/media";
import { ModerationActions } from "@/src/components/community/moderation-actions";
import { AuthorAvatar } from "@/src/components/community/post-card";
import { Empty } from "@/src/components/ui/empty";
import { Pill } from "@/src/components/ui/pill";
import { ListScreen, QueryPending, QueryState } from "@/src/components/ui/screen";
import { relativeFromNow } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";

/** Moderation queue (moderators only): child-safety and escalated items first. */
export default function ModerationQueue() {
  const { t } = useI18n();
  const home = useCommunityHome();
  const queue = useModerationQueue(home.data?.canModerate ?? false);
  const items = useMemo(
    () =>
      queue.data
        ? [...queue.data.items].sort(
            (a, b) =>
              Number(b.escalated) - Number(a.escalated) ||
              Number(b.reports.some((r) => r.reason === "child_safety")) -
                Number(a.reports.some((r) => r.reason === "child_safety")) ||
              b.reportCount - a.reportCount,
          )
        : undefined,
    [queue.data],
  );
  // The queue only starts once `home` says I may moderate, so both are read before the list.
  if (home.data === undefined)
    return <QueryPending query={[home, queue]} title={t("mobile.queryState.title.moderation")} />;
  if (!home.data.canModerate)
    return (
      <Empty
        illustration="primer-biometric"
        title={t("mobile.community.moderation.notAllowed")}
        description={t("mobile.queryState.error.forbidden")}
      />
    );
  return (
    <ListScreen
      testID="community.moderation"
      data={items}
      keyExtractor={(i) => `${i.targetType}:${i.targetId}`}
      renderItem={(i) => <Item item={i} />}
      onRefresh={() => queue.refetch()}
      pending={
        <QueryState query={queue} title={t("mobile.queryState.title.moderation")}>
          {() => null}
        </QueryState>
      }
      header={<ModerationContact />}
      empty={
        <Empty
          illustration="team-pennant"
          title={t("mobile.community.moderation.emptyTitle")}
          description={t("mobile.community.moderation.emptyBody")}
        />
      }
    />
  );
}

function Item({ item }: { item: CommunityModerationItem }) {
  const { t } = useI18n();
  const childSafety = item.reports.some((r) => r.reason === "child_safety");
  return (
    <View
      testID={`community.moderation.${item.targetId}`}
      className="gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <View className="flex-row flex-wrap items-center gap-2">
        {childSafety || item.escalated ? (
          <Pill
            label={t("mobile.community.moderation.priority")}
            tone="danger"
            icon={ShieldAlert}
          />
        ) : null}
        <Pill label={t(`mobile.community.moderation.target.${item.targetType}`)} />
        {item.state === "held" ? (
          <Pill label={t("mobile.community.hold.chip")} tone="warning" />
        ) : null}
      </View>
      <View className="flex-row items-center gap-3">
        <AuthorAvatar author={item.author} className="size-9" />
        <View className="flex-1">
          <Text className="font-body-semibold text-base text-foreground">
            {memberText(item.author.name)}
          </Text>
          <Text className="font-body text-xs text-muted">
            {memberText(item.audience.label)} · {relativeFromNow(item.createdAt)}
          </Text>
        </View>
      </View>
      {item.body ? (
        <Text className="font-body text-base text-foreground">{memberText(item.body)}</Text>
      ) : null}
      {item.post ? <MediaCarousel media={item.post.media} /> : null}
      {item.holdReason ? (
        <Text className="font-body text-sm text-muted">{t(HOLD_TEXT[item.holdReason])}</Text>
      ) : null}
      {item.reports.length ? (
        <View className="gap-1.5 rounded-md border border-border bg-surface p-3">
          <Text className="font-body-semibold text-sm text-foreground">
            {t("mobile.community.moderation.reports", { count: item.reportCount })}
          </Text>
          {item.reports.map((r) => (
            <View key={r.reason} className="gap-0.5">
              <Text className="font-body text-sm text-foreground">
                {t(REASON_TEXT[r.reason])} · {r.count}
              </Text>
              {r.notes.map((n, i) => (
                <Text key={i} className="font-body text-xs text-muted">
                  {memberText(n)}
                </Text>
              ))}
            </View>
          ))}
        </View>
      ) : null}
      <ModerationActions
        targetType={item.targetType}
        targetId={item.targetId}
        actions={item.actions}
      />
    </View>
  );
}
