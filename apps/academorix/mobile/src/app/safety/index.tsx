import type { FamilySafetyChild } from "@academorix/api";
import { useFamilySafety } from "@academorix/api/react";
import { Stack, router } from "expo-router";
import {
  Activity,
  ClipboardList,
  Eye,
  HeartPulse,
  KeyRound,
  Megaphone,
  ToggleRight,
} from "lucide-react-native";
import { Text, View } from "react-native";

import { Callout } from "@/src/components/safety/callout";
import { moduleOn } from "@/src/functions/config.function";
import { LinkRow, RowGroup } from "@/src/components/safety/link-row";
import { TrialVideoConsents } from "@/src/components/safety/trial-video-consents";
import { Empty } from "@/src/components/ui/empty";
import { Pill } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Section } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
import { CheckInPassEntry } from "@/src/components/wallet/check-in-pass";
import { Heading } from "@/src/components/ui/typography";
import { AUTONOMY_KEYS, SESSION_STAGE_KEYS } from "@/src/components/safety/domain-labels";
import { splitName } from "@/src/components/safety/labels";
import { time } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useRouteOn } from "@/src/functions/modules.function";
import type { T } from "@/src/types/message.type";

/** Guardian safety hub: per child — live tracker, pickup codes, incidents, consents, medical, access log. */
export default function SafetyHub() {
  const { t } = useI18n();
  const walletPassOn = useRouteOn("/wallet-pass");
  const q = useFamilySafety();
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.safety.hub.title") }} />
      <QueryState query={q} title={t("mobile.queryState.title.safety")}>
        {(d) => (
          <Screen onRefresh={() => q.refetch()}>
            {d.openAlerts > 0 ? (
              <Callout
                tone="danger"
                role="alert"
                icon={Megaphone}
                title={t("mobile.safety.hub.alertsNeedAnswer", { count: d.openAlerts })}
                testID="safety.hub.alertBanner"
                onPress={() => router.push("/safety/alerts")}
                accessibilityHint={t("mobile.safety.hub.alertsHint")}
              >
                {t("mobile.safety.hub.alertsBody")}
              </Callout>
            ) : null}

            {d.children.length === 0 ? (
              <Empty
                calm
                compact
                illustration="primer-children"
                testID="safety.hub.empty"
                title={t("mobile.safety.hub.noChildrenTitle")}
                description={t("mobile.safety.hub.noChildrenBody")}
              />
            ) : null}

            {d.children.map((c) => (
              <ChildSafety key={c.athleteId} child={c} />
            ))}

            {/* ACA-2584: the family's own answer to a trial video paper form (server-listed). */}
            <TrialVideoConsents />

            {walletPassOn ? <CheckInPassEntry variant="gate" /> : null}

            <Section title={t("mobile.safety.hub.academyAlerts")}>
              <RowGroup>
                <LinkRow
                  testID="safety.hub.alerts"
                  first
                  icon={Megaphone}
                  title={t("mobile.safety.hub.emergencyAlerts")}
                  detail={
                    d.openAlerts
                      ? t("mobile.safety.hub.openCount", { count: d.openAlerts })
                      : t("mobile.safety.hub.noOpenAlerts")
                  }
                  onPress={() => router.push("/safety/alerts")}
                />
              </RowGroup>
            </Section>
          </Screen>
        )}
      </QueryState>
    </>
  );
}

function trackerLine(t: T, c: FamilySafetyChild): string {
  const tr = c.tracker;
  if (!tr.session) return t("mobile.safety.hub.noSessionToday");
  if (tr.pickedUpBy) return t("mobile.safety.hub.pickedUpBy", { name: tr.pickedUpBy });
  if (!tr.stage)
    return t("mobile.safety.hub.startsAt", {
      title: tr.session.title,
      time: time(tr.session.startsAt),
    });
  return t("mobile.safety.hub.sessionStage", {
    title: tr.session.title,
    stage: t(SESSION_STAGE_KEYS[tr.stage]),
  });
}

