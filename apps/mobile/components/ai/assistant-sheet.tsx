import { assistantLocale, type AssistantAction } from "@academorix/api";
import { formatMoney } from "@academorix/domain";
import { router } from "expo-router";
import * as Haptics from "@/lib/haptics";
import { BottomSheet, Button, Input, PressableFeedback, TextField } from "heroui-native";
import {
  Check,
  CreditCard,
  Eye,
  Lock,
  MessageCircleQuestion,
  Send,
  Sparkles,
} from "lucide-react-native";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Eyebrow } from "@/components/ui/typography";
import { capabilities, suggestedPrompts, type AssistantContext } from "@/lib/assistant-context";
import { useI18n } from "@/lib/i18n";

import { AiResult } from "./ai-result";
import { topicCapability } from "./capabilities";
import { useAiRun } from "./use-ai-run";

/**
 * The assistant sheet. Opened from a card, it drafts that card's topic on the record at once;
 * otherwise a suggested prompt or the person's own question is answered about the screen they
 * are on. Answers are editable, AI-labelled drafts (AiResult). The context chip shows what the
 * assistant is looking at; private screens say so and offer nothing.
 */
export function AssistantSheet({
  isOpen,
  onOpenChange,
  context,
  openedAt,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  context: AssistantContext;
  /** Changes on every opening (the provider's request stamp). */
  openedAt: number;
}) {
  const { t, locale } = useI18n();
  const prompts = suggestedPrompts(t, context);
  const can = capabilities(t, context.persona);
  // Billing answers carry next steps from the records (spec 058 E.42); each opens the app's own
  // screen, where the person confirms — the assistant itself never writes.
  const [actions, setActions] = useState<readonly AssistantAction[]>([]);
  const ai = useAiRun((r) => setActions(r.actions ?? []));
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState<string | null>(null);

  // A card opened us: draft its topic on the record, once per opening.
  useEffect(() => {
    if (!isOpen || context.private) return;
    setActions([]);
    setAsked(null);
    setQuestion("");
    const cap = topicCapability(context.topic);
    if (!cap || (cap.needsRecord && !context.record)) return ai.reset();
    ai.start({
      capability: cap.capability,
      subjectId: context.record?.id ?? null,
      ...(cap.capability === "family.translate" ? { targetLocale: assistantLocale(locale) } : {}),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, openedAt]);

  const ask = (text: string) => {
    const q = text.trim();
    if (!q || ai.state.status === "running") return;
    void Haptics.selectionAsync();
    setActions([]);
    setAsked(q);
    setQuestion("");
    // Billing screens: the question goes to the billing assistant, which reads the payer's own
    // balances and invoices (spec 058 E.42); everywhere else it is about the record on screen.
    const billing = context.topic === "family.billing" || context.screen.key === "family.payments";
    ai.start({
      capability: billing ? "family.billing" : "assistant.ask",
      text: q,
      subjectKind: context.record?.kind ?? null,
      subjectId: context.record?.id ?? null,
    });
  };

  return (
    <BottomSheet isOpen={isOpen} onOpenChange={onOpenChange}>
      <BottomSheet.Portal>
        <BottomSheet.Overlay />
        <BottomSheet.Content>
          <View className="gap-5 pb-6">
            <View className="flex-row items-center justify-between gap-3">
              <View className="flex-1 flex-row items-center gap-2">
                <Icon as={Sparkles} size={20} color="foreground" />
                <BottomSheet.Title className="font-heading-semibold text-xl">
                  {t("mobile.ai.name")}
                </BottomSheet.Title>
                <Pill label={t("mobile.ai.pill")} icon={null} />
              </View>
              <BottomSheet.Close />
            </View>

            {/* Context chip: what the assistant is looking at. */}
            <View
              accessible
              accessibilityLabel={t("mobile.ai.sheet.lookingAt", { screen: context.screen.label })}
              className="flex-row items-center gap-2 self-start rounded-full border border-border px-3 py-1.5"
            >
              <Icon as={context.private ? Lock : Eye} size={14} color="muted" />
              <Text className="font-body text-sm text-muted">
                {t("mobile.ai.sheet.lookingAtPrefix")}{" "}
                <Text className="font-body-semibold text-foreground">{context.screen.label}</Text>
              </Text>
            </View>

            {context.private ? (
              <Text className="font-body text-sm text-muted">
                {t("mobile.ai.sheet.privateScreen")}
              </Text>
            ) : (
              <>
                {asked ? (
                  <Text className="font-body-semibold text-base text-foreground">{asked}</Text>
                ) : null}
                <AiResult state={ai.state} onRetry={ai.retry} />
                {ai.state.status === "done" && actions.length ? (
                  <View className="gap-2">
                    {actions.map((a) => (
                      <PressableFeedback
                        key={a.invoiceId}
                        accessibilityRole="button"
                        accessibilityLabel={t("mobile.ai.sheet.payInvoice", {
                          number: a.number,
                          amount: formatMoney(a.amountDue),
                        })}
                        accessibilityHint={t("mobile.ai.sheet.payInvoiceHint")}
                        onPress={() => {
                          onOpenChange(false);
                          router.push({ pathname: "/invoices/[id]", params: { id: a.invoiceId } });
                        }}
                        className="flex-row items-center gap-3 rounded-md border border-border bg-surface px-4 py-3"
                      >
                        <Icon as={CreditCard} size={18} color="muted" />
                        <Text className="flex-1 font-body-medium text-base text-foreground">
                          {t("mobile.ai.sheet.payInvoice", {
                            number: a.number,
                            amount: formatMoney(a.amountDue),
                          })}
                        </Text>
                      </PressableFeedback>
                    ))}
                  </View>
                ) : null}

                <View className="gap-2">
                  <Eyebrow>{t("mobile.ai.sheet.tryAsking")}</Eyebrow>
                  {prompts.map((p) => (
                    <PressableFeedback
                      key={p}
                      accessibilityRole="button"
                      accessibilityLabel={t("mobile.ai.sheet.promptLabel", { prompt: p })}
                      accessibilityState={{ selected: asked === p }}
                      onPress={() => ask(p)}
                      className="flex-row items-center gap-3 rounded-md border border-border bg-surface px-4 py-3"
                    >
                      <Icon as={MessageCircleQuestion} size={18} color="muted" />
                      <Text className="flex-1 font-body text-base text-foreground">{p}</Text>
                    </PressableFeedback>
                  ))}
                </View>

                <View className="flex-row items-end gap-2">
                  <TextField className="flex-1">
                    <Input
                      value={question}
                      onChangeText={setQuestion}
                      placeholder={t("mobile.ai.sheet.askPlaceholder")}
                      accessibilityLabel={t("mobile.ai.sheet.askLabel")}
                      returnKeyType="send"
                      onSubmitEditing={() => ask(question)}
                      className="font-body"
                    />
                  </TextField>
                  <Button
                    isIconOnly
                    accessibilityLabel={t("mobile.ai.sheet.send")}
                    isDisabled={!question.trim() || ai.state.status === "running"}
                    onPress={() => ask(question)}
                  >
                    <Icon as={Send} mirror size={18} />
                  </Button>
                </View>
                {/* Free text goes to the model as typed: say what must stay out (DPIA). */}
                <Text className="font-body text-xs text-muted">{t("mobile.ai.freeTextGuard")}</Text>
              </>
            )}

            <View className="gap-2">
              <Eyebrow>{t("mobile.ai.sheet.ableTo")}</Eyebrow>
              {can.map((c) => (
                <View key={c} className="flex-row items-start gap-2">
                  <View className="pt-0.5">
                    <Icon as={Check} size={14} color="muted" />
                  </View>
                  <Text className="flex-1 font-body text-sm text-foreground">{c}</Text>
                </View>
              ))}
              <Text className="pt-1 font-body text-xs text-muted">
                {t("mobile.ai.sheet.draftsNote")}
              </Text>
            </View>
          </View>
        </BottomSheet.Content>
      </BottomSheet.Portal>
    </BottomSheet>
  );
}
