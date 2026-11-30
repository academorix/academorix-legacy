import {
  isApiError,
  isUploadsUnavailable,
  ocrDocumentFill,
  ocrKindForDocument,
  type FileRef,
} from "@academorix/api";
import {
  useAddDocument,
  useAthlete,
  useAttachDocumentFile,
  useFileUpload,
  useReplaceDocument,
} from "@academorix/api/react";
import {
  defaultDocumentType,
  DOCUMENT_TYPES,
  offeredDocumentTypes,
  toIsoDate,
  validateDocumentDraft,
  type DocumentType,
  type Id,
} from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { DOCUMENT_TYPE_OPTIONS } from "@/src/components/athlete-profile/labels";
import { OcrRead } from "@/src/components/shared/ocr-read";
import { PhotoField } from "@/src/components/shared/photo-field";
import { discardLocal, rememberPendingUpload } from "@/src/functions/media.function";
import { uploadSourceFromUri } from "@/src/functions/upload-source.function";
import { replacementNotInDate } from "@/src/components/care/document-new-model";
import { ChoiceChip } from "@/src/components/commerce/choice-chip";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { FormScreen } from "@/src/components/ui/form-screen";
import { Title } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";
import { useModuleOn } from "@/src/functions/modules.function";
import { useHiddenDocumentTypes } from "@/src/hooks/use-hidden-document-types";
import { validationMessage } from "@/src/functions/validation-messages.function";
import { FormError, FormField } from "@/src/components/ui/form-field";

/**
 * Add a document record for a child (family) — type, number, issue and expiry dates. The
 * record is what the academy checks eligibility against. An optional photo of the document is
 * uploaded through the files service (virus-scanned, private) and attached to the record once
 * it is saved; if that step fails the record stands and the photo stays on this phone.
 * A native formSheet route (HeroUI sheets render beneath pushed screens).
 *
 * With `replaces` (an expired / expiring / rejected record), it sends a new copy instead: the
 * old record is archived and kept in the history, and the new one must be in date (row 2.62).
 */