function ChildSafety({ child: c }: { child: FamilySafetyChild }) {
  const { t } = useI18n();
  const { firstName, lastName } = splitName(c.name);
  const autonomy = AUTONOMY_KEYS[c.autonomy.level];
  const params = { athleteId: c.athleteId };
  return (
    <View className="gap-3">
      <View className="flex-row items-center gap-3 px-1">
        <Face
          kind="athlete"
          size="lg"
          firstName={firstName}
          lastName={lastName}
          photoUrl={c.photoUrl}
          seed={c.athleteId}
        />
        <View className="flex-1 gap-1">
          <Heading className="text-lg">{c.name}</Heading>
          <View className="flex-row flex-wrap gap-1.5">
            <Pill rowHeight label={t(autonomy.labelKey)} tone="accent" />
            {!c.inTeamPhotos ? (
              <Pill rowHeight label={t("mobile.safety.hub.blurredInPhotos")} tone="info" />
            ) : null}
          </View>
        </View>
      </View>
      <Text className="px-1 font-body text-xs text-muted">
        {t("mobile.safety.hub.ageLine", { age: c.age, description: t(autonomy.descriptionKey) })}
      </Text>
      <RowGroup>
        <LinkRow
          testID={`safety.child.${c.athleteId}.checklist`}
          first
          icon={ClipboardList}
          title={t("mobile.family.checklist.title")}
          detail={t("mobile.family.checklist.open")}
          onPress={() => router.push({ pathname: "/checklist/[athleteId]", params })}
        />
        <LinkRow
          testID={`safety.child.${c.athleteId}.tracker`}
          icon={Activity}
          title={t("mobile.safety.hub.liveTracker")}
          detail={trackerLine(t, c)}
          onPress={() => router.push({ pathname: "/safety/tracker/[athleteId]", params })}
        />
        <LinkRow
          testID={`safety.child.${c.athleteId}.pickup`}
          icon={KeyRound}
          title={t("mobile.safety.hub.pickupRow")}
          detail={
            c.liveCodes
              ? t("mobile.safety.hub.liveCodes", { count: c.liveCodes })
              : t("mobile.safety.hub.noLiveCodes")
          }
          trailing={
            c.liveCodes ? (
              <Pill
                label={t("mobile.safety.hub.liveCount", { count: c.liveCodes })}
                tone="success"
              />
            ) : null
          }
          onPress={() => router.push({ pathname: "/safety/pickup/[athleteId]", params })}
        />
        {moduleOn("incidents") ? (
          <LinkRow
            testID={`safety.child.${c.athleteId}.incidents`}
            icon={ClipboardList}
            title={t("mobile.safety.hub.incidents")}
            detail={
              c.incidentsAwaitingSignOff
                ? t("mobile.safety.hub.awaitingYourSignOff", { count: c.incidentsAwaitingSignOff })
                : t("mobile.safety.hub.nothingAwaiting")
            }
            trailing={
              c.incidentsAwaitingSignOff ? (
                <Pill label={t("mobile.safety.common.signOff")} tone="warning" />
              ) : null
            }
            onPress={() =>
              router.push({ pathname: "/safety/incidents", params: { athleteId: c.athleteId } })
            }
          />
        ) : null}
        {moduleOn("consents") ? (
          <LinkRow
            testID={`safety.child.${c.athleteId}.consents`}
            icon={ToggleRight}
            title={t("mobile.safety.hub.consents")}
            detail={
              c.inTeamPhotos
                ? t("mobile.safety.hub.consentsDetail")
                : t("mobile.safety.hub.consentsPhotoOff")
            }
            onPress={() => router.push({ pathname: "/safety/consents/[athleteId]", params })}
          />
        ) : null}
        {moduleOn("medicalRecords") ? (
          <LinkRow
            testID={`safety.child.${c.athleteId}.medical`}
            icon={HeartPulse}
            title={t("mobile.safety.common.medicalCard")}
            detail={t("mobile.safety.hub.medicalDetail")}
            onPress={() => router.push({ pathname: "/safety/medical/[athleteId]", params })}
          />
        ) : null}
        {moduleOn("accessLog") ? (
          <LinkRow
            testID={`safety.child.${c.athleteId}.access`}
            icon={Eye}
            title={t("mobile.safety.hub.accessLog")}
            detail={t("mobile.safety.hub.accessLogDetail")}
            onPress={() => router.push({ pathname: "/safety/access/[athleteId]", params })}
          />
        ) : null}
      </RowGroup>
    </View>
  );
}
