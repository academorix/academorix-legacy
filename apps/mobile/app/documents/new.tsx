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
  DOCUMENT_TYPES,
  isIdentityDocumentType,
  toIsoDate,
  validateDocumentDraft,
  type DocumentType,
  type Id,
} from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router, useLocalSearchParams } from "expo-router";
import { Button, Description, FieldError, Input, Label, TextField } from "heroui-native";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { DOCUMENT_TYPE_OPTIONS } from "@/components/athlete-profile/labels";
import { OcrRead } from "@/components/shared/ocr-read";
import { PhotoField } from "@/components/shared/photo-field";
import { discardLocal, rememberPendingUpload } from "@/lib/media";
import { uploadSourceFromUri } from "@/lib/upload-source";
import { FilterChip } from "@/components/coach/filter-chip";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Title } from "@/components/ui/typography";
import { verticalScrollProps } from "@/lib/scroll";
import { useI18n } from "@/lib/i18n";
import { useModuleOn } from "@/lib/modules";
import { validationMessage } from "@/lib/validation-messages";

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
  const typeOptions = DOCUMENT_TYPE_OPTIONS.filter(
    (o) => identityOn || !isIdentityDocumentType(o.type) || o.type === keptType,
  );
  const [type, setType] = useState<DocumentType>(
    keptType ?? (identityOn ? "passport" : "medical_form"),
  );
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
  const todayIso = toIsoDate(new Date());
  const expires = DOCUMENT_TYPES[type].expires;
  const problem =
    validationMessage(t, validateDocumentDraft(draft, todayIso)) ??
    (replaces && expires && (draft.expiresOn ?? "") <= todayIso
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
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1"
    >
      <ScrollView
        {...verticalScrollProps()}
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        keyboardShouldPersistTaps="handled"
      >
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
              <FilterChip
                key={o.type}
                label={t(o.labelKey)}
                selected={type === o.type}
                onPress={() => setType(o.type)}
              />
            ))}
          </View>
        </View>

        {type === "other" ? (
          <TextField isRequired>
            <Label>{t("mobile.documents.new.name")}</Label>
            <Input
              value={label}
              onChangeText={setLabel}
              placeholder={t("mobile.documents.new.namePlaceholder")}
              maxLength={60}
            />
          </TextField>
        ) : null}

        <TextField>
          <Label>{t("mobile.documents.new.number")}</Label>
          <Input
            value={number}
            onChangeText={setNumber}
            placeholder={t("mobile.documents.new.optional")}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={40}
          />
          <Description>{t("mobile.documents.new.numberHint")}</Description>
        </TextField>

        <View className="flex-row gap-3">
          <TextField className="flex-1">
            <Label>{t("mobile.documents.new.issued")}</Label>
            <Input
              value={issuedOn}
              onChangeText={setIssuedOn}
              placeholder={t("mobile.documents.new.datePlaceholder")}
              keyboardType="numbers-and-punctuation"
              maxLength={10}
            />
          </TextField>
          <TextField className="flex-1" isRequired={expires}>
            <Label>{t("mobile.documents.new.expires")}</Label>
            <Input
              value={expiresOn}
              onChangeText={setExpiresOn}
              placeholder={
                expires
                  ? t("mobile.documents.new.datePlaceholder")
                  : t("mobile.documents.new.optional")
              }
              keyboardType="numbers-and-punctuation"
              maxLength={10}
            />
          </TextField>
        </View>

        {showProblem ? (
          <TextField isInvalid>
            <FieldError>{showProblem}</FieldError>
          </TextField>
        ) : null}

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
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
