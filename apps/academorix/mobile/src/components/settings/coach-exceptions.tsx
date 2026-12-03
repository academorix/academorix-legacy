import type { AvailabilityExceptionReason } from "@academorix/api";
import {
  useAddAvailabilityException,
  useAvailabilityExceptions,
  useRemoveAvailabilityException,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Button, ListGroup } from "heroui-native";
import { SegmentedControl } from "@/src/components/ui/segmented-control";
import { useState } from "react";
import { Text, View } from "react-native";

import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { GoalDateField } from "@/src/components/goals/goal-date-field";
import { isoDay } from "@/src/components/goals/labels";
import { BusyButton } from "@/src/components/ui/busy-button";
import { Empty } from "@/src/components/ui/empty";
import { QueryState } from "@/src/components/ui/screen";
import { Eyebrow } from "@/src/components/ui/typography";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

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
            <Empty
              compact
              pictogram="schedule"
              testID="availability.exceptions.empty"
              title={t("mobile.availability.exceptions.empty")}
            />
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
        <SegmentedControl<AvailabilityExceptionReason>
          selectedKey={reason}
          onSelectionChange={setReason}
          items={REASONS.map((r) => ({
            id: r,
            label: t(`mobile.availability.exceptions.reason.${r}`),
          }))}
        />
        <BusyButton
          busy={add.isPending}
          size="md"
          variant="secondary"
          isDisabled={busy}
          testID="availability.exceptions.add"
          accessibilityLabel={t("mobile.availability.exceptions.add")}
          onPress={submit}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.availability.exceptions.add")}
          </Button.Label>
        </BusyButton>
      </View>
    </View>
  );
}
