import { normalizePath } from "@academorix/analytics";
import { useTrack } from "@academorix/analytics/native";
import { useHelpForRoute, useSupportGrants } from "@academorix/api/react";
import { router, useLocalSearchParams, type Href } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { ListGroup, Skeleton } from "heroui-native";
import {
  BookOpen,
  ChevronRight,
  KeyRound,
  LifeBuoy,
  MessageSquare,
  MessagesSquare,
  Search,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react-native";
import { useEffect, useRef } from "react";
import { Text, View } from "react-native";

import { ExternalMark } from "@/components/ui/external-mark";
import { HeroPoster } from "@/components/ui/hero-poster";
import { Icon } from "@/components/ui/icon";
import { Rise } from "@/components/ui/rise";
import { Screen } from "@/components/ui/screen";
import { Eyebrow } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";
import { presentSupportChat } from "@/lib/support-chat-runtime";
import * as Haptics from "@/lib/haptics";
import { useToast } from "@/lib/toast";
import { useMobileSupportChat } from "@/lib/use-support-chat";

type Entry = "settings" | "profile" | "panel";

/**
 * Help & support (spec 046, criteria 6.1, 6.2, 6.6): the articles for the screen the person came
 * from (`?from=`), the Help Centre, "Contact support", "Grant support access" and the list of
 * support access given. Reached from Settings, every persona's profile and the support-access
 * notification (which links to `/help` with no `from`).
 */
export default function Help() {
  const { t, locale } = useI18n();
  const params = useLocalSearchParams<{ from?: string; entry?: string }>();
  const route = params.from && params.from.startsWith("/") ? params.from : "/help";
  const entry: Entry =
    params.entry === "settings" || params.entry === "profile" ? params.entry : "panel";
  const help = useHelpForRoute(route, locale);
  const grants = useSupportGrants();
  const track = useTrack();

  // `help_opened` once per visit, with the normalised path and where it was opened from (7.3).
  const tracked = useRef(false);
  useEffect(() => {
    if (tracked.current) return;
    tracked.current = true;
    track("help_opened", { route: normalizePath(route), category: entry });
  }, [track, route, entry]);

  // The guardian's chat row: only while the whole gate holds (flag, consent, identity, route).
  const chat = useMobileSupportChat();
  const { toast } = useToast();
  const openChat = () => {
    // Chatwoot (self-hosted, UAE) opens in its own sheet; Intercom presents its native Messenger.
    if (chat.provider === "chatwoot") {
      router.push("/help/chat");
      return;
    }
    void presentSupportChat().catch(() => {
      // The SDK's own error text stays out of the toast.
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({ variant: "danger", label: t("support.mobile.chat.failed") });
    });
  };

  const open = (url: string) => void WebBrowser.openBrowserAsync(url).catch(() => undefined);
  const articles = help.data?.articles ?? [];
  const active = (grants.data ?? []).filter((g) => g.status === "active").length;

  return (
    <Screen onRefresh={() => Promise.all([help.refetch(), grants.refetch()])}>
      <HeroPoster
        index={0}
        testID="help.poster"
        eyebrow={t("support.help.title")}
        title={t("mobile.help.poster.title")}
        action={{
          label: t("support.help.contact"),
          testID: "help.contact",
          onPress: () => router.push({ pathname: "/help/contact", params: { route } }),
        }}
      />
      <Rise index={1} className="gap-2">
        <Eyebrow className="px-1">{t("support.help.articles")}</Eyebrow>
        {help.isPending ? (
          <Skeleton className="h-28 w-full rounded-md" />
        ) : help.isError ? (
          <Text className="px-1 font-body text-sm text-muted">
            {t("support.mobile.help.loadFailed")}
          </Text>
        ) : articles.length > 0 ? (
          <ListGroup className="rounded-md">
            {articles.map((a) => (
              <Row
                key={a.id}
                testID={`help.article.${a.id}`}
                icon={BookOpen}
                title={a.title}
                description={a.summary ?? undefined}
                external
                onPress={() => open(a.url)}
              />
            ))}
          </ListGroup>
        ) : (
          // No article for this screen: the Help Centre search instead of an empty list (6.6).
          <View className="gap-2">
            <Text className="px-1 font-body text-sm text-muted">
              {t("support.help.noArticles")}
            </Text>
            <ListGroup className="rounded-md">
              <Row
                testID="help.search"
                icon={Search}
                title={t("support.help.searchCentre")}
                external
                onPress={() => help.data && open(help.data.searchUrl)}
              />
            </ListGroup>
          </View>
        )}
        {help.data ? (
          <ListGroup className="rounded-md">
            <Row
              testID="help.centre"
              icon={LifeBuoy}
              title={t("support.help.centre")}
              external
              onPress={() => help.data && open(help.data.helpCentreUrl)}
            />
          </ListGroup>
        ) : null}
      </Rise>

      <Rise index={2} className="gap-2">
        <Eyebrow className="px-1">{t("support.help.title")}</Eyebrow>
        <ListGroup className="rounded-md">
          {chat.load ? (
            <Row
              icon={MessagesSquare}
              title={t("support.mobile.chat.row")}
              description={t("support.mobile.chat.rowHint")}
              onPress={openChat}
              testID="help.chat"
            />
          ) : null}
          <Row
            icon={MessageSquare}
            title={t("support.help.contact")}
            href={{ pathname: "/help/contact", params: { route } }}
            testID="help.contact.row"
          />
          <Row
            icon={KeyRound}
            title={t("support.help.grantAccess")}
            href="/help/grant"
            testID="help.grant"
          />
          <Row
            icon={ShieldCheck}
            title={t("support.help.manageAccess")}
            testID="help.access"
            description={
              grants.data ? t("support.mobile.help.activeGrants", { count: active }) : undefined
            }
            href="/help/access"
          />
        </ListGroup>
      </Rise>
    </Screen>
  );
}

function Row({
  icon,
  title,
  description,
  href,
  onPress,
  external = false,
  testID,
}: {
  testID?: string;
  icon: LucideIcon;
  title: string;
  description?: string;
  href?: Href;
  onPress?: () => void;
  external?: boolean;
}) {
  return (
    <ListGroup.Item
      testID={testID}
      accessibilityRole={external ? "link" : "button"}
      accessibilityLabel={description ? `${title}, ${description}` : title}
      onPress={onPress ?? (href ? () => router.push(href) : undefined)}
    >
      <ListGroup.ItemPrefix>
        <Icon as={icon} size={20} color="muted" />
      </ListGroup.ItemPrefix>
      <ListGroup.ItemContent>
        <ListGroup.ItemTitle className="font-body-semibold">{title}</ListGroup.ItemTitle>
        {description ? (
          <ListGroup.ItemDescription className="font-body">{description}</ListGroup.ItemDescription>
        ) : null}
      </ListGroup.ItemContent>
      <ListGroup.ItemSuffix>
        {external ? (
          <ExternalMark size={16} />
        ) : (
          <Icon as={ChevronRight} mirror size={18} color="muted" />
        )}
      </ListGroup.ItemSuffix>
    </ListGroup.Item>
  );
}
