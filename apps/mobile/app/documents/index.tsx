import type { QueueDocument, SignatureRequestView } from "@academorix/api";
import { useAttachDocumentFile, useMyDocuments } from "@academorix/api/react";
import {
  REVIEW_STATE_LABELS,
  SIGNATURE_STATUS_LABELS,
  type DocumentReviewState,
} from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { Button, useToast } from "heroui-native";
import { FileSignature, FileText } from "lucide-react-native";
import { Text, View } from "react-native";

import { pickFile } from "@/components/care/pick-file";
import { LinkRow, RowGroup } from "@/components/safety/link-row";
import { errorText } from "@/components/safety/labels";
import { Empty } from "@/components/ui/empty";
import { Pill, type Tone } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { shortDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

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

export default function FamilyDocuments() {
  const { t } = useI18n();
  const q = useMyDocuments();
  return (
    <Screen onRefresh={() => q.refetch()}>
      <QueryState query={q}>
        {(d) => (
          <>
            <Section title="Forms to sign">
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
                    title="No documents yet"
                    description="Add one from the child's profile."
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
  const status = s.effectiveStatus;
  return (
    <LinkRow
      first={first}
      icon={FileSignature}
      title={s.templateTitle}
      detail={`${s.athleteName} · ${SIGNATURE_STATUS_LABELS[status]}${s.dueOn && status === "pending" ? ` · by ${shortDate(s.dueOn)}` : ""}`}
      trailing={status === "pending" ? <Pill label="Sign" tone="accent" icon={null} /> : null}
      onPress={() => router.push(`/documents/sign/${s.id}`)}
    />
  );
}

function DocumentCard({ doc }: { doc: QueueDocument }) {
  const attach = useAttachDocumentFile();
  const { toast } = useToast();
  const upload = async () => {
    try {
      const file = await pickFile();
      if (!file) return;
      await attach.mutateAsync({ documentId: doc.id, file });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ label: "Sent for review", description: "The academy will check the new copy." });
    } catch (e) {
      toast.show({ variant: "danger", label: "Not uploaded", description: errorText(e) });
    }
  };
  return (
    <Card className="gap-2">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="flex-1 font-body-semibold text-base text-foreground">
          {doc.label ?? doc.typeLabel}
        </Text>
        <Pill label={REVIEW_STATE_LABELS[doc.state]} tone={STATE_TONE[doc.state]} />
      </View>
      <Text className="font-body text-sm text-muted">
        {doc.numberMasked ? `${doc.numberMasked} · ` : ""}
        {doc.expiresOn ? `Expires ${shortDate(doc.expiresOn)}` : "No expiry"}
        {doc.status !== "valid"
          ? ` · ${doc.status === "expired" ? "Expired" : "Expiring soon"}`
          : ""}
        {doc.file ? ` · ${doc.file.name}` : ""}
      </Text>
      {doc.state === "rejected" && doc.rejection ? (
        <View className="gap-2 rounded-md bg-warning-soft p-3">
          <Text className="font-body text-sm text-foreground">
            <Text className="font-body-semibold">Returned: </Text>
            {doc.rejection.reason}
          </Text>
          <Button
            size="sm"
            isDisabled={attach.isPending}
            onPress={() => void upload()}
            accessibilityLabel={`Upload a new copy of ${doc.label ?? doc.typeLabel}`}
          >
            <Button.Label className="font-body-semibold">Upload a new copy</Button.Label>
          </Button>
        </View>
      ) : null}
    </Card>
  );
}
