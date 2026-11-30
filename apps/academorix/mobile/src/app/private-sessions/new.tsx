import type { PrivateSessionsBoard } from "@academorix/api";
import { usePrivateSessions, useRequestPrivateSession } from "@academorix/api/react";
import {
  PRIVATE_SESSION_DURATIONS,
  privateSlotCandidates,
  type Id,
  type Iso,
} from "@academorix/domain";
import { router, Stack } from "expo-router";
import { Button, TextArea } from "heroui-native";
import { useMemo, useState } from "react";
import { Text, View } from "react-native";

import { ChoiceChip, ChoiceGroup } from "@/src/components/commerce/choice-chip";
import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Rise } from "@/src/components/ui/rise";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { SearchableSelect } from "@/src/components/ui/searchable-select";
import * as Haptics from "@/src/functions/haptics.function";
import { dayLabel, time } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { usePriceText } from "@/src/functions/price.function";
import { toggleSlot, MAX_PREFERRED_SLOTS } from "@/src/functions/private-sessions.function";
import { useToast } from "@/src/functions/toast.function";
import { MessageScreen } from "@/src/components/ui/message-screen";

/**
 * Request a private session (formSheet, row 4.36): who it is for (the family's own athletes,
 * from the server), a coach from the academy's offer list, the length, up to three preferred
 * times inside the coach's weekly windows (read in the academy's zone), and a note. Nothing is
 * booked yet: the academy proposes one of the times and the family accepts it on the session.
 */
export default function RequestPrivateSession() {
  const { t } = useI18n();
  const q = usePrivateSessions();
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.header.privateSessionRequest") }} />
      <QueryState query={q} title={t("mobile.queryState.title.privateSessions")}>
        {(board) =>
          board.can.request && board.coaches.length && board.athletes.length ? (
            <RequestForm board={board} />
          ) : (
            <MessageScreen
              illustration="primer-calendar"
              title={t("mobile.privateSessions.cantRequest")}
            />
          )
        }
      </QueryState>
    </>
  );
}

function RequestForm({ board }: { board: PrivateSessionsBoard }) {
  const { t } = useI18n();
  const priceText = usePriceText();
  const { toast } = useToast();
  const send = useRequestPrivateSession();
  const [athleteIds, setAthleteIds] = useState<Id<"athlete">[]>(
    board.athletes.length === 1 ? [board.athletes[0]!.id] : [],
  );
  const [staffId, setStaffId] = useState(board.coaches[0]!.staffId);
  const [minutes, setMinutes] = useState(60);
  const [slots, setSlots] = useState<Iso[]>([]);
  const [note, setNote] = useState("");
  // The sheet's open time: the candidates stay put while the family picks.
  const [openedAt] = useState(() => new Date());
  const coach = board.coaches.find((c) => c.staffId === staffId)!;
  const candidates = useMemo(
    () =>
      privateSlotCandidates(coach.availability, minutes, openedAt, board.timeZone, { limit: 24 }),
    [coach, minutes, openedAt, board.timeZone],
  );
  const valid = athleteIds.length > 0 && slots.length > 0;

  const submit = () =>
    void send
      .mutateAsync({
        staffId,
        athleteIds,
        preferredSlots: slots,
        durationMinutes: minutes,
        note: note.trim() || null,
      })
      .then(
        (b) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toastSuccess(toast, t("mobile.privateSessions.sent"));
          router.replace({ pathname: "/private-sessions/[id]", params: { id: b.id } });
        },
        (e: unknown) => toastFailure(toast, t("mobile.privateSessions.couldntSend"), e),
      );

  return (
    <Screen>
      <ToneGlow programme={coach.sports[0]} testID="private-request.glow" />
      <Rise index={0} className="gap-6">
        {board.athletes.length > 1 ? (
          <SearchableSelect
            multiple
            isRequired
            label={t("mobile.privateSessions.who")}
            options={board.athletes.map((a) => ({ value: a.id, label: a.name }))}
            value={athleteIds}
            onChange={(ids) => setAthleteIds(ids as Id<"athlete">[])}
          />
        ) : null}
        <SearchableSelect
          isRequired
          label={t("mobile.privateSessions.coach")}
          options={board.coaches.map((c) => ({
            value: c.staffId,
            label: `${c.name} · ${t("mobile.privateSessions.rate", { price: priceText(c.hourlyRate) })}`,
          }))}
          value={staffId}
          onChange={(id) => {
            if (!id) return;
            setStaffId(id as typeof staffId);
            setSlots([]);
          }}
        />
      </Rise>
      <Rise index={1}>
        <ChoiceGroup label={t("mobile.privateSessions.duration")}>
          {PRIVATE_SESSION_DURATIONS.map((m) => (
            <ChoiceChip
              key={m}
              label={t("mobile.privateSessions.minutes", { n: m })}
              selected={m === minutes}
              onPress={() => {
                setMinutes(m);
                setSlots([]);
              }}
            />
          ))}
        </ChoiceGroup>
      </Rise>
      <Rise index={2} className="gap-6">
        <View className="gap-2">
          <ChoiceGroup label={t("mobile.privateSessions.preferredTimes")} multiple>
            {candidates.map((iso, i) => (
              <ChoiceChip
                key={iso}
                multiple
                testID={`private-request-slot-${i}`}
                label={`${dayLabel(iso)} ${time(iso)}`}
                selected={slots.includes(iso)}
                disabled={!slots.includes(iso) && slots.length >= MAX_PREFERRED_SLOTS}
                onPress={() => setSlots((xs) => toggleSlot(xs, iso))}
              />
            ))}
          </ChoiceGroup>
          <Text className="font-body text-xs text-muted">
            {candidates.length
              ? t("mobile.privateSessions.preferredHint", { n: MAX_PREFERRED_SLOTS })
              : t("mobile.privateSessions.noTimes")}
          </Text>
        </View>
        <TextArea
          value={note}
          onChangeText={setNote}
          maxLength={500}
          placeholder={t("mobile.privateSessions.notePlaceholder")}
          accessibilityLabel={t("mobile.privateSessions.note")}
          testID="private-request-note"
          numberOfLines={3}
          className="font-body"
        />
      </Rise>
      <Rise index={3}>
        <Button
          variant="primary"
          isDisabled={!valid || send.isPending}
          onPress={submit}
          testID="private-request-submit"
          accessibilityLabel={t("mobile.privateSessions.send")}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.privateSessions.send")}
          </Button.Label>
        </Button>
      </Rise>
    </Screen>
  );
}
