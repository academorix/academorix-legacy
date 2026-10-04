import type { DocumentView } from "@academorix/api";
import type { Id } from "@academorix/domain";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { FileText, Plus } from "lucide-react-native";
import { Fragment } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Card, Section } from "@/components/ui/section";
import { shortDate } from "@/lib/format";

import { DOCUMENT_STATUS, documentStatusLabel } from "./labels";
import { Empty } from "@/components/ui/empty";
import { useI18n } from "@/lib/i18n";

/**
 * Document records with expiry status (valid / expiring ≤ 30 days / expired — icon + word).
 * Numbers arrive masked from the server. `canAdd` (the server's answer) shows "Add document",
 * which is the screen's one volt action when `primary`.
 */
export function DocumentsSection({
  athleteId,
  firstName,
  documents,
  canAdd,
  primary = false,
}: {
  athleteId: Id<"athlete">;
  firstName: string;
  documents: readonly DocumentView[];
  canAdd: boolean;
  primary?: boolean;
}) {
  const { t } = useI18n();
  return (
    <Section title={t("common.onb.category.documents")} pictogram="report">
      {documents.length ? (
        <Card className="p-0">
          {documents.map((d, i) => (
            <Fragment key={d.id}>
              {i > 0 ? <View className="mx-4 h-px bg-border" /> : null}
              <DocumentRow doc={d} />
            </Fragment>
          ))}
        </Card>
      ) : (
        <Card>
          <Empty compact icon={FileText} title={t("mobile.empty.documentsOnFile")} />
        </Card>
      )}
      {canAdd ? (
        <Button
          variant={primary ? "primary" : "secondary"}
          onPress={() => router.push({ pathname: "/documents/new", params: { athleteId } })}
          accessibilityLabel={t("mobile.athleteProfile.documents.addFor", { name: firstName })}
        >
          <Icon as={Plus} size={16} color={primary ? "accent-foreground" : "foreground"} />
          <Button.Label className="font-body-semibold">
            {t("mobile.header.addDocument")}
          </Button.Label>
        </Button>
      ) : null}
    </Section>
  );
}

function DocumentRow({ doc }: { doc: DocumentView }) {
  const { t } = useI18n();
  const status = DOCUMENT_STATUS[doc.status];
  const statusLabel = documentStatusLabel(t, doc.status, doc.daysToExpiry);
  const title = doc.label ? `${doc.typeLabel} · ${doc.label}` : doc.typeLabel;
  const meta = [
    doc.numberMasked,
    doc.expiresOn
      ? t(doc.status === "expired" ? "mobile.wallet.expiredOn" : "mobile.wallet.expiresOnShort", {
          date: shortDate(doc.expiresOn),
        })
      : t("mobile.athleteProfile.documents.noExpiry"),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <View
      accessible
      accessibilityLabel={t("mobile.athleteProfile.documents.rowLabel", {
        title,
        meta,
        status: statusLabel,
        verified: doc.verifiedAt
          ? t("mobile.athleteProfile.documents.verified")
          : t("mobile.athleteProfile.documents.notVerified"),
      })}
      className="flex-row items-center gap-3 px-4 py-3"
    >
      <View className="flex-1 gap-0.5">
        <Text className="font-body-semibold text-base text-foreground">{title}</Text>
        <Text className="font-body text-xs text-muted">{meta}</Text>
        {doc.verifiedAt ? null : (
          <Text className="font-body text-xs text-muted">
            {t("mobile.athleteProfile.documents.waiting")}
          </Text>
        )}
      </View>
      <Pill label={statusLabel} tone={status.tone} />
    </View>
  );
}
