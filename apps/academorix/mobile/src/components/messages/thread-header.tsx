/*
 * The top of a conversation (map: MobileCommsMessages frames 2, 6 and 15): a quiet tone pool,
 * the people in it as overlapping faces with their names, and a details control that opens the list
 * of everyone with their role as the server describes it ("Adam's guardian", "Head coach") and the
 * automatic guardian copy. Under it, in words, who has the conversation open right now, and the
 * server's notice about who was copied and why.
 *
 * Presentational: the thread comes from the screen, nothing is fetched or decided here. The notice
 * is the server's own text (a conversation about a child never has its details rewritten here).
 */
import type { ThreadDetail } from "@academorix/api";
import { ChevronDown, ChevronUp, CircleDot, ShieldCheck, BellOff } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { MemberFace, memberPerson } from "@/src/components/messages/faces";
import { memberRoleLine, viewerIsStaff } from "@/src/components/messages/member-role-line";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import { Rise } from "@/src/components/ui/rise";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { AvatarGroup } from "@/src/components/ui/staff-avatar";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";

export function ThreadHeader({
  t,
  meId,
  onlineNames,
}: {
  t: ThreadDetail;
  meId: string;
  onlineNames: readonly string[];
}) {
  const { t: tr } = useI18n();
  const [open, setOpen] = useState(false);
  const others = t.members.filter((m) => m.userId !== meId);
  const shown = others.length ? others : t.members;
  const names = shown.map((m) => m.name).join(" · ");
  // The role line names a child or a team: staff read it, a family reads only their own (M5).
  const staffViewer = viewerIsStaff(t, meId);
  const roleOf = (m: (typeof t.members)[number]) => {
    const line = memberRoleLine(m, meId, staffViewer);
    return line.kind === "detail"
      ? line.text
      : line.kind === "guardian"
        ? tr("mobile.messages.guardian")
        : "";
  };
  return (
    <View testID="messagesThread.header" className="gap-3">
      <ToneGlow height={200} />
      <Rise index={0}>
        <PressableScale
          testID="messagesThread.details"
          accessibilityRole="button"
          accessibilityLabel={`${names}. ${tr(open ? "mobile.messages.details.hide" : "mobile.messages.details.show")}`}
          accessibilityState={{ expanded: open }}
          onPress={() => {
            void Haptics.selectionAsync();
            setOpen((v) => !v);
          }}
          className="min-h-14 flex-row items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2.5"
        >
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            className="shrink-0"
          >
            <AvatarGroup people={shown.map(memberPerson)} max={3} size="sm" />
          </View>
          <View className="min-w-0 flex-1 gap-0.5">
            <Text numberOfLines={2} className="font-body-semibold text-sm text-foreground">
              {names}
            </Text>
            <Text className="font-body text-xs text-muted">
              {tr("mobile.messages.details.people", { count: t.members.length })}
            </Text>
          </View>
          <Icon as={open ? ChevronUp : ChevronDown} size={18} color="muted" />
        </PressableScale>
      </Rise>
      {open ? (
        <View
          testID="messagesThread.members"
          className="gap-3 rounded-lg border border-border bg-surface px-3 py-3"
        >
          <Text accessibilityRole="header" className="font-body-semibold text-sm text-foreground">
            {tr("mobile.messages.details.title")}
          </Text>
          {t.members.map((m) => {
            const role = roleOf(m);
            return (
              <View
                key={m.userId}
                testID={`messagesThread.member.${m.userId}`}
                accessible
                accessibilityLabel={`${m.userId === meId ? tr("mobile.messages.you") : m.name}${role ? `, ${role}` : ""}${m.copied ? `, ${tr("mobile.messages.guardianCopied")}` : ""}`}
                className="flex-row items-center gap-3"
              >
                <MemberFace m={m} size="sm" />
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text numberOfLines={1} className="font-body-semibold text-sm text-foreground">
                    {m.userId === meId ? tr("mobile.messages.you") : m.name}
                  </Text>
                  {role ? (
                    <Text numberOfLines={2} className="font-body text-xs text-muted">
                      {role}
                    </Text>
                  ) : null}
                </View>
                {m.copied ? (
                  <Pill
                    label={tr("mobile.messages.guardianCopied")}
                    tone="info"
                    icon={ShieldCheck}
                    rowHeight
                  />
                ) : null}
              </View>
            );
          })}
          {t.muted ? (
            <Pill
              label={tr("mobile.messages.mutedBadge")}
              tone="neutral"
              icon={BellOff}
              rowHeight
            />
          ) : null}
        </View>
      ) : null}
      {/* Who has the conversation open right now (the thread's presence room): in words. */}
      {onlineNames.length ? (
        <View className="flex-row items-center gap-1.5 px-1" accessibilityLiveRegion="polite">
          <Icon as={CircleDot} size={12} color="success" />
          <Text className="flex-1 font-body text-xs text-muted">
            {tr("mobile.messages.onlineNow", { names: onlineNames.join(", ") })}
          </Text>
        </View>
      ) : null}
      {t.notice ? (
        <Rise index={1}>
          <View className="flex-row items-start gap-2 rounded-lg border border-border bg-surface p-3">
            <Icon as={ShieldCheck} size={16} color="muted" />
            <Text className="flex-1 font-body text-sm text-foreground">{t.notice}</Text>
          </View>
        </Rise>
      ) : null}
    </View>
  );
}
