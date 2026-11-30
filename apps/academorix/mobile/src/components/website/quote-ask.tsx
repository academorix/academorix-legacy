import { isApiError, type MyQuoteAskView, type QuoteNameAs } from "@academorix/api";
import { useAnswerQuoteAsk, useWithdrawQuoteAsk } from "@academorix/api/react";
import { router } from "expo-router";
import { Button, Label, ListGroup, Radio, RadioGroup, Switch } from "heroui-native";
import { Quote } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { OfflineBanner } from "@/src/components/ui/offline-banner";
import { Pill } from "@/src/components/ui/pill";
import { Screen } from "@/src/components/ui/screen";
import { Eyebrow, Title } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { formatDate, time } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useT } from "@/src/components/i18n/i18n";
import { useSignedIn } from "@/src/components/session/session";
import { useToast } from "@/src/functions/toast.function";

const NAME_AS: readonly QuoteNameAs[] = ["full", "short", "role"];

const day = (iso: string) =>
  formatDate(new Date(iso), { day: "numeric", month: "short", year: "numeric" });
const dayTime = (iso: string) =>
  formatDate(new Date(iso), {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();

/** How the guardian is named on the website, in the app's language (the server's rule). */
export function useNameWords() {
  const t = useT();
  return (nameAs: QuoteNameAs, names: MyQuoteAskView["names"]): string => {
    const first = names.firstName.trim();
    const last = names.surname.trim();
    if (nameAs === "role" || !first)
      return names.team
        ? t("mobile.websiteQuote.nameRoleTeam", { team: names.team })
        : t("mobile.websiteQuote.nameRole");
    const name =
      nameAs === "full"
        ? [first, last].filter(Boolean).join(" ")
        : last
          ? `${first} ${last[0]}.`
          : first;
    return t("mobile.websiteQuote.nameAsGuardian", { name });
  };
}

/** The guardian's words, quoted (the card the website would show, never a child's name added). */
export function QuoteCard({ ask }: { ask: MyQuoteAskView }) {
  return (
    <View
      accessible
      accessibilityLabel={`“${ask.quote}”${ask.source ? `. ${ask.source}` : ""}`}
      className="gap-2 rounded-md border border-border bg-surface p-4"
      testID="websiteQuote.card"
    >
      <Icon as={Quote} size={20} color="accent" />
      <Text className="font-body text-base text-foreground">“{ask.quote}”</Text>
      {ask.source ? <Text className="font-body text-sm text-muted">{ask.source}</Text> : null}
    </View>
  );
}

/**
 * One ask of the academy (board QuotePermission). Open or turned down: "<Academy> asks · May we
 * quote you on our website?", the words, "How should we name you?" (three ways), "Yes, you can
 * quote me" or "No, thanks". Said yes: "Your words on the website" with the switch ("As Fatima
 * A., guardian · since 14 Nov 2026"); turning it off takes the quote off the website. Taken back:
 * "Off since …", and turning it on again asks nothing new. The history lists every answer.
 */
export function QuoteAskBody({
  ask,
  refetch,
}: {
  ask: MyQuoteAskView;
  refetch: () => Promise<unknown>;
}) {
  const t = useT();
  const { toast } = useToast();
  const { me } = useSignedIn();
  const online = useIsOnline();
  const answer = useAnswerQuoteAsk();
  const withdraw = useWithdrawQuoteAsk();
  const nameWords = useNameWords();
  const academy = me.memberships.find((m) => m.tenant.id === me.activeTenantId)?.tenant.name ?? "";
  const [nameAs, setNameAs] = useState<QuoteNameAs>(ask.nameAs ?? "short");
  const busy = answer.isPending || withdraw.isPending;

  const fail = (e: unknown) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    toast.show({
      variant: "danger",
      label: t("mobile.labels.error.generic"),
      description: isApiError(e, "aborted")
        ? t("mobile.labels.error.aborted")
        : e instanceof Error
          ? e.message
          : undefined,
    });
    void refetch();
  };

  const say = async (yes: boolean, as: QuoteNameAs = nameAs) => {
    try {
      await answer.mutateAsync(
        yes ? { id: ask.id, answer: "yes", nameAs: as } : { id: ask.id, answer: "no" },
      );
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({
        variant: "success",
        label: yes ? t("mobile.websiteQuote.savedYes") : t("mobile.websiteQuote.savedNo"),
      });
      if (!yes && router.canGoBack()) router.back();
    } catch (e) {
      fail(e);
    }
  };

  const takeBack = async () => {
    try {
      await withdraw.mutateAsync({ id: ask.id });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: t("mobile.websiteQuote.savedOff") });
    } catch (e) {
      fail(e);
    }
  };

  const history =
    ask.history.length > 1 ? (
      <View className="gap-2" testID="websiteQuote.history">
        <Eyebrow className="px-1">{t("mobile.websiteQuote.history")}</Eyebrow>
        <ListGroup className="rounded-md">
          {[...ask.history].reverse().map((h, i) => (
            <ListGroup.Item key={`${h.event}-${h.at}-${i}`} accessible>
              <ListGroup.ItemContent>
                <ListGroup.ItemTitle className="font-body-semibold">
                  {h.event === "yes" && h.nameAs
                    ? t("mobile.websiteQuote.event.yesAs", { name: nameWords(h.nameAs, ask.names) })
                    : t(`mobile.websiteQuote.event.${h.event}`)}
                </ListGroup.ItemTitle>
                <ListGroup.ItemDescription className="font-body">
                  {h.event === "asked"
                    ? t("mobile.websiteQuote.byAcademy", { academy, at: dayTime(h.at) })
                    : t("mobile.websiteQuote.byYou", { at: dayTime(h.at) })}
                </ListGroup.ItemDescription>
              </ListGroup.ItemContent>
            </ListGroup.Item>
          ))}
        </ListGroup>
      </View>
    ) : null;

  // Said yes, or took it back: the switch.
  if (ask.status === "yes" || ask.status === "withdrawn") {
    const on = ask.status === "yes";
    const as = ask.nameAs ?? "short";
    return (
      <Screen onRefresh={refetch} testID={`websiteQuote.${ask.status}`}>
        <OfflineBanner />
        <QuoteCard ask={ask} />
        <ListGroup className="rounded-md">
          <ListGroup.Item accessible={false}>
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">
                {t("mobile.websiteQuote.switch")}
              </ListGroup.ItemTitle>
              <ListGroup.ItemDescription className="font-body">
                {on && ask.since
                  ? t("mobile.websiteQuote.asSince", {
                      name: nameWords(as, ask.names),
                      date: day(ask.since),
                    })
                  : ask.withdrawnAt
                    ? isToday(ask.withdrawnAt)
                      ? t("mobile.websiteQuote.offSinceToday", { time: time(ask.withdrawnAt) })
                      : t("mobile.websiteQuote.offSince", { date: day(ask.withdrawnAt) })
                    : null}
              </ListGroup.ItemDescription>
            </ListGroup.ItemContent>
            <ListGroup.ItemSuffix>
              <Switch
                testID="websiteQuote.switch"
                isDisabled={busy || !online}
                isSelected={on}
                onSelectedChange={(next) => void (next ? say(true, as) : takeBack())}
                accessibilityLabel={t("mobile.websiteQuote.switch")}
              />
            </ListGroup.ItemSuffix>
          </ListGroup.Item>
        </ListGroup>
        <Text className="font-body text-sm text-muted">
          {on
            ? t("mobile.websiteQuote.offNote")
            : ask.withdrawnAt
              ? t("mobile.websiteQuote.takenOffNote", { time: time(ask.withdrawnAt) })
              : null}
        </Text>
        {history}
      </Screen>
    );
  }

  // Asked (or turned down earlier): the question.
  return (
    <Screen onRefresh={refetch} testID={`websiteQuote.${ask.status}`} contentClassName="pt-6">
      <View className="gap-2">
        <Eyebrow>{t("mobile.websiteQuote.academyAsks", { academy })}</Eyebrow>
        <Title>{t("mobile.websiteQuote.askTitle")}</Title>
        {ask.status === "no" && ask.answeredAt ? (
          <View className="flex-row">
            <Pill
              label={t("mobile.websiteQuote.saidNo", { date: day(ask.answeredAt) })}
              tone="neutral"
            />
          </View>
        ) : null}
      </View>
      <OfflineBanner />
      <QuoteCard ask={ask} />
      <View className="gap-2">
        <Label>{t("mobile.websiteQuote.nameQuestion")}</Label>
        <RadioGroup
          value={nameAs}
          onValueChange={(v) => {
            const next = NAME_AS.find((x) => x === v);
            if (!next) return;
            void Haptics.selectionAsync();
            setNameAs(next);
          }}
          className="gap-0 overflow-hidden rounded-md border border-border bg-surface"
        >
          {NAME_AS.map((x, i) => (
            <RadioGroup.Item
              key={x}
              value={x}
              hitSlop={0}
              testID={`websiteQuote.name.${x}`}
              accessibilityLabel={nameWords(x, ask.names)}
              className={`justify-start px-4 py-3 ${i ? "border-t border-border" : ""} ${nameAs === x ? "bg-surface-secondary" : ""}`}
            >
              <Radio />
              <Text className="flex-1 font-body text-base text-foreground">
                {nameWords(x, ask.names)}
              </Text>
            </RadioGroup.Item>
          ))}
        </RadioGroup>
      </View>
      <Text className="font-body text-sm text-muted">{t("mobile.websiteQuote.neverChild")}</Text>
      <View className="gap-2">
        <Button
          size="lg"
          testID="websiteQuote.yes"
          accessibilityLabel={t("mobile.websiteQuote.yes")}
          isDisabled={busy || !online}
          onPress={() => void say(true)}
        >
          {answer.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">{t("mobile.websiteQuote.yes")}</Button.Label>
        </Button>
        {ask.status === "asked" ? (
          <Button
            variant="ghost"
            testID="websiteQuote.no"
            accessibilityLabel={t("mobile.websiteQuote.no")}
            isDisabled={busy || !online}
            onPress={() => void say(false)}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.websiteQuote.no")}
            </Button.Label>
          </Button>
        ) : null}
      </View>
      {history}
    </Screen>
  );
}