export default function NewDocument() {
  const { t } = useI18n();
  const {
    athleteId,
    replaces,
    type: replacedType,
  } = useLocalSearchParams<{
    athleteId: Id<"athlete">;
    replaces?: Id<"document">;
    type?: DocumentType;
  }>();
  const athlete = useAthlete(athleteId);
  const add = useAddDocument();
  const replace = useReplaceDocument();
  const upload = useFileUpload({ purpose: "document" });
  const attach = useAttachDocumentFile();
  const [uploading, setUploading] = useState(false);
  const pending = add.isPending || replace.isPending || uploading;
  const { toast } = useToast();
  // Identity documents only while that module is on (owner decision P-2: off for pilot
  // academies); a copy replacing one keeps its type.
  const identityOn = useModuleOn("identityDocuments");
  const keptType = replacedType && replacedType in DOCUMENT_TYPES ? replacedType : null;
  // Types the academy hides (`documents.hiddenTypes`) are left out too; a replaced copy keeps its own.
  const hiddenTypes = useHiddenDocumentTypes();
  const offered = offeredDocumentTypes(identityOn, hiddenTypes);
  const typeOptions = DOCUMENT_TYPE_OPTIONS.filter(
    (o) => offered.includes(o.type) || o.type === keptType,
  );
  const [type, setType] = useState<DocumentType>(keptType ?? defaultDocumentType(offered));
  const [label, setLabel] = useState("");
  const [number, setNumber] = useState("");
  const [issuedOn, setIssuedOn] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [scan, setScan] = useState<string | null>(null);
  // The photo once uploaded to be read (row 12.13): attached on save instead of uploading again.
  const [uploaded, setUploaded] = useState<FileRef | null>(null);
  const ocrKind = ocrKindForDocument(type);

  const draft = {
    type,
    label: label.trim() || null,
    number: number.trim() || null,
    issuedOn: issuedOn.trim() || null,
    expiresOn: expiresOn.trim() || null,
  };
  // The day the sheet opened: the bound for issue and expiry dates.
  const [todayIso] = useState(() => toIsoDate(new Date()));
  const expires = DOCUMENT_TYPES[type].expires;
  const problem =
    validationMessage(t, validateDocumentDraft(draft, todayIso)) ??
    (replacementNotInDate(replaces, expires, draft.expiresOn, todayIso)
      ? t("mobile.documents.replace.inDate")
      : null);
  const showProblem = submitted ? (problem ?? serverError) : null;
  const firstName = athlete.data?.athlete.firstName ?? t("mobile.documents.new.childFallback");

  /**
   * Upload the photo and attach it to the saved record: "failed" when either step failed,
   * "unavailable" when this environment can't scan uploads yet (ACA-2192).
   */
  const attachScan = async (
    documentId: Id<"document">,
    uri: string,
  ): Promise<"ok" | "failed" | "unavailable"> => {
    setUploading(true);
    try {
      const file = uploaded ?? (await upload.upload(await uploadSourceFromUri(uri, type)));
      await attach.mutateAsync({ documentId, file });
      discardLocal(uri);
      return "ok";
    } catch (e) {
      return isUploadsUnavailable(e) ? "unavailable" : "failed";
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    setSubmitted(true);
    setServerError(null);
    if (problem) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    try {
      const doc = replaces
        ? await replace.mutateAsync({ documentId: replaces, ...draft })
        : await add.mutateAsync({ athleteId, ...draft });
      const attached = scan ? await attachScan(doc.id, scan) : "ok";
      if (scan && attached !== "ok") {
        // The record is saved; keep the photo on the phone, indexed by its record, for a retry.
        rememberPendingUpload(`document:${doc.id}`, scan);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        toast.show(
          attached === "unavailable"
            ? { variant: "warning", label: t("error.code.files_scanning_unavailable") }
            : {
                variant: "warning",
                label: t("mobile.documents.new.scanFailed"),
                description: t("mobile.documents.new.scanFailedDesc"),
              },
        );
        router.back();
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({
        variant: "success",
        label: t(replaces ? "mobile.documents.replace.done" : "mobile.documents.new.added"),
        description: t(
          replaces ? "mobile.documents.replace.doneDesc" : "mobile.documents.new.addedDesc",
        ),
      });
      router.back();
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setServerError(isApiError(e) ? e.message : t("mobile.auth.error.generic"));
    }
  };

  return (
    <FormScreen testID="documentNew.root">
      <View className="gap-1">
        <Title>
          {t(replaces ? "mobile.documents.replace.title" : "mobile.documents.new.title")}
        </Title>
        <Text className="font-body text-sm text-muted">
          {t("mobile.documents.new.forChild", { name: firstName })}
        </Text>
      </View>

      <View className="gap-2">
        <Text className="font-body-semibold text-sm text-foreground">
          {t("mobile.documents.new.type")}
        </Text>
        <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
          {typeOptions.map((o) => (
            <ChoiceChip
              key={o.type}
              testID={`documentNew.type.${o.type}`}
              label={t(o.labelKey)}
              selected={type === o.type}
              onPress={() => setType(o.type)}
            />
          ))}
        </View>
      </View>

      {type === "other" ? (
        <FormField
          label={t("mobile.documents.new.name")}
          required
          testID="documentNew.name"
          value={label}
          onChangeText={setLabel}
          placeholder={t("mobile.documents.new.namePlaceholder")}
          inputProps={{ maxLength: 60 }}
        />
      ) : null}

      <FormField
        label={t("mobile.documents.new.number")}
        description={t("mobile.documents.new.numberHint")}
        testID="documentNew.number"
        value={number}
        onChangeText={setNumber}
        placeholder={t("mobile.documents.new.optional")}
        inputProps={{ autoCapitalize: "characters", autoCorrect: false, maxLength: 40 }}
      />

      <View className="flex-row gap-3">
        <FormField
          label={t("mobile.documents.new.issued")}
          className="flex-1"
          testID="documentNew.issued"
          value={issuedOn}
          onChangeText={setIssuedOn}
          placeholder={t("mobile.documents.new.datePlaceholder")}
          inputProps={{ keyboardType: "numbers-and-punctuation", maxLength: 10 }}
        />
        <FormField
          label={t("mobile.documents.new.expires")}
          className="flex-1"
          required={expires}
          testID="documentNew.expires"
          value={expiresOn}
          onChangeText={setExpiresOn}
          placeholder={
            expires ? t("mobile.documents.new.datePlaceholder") : t("mobile.documents.new.optional")
          }
          inputProps={{ keyboardType: "numbers-and-punctuation", maxLength: 10 }}
        />
      </View>

      {showProblem ? <FormError>{showProblem}</FormError> : null}

      <View testID="documentNew.photo">
        <PhotoField
          purpose="document"
          label={t("mobile.documents.new.photo")}
          value={scan}
          onChange={(uri) => {
            setScan(uri);
            setUploaded(null);
          }}
          hint={t("mobile.documents.new.photoHint")}
        />
      </View>

      {scan && ocrKind ? (
        <OcrRead
          key={`${scan}:${ocrKind}`}
          uri={scan}
          kind={ocrKind}
          baseName={type}
          onUploaded={setUploaded}
          onApply={(job) => {
            // Only what was read; the person checks the fields above before saving.
            const fill = ocrDocumentFill(job, todayIso);
            if (fill.number) setNumber(fill.number);
            if (fill.issuedOn) setIssuedOn(fill.issuedOn);
            if (fill.expiresOn) setExpiresOn(fill.expiresOn);
          }}
        />
      ) : null}

      <Button
        testID="documentNew.save"
        size="lg"
        isDisabled={pending}
        onPress={() => void save()}
        accessibilityLabel={t("mobile.documents.new.save")}
      >
        {pending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {uploading
            ? t("mobile.documents.new.uploading")
            : pending
              ? t("mobile.documents.new.saving")
              : t("mobile.documents.new.save")}
        </Button.Label>
      </Button>
    </FormScreen>
  );
}
