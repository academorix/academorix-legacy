import { ocrReading, type FileRef, type OcrJob, type OcrKind } from "@academorix/api";
import {
  useConfirmOcrJob,
  useDiscardOcrJob,
  useFileUpload,
  useFlag,
  useOcrJob,
  useRetryOcrJob,
  useSubmitOcrJob,
} from "@academorix/api/react";
import * as Haptics from "@/src/functions/haptics.function";
import { Button } from "heroui-native";
import { useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";

import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Pill, type Tone } from "@/src/components/ui/pill";
import { useI18n } from "@/src/components/i18n/i18n";
import { toastFailure } from "@/src/components/commerce/feedback";
import { useToast } from "@/src/functions/toast.function";
import { uploadSourceFromUri } from "@/src/functions/upload-source.function";
import { uploadsUnavailableText } from "@/src/functions/uploads-unavailable.function";

/*
 * Read the details from a picked photo (row 12.13): the photo is uploaded (virus-scanned,
 * private), read as `kind`, and every field is shown with how sure the reader is — as a word,
 * never colour alone. "Use these details" hands the scan to the form (`onApply`), which keeps
 * its own fields so the person checks them before saving. The uploaded file is handed back
 * (`onUploaded`) so the screen attaches it instead of uploading the photo twice.
 */

const BAND_TONE: Record<string, Tone> = { high: "success", medium: "warning", low: "danger" };

export function OcrRead({
  uri,
  kind,
  baseName,
  onUploaded,
  onApply,
}: {
  /** The picked local photo. */
  uri: string;
  kind: OcrKind;
  /** The uploaded file's name (the record kind; never the device path). */
  baseName: string;
  onUploaded: (file: FileRef) => void;
  onApply: (job: OcrJob) => void;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  // The server's answer (`documents.ocr.textract`, platform flag, off): reading details sends the
  // photo to a provider outside the UAE, so with it off there is no button, only the form.
  const available = useFlag("documents.ocr.textract");
  const upload = useFileUpload({ purpose: "document" });
  const submit = useSubmitOcrJob();
  const confirm = useConfirmOcrJob();
  const discard = useDiscardOcrJob();
  const retry = useRetryOcrJob();
  const [jobId, setJobId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const job = useOcrJob(jobId);
  const j = job.data ?? null;

  const fail = (e: unknown) => {
    // No scanner here (ACA-2192): the reading needs an upload, so say plainly it isn't available.
    const unavailable = uploadsUnavailableText(t, e, t("mobile.ocr.uploadsUnavailable"));
    if (unavailable) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return void toast.show({ variant: "warning", label: unavailable });
    }
    toastFailure(toast, t("console.ocr.failed.engine_error"), e);
  };

  const start = async () => {
    setBusy(true);
    try {
      const file = await upload.upload(await uploadSourceFromUri(uri, baseName));
      onUploaded(file);
      const status = file.status === "clean" ? "clean" : await upload.pollStatus(file.id);
      if (status !== "clean") {
        toast.show({ variant: "warning", label: t("mobile.ocr.notClean") });
        return;
      }
      const r = await submit.mutateAsync({ fileId: file.id, kind });
      setJobId(r.id);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  if (!available && !jobId) return null;

  if (!jobId)
    return (
      <Button
        variant="secondary"
        isDisabled={busy}
        onPress={() => void start()}
        accessibilityLabel={t("mobile.ocr.read")}
      >
        {busy ? <ButtonSpinner /> : null}
        <Button.Label>{busy ? t("mobile.ocr.uploading") : t("mobile.ocr.read")}</Button.Label>
      </Button>
    );

  if (!j || ocrReading(j))
    return (
      <View className="flex-row items-center gap-2" accessibilityRole="progressbar">
        <ActivityIndicator />
        <Text className="font-body text-sm text-muted">{t("console.ocr.reading")}</Text>
      </View>
    );

  if (j.status === "failed")
    return (
      <View className="gap-2" accessibilityRole="alert">
        <Text className="font-body text-sm text-danger">
          {t.dynamic(
            `console.ocr.failed.${j.failureReason ?? "engine_error"}`,
            t("console.ocr.failed.engine_error"),
          )}
        </Text>
        {j.failureReason !== "not_configured" ? (
          <Button
            variant="secondary"
            size="sm"
            isDisabled={retry.isPending}
            onPress={() => retry.mutate({ id: j.id }, { onError: fail })}
            accessibilityLabel={t("console.ocr.retry")}
          >
            <Button.Label>{t("console.ocr.retry")}</Button.Label>
          </Button>
        ) : null}
      </View>
    );

  if (j.status !== "needs_review")
    return (
      <Text className="font-body text-sm text-muted">
        {t.dynamic(`console.ocr.status.${j.status}`, j.status)}
      </Text>
    );

  const unsure = j.fields.filter((f) => f.issue || f.band !== "high");
  const apply = () => {
    onApply(j);
    if (j.canConfirm) confirm.mutate({ id: j.id }, { onError: fail });
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    toast.show({ variant: "success", label: t("console.ocr.applied") });
  };

  return (
    <View
      className="gap-3 rounded-2xl border border-border bg-surface p-4"
      accessibilityLabel={t("console.ocr.title")}
    >
      <Text className="font-body-semibold text-sm text-foreground">{t("console.ocr.title")}</Text>
      {j.fields.map((f) => (
        <View className="flex-row items-center justify-between gap-3" key={f.key}>
          <Text className="font-body text-sm text-muted">
            {t.dynamic(`console.ocr.field.${f.key}`, f.key)}
          </Text>
          <View className="flex-1 flex-row items-center justify-end gap-2">
            <Text className="shrink font-body text-sm text-foreground" numberOfLines={1}>
              {f.value ?? "—"}
            </Text>
            <Pill
              label={t.dynamic(`console.ocr.band.${f.band}`, f.band)}
              tone={BAND_TONE[f.band] ?? "neutral"}
            />
          </View>
        </View>
      ))}
      {unsure.length ? (
        <Text className="font-body text-sm text-warning">
          {t("console.ocr.check", {
            fields: unsure.map((f) => t.dynamic(`console.ocr.field.${f.key}`, f.key)).join(", "),
          })}
        </Text>
      ) : null}
      <View className="flex-row gap-2">
        <Button
          size="sm"
          variant="secondary"
          onPress={apply}
          accessibilityLabel={t("console.ocr.apply")}
        >
          <Button.Label>{t("console.ocr.apply")}</Button.Label>
        </Button>
        <Button
          size="sm"
          variant="ghost"
          isDisabled={discard.isPending}
          onPress={() =>
            discard.mutate({ id: j.id }, { onSuccess: () => setJobId(null), onError: fail })
          }
          accessibilityLabel={t("console.ocr.discard")}
        >
          <Button.Label>{t("console.ocr.discard")}</Button.Label>
        </Button>
      </View>
    </View>
  );
}
