import type { OcrJob, OcrKind } from "@academorix/api";
import { ocrReading } from "@academorix/api";
import {
  useConfirmOcrJob,
  useDiscardOcrJob,
  useFlag,
  useOcrJob,
  useRetryOcrJob,
  useSubmitOcrJob,
} from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { Button, Chip, Spinner } from "@heroui/react";
import { useState } from "react";

import { ConfirmPressButton } from "@/components/platform/confirm-press-button";
import { notify } from "@/components/platform/notify";
import { useI18n } from "@/components/i18n/i18n";

/*
 * Read the details from an uploaded file (row 12.13): submit a scan of a clean upload, show what
 * was read with how sure the reader is, and hand the reviewed job to the form (`onApply`). The
 * form keeps its own fields, so the person checks the values there too; a field the reader was
 * unsure of is named before applying. The scan is the uploader's alone (the server checks).
 */

const BAND_COLOR = { high: "success", medium: "warning", low: "danger" } as const;

function shown(f: OcrJob["fields"][number], currency: string | null, locale: string) {
  if (f.value === null) return null;
  if (f.type === "money" && currency && /^-?\d+$/.test(f.value))
    return formatMoney({ amountMinor: Number(f.value), currency }, locale);
  return f.value;
}

export function OcrReview({
  fileId,
  kind,
  onApply,
}: {
  /** A clean platform/files upload of the caller's. */
  fileId: string;
  kind: OcrKind;
  onApply: (job: OcrJob) => void;
}) {
  const { t, locale } = useI18n();
  // The server's answer (`documents.ocr.textract`, platform flag, off): reading details sends the
  // file to a provider outside the UAE, so with it off there is no button, only the form.
  const available = useFlag("documents.ocr.textract");
  const [jobId, setJobId] = useState<string | null>(null);
  const job = useOcrJob(jobId);
  const submit = useSubmitOcrJob();
  const confirm = useConfirmOcrJob();
  const discard = useDiscardOcrJob();
  const retry = useRetryOcrJob();
  const j = job.data ?? null;

  const start = () =>
    submit.mutate(
      { fileId, kind },
      { onSuccess: (r) => setJobId(r.id), onError: (e) => notify.apiError(e) },
    );

  if (!available && !jobId) return null;

  if (!jobId)
    return (
      <Button isPending={submit.isPending} size="sm" variant="secondary" onPress={start}>
        {t("console.ocr.read")}
      </Button>
    );

  if (!j || ocrReading(j))
    return (
      <p className="type-small flex items-center gap-2 text-muted" role="status">
        <Spinner size="sm" />
        {t("console.ocr.reading")}
      </p>
    );

  if (j.status === "failed")
    return (
      <div className="space-y-2" role="alert">
        <p className="type-small text-danger">
          {t.dynamic(
            `console.ocr.failed.${j.failureReason ?? "engine_error"}`,
            t("console.ocr.failed.engine_error"),
          )}
        </p>
        {j.failureReason !== "not_configured" ? (
          <Button
            isPending={retry.isPending}
            size="sm"
            variant="secondary"
            onPress={() => retry.mutate({ id: j.id }, { onError: (e) => notify.apiError(e) })}
          >
            {t("console.ocr.retry")}
          </Button>
        ) : null}
      </div>
    );

  if (j.status !== "needs_review")
    return (
      <p className="type-small text-muted">
        {t.dynamic(`console.ocr.status.${j.status}`, j.status)}
      </p>
    );

  const currency = j.fields.find((f) => f.key === "currency")?.value ?? null;
  const unsure = j.fields.filter((f) => f.issue || f.band !== "high");
  const apply = () => {
    onApply(j);
    // Confirming records that the person reviewed the read; a scan that can't be confirmed yet
    // (a required field missing) simply expires after its review window.
    if (j.canConfirm) confirm.mutate({ id: j.id }, { onError: (e) => notify.apiError(e) });
    notify.success(t("console.ocr.applied"));
  };

  return (
    <section
      aria-label={t("console.ocr.title")}
      className="space-y-3 rounded-surface border border-border p-3"
    >
      <h3 className="type-small font-medium">{t("console.ocr.title")}</h3>
      <dl className="space-y-1.5">
        {j.fields.map((f) => (
          <div className="flex items-center justify-between gap-3" key={f.key}>
            <dt className="type-small text-muted">
              {t.dynamic(`console.ocr.field.${f.key}`, f.key)}
            </dt>
            <dd className="flex items-center gap-2">
              <span className="type-small">{shown(f, currency, locale) ?? "—"}</span>
              {/* The word, not only the colour, carries the confidence. */}
              <Chip
                color={BAND_COLOR[f.band as keyof typeof BAND_COLOR] ?? "default"}
                size="sm"
                variant="soft"
              >
                {t.dynamic(`console.ocr.band.${f.band}`, f.band)}
              </Chip>
            </dd>
          </div>
        ))}
      </dl>
      {unsure.length ? (
        <p className="type-small text-warning-text">
          {t("console.ocr.check", {
            fields: unsure.map((f) => t.dynamic(`console.ocr.field.${f.key}`, f.key)).join(", "),
          })}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button size="sm" onPress={apply}>
          {t("console.ocr.apply")}
        </Button>
        {/* A scan can be redone: press twice, no dialog (ui.md, "Confirming"). */}
        <ConfirmPressButton
          armedLabel={t("console.confirmPress.discard")}
          isPending={discard.isPending}
          label={t("console.ocr.discard")}
          size="sm"
          variant="ghost"
          onConfirm={() =>
            discard.mutate(
              { id: j.id },
              { onSuccess: () => setJobId(null), onError: (e) => notify.apiError(e) },
            )
          }
        />
      </div>
    </section>
  );
}
