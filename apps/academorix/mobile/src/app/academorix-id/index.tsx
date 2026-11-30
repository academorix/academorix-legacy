import type { FamilyLinkRequest } from "@academorix/api";
import { useMyAcademorixIds } from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { FingerprintPattern, Share2, ShieldCheck } from "lucide-react-native";
import { Share, View } from "react-native";

import { Callout } from "@/src/components/safety/callout";
import { CodeDisplay } from "@/src/components/ui/code-field";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Section } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Body } from "@/src/components/ui/typography";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { PERSON_LINK_STATUS_KEY } from "@/src/functions/link-case-labels.function";

/** A full name split for the face: first word and the rest. */
function nameParts(name: string): { firstName: string; lastName: string } {
  const [first = "", ...rest] = name.trim().split(/\s+/);
  return { firstName: first, lastName: rest.join(" ") };
}

/**
 * Academorix ID & sharing (mobile revamp B6, board `MobileArrivalSwitch` frames 11 and 12) — each
 * child's platform-wide ID (to give a second academy), and every request another academy has made
 * to link them. Pending requests open the approval sheet; approved links can be revoked there.
 * Nothing is shared until you approve, and only what you tick; medical and safeguarding
 * information never leave the academy.
 */
export default function AcademorixIdScreen() {
  const { t } = useI18n();
  const q = useMyAcademorixIds();
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.header.academorixId"), headerLargeTitle: true }} />
      <QueryState query={q} title={t("mobile.queryState.title.academorixId")}>
        {(d) => (
          <Screen onRefresh={() => q.refetch()}>
            <ToneGlow testID="academorixId.glow" height={260} />
            <Rise index={0}>
              <Callout tone="info" title={t("mobile.idLink.callout.title")} icon={ShieldCheck}>
                {t("mobile.idLink.callout.body")}
              </Callout>
            </Rise>

            <Rise index={1}>
              <Section title={t("mobile.idLink.ids")} pictogram="athlete">
                {d.people.length ? (
                  <View className="gap-3">
                    {d.people.map((p) => (
                      <IdCard
                        key={p.personId}
                        personId={p.personId}
                        name={p.name}
                        displayId={p.displayId}
                      />
                    ))}
                  </View>
                ) : (
                  <Empty icon={FingerprintPattern} title={t("mobile.idLink.idsEmpty")} />
                )}
              </Section>
            </Rise>

            <Rise index={2}>
              <Section title={t("mobile.idLink.requests")}>
                {d.requests.length ? (
                  <View className="gap-3">
                    {d.requests.map((r) => (
                      <RequestRow key={r.id} r={r} />
                    ))}
                  </View>
                ) : (
                  <Body className="px-1 text-sm text-muted">
                    {t("mobile.idLink.requestsEmpty")}
                  </Body>
                )}
              </Section>
            </Rise>
          </Screen>
        )}
      </QueryState>
    </>
  );
}

/** One child: the face, the name, the ID as a shown code, and the share action. */
function IdCard({
  personId,
  name,
  displayId,
}: {
  personId: string;
  name: string;
  displayId: string;
}) {
  const { t } = useI18n();
  const { firstName, lastName } = nameParts(name);
  return (
    <View className="gap-3 rounded-xl border border-border bg-surface p-4">
      <View className="flex-row items-center gap-3">
        <Face
          kind="athlete"
          size="base"
          firstName={firstName}
          lastName={lastName}
          seed={personId}
        />
        <Body numberOfLines={2} className="min-w-0 flex-1 font-body-semibold text-base">
          {name}
        </Body>
        <PressableScale
          testID={`academorixId.share.${personId}`}
          accessibilityRole="button"
          accessibilityLabel={t("mobile.idLink.shareA11y", { name })}
          hitSlop={4}
          className="size-11 items-center justify-center rounded-full bg-surface-secondary"
          onPress={() =>
            void Share.share({ message: t("mobile.idLink.shareMessage", { name, id: displayId }) })
          }
        >
          <Icon as={Share2} size={18} color="foreground" />
        </PressableScale>
      </View>
      <CodeDisplay
        testID={`academorixId.code.${personId}`}
        code={displayId}
        label={t("mobile.idLink.codeLabel", { name })}
      />
    </View>
  );
}

const TONE = {
  pending: "warning",
  approved: "success",
  declined: "neutral",
  withdrawn: "neutral",
  revoked: "neutral",
  expired: "neutral",
} as const;

/** One academy's request for one child: the stripe row, the status as a pill, the date. */
function RequestRow({ r }: { r: FamilyLinkRequest }) {
  const { t } = useI18n();
  const status = t(PERSON_LINK_STATUS_KEY[r.status]);
  const { firstName, lastName } = nameParts(r.athleteName);
  return (
    <StripeRow
      testID={`academorixId.request.${r.id}`}
      title={r.requesterTenantName}
      subtitle={t("mobile.idLink.requestShort", {
        athlete: r.athleteName,
        date: shortDate(r.createdAt.slice(0, 10)),
      })}
      leading={<Face kind="household" size="sm" firstName={firstName} lastName={lastName} />}
      trailing={
        <Pill label={r.canDecide ? t("mobile.idLink.needsAnswer") : status} tone={TONE[r.status]} />
      }
      accessibilityLabel={t("mobile.idLink.requestA11y", {
        academy: r.requesterTenantName,
        athlete: r.athleteName,
        status,
      })}
      accessibilityHint={
        r.canDecide ? t("mobile.idLink.hintDecide") : t("mobile.idLink.hintDetails")
      }
      onPress={() => router.push({ pathname: "/academorix-id/[linkId]", params: { linkId: r.id } })}
    />
  );
}
