import * as Haptics from "@/lib/haptics";
import { Redirect } from "expo-router";
import { Button } from "heroui-native";
import { Link2 } from "lucide-react-native";
import { ScrollView, Share, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Title } from "@/components/ui/typography";
import { setFirstRunFlag } from "@/lib/first-run-store";
import { useI18n } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";
import { useSession } from "@/lib/session";
import { siteUrl } from "@/lib/site-url";

/**
 * Share-your-academy-link sheet (TASKLIST 5.8) for console staff. The link is the academy's
 * join address on the public site — the same host as the invite emails (`<site>/join/…`), so it
 * opens the app through universal links and otherwise the generic web join page. Until a public
 * academy join flow exists (TASKLIST 4.3) it carries the academy slug.
 */
export default function ShareAcademy() {
  const { t } = useI18n();
  const { me, persona } = useSession();
  // Staff only (MOB-020): a family gets its own referral sheet, anyone else goes home.
  if (me && !me.consoleRole)
    return <Redirect href={persona === "family" ? "/invite-friend" : "/"} />;
  const tenant = me?.memberships.find((m) => m.tenant.id === me.activeTenantId)?.tenant;
  const url = tenant ? siteUrl(`/join/${tenant.slug}`) : null;
  const academy = tenant?.name ?? "";

  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-6 px-5 pb-10 pt-8">
      <View className="items-center gap-3">
        <View className="size-16 items-center justify-center rounded-full bg-accent-soft">
          <Icon as={Link2} size={30} />
        </View>
        <Title className="text-center">{t("mobile.shareAcademy.title")}</Title>
        <Text className="text-center font-body text-sm text-muted">
          {t("mobile.shareAcademy.body", { academy })}
        </Text>
      </View>
      {url ? (
        <View
          className="gap-1 rounded-lg border border-separator bg-surface p-4"
          accessible
          accessibilityLabel={`${t("mobile.shareAcademy.linkLabel")}: ${url}`}
        >
          <Text className="font-body-semibold text-xs text-muted">
            {t("mobile.shareAcademy.linkLabel")}
          </Text>
          <Text
            selectable
            className="font-body text-sm text-foreground"
            style={{ direction: "ltr" }}
          >
            {url}
          </Text>
        </View>
      ) : null}
      <Button
        size="lg"
        isDisabled={!url}
        testID="share-academy.share"
        accessibilityLabel={t("mobile.shareAcademy.share")}
        onPress={() => {
          void Haptics.selectionAsync();
          if (!url) return;
          if (me) void setFirstRunFlag("invited", me.user.id);
          void Share.share({ message: t("mobile.shareAcademy.message", { academy, url }), url });
        }}
      >
        <Button.Label className="font-body-semibold">{t("mobile.shareAcademy.share")}</Button.Label>
      </Button>
    </ScrollView>
  );
}
