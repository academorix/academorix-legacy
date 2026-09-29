import type { FamilyLinkRequest } from "@academorix/api";
import { useMyAcademorixIds } from "@academorix/api/react";
import { PERSON_LINK_STATUS_LABEL, SHARE_FIELD_LABEL } from "@academorix/domain";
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

/**
 * Academorix ID & sharing — each child's platform-wide ID (to give a second academy), and
 * every request another academy has made to link them. Pending requests open the approval
 * sheet; approved links can be revoked there. Nothing is shared until you approve, and only
 * what you tick; medical and safeguarding information never leave the academy.
 */
export default function AcademorixIdScreen() {
  const q = useMyAcademorixIds();
  return (
    <>
      <Stack.Screen options={{ title: "Academorix ID", headerLargeTitle: true }} />
      <QueryState query={q}>
        {(d) => (
          <Screen onRefresh={() => q.refetch()}>
            <Callout tone="info" title="You decide what's shared" icon={ShieldCheck}>
              Another academy can find a child only with their Academorix ID and date of birth. They
              see nothing until you approve, and only what you choose. Medical and safeguarding
              information are never shared.
            </Callout>

            <Section title="IDs" pictogram="athlete">
              {d.people.length ? (
                <Card className="gap-0 p-0">
                  {d.people.map((p, i) => (
                    <IdRow key={p.personId} name={p.name} displayId={p.displayId} first={i === 0} />
                  ))}
                </Card>
              ) : (
                <Empty icon={FingerprintPattern} title="No Academorix IDs yet" />
              )}
            </Section>

            <Section title="Requests">
              {d.requests.length ? (
                <Card className="gap-0 p-0">
                  {d.requests.map((r, i) => (
                    <RequestRow key={r.id} r={r} first={i === 0} />
                  ))}
                </Card>
              ) : (
                <Text className="font-body text-sm text-muted">
                  No academy has asked to link your family.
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
        accessibilityLabel={`Share ${name}'s Academorix ID`}
        hitSlop={8}
        onPress={() => void Share.share({ message: `${name}'s Academorix ID: ${displayId}` })}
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
  const fields = (r.status === "approved" ? r.grantedFields : r.requestedFields)
    .map((f) => SHARE_FIELD_LABEL[f])
    .join(", ");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${r.requesterTenantName} about ${r.athleteName}, ${PERSON_LINK_STATUS_LABEL[r.status]}`}
      accessibilityHint={
        r.canDecide ? "Opens the request to approve or decline" : "Opens the details"
      }
      onPress={() => router.push({ pathname: "/academorix-id/[linkId]", params: { linkId: r.id } })}
      className={`flex-row items-center gap-3 px-4 py-3 ${first ? "" : "border-t border-border"}`}
    >
      <View className="flex-1 gap-1">
        <Text className="font-body-semibold text-sm text-foreground">{r.requesterTenantName}</Text>
        <Text className="font-body text-xs text-muted">
          {r.athleteName} · {r.status === "approved" ? "Sharing" : "Asked for"}: {fields} ·{" "}
          {shortDate(r.createdAt.slice(0, 10))}
        </Text>
        <Pill
          label={r.canDecide ? "Needs your answer" : PERSON_LINK_STATUS_LABEL[r.status]}
          tone={TONE[r.status]}
        />
      </View>
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </Pressable>
  );
}
