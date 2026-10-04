import type { FamilyLinkRequest } from "@academorix/api";
import { useMyAcademorixIds } from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { ChevronRight, FingerprintPattern, Share2, ShieldCheck } from "lucide-react-native";
import { Pressable, Share, Text, View } from "react-native";

import { Callout } from "@/components/safety/callout";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { shortDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { PERSON_LINK_STATUS_KEY, SHARE_FIELD_KEY } from "@/lib/link-case-labels";

/**
 * Academorix ID & sharing — each child's platform-wide ID (to give a second academy), and
 * every request another academy has made to link them. Pending requests open the approval
 * sheet; approved links can be revoked there. Nothing is shared until you approve, and only
 * what you tick; medical and safeguarding information never leave the academy.
 */
export default function AcademorixIdScreen() {
  const { t } = useI18n();
  const q = useMyAcademorixIds();
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.header.academorixId"), headerLargeTitle: true }} />
      <QueryState query={q}>
        {(d) => (
          <Screen onRefresh={() => q.refetch()}>
            <Callout tone="info" title={t("mobile.idLink.callout.title")} icon={ShieldCheck}>
              {t("mobile.idLink.callout.body")}
            </Callout>

            <Section title={t("mobile.idLink.ids")} pictogram="athlete">
              {d.people.length ? (
                <Card className="gap-0 p-0">
                  {d.people.map((p, i) => (
                    <IdRow key={p.personId} name={p.name} displayId={p.displayId} first={i === 0} />
                  ))}
                </Card>
              ) : (
                <Empty icon={FingerprintPattern} title={t("mobile.idLink.idsEmpty")} />
              )}
            </Section>

            <Section title={t("mobile.idLink.requests")}>
              {d.requests.length ? (
                <Card className="gap-0 p-0">
                  {d.requests.map((r, i) => (
                    <RequestRow key={r.id} r={r} first={i === 0} />
                  ))}
                </Card>
              ) : (
                <Text className="font-body text-sm text-muted">
                  {t("mobile.idLink.requestsEmpty")}
                </Text>
              )}
            </Section>
          </Screen>
        )}
      </QueryState>
    </>
  );
}

function IdRow({ name, displayId, first }: { name: string; displayId: string; first: boolean }) {
  const { t } = useI18n();
  return (
    <View
      className={`flex-row items-center gap-3 px-4 py-3 ${first ? "" : "border-t border-border"}`}
    >
      <View className="flex-1 gap-0.5">
        <Text className="font-body-semibold text-sm text-foreground">{name}</Text>
        <Text className="font-body-semibold text-base tracking-widest text-foreground" selectable>
          {displayId}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("mobile.idLink.shareA11y", { name })}
        hitSlop={8}
        onPress={() =>
          void Share.share({ message: t("mobile.idLink.shareMessage", { name, id: displayId }) })
        }
        className="rounded-full px-2 py-1"
      >
        <Icon as={Share2} size={18} color="muted" />
      </Pressable>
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

function RequestRow({ r, first }: { r: FamilyLinkRequest; first: boolean }) {
  const { t } = useI18n();
  const fields = (r.status === "approved" ? r.grantedFields : r.requestedFields)
    .map((f) => t(SHARE_FIELD_KEY[f]))
    .join(t("mobile.idLink.listSeparator"));
  const status = t(PERSON_LINK_STATUS_KEY[r.status]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("mobile.idLink.requestA11y", {
        academy: r.requesterTenantName,
        athlete: r.athleteName,
        status,
      })}
      accessibilityHint={
        r.canDecide ? t("mobile.idLink.hintDecide") : t("mobile.idLink.hintDetails")
      }
      onPress={() => router.push({ pathname: "/academorix-id/[linkId]", params: { linkId: r.id } })}
      className={`flex-row items-center gap-3 px-4 py-3 ${first ? "" : "border-t border-border"}`}
    >
      <View className="flex-1 gap-1">
        <Text className="font-body-semibold text-sm text-foreground">{r.requesterTenantName}</Text>
        <Text className="font-body text-xs text-muted">
          {t("mobile.idLink.requestSummary", {
            athlete: r.athleteName,
            mode: r.status === "approved" ? "approved" : "asked",
            fields,
            date: shortDate(r.createdAt.slice(0, 10)),
          })}
        </Text>
        <Pill label={r.canDecide ? t("mobile.idLink.needsAnswer") : status} tone={TONE[r.status]} />
      </View>
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </Pressable>
  );
}
