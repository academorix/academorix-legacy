import type { CaseView } from "@academorix/api";
import { useFileUpload, useReplyToCase, useResolutionCase } from "@academorix/api/react";
import { formatMoney, type CaseId } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button, TextArea } from "heroui-native";
import { ChevronRight, CircleCheck, Clock, ShoppingBag } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { CASE_STATUS } from "@/src/components/commerce/labels";
import { Callout } from "@/src/components/safety/callout";
import { CaseMessage } from "@/src/components/safety/case-message";
import { PhotoField } from "@/src/components/shared/photo-field";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { FormScreen } from "@/src/components/ui/form-screen";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import { QueryState } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { Heading } from "@/src/components/ui/typography";
import { shortDate, time } from "@/src/functions/format.function";
import { useSignedIn } from "@/src/components/session/session";
import { useI18n } from "@/src/components/i18n/i18n";
import { CASE_CATEGORY_KEY } from "@/src/functions/link-case-labels.function";
import { discardLocal, isLocalUri } from "@/src/functions/media.function";
import { uploadSourceFromUri } from "@/src/functions/upload-source.function";
import { optionalUpload } from "@/src/functions/uploads-unavailable.function";
import type { AcademorixMessageKey } from "@/src/types/message.type";

const OUTCOME: Record<NonNullable<CaseView["outcome"]>["kind"], AcademorixMessageKey> = {
  credit: "mobile.cases.outcome.credit",
  refund: "mobile.cases.outcome.refund",
  no_action: "mobile.cases.outcome.no_action",
  other: "mobile.cases.outcome.other",
};

const when = (iso: string) => `${shortDate(iso)}, ${time(iso)}`;

/**
 * One help request: status, when we aim to reply (SLA), the outcome, and the conversation.
 * Internal staff notes never reach the family (the server strips them).
 */
export default function CaseDetail() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useResolutionCase((id ?? null) as CaseId | null);
  return (
    <>
      <Stack.Screen options={{ title: q.data ? q.data.number : t("mobile.header.request") }} />
      <QueryState query={q} title={t("mobile.queryState.title.case")}>
        {(c) => <CaseBody c={c} onRefresh={() => q.refetch()} />}
      </QueryState>
    </>
  );
}

