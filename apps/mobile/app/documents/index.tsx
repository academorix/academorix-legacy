import type { QueueDocument, SignatureRequestView } from "@academorix/api";
import { useAttachDocumentFile, useMyDocuments } from "@academorix/api/react";
import type { DocumentReviewState, SignatureRequestStatus } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { FileSignature, FileText } from "lucide-react-native";
import { Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { pickFile } from "@/components/care/pick-file";
import { LinkRow, RowGroup } from "@/components/safety/link-row";
import { errorText } from "@/components/safety/labels";
import { Empty } from "@/components/ui/empty";
import { Pill, type Tone } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { shortDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";

/*
 * Documents & forms — families. Forms waiting for a signature first, then each child's
 * document records with their review state. A document the academy returned shows the
 * reason and "Upload a new copy" (the file stays on this device until storage exists).
 */
const STATE_TONE: Record<DocumentReviewState, Tone> = {
  pending: "info",
  verified: "success",
  rejected: "warning",
};

const REVIEW_LABEL: Record<DocumentReviewState, AcademorixMessageKey> = {
  pending: "mobile.documents.review.pending",
  verified: "mobile.documents.review.verified",
  rejected: "mobile.documents.review.rejected",
};

const SIGNATURE_LABEL: Record<SignatureRequestStatus, AcademorixMessageKey> = {
  pending: "mobile.documents.signature.pending",
  signed: "mobile.documents.signature.signed",
  declined: "mobile.labels.state.declined",
  expired: "mobile.labels.state.expired",
  cancelled: "mobile.labels.state.cancelled",
};

export default function FamilyDocuments() {
  const { t } = useI18n();
  const q = useMyDocuments();
  return (
    <Screen onRefresh={() => q.refetch()}>
      <QueryState query={q}>
        {(d) => (
          <>
            <Section title={t("mobile.documents.formsToSign")}>
              {d.signatures.length ? (
                <RowGroup>
                  {d.signatures.map((s, i) => (
                    <SignatureRow key={s.id} s={s} first={i === 0} />
                  ))}
                </RowGroup>
              ) : (
                <Empty compact pictogram="report" title={t("mobile.empty.signatures")} />
              )}
            </Section>
            {d.children.map((c) => (
              <Section key={c.athleteId} title={c.name}>
                {c.documents.length ? (
                  <View className="gap-2">
                    {c.documents.map((doc) => (
                      <DocumentCard key={doc.id} doc={doc} />
                    ))}
                  </View>
                ) : (
                  <Empty
                    icon={FileText}
                    title={t("mobile.documents.noDocs.title")}
                    description={t("mobile.documents.noDocs.description")}
                  />
                )}
              </Section>
            ))}
          </>
        )}
      </QueryState>
    </Screen>
  );
}

function SignatureRow({ s, first }: { s: SignatureRequestView; first: boolean }) {
  const { t } = useI18n();
  const status = s.effectiveStatus;
  return (
    <LinkRow
      first={first}
      icon={FileSignature}
      title={s.templateTitle}
      detail={
        s.dueOn && status === "pending"
          ? t("mobile.documents.sigDetailDue", {
              athlete: s.athleteName,
              status: t(SIGNATURE_LABEL[status]),
              date: shortDate(s.dueOn),
            })
          : t("mobile.documents.sigDetail", {
              athlete: s.athleteName,
              status: t(SIGNATURE_LABEL[status]),
            })
      }
      trailing={
        status === "pending" ? (
          <Pill label={t("mobile.documents.sign")} tone="accent" icon={null} />
        ) : null
      }
      onPress={() => router.push(`/documents/sign/${s.id}`)}
    />
  );
}

function DocumentCard({ doc }: { doc: QueueDocument }) {
  const { t } = useI18n();
  const attach = useAttachDocumentFile();
  const { toast } = useToast();
  const upload = async () => {
    try {
      const file = await pickFile();
      if (!file) return;
      await attach.mutateAsync({ documentId: doc.id, file });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({
        label: t("mobile.documents.sent"),
        description: t("mobile.documents.sentDesc"),
      });
    } catch (e) {
      toast.show({
        variant: "danger",
        label: t("mobile.documents.notUploaded"),
        description: errorText(t, e),
      });
    }
  };
  return (
    <Card className="gap-2">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="flex-1 font-body-semibold text-base text-foreground">
          {doc.label ?? doc.typeLabel}
        </Text>
        <Pill label={t(REVIEW_LABEL[doc.state])} tone={STATE_TONE[doc.state]} />
      </View>
      <Text className="font-body text-sm text-muted">
        {doc.numberMasked ? `${doc.numberMasked} · ` : ""}
        {doc.expiresOn
          ? t("mobile.documents.expires", { date: shortDate(doc.expiresOn) })
          : t("mobile.documents.noExpiry")}
        {doc.status !== "valid"
          ? ` · ${doc.status === "expired" ? t("mobile.labels.state.expired") : t("mobile.documents.expiringSoon")}`
          : ""}
        {doc.file ? ` · ${doc.file.name}` : ""}
      </Text>
      {doc.state === "rejected" && doc.rejection ? (
        <View className="gap-2 rounded-md bg-warning-soft p-3">
          <Text className="font-body text-sm text-foreground">
            <Text className="font-body-semibold">{t("mobile.documents.returned")} </Text>
            {doc.rejection.reason}
          </Text>
          <Button
            size="sm"
            isDisabled={attach.isPending}
            onPress={() => void upload()}
            accessibilityLabel={t("mobile.documents.uploadCopyA11y", {
              name: doc.label ?? doc.typeLabel,
            })}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.documents.uploadCopy")}
            </Button.Label>
          </Button>
        </View>
      ) : null}
    </Card>
  );
}
