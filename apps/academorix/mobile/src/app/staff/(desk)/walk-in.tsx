import { useWalkInLookup } from "@academorix/api/react";
import { useCan } from "@academorix/tenancy";
import { CloudOff } from "lucide-react-native";
import { Skeleton } from "heroui-native";
import { useState } from "react";
import { View } from "react-native";

import { DeskWalkInMatch } from "@/src/components/front-desk/desk-walk-in-match";
import { Empty } from "@/src/components/ui/empty";
import { ERROR_COPY, errorKind } from "@/src/components/ui/error-kind";
import { FormScreen } from "@/src/components/ui/form-screen";
import { PermissionGateState, usePermissionGate } from "@/src/components/ui/permission-gate";
import { gateWaits } from "@/src/components/ui/permission-gate-model";
import { Rise } from "@/src/components/ui/rise";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useSharedDesk } from "@/src/components/shared-desk/shared-desk";
import { deskActionAllowed } from "@/src/functions/shared-desk-policy.function";
import { FormField } from "@/src/components/ui/form-field";

/*
 * Walk-in lookup (spec 054 wave 2; board MobileStaffDesk frame 5): a family or athlete at the desk
 * without a booking. Type the last 4 or more digits of a phone number, or a name; each match offers
 * what the desk can do next (check the athlete in on today's session through the offline queue, or
 * take a payment). A tone pool sits behind the search field; the matches rise in as they arrive.
 */
export default function WalkInScreen() {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const lookup = useWalkInLookup(q);
  const online = useIsOnline();
  const policy = useSharedDesk();
  const reception = useCan("reception.checkin");
  const allowed = reception && deskActionAllowed(policy, "checkIn");
  // A permission read that failed is "can't reach", never "your role can't" (ACA-2933).
  const gate = usePermissionGate(reception);
  if (gateWaits(gate.view))
    return <PermissionGateState gate={gate} title={t("mobile.queryState.title.desk")} />;
  if (!allowed)
    return (
      <View className="flex-1 bg-background">
        <Empty
          illustration="primer-kiosk"
          testID="desk.walkIn.noAccess"
          title={t("mobile.frontDesk.noAccessTitle")}
          description={t("mobile.frontDesk.noAccessDescription")}
        />
      </View>
    );
  const typed = q.trim().length >= 2;
  return (
    <FormScreen
      background
      contentClassName="gap-4 px-5 pb-10 pt-4"
      glow={{ height: 240, testID: "desk.walkIn.glow" }}
    >
      <Rise index={0}>
        <FormField
          label={t("mobile.desk.walkIn.label")}
          description={t("mobile.desk.walkIn.hint")}
          testID="desk.walkIn.input"
          value={q}
          onChangeText={setQ}
          placeholder={t("mobile.desk.walkIn.placeholder")}
          accessibilityLabel={t("mobile.desk.walkIn.label")}
          inputClassName="font-body text-lg"
          inputProps={{
            autoFocus: true,
            autoCorrect: false,
            returnKeyType: "search",
            style: { minHeight: 52 },
          }}
        />
      </Rise>
      {!typed ? (
        <Empty
          compact
          pictogram="athlete"
          title={t("mobile.desk.walkIn.start")}
          description={t("mobile.desk.state.walkInStartBody")}
        />
      ) : lookup.isError ? (
        <LookupFailed error={lookup.error} online={online} onRetry={() => void lookup.refetch()} />
      ) : lookup.isPending ? (
        <View className="gap-3" testID="desk.walkIn.loading">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-20 rounded-lg" />
          ))}
        </View>
      ) : lookup.data && lookup.data.length === 0 ? (
        <Empty
          compact
          pictogram="athlete"
          title={t("mobile.desk.walkIn.none")}
          description={t("mobile.desk.state.walkInNoneBody")}
        />
      ) : (
        <View className="gap-3" testID="desk.walkIn.results">
          {(lookup.data ?? []).map((m, i) => (
            <Rise key={`${m.kind}:${m.id}`} index={Math.min(i, 4)}>
              <DeskWalkInMatch m={m} />
            </Rise>
          ))}
        </View>
      )}
    </FormScreen>
  );
}

/** A failed lookup: what failed, the shared reason for this kind of failure and (when it can help) Try again. */
function LookupFailed({
  error,
  online,
  onRetry,
}: {
  error: unknown;
  online: boolean;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  const copy = ERROR_COPY[errorKind(error, online)];
  const retry = copy.action === "retry";
  return (
    <Empty
      compact
      icon={CloudOff}
      testID="desk.walkIn.error"
      actionTestID="desk.walkIn.retry"
      title={t("mobile.desk.state.walkInErrorTitle")}
      description={t(copy.descriptionKey)}
      {...(retry ? { actionLabel: t("mobile.queryState.retry"), onAction: onRetry } : {})}
    />
  );
}
