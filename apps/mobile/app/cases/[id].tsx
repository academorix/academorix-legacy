import type { CaseView } from "@academorix/api";
import { useReplyToCase, useResolutionCase } from "@academorix/api/react";
import { CASE_CATEGORY_LABELS, formatMoney, type CaseId } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button, TextArea, useToast } from "heroui-native";
import { CircleCheck, Clock, ShoppingBag } from "lucide-react-native";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Text, View } from "react-native";

import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { CASE_STATUS } from "@/components/commerce/labels";
import { NavRow } from "@/components/commerce/rows";
import { Callout } from "@/components/safety/callout";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { Heading } from "@/components/ui/typography";
import { shortDate, time } from "@/lib/format";
import { useSignedIn } from "@/lib/session";

const OUTCOME: Record<NonNullable<CaseView["outcome"]>["kind"], string> = {
  credit: "Wallet credit",
  refund: "Refund",
  no_action: "No change needed",
  other: "Outcome",
};

const when = (iso: string) => `${shortDate(iso)}, ${time(iso)}`;

/**
 * One help request: status, when we aim to reply (SLA), the outcome, and the conversation.
 * Internal staff notes never reach the family (the server strips them).
 */
export default function CaseDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useResolutionCase((id ?? null) as CaseId | null);
  return (
    <>
      <Stack.Screen options={{ title: q.data ? q.data.number : "Request" }} />
      <QueryState query={q}>{(c) => <CaseBody c={c} onRefresh={() => q.refetch()} />}</QueryState>
    </>
  );
}

function CaseBody({ c, onRefresh }: { c: CaseView; onRefresh: () => Promise<unknown> }) {
  const { me } = useSignedIn();
  const reply = useReplyToCase();
  const { toast } = useToast();
  const [body, setBody] = useState("");
  const st = CASE_STATUS[c.status];
  const finished = c.status === "resolved" || c.status === "closed";
  const canReply = c.status !== "closed";

  const send = async () => {
    const text = body.trim();
    if (!text) return;
    try {
      await reply.mutateAsync({ caseId: c.id, body: text });
      setBody("");
      toastSuccess(toast, "Message sent");
    } catch (e) {
      toastFailure(toast, "Couldn't send your message", e);
    }
  };

  const thread = [
    {
      key: "opening",
      mine: c.payer.userId === me.user.id,
      byName: c.payer.name,
      at: c.openedAt,
      body: c.description,
    },
    ...c.notes.map((n, i) => ({
      key: `${n.at}-${i}`,
      mine: n.byUserId === me.user.id,
      byName: n.byName,
      at: n.at,
      body: n.body,
    })),
  ];

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={Platform.OS === "ios" ? 100 : 0}
      className="flex-1 bg-background"
    >
      <Screen onRefresh={onRefresh} keyboardShouldPersistTaps="handled">
        <Card className="gap-3">
          <View className="flex-row items-start justify-between gap-3">
            <Heading className="flex-1 text-lg">{c.subject}</Heading>
            <Pill label={st.label} tone={st.tone} />
          </View>
          <Text className="font-body text-xs text-muted">
            {[CASE_CATEGORY_LABELS[c.category], c.athleteName, `Opened ${shortDate(c.openedAt)}`]
              .filter(Boolean)
              .join(" · ")}
          </Text>
          {c.assigneeName ? (
            <Text className="font-body text-xs text-muted">With {c.assigneeName}</Text>
          ) : null}
        </Card>

        {!finished ? (
          <Callout
            tone={c.sla.breached ? "warning" : c.status === "awaiting_family" ? "warning" : "info"}
            title={
              c.status === "awaiting_family"
                ? "The academy is waiting for your reply"
                : c.sla.breached
                  ? "We're running late — sorry"
                  : `We aim to reply by ${when(c.sla.dueAt)}`
            }
            icon={Clock}
          >
            {c.status === "awaiting_family"
              ? "Answer below so they can finish sorting this out."
              : c.sla.breached
                ? `We aimed to reply by ${when(c.sla.dueAt)}. Someone will be with you shortly.`
                : "You'll get a notification when someone replies."}
          </Callout>
        ) : null}

        {c.outcome ? (
          <Callout tone="success" title={OUTCOME[c.outcome.kind]} icon={CircleCheck}>
            {`${c.outcome.amount ? `${formatMoney(c.outcome.amount)} · ` : ""}${c.outcome.summary}`}
          </Callout>
        ) : null}

        {c.orderId ? (
          <Card className="p-0">
            <NavRow
              icon={ShoppingBag}
              title={c.orderNumber ? `Order ${c.orderNumber}` : "Related order"}
              onPress={() => router.push({ pathname: "/orders/[id]", params: { id: c.orderId! } })}
            />
          </Card>
        ) : null}

        <Section title="Conversation">
          <View className="gap-3" accessibilityRole="list">
            {thread.map((m) => (
              <View
                key={m.key}
                accessible
                accessibilityLabel={`${m.mine ? "You" : m.byName}, ${when(m.at)}: ${m.body}`}
                className={`max-w-[85%] gap-1 rounded-md border p-3 ${
                  m.mine
                    ? "self-end border-border bg-surface-secondary"
                    : "self-start border-border bg-surface"
                }`}
              >
                <Text className="font-body-semibold text-xs text-muted">
                  {m.mine ? "You" : m.byName} · {when(m.at)}
                </Text>
                <Text className="font-body text-sm text-foreground">{m.body}</Text>
              </View>
            ))}
          </View>
        </Section>

        {canReply ? (
          <View className="gap-2">
            <TextArea
              value={body}
              onChangeText={setBody}
              placeholder={finished ? "Still need help? Write a reply" : "Write a reply"}
              accessibilityLabel="Reply"
              numberOfLines={3}
              maxLength={2000}
            />
            <Button
              isDisabled={!body.trim() || reply.isPending}
              onPress={() => void send()}
              accessibilityLabel="Send reply"
            >
              {reply.isPending ? <ButtonSpinner /> : null}
              <Button.Label className="font-body-semibold">
                {reply.isPending ? "Sending…" : "Send"}
              </Button.Label>
            </Button>
          </View>
        ) : (
          <Text className="px-1 font-body text-sm text-muted">
            This request is closed. Need more help? Start a new one from Get help.
          </Text>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}
