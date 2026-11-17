import type { AvailabilityExceptionReason } from "@academorix/api";
import {
  useAddAvailabilityException,
  useAvailabilityExceptions,
  useRemoveAvailabilityException,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Button, ListGroup } from "heroui-native";
import { Segment } from "heroui-native-pro";
import { useState } from "react";
import { Text, View } from "react-native";

import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { GoalDateField } from "@/components/goals/goal-date-field";
import { isoDay } from "@/components/goals/labels";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { QueryState } from "@/components/ui/screen";
import { Eyebrow } from "@/components/ui/typography";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

/*
 * A coach's days away (spec 057 V.27 / C5): leave, a tournament, other — whole days in the
 * academy's calendar. The server stores them as busy time, so the planner warns on a session
 * that needs him then and private sessions can't be booked with him. Bookings already made stay.
 */

const REASONS: readonly AvailabilityExceptionReason[] = ["leave", "tournament", "other"];

/** Today as a device-local `YYYY-MM-DD` (the server re-checks in the academy's zone). */
function today(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function CoachExceptions({ staffId }: { staffId: Id<"staff"> }) {
  const { t, format } = useI18n();
  const { toast } = useToast();
  const q = useAvailabilityExceptions({ staffId });
  const add = useAddAvailabilityException();
  const remove = useRemoveAvailabilityException();
  const [from, setFrom] = useState(today);
  const [until, setUntil] = useState(today);
  const [reason, setReason] = useState<AvailabilityExceptionReason>("leave");
  const busy = add.isPending || remove.isPending;
  const range = (a: string, b: string) =>
    a === b
      ? format.date(isoDay(a), "medium")
      : `${format.date(isoDay(a), "medium")} – ${format.date(isoDay(b), "medium")}`;

  const submit = () =>
    void add.mutateAsync({ staffId, from, until: until < from ? from : until, reason }).then(
      () => toastSuccess(toast, t("mobile.availability.exceptions.added")),
      (e: unknown) => toastFailure(toast, t("mobile.availability.exceptions.failed"), e),
    );

  return (
    <View className="gap-3" testID="availability.exceptions">
      <Eyebrow className="px-1">{t("mobile.availability.exceptions.title")}</Eyebrow>
      <Text className="px-1 font-body text-sm text-muted">
        {t("mobile.availability.exceptions.hint")}
      </Text>
      <QueryState query={q} title={t("mobile.queryState.title.coachExceptions")}>
        {(d) =>
          d.exceptions.length ? (
            <ListGroup className="rounded-md">
              {d.exceptions.map((x) => {
                const when = range(x.from, x.until);
                const why = t(`mobile.availability.exceptions.reason.${x.reason}`);
                return (
                  <ListGroup.Item key={x.id} accessible={false}>
                    <ListGroup.ItemContent>
                      <ListGroup.ItemTitle className="font-body-semibold">
                        {when}
                      </ListGroup.ItemTitle>
                      <ListGroup.ItemDescription className="font-body">
                        {why}
                      </ListGroup.ItemDescription>
                    </ListGroup.ItemContent>
                    <ListGroup.ItemSuffix>
                      <Button
                        size="sm"
                        variant="ghost"
                        isDisabled={busy}
                        accessibilityLabel={t("mobile.availability.exceptions.removeA11y", {
                          when,
                          reason: why,
                        })}
                        onPress={() =>
                          void remove.mutateAsync({ staffId, id: x.id }).then(
                            () => void Haptics.selectionAsync(),
                            (e: unknown) =>
                              toastFailure(toast, t("mobile.availability.exceptions.failed"), e),
                          )
                        }
                      >
                        <Button.Label className="font-body">
                          {t("mobile.availability.exceptions.remove")}
                        </Button.Label>
                      </Button>
                    </ListGroup.ItemSuffix>
                  </ListGroup.Item>
                );
              })}
            </ListGroup>
          ) : (
            <Text className="px-1 font-body text-sm text-muted">
              {t("mobile.availability.exceptions.empty")}
            </Text>
          )
        }
      </QueryState>

      <View className="gap-3 rounded-md border border-separator bg-surface p-4">
        <Text className="font-body-semibold text-base text-foreground">
          {t("mobile.availability.exceptions.new")}
        </Text>
        <GoalDateField
          label={t("mobile.availability.exceptions.from")}
          value={from}
          minimumDate={today()}
          onChange={(v) => {
            setFrom(v);
            if (until < v) setUntil(v);
          }}
        />
        <GoalDateField
          label={t("mobile.availability.exceptions.until")}
          value={until < from ? from : until}
          minimumDate={from}
          onChange={setUntil}
        />
        <Segment
          value={reason}
          onValueChange={(v: string) => {
            void Haptics.selectionAsync();
            setReason(v as AvailabilityExceptionReason);
          }}
        >
          <Segment.Group>
            <Segment.ScrollView>
              <Segment.Indicator />
              {REASONS.map((r) => (
                <Segment.Item key={r} value={r}>
                  <Segment.Label className="font-body-semibold">
                    {t(`mobile.availability.exceptions.reason.${r}`)}
                  </Segment.Label>
                </Segment.Item>
              ))}
            </Segment.ScrollView>
          </Segment.Group>
        </Segment>
        <Button
          size="md"
          variant="secondary"
          isDisabled={busy}
          testID="availability.exceptions.add"
          accessibilityLabel={t("mobile.availability.exceptions.add")}
          onPress={submit}
        >
          {add.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {t("mobile.availability.exceptions.add")}
          </Button.Label>
        </Button>
      </View>
    </View>
  );
}
