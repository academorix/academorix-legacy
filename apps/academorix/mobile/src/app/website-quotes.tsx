import type { MyQuoteAskView } from "@academorix/api";
import { useMyQuoteAsks } from "@academorix/api/react";
import { router } from "expo-router";
import { ListGroup } from "heroui-native";
import { ChevronRight, MessageSquareQuote } from "lucide-react-native";
import { Text, View } from "react-native";

import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Pill, type Tone } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { useNameWords } from "@/src/components/website/quote-ask";
import { formatDate } from "@/src/functions/format.function";
import { useT } from "@/src/components/i18n/i18n";

const day = (iso: string) =>
  formatDate(new Date(iso), { day: "numeric", month: "short", year: "numeric" });

const STATUS: Record<MyQuoteAskView["status"], { key: string; tone: Tone }> = {
  asked: { key: "mobile.websiteQuote.status.asked", tone: "warning" },
  yes: { key: "mobile.websiteQuote.status.yes", tone: "success" },
  no: { key: "mobile.websiteQuote.status.no", tone: "neutral" },
  withdrawn: { key: "mobile.websiteQuote.status.withdrawn", tone: "neutral" },
};

/**
 * Settings › "Your words on the website" (board QuotePermission): every ask of this academy to
 * quote the guardian, with where it stands; each opens the answer and its switch.
 */
export default function WebsiteQuotesScreen() {
  const q = useMyQuoteAsks();
  const t = useT();
  const nameWords = useNameWords();
  return (
    <QueryState query={q}>
      {(d) => (
        <Screen onRefresh={() => q.refetch()} testID="websiteQuotes.list">
          {d.asks.length === 0 ? (
            <Empty
              testID="websiteQuotes.empty"
              icon={MessageSquareQuote}
              title={t("mobile.websiteQuote.emptyTitle")}
              description={t("mobile.websiteQuote.emptyBody")}
            />
          ) : (
            <>
              <Text className="font-body text-sm text-muted">
                {t("mobile.websiteQuote.listIntro")}
              </Text>
              <ListGroup className="rounded-md">
                {d.asks.map((ask) => {
                  const s = STATUS[ask.status];
                  const line =
                    ask.status === "yes" && ask.since && ask.nameAs
                      ? t("mobile.websiteQuote.asSince", {
                          name: nameWords(ask.nameAs, ask.names),
                          date: day(ask.since),
                        })
                      : t("mobile.websiteQuote.askedOn", { date: day(ask.askedAt) });
                  return (
                    <ListGroup.Item
                      key={ask.id}
                      testID={`websiteQuotes.${ask.id}`}
                      accessibilityRole="button"
                      accessibilityLabel={`“${ask.quote}”, ${t(s.key as never)}. ${line}`}
                      onPress={() =>
                        router.push({
                          pathname: "/website-quote/[askId]",
                          params: { askId: ask.id },
                        })
                      }
                    >
                      <ListGroup.ItemContent>
                        <ListGroup.ItemTitle className="font-body-semibold" numberOfLines={2}>
                          “{ask.quote}”
                        </ListGroup.ItemTitle>
                        <ListGroup.ItemDescription className="font-body">
                          {line}
                        </ListGroup.ItemDescription>
                      </ListGroup.ItemContent>
                      <ListGroup.ItemSuffix>
                        <View className="flex-row items-center gap-2">
                          <Pill label={t(s.key as never)} tone={s.tone} />
                          <Icon as={ChevronRight} mirror size={18} color="muted" />
                        </View>
                      </ListGroup.ItemSuffix>
                    </ListGroup.Item>
                  );
                })}
              </ListGroup>
            </>
          )}
        </Screen>
      )}
    </QueryState>
  );
}
