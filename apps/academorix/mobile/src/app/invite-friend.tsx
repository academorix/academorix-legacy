import { useMyReferral } from "@academorix/api/react";
import { Button } from "heroui-native";
import { ScrollView, Share, Text, View } from "react-native";

import { Illustration } from "@/src/components/brand/illustration";
import { QueryPending } from "@/src/components/ui/screen";
import { Title } from "@/src/components/ui/typography";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { referralLink } from "@/src/functions/referral.function";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useSession } from "@/src/components/session/session";

/**
 * Invite a friend (row 15.25): the family's own referral code and link, and how many friends
 * joined. Code, counts and the reward come from the server (`GET /me/referral`); the code only
 * exists while the academy runs the programme. Once the friend's family qualifies both families
 * earn the free month(s), given by the academy.
 */
export default function InviteFriend() {
  const { t } = useI18n();
  const { me } = useSession();
  const q = useMyReferral();
  const tenant = me?.memberships.find((m) => m.tenant.id === me.activeTenantId)?.tenant;
  const r = q.data;
  const code = r?.enabled ? r.code : null;
  const url = code && tenant ? referralLink(tenant.slug, code) : null;
  const academy = tenant?.name ?? "";

  if (q.isPending)
    return <QueryPending query={q} rows={3} title={t("mobile.queryState.title.inviteFriend")} />;

  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-6 px-5 pb-10 pt-8">
      <View className="items-center gap-3">
        <Illustration name="team-pennant" width={160} />
        <Title className="text-center">{t("mobile.referral.title")}</Title>
        <Text className="text-center font-body text-sm text-muted">
          {code
            ? t("mobile.referral.body", { academy, months: r?.rewardMonths ?? 1 })
            : q.isError
              ? t("mobile.auth.error.generic")
              : t("mobile.referral.off", { academy })}
        </Text>
      </View>
      {code ? (
        <>
          <View
            className="items-center gap-1 rounded-lg border border-separator bg-surface p-4"
            accessible
            accessibilityLabel={`${t("mobile.referral.codeLabel")}: ${code.split("").join(" ")}`}
          >
            <Text className="font-body-semibold text-xs text-muted">
              {t("mobile.referral.codeLabel")}
            </Text>
            <Text
              selectable
              className="font-heading text-2xl tracking-widest text-foreground"
              style={{ direction: "ltr" }}
            >
              {code}
            </Text>
          </View>
          <View className="flex-row gap-3">
            <Stat label={t("mobile.referral.invited")} value={r?.invited ?? 0} />
            <Stat label={t("mobile.referral.qualified")} value={r?.qualified ?? 0} />
            <Stat label={t("mobile.referral.rewards")} value={r?.rewardsApplied ?? 0} />
          </View>
          {r && r.rewardsOwed > 0 ? (
            <Text className="text-center font-body text-sm text-muted">
              {t("mobile.referral.owed", { count: r.rewardsOwed })}
            </Text>
          ) : null}
          <Button
            size="lg"
            isDisabled={!url}
            testID="invite-friend.share"
            accessibilityLabel={t("mobile.referral.share")}
            onPress={() => {
              void Haptics.selectionAsync();
              if (!url) return;
              void Share.share({ message: t("mobile.referral.message", { academy, url }), url });
            }}
          >
            <Button.Label className="font-body-semibold">{t("mobile.referral.share")}</Button.Label>
          </Button>
        </>
      ) : null}
    </ScrollView>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <View
      className="flex-1 items-center gap-1 rounded-lg bg-surface p-3"
      accessible
      accessibilityLabel={`${label}: ${value}`}
    >
      <Text className="font-heading text-xl text-foreground">{value}</Text>
      <Text className="text-center font-body text-xs text-muted">{label}</Text>
    </View>
  );
}
