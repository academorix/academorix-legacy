/*
 * The top of the inbox (map: MobileCommsMessages frame 1): a quiet tone pool behind the first
 * screenful and one line that says where the person stands, as a number that counts up once
 * ("3 unread messages": the total across conversations, as the server sums it) or, when nothing is waiting, in words ("You're all caught up").
 * The pool is the academy's accent: a conversation can belong to several teams, so no one
 * programme's tone is chosen for the whole list.
 */
import { Text, View } from "react-native";

import { CountUp } from "@/src/components/ui/count-up";
import { Rise } from "@/src/components/ui/rise";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useI18n } from "@/src/components/i18n/i18n";

export function InboxSummary({ unread }: { unread: number }) {
  const { t: tr } = useI18n();
  const label = tr("mobile.messages.summary.unread", { count: unread });
  return (
    <View testID="messages.summary">
      <ToneGlow height={220} />
      <Rise index={0}>
        {unread > 0 ? (
          <View
            accessible
            accessibilityRole="header"
            accessibilityLabel={`${unread} ${label}`}
            className="flex-row items-end gap-3 pt-3"
          >
            <CountUp value={unread} className="text-5xl leading-[52px]" />
            <Text
              className="flex-1 pb-1.5 font-body-semibold text-base text-muted"
              maxFontSizeMultiplier={1.4}
            >
              {label}
            </Text>
          </View>
        ) : (
          <Text
            accessibilityRole="header"
            className="pt-3 font-heading-semibold text-2xl text-foreground"
            maxFontSizeMultiplier={1.4}
          >
            {tr("mobile.messages.caughtUp")}
          </Text>
        )}
      </Rise>
    </View>
  );
}
