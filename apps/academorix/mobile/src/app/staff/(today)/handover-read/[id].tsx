import { isApiError, newIdempotencyKey, type Handover } from "@academorix/api";
import { useFlag, useHandovers, useReadHandover } from "@academorix/api/react";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import {
  CircleCheck,
  ClipboardCheck,
  KeyRound,
  PackageCheck,
  StickyNote,
  TriangleAlert,
  Users,
  type LucideIcon,
} from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { Callout } from "@/src/components/safety/callout";
import {
  checkLines,
  noteLines,
  type CheckKey,
  type CheckLine,
} from "@/src/components/staff/handover-model";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { time } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { useModuleOn } from "@/src/functions/modules.function";

/*
 * The next person reads the handover first (ACA-1507; board console-recognition
 * IdeaShiftHandoverPhone frame 2): who handed over which place and when, the four checks as lines
 * with words and an icon (an issue or a missed step is marked as needing attention, never by colour
 * alone), the note line by line, and "I have read it". Only the recipient can mark it read (the
 * server answers `canMarkRead`); a handover read, or past its 90 days, is no longer in the inbox.
 */

const LINE_TEXT: Record<CheckKey, Record<CheckLine["state"], AcademorixMessageKey>> = {
  keysReturned: {
    done: "mobile.staff.handover.read.keysReturned",
    attention: "mobile.staff.handover.read.keysNotReturned",
  },
  pickupsDone: {
    done: "mobile.staff.handover.read.pickupsDone",
    attention: "mobile.staff.handover.read.pickupsNotDone",
  },
  issueReported: {
    done: "mobile.staff.handover.read.noIssue",
    attention: "mobile.staff.handover.read.issueReported",
  },
  equipmentBack: {
    done: "mobile.staff.handover.read.equipmentBack",
    attention: "mobile.staff.handover.read.equipmentNotBack",
  },
};

const LINE_ICON: Record<CheckKey, LucideIcon> = {
  keysReturned: KeyRound,
  pickupsDone: Users,
  issueReported: TriangleAlert,
  equipmentBack: PackageCheck,
};

export default function HandoverReadScreen() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const flagOn = useFlag("workforce.handover") === true;
  const moduleOn = useModuleOn("workforce");
  const on = flagOn && moduleOn;
  const inbox = useHandovers({ box: "inbox" }, on);
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.staff.handover.readTitle") }} />
      <Screen onRefresh={() => inbox.refetch()} testID="handoverRead.screen">
        {!on ? (
          <Empty
            testID="handoverRead.off"
            icon={ClipboardCheck}
            title={t("mobile.staff.handover.off")}
            description={t("mobile.staff.handover.offBody")}
          />
        ) : (
          <QueryState query={inbox} title={t("mobile.staff.handover.loadFailed")}>
            {(page) => {
              const h = page.items.find((x) => x.id === id);
              if (!h)
                return (
                  <Empty
                    testID="handoverRead.gone"
                    icon={ClipboardCheck}
                    title={t("mobile.staff.handover.gone")}
                    description={t("mobile.staff.handover.goneBody")}
                  />
                );
              return <HandoverRead handover={h} />;
            }}
          </QueryState>
        )}
      </Screen>
    </>
  );
}

function Line({
  icon,
  text,
  attention,
  testID,
}: {
  icon: LucideIcon;
  text: string;
  attention: boolean;
  testID: string;
}) {
  return (
    <View
      className="min-h-11 flex-row items-center gap-3 px-3 py-2"
      testID={testID}
      accessible
      accessibilityLabel={text}
    >
      <Icon as={icon} size={20} color={attention ? "warning-soft-foreground" : "muted"} />
      <Text
        className={`flex-1 font-body text-base ${attention ? "font-body-semibold text-foreground" : "text-foreground"}`}
      >
        {text}
      </Text>
    </View>
  );
}

function HandoverRead({ handover: h }: { handover: Handover }) {
  const { t } = useI18n();
  const read = useReadHandover();
  const [error, setError] = useState<string | null>(null);
  const place = h.venueName ?? t("mobile.staff.handover.theVenue");
  const at = time(h.createdAt);
  const lines = checkLines(h.checks);
  const notes = noteLines(h.note);

  const markRead = async () => {
    setError(null);
    try {
      await read.mutateAsync({ idempotencyKey: newIdempotencyKey(), id: h.id });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(isApiError(e) ? e.message : t("mobile.auth.error.generic"));
    }
  };

  return (
    <View className="gap-5" testID="handoverRead.body">
      <Rise index={0}>
        <View className="gap-1">
          <Text accessibilityRole="header" className="font-heading text-2xl text-foreground">
            {h.fromName
              ? t("mobile.staff.handover.handedOver", { name: h.fromName, place, time: at })
              : t("mobile.staff.handover.handedOverNoName", { place, time: at })}
          </Text>
          <Text className="font-body text-base text-muted">
            {t("mobile.staff.handover.readFirst")}
          </Text>
        </View>
      </Rise>

      <Rise index={1}>
        <View className="overflow-hidden rounded-surface border border-border bg-surface">
          <View className="gap-0.5 border-b border-border px-3 py-3">
            <Text className="font-body-semibold text-base text-foreground">
              {h.fromName ?? t("mobile.staff.handover.colleague")}
            </Text>
            <Text className="font-body text-sm text-muted">
              {h.shiftEndsAt
                ? t("mobile.staff.handover.shiftLine", { place, time: time(h.shiftEndsAt) })
                : place}
            </Text>
          </View>
          {notes.map((n, i) => (
            <Line
              key={`n${i}`}
              icon={StickyNote}
              text={n}
              attention={false}
              testID={`handoverRead.note.${i}`}
            />
          ))}
          {lines.map((l) => (
            <Line
              key={l.key}
              icon={
                l.key === "issueReported" && l.state === "done" ? CircleCheck : LINE_ICON[l.key]
              }
              text={t(LINE_TEXT[l.key][l.state])}
              attention={l.state === "attention"}
              testID={`handoverRead.check.${l.key}`}
            />
          ))}
        </View>
      </Rise>

      {error ? (
        <Callout
          testID="handoverRead.error"
          tone="danger"
          role="alert"
          title={t("mobile.staff.handover.readFailed")}
        >
          {error}
        </Callout>
      ) : null}

      {h.canMarkRead ? (
        <Button
          testID="handoverRead.markRead"
          size="lg"
          isDisabled={read.isPending}
          onPress={() => void markRead()}
          accessibilityLabel={t("mobile.staff.handover.iHaveRead")}
        >
          {read.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {t("mobile.staff.handover.iHaveRead")}
          </Button.Label>
        </Button>
      ) : null}
    </View>
  );
}