function CaseBody({ c, onRefresh }: { c: CaseView; onRefresh: () => Promise<unknown> }) {
  const { t } = useI18n();
  const { me } = useSignedIn();
  const reply = useReplyToCase();
  const upload = useFileUpload({ purpose: "commerce_attachment" });
  const { toast } = useToast();
  const [body, setBody] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const pending = reply.isPending || uploading;
  const st = CASE_STATUS[c.status];
  const finished = c.status === "resolved" || c.status === "closed";
  const canReply = c.status !== "closed";

  const send = async () => {
    const text = body.trim();
    if (!text) return;
    try {
      let fileId = photo;
      if (isLocalUri(fileId)) {
        setUploading(true);
        try {
          const local = fileId;
          // No scanner here (ACA-2192): the reply still goes, without the photo; say why.
          fileId =
            (
              await optionalUpload(
                async () => upload.upload(await uploadSourceFromUri(local, "request-photo")),
                () =>
                  toast.show({
                    variant: "warning",
                    label: t("error.code.files_scanning_unavailable"),
                  }),
              )
            )?.id ?? null;
          // A retry after a failed send reuses the upload.
          discardLocal(photo);
          setPhoto(fileId);
        } finally {
          setUploading(false);
        }
      }
      await reply.mutateAsync({
        caseId: c.id,
        body: text,
        ...(fileId ? { fileIds: [fileId] } : {}),
      });
      setBody("");
      setPhoto(null);
      toastSuccess(toast, t("mobile.cases.detail.sent"));
    } catch (e) {
      toastFailure(toast, t("mobile.cases.detail.sendFailed"), e);
    }
  };

  const thread = [
    {
      key: "opening",
      mine: c.payer.userId === me.user.id,
      fromFamily: true,
      byName: c.payer.name,
      byUserId: c.payer.userId as string | null,
      at: c.openedAt,
      body: c.description,
      fileIds: [] as readonly string[],
    },
    ...c.notes.map((n, i) => ({
      key: `${n.at}-${i}`,
      mine: n.byUserId === me.user.id,
      fromFamily: n.byUserId === c.payer.userId,
      byName: n.byName,
      byUserId: n.byUserId as string | null,
      at: n.at,
      body: n.body,
      fileIds: n.fileIds,
    })),
  ];

  return (
    <FormScreen
      body="screen"
      background
      keyboardOffset={100}
      testID="case.root"
      onRefresh={onRefresh}
    >
      <Card className="gap-3">
        <View className="flex-row items-start justify-between gap-3">
          <Heading className="flex-1 text-lg">{c.subject}</Heading>
          <Pill label={t(st.labelKey)} tone={st.tone} />
        </View>
        <Text className="font-body text-xs text-muted">
          {[
            t(CASE_CATEGORY_KEY[c.category]),
            c.athleteName,
            t("mobile.cases.detail.opened", { date: shortDate(c.openedAt) }),
          ]
            .filter(Boolean)
            .join(" · ")}
        </Text>
        {c.assigneeName ? (
          <Text className="font-body text-xs text-muted">
            {t("mobile.cases.detail.with", { name: c.assigneeName })}
          </Text>
        ) : null}
      </Card>

      {!finished ? (
        <Callout
          tone={c.sla.breached ? "warning" : c.status === "awaiting_family" ? "warning" : "info"}
          title={
            c.status === "awaiting_family"
              ? t("mobile.cases.detail.waitingTitle")
              : c.sla.breached
                ? t("mobile.cases.detail.lateTitle")
                : t("mobile.cases.detail.aimTitle", { when: when(c.sla.dueAt) })
          }
          icon={Clock}
        >
          {c.status === "awaiting_family"
            ? t("mobile.cases.detail.waitingBody")
            : c.sla.breached
              ? t("mobile.cases.detail.lateBody", { when: when(c.sla.dueAt) })
              : t("mobile.cases.detail.notifyBody")}
        </Callout>
      ) : null}

      {c.outcome ? (
        <Callout tone="success" title={t(OUTCOME[c.outcome.kind])} icon={CircleCheck}>
          {`${c.outcome.amount ? `${formatMoney(c.outcome.amount)} · ` : ""}${c.outcome.summary}`}
        </Callout>
      ) : null}

      {c.orderId ? (
        <PressableScale
          testID="case.order"
          accessibilityRole="button"
          accessibilityLabel={
            c.orderNumber
              ? t("mobile.cases.detail.order", { number: c.orderNumber })
              : t("mobile.cases.detail.relatedOrder")
          }
          onPress={() => router.push({ pathname: "/orders/[id]", params: { id: c.orderId! } })}
          className="min-h-14 flex-row items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3"
        >
          <Icon as={ShoppingBag} size={18} color="muted" />
          <Text className="flex-1 font-body-semibold text-base text-foreground">
            {c.orderNumber
              ? t("mobile.cases.detail.order", { number: c.orderNumber })
              : t("mobile.cases.detail.relatedOrder")}
          </Text>
          <Icon as={ChevronRight} mirror size={16} color="muted" />
        </PressableScale>
      ) : null}

      <Section title={t("mobile.cases.detail.conversation")}>
        <View className="gap-3" accessibilityRole="list">
          {thread.map((m) => (
            <CaseMessage
              key={m.key}
              testID={`case.message.${m.key}`}
              mine={m.mine}
              fromFamily={m.fromFamily}
              byName={m.byName}
              byUserId={m.byUserId}
              when={when(m.at)}
              body={m.body}
              fileIds={m.fileIds}
            />
          ))}
        </View>
      </Section>

      {canReply ? (
        <View className="gap-2">
          <TextArea
            testID="case.reply"
            value={body}
            onChangeText={setBody}
            placeholder={
              finished ? t("mobile.cases.detail.replyFinished") : t("mobile.cases.detail.reply")
            }
            accessibilityLabel={t("mobile.cases.detail.replyA11y")}
            numberOfLines={3}
            maxLength={2000}
          />
          <PhotoField
            purpose="document"
            label={t("mobile.cases.detail.photo")}
            value={photo}
            onChange={setPhoto}
            hint={t("mobile.cases.detail.photoHint")}
          />
          <Button
            testID="case.send"
            isDisabled={!body.trim() || pending}
            onPress={() => void send()}
            accessibilityLabel={t("mobile.cases.detail.sendA11y")}
          >
            {pending ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">
              {pending ? t("mobile.cases.detail.sending") : t("mobile.cases.detail.send")}
            </Button.Label>
          </Button>
        </View>
      ) : (
        <Text className="px-1 font-body text-sm text-muted">{t("mobile.cases.detail.closed")}</Text>
      )}
    </FormScreen>
  );
}
