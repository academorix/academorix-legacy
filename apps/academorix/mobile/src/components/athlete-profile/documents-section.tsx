import type { DocumentView } from "@academorix/api";
import { useAttachDocumentFile, useFileUpload } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { FileText, Plus, RefreshCw, Upload } from "lucide-react-native";
import { Fragment, useState } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Card, Section } from "@/src/components/ui/section";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { memberText } from "@/src/functions/member-text.function";
import { shortDate } from "@/src/functions/format.function";
import { forgetPendingUpload, pendingUploadFor } from "@/src/functions/media.function";
import { useToast } from "@/src/functions/toast.function";
import { uploadSourceFromUri } from "@/src/functions/upload-source.function";
import { uploadsUnavailableText } from "@/src/functions/uploads-unavailable.function";

import { DOCUMENT_STATUS, documentStatusLabel } from "./labels";
import { Empty } from "@/src/components/ui/empty";
import { useI18n } from "@/src/components/i18n/i18n";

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
              <DocumentRow doc={d} canReplace={canAdd} />
            </Fragment>
          ))}
        </Card>
      ) : (
        <Card>
          <Empty
            compact
            icon={FileText}
            title={t("mobile.empty.documentsOnFile")}
            description={t("mobile.family.state.documentsEmptyBody")}
          />
        </Card>
      )}
      {canAdd ? (
        <Button
          testID={`player.documents.add.${athleteId}`}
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

function DocumentRow({ doc, canReplace }: { doc: DocumentView; canReplace: boolean }) {
  const { t } = useI18n();
  // A new copy for an expired / expiring / returned record; the old one stays in the history.
  const replaceable =
    canReplace && !doc.archivedAt && (doc.status !== "valid" || Boolean(doc.rejection));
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
    <View className={replaceable ? "pb-3" : undefined}>
      <DocumentRowBody
        doc={doc}
        title={title}
        shown={doc.label ? `${doc.typeLabel} · ${memberText(doc.label)}` : doc.typeLabel}
        meta={meta}
        statusLabel={statusLabel}
      />
      <RetryScan doc={doc} title={title} />
      {replaceable ? (
        <Button
          testID={`player.documents.replace.${doc.id}`}
          className="mx-4 min-h-11 self-start"
          size="sm"
          variant="secondary"
          onPress={() =>
            router.push({
              pathname: "/documents/new",
              params: { athleteId: doc.athleteId, replaces: doc.id, type: doc.type },
            })
          }
          accessibilityLabel={t("mobile.athleteProfile.documents.replaceFor", { title })}
        >
          <Icon as={RefreshCw} size={14} color="foreground" />
          <Button.Label className="font-body-semibold">
            {t("mobile.athleteProfile.documents.replace")}
          </Button.Label>
        </Button>
      ) : null}
    </View>
  );
}

function DocumentRowBody({
  doc,
  title,
  shown,
  meta,
  statusLabel,
}: {
  doc: DocumentView;
  title: string;
  /** The title as drawn (the member's label isolated); `title` stays for the spoken label. */
  shown: string;
  meta: string;
  statusLabel: string;
}) {
  const { t } = useI18n();
  const status = DOCUMENT_STATUS[doc.status];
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
        <Text className="font-body-semibold text-base text-foreground">{shown}</Text>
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

/**
 * A photo that failed to upload when the record was saved stays on the phone (`documents/new`);
 * this sends it again and attaches it to the record, then drops the local copy.
 */
function RetryScan({ doc, title }: { doc: DocumentView; title: string }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const key = `document:${doc.id}`;
  const [uri, setUri] = useState(() => pendingUploadFor(key));
  const upload = useFileUpload({ purpose: "document" });
  const attach = useAttachDocumentFile();
  const [busy, setBusy] = useState(false);
  const online = useIsOnline();
  if (!uri || doc.archivedAt) return null;
  const retry = async () => {
    setBusy(true);
    try {
      const file = await upload.upload(await uploadSourceFromUri(uri, doc.type));
      await attach.mutateAsync({ documentId: doc.id, file });
      forgetPendingUpload(key);
      setUri(null);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: t("mobile.athleteProfile.documents.retryScanDone") });
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      // No scanner here (ACA-2192): the photo stays on the phone for a later retry; say why.
      const unavailable = uploadsUnavailableText(t, e);
      toast.show(
        unavailable
          ? { variant: "warning", label: unavailable }
          : {
              variant: "warning",
              label: t("mobile.documents.new.scanFailed"),
              description: t("mobile.documents.new.scanFailedDesc"),
            },
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button
        testID={`player.documents.retryScan.${doc.id}`}
        className="mx-4 mb-3 min-h-11 self-start"
        size="sm"
        variant="secondary"
        isDisabled={busy || !online}
        onPress={() => void retry()}
        accessibilityLabel={t("mobile.athleteProfile.documents.retryScanFor", { title })}
      >
        <Icon as={Upload} size={14} color="foreground" />
        <Button.Label className="font-body-semibold">
          {busy
            ? t("mobile.documents.new.uploading")
            : t("mobile.athleteProfile.documents.retryScan")}
        </Button.Label>
      </Button>
      {online ? null : (
        <Text
          testID={`player.documents.retryScan.${doc.id}.offline`}
          className="-mt-2 mx-4 mb-3 font-body text-xs text-muted"
        >
          {t("mobile.offline.needsConnection")}
        </Text>
      )}
    </>
  );
}
