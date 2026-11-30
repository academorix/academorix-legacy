import { normalizePath } from "@academorix/analytics";
import { useTrack } from "@academorix/analytics/native";
import { useHelpForRoute, useSupportGrants } from "@academorix/api/react";
import { router, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { ListGroup, Skeleton } from "heroui-native";
import {
  BookOpen,
  KeyRound,
  LifeBuoy,
  MessageSquare,
  MessagesSquare,
  Search,
  ShieldCheck,
} from "lucide-react-native";
import { useEffect, useRef } from "react";
import { View } from "react-native";

import { ReadFailed } from "@/src/components/ai/read-failed";
import { Empty } from "@/src/components/ui/empty";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { NavRow } from "@/src/components/ui/nav-row";
import { Rise } from "@/src/components/ui/rise";
import { Screen } from "@/src/components/ui/screen";
import { Eyebrow } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { presentSupportChat } from "@/src/components/support-chat-runtime/support-chat-runtime";
import { toastFailure } from "@/src/components/commerce/feedback";
import { useToast } from "@/src/functions/toast.function";
import { useMobileSupportChat } from "@/src/hooks/use-support-chat";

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
  const online = useIsOnline();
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
    void presentSupportChat().catch((e: unknown) => {
      // The SDK's own error text stays out of the toast (the fallback replaces it).
      toastFailure(toast, t("support.mobile.chat.failed"), e, {
        fallback: t("mobile.feedback.wentWrong"),
      });
    });
  };

  const open = (url: string) => void WebBrowser.openBrowserAsync(url).catch(() => undefined);
  const articles = help.data?.articles ?? [];
  // No Help Centre address set (the default, ACA-2124): no articles, search or Help Centre row.
  const noCentre = help.data !== undefined && !help.data.helpCentreUrl;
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
      {noCentre ? null : (
        <Rise index={1} className="gap-2">
          <Eyebrow className="px-1">{t("support.help.articles")}</Eyebrow>
          {help.data === undefined ? (
            help.isError || !online ? (
              // A failed read is not "no articles": say what did not load, with Try again.
              <ReadFailed
                testID="help.articles.error"
                title={t("mobile.ai.state.articlesFailedTitle")}
                error={help.error}
                online={online}
                onRetry={() => void help.refetch()}
              />
            ) : (
              <Skeleton className="h-28 w-full rounded-md" />
            )
          ) : articles.length > 0 ? (
            <ListGroup className="rounded-md">
              {articles.map((a) => (
                <NavRow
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
              <Empty compact pictogram="report" title={t("support.help.noArticles")} />
              {help.data.searchUrl ? (
                <ListGroup className="rounded-md">
                  <NavRow
                    testID="help.search"
                    icon={Search}
                    title={t("support.help.searchCentre")}
                    external
                    onPress={() => help.data?.searchUrl && open(help.data.searchUrl)}
                  />
                </ListGroup>
              ) : null}
            </View>
          )}
          {help.data?.helpCentreUrl ? (
            <ListGroup className="rounded-md">
              <NavRow
                testID="help.centre"
                icon={LifeBuoy}
                title={t("support.help.centre")}
                external
                onPress={() => help.data?.helpCentreUrl && open(help.data.helpCentreUrl)}
              />
            </ListGroup>
          ) : null}
        </Rise>
      )}

      <Rise index={2} className="gap-2">
        <Eyebrow className="px-1">{t("support.help.title")}</Eyebrow>
        <ListGroup className="rounded-md">
          {chat.load ? (
            <NavRow
              icon={MessagesSquare}
              title={t("support.mobile.chat.row")}
              description={t("support.mobile.chat.rowHint")}
              onPress={openChat}
              testID="help.chat"
            />
          ) : null}
          <NavRow
            icon={MessageSquare}
            title={t("support.help.contact")}
            href={{ pathname: "/help/contact", params: { route } }}
            testID="help.contact.row"
          />
          <NavRow
            icon={KeyRound}
            title={t("support.help.grantAccess")}
            href="/help/grant"
            testID="help.grant"
          />
          <NavRow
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
