import type { PrivateCoachView } from "@academorix/api";
import { usePrivateSessions, useSavePrivateAvailability } from "@academorix/api/react";
import { availabilityProblems, type WeeklyWindow } from "@academorix/domain";
import { Button, Input, ListGroup, Switch } from "heroui-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import * as Haptics from "@/lib/haptics";
import { LTR_INPUT, useI18n } from "@/lib/i18n";
import { useRouteOn } from "@/lib/modules";
import { setDayTime, toggleDay } from "@/lib/private-sessions";
import { useToast } from "@/lib/toast";

/*
 * The coach's weekly availability in the arrival journey (spec 057 V.37). Shown only on a coach's
 * own board — the server lists just his own coach record when he neither books (`can.book`) nor
 * requests as a family (`can.request`); staff who book edit every coach in the console. Saved
 * with `savePrivateAvailability`: windows only, his rate is the academy's to set.
 */

const DAYS = [
  [1, "mobile.labels.weekday.mon"],
  [2, "mobile.labels.weekday.tue"],
  [3, "mobile.labels.weekday.wed"],
  [4, "mobile.labels.weekday.thu"],
  [5, "mobile.labels.weekday.fri"],
  [6, "mobile.labels.weekday.sat"],
  [7, "mobile.labels.weekday.sun"],
] as const;

export function CoachAvailability() {
  // Private sessions switched off for the academy: no availability to set.
  return useRouteOn("/private-sessions") ? <OwnCoach /> : null;
}

function OwnCoach() {
  const board = usePrivateSessions();
  const b = board.data;
  // shortcut: one staff record per academy for a coach; a second one is edited in the console.
  const coach = b && !b.can.book && !b.can.request ? b.coaches[0] : undefined;
  return coach ? <Editor key={coach.staffId} coach={coach} /> : null;
}

function Editor({ coach }: { coach: PrivateCoachView }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const save = useSavePrivateAvailability();
  const [windows, setWindows] = useState<WeeklyWindow[]>(() =>
    coach.availability.map(({ weekday, from, to }) => ({ weekday, from, to })),
  );
  const invalid = availabilityProblems(windows).length > 0;

  const submit = () =>
    void save.mutateAsync({ staffId: coach.staffId, availability: windows }).then(
      () => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        toastSuccess(toast, t("mobile.arrival.roster.availability.saved"));
      },
      (e: unknown) => toastFailure(toast, t("mobile.arrival.roster.availability.failed"), e),
    );

  return (
    <View className="gap-2" testID="arrival.roster.availability">
      <Text className="px-1 font-body-semibold text-base text-foreground">
        {t("mobile.arrival.roster.availability.title")}
      </Text>
      <Text className="px-1 font-body text-sm text-muted">
        {t("mobile.arrival.roster.availability.hint")}
      </Text>
      <ListGroup className="rounded-md">
        {DAYS.map(([day, key]) => {
          const w = windows.find((x) => x.weekday === day);
          const name = t(key);
          return (
            <ListGroup.Item key={day} testID={`arrival.roster.availability.${day}`}>
              <ListGroup.ItemContent>
                <ListGroup.ItemTitle className="font-body-semibold">{name}</ListGroup.ItemTitle>
                {w ? (
                  <View className="flex-row items-center gap-2 pt-2">
                    <Input
                      value={w.from}
                      onChangeText={(v) => setWindows((xs) => setDayTime(xs, day, "from", v))}
                      maxLength={5}
                      keyboardType="numbers-and-punctuation"
                      accessibilityLabel={t("mobile.arrival.roster.availability.fromA11y", {
                        day: name,
                      })}
                      className="flex-1 font-body"
                      style={LTR_INPUT}
                    />
                    <Text className="font-body text-sm text-muted">–</Text>
                    <Input
                      value={w.to}
                      onChangeText={(v) => setWindows((xs) => setDayTime(xs, day, "to", v))}
                      maxLength={5}
                      keyboardType="numbers-and-punctuation"
                      accessibilityLabel={t("mobile.arrival.roster.availability.toA11y", {
                        day: name,
                      })}
                      className="flex-1 font-body"
                      style={LTR_INPUT}
                    />
                  </View>
                ) : (
                  <ListGroup.ItemDescription className="font-body">
                    {t("mobile.arrival.roster.availability.off")}
                  </ListGroup.ItemDescription>
                )}
              </ListGroup.ItemContent>
              <ListGroup.ItemSuffix>
                <Switch
                  isSelected={!!w}
                  isDisabled={save.isPending}
                  onSelectedChange={(on) => {
                    void Haptics.selectionAsync();
                    setWindows((xs) => toggleDay(xs, day, on));
                  }}
                  accessibilityLabel={t("mobile.arrival.roster.availability.dayA11y", {
                    day: name,
                  })}
                />
              </ListGroup.ItemSuffix>
            </ListGroup.Item>
          );
        })}
      </ListGroup>
      {invalid ? (
        <Text className="px-1 font-body text-sm text-danger" accessibilityLiveRegion="polite">
          {t("mobile.arrival.roster.availability.invalid")}
        </Text>
      ) : null}
      <Button
        size="md"
        variant="secondary"
        isDisabled={invalid || save.isPending}
        testID="arrival.roster.availability.save"
        accessibilityLabel={t("mobile.arrival.roster.availability.save")}
        onPress={submit}
      >
        {save.isPending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {t("mobile.arrival.roster.availability.save")}
        </Button.Label>
      </Button>
    </View>
  );
}
