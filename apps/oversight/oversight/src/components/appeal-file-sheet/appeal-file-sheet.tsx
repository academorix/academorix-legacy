import type { CaseView, FileRef } from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import { useFileAppeal, useIntentKey } from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useCallback, useState } from "react";

import { Ltr } from "@/components/case-kit/case-kit";
import { CountedText } from "@/components/fields/fields";
import { FileUpload } from "@/components/file-upload/file-upload";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { SuccessState } from "@/components/success-state/success-state";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { isPersonRefusal } from "@/functions/person.function";

/*
 * Record an appeal (board CcAppeal's filing, standing in for the academy's portal in the demo):
 * the academy's own words and the documents that came with them: up to five files, each one a
 * `FileUpload` (purpose `appeal_document`: type and size first, progress, the scan, a plain reason
 * when it is refused), named in the filing by its `fileId`. The button waits while a file is on its
 * way. The server works out whether it is in time; a late filing waits for the committee chair. Never
 * a child's name.
 */

const FORM_ID = "oversight-record-appeal";
const MAX = 1000;
/** The most documents an appeal carries. */
const MAX_DOCUMENTS = 5;

export function AppealFileSheet({ view, onClose }: { view: CaseView; onClose: () => void }) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const file = useFileAppeal();
  // A refusal that named a wait is counted down and the action waits for it.
  const wait = useRetryAfter(file.error);
  const [grounds, setGrounds] = useState("");
  // The document slots shown (at least one) and the clean file each holds; a slot still being sent holds the button.
  const [slots, setSlots] = useState(1);
  const [files, setFiles] = useState<Record<number, FileRef>>({});
  const [busy, setBusy] = useState<Record<number, boolean>>({});
  // One key for this filing: a press after a failure nobody saw replays the first, never files twice.
  const intent = useIntentKey();
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [done, setDone] = useState<{ late: boolean } | null>(null);

  const submit = () => {
    setFieldError(null);
    const documentFileIds = Object.values(files).map((f) => f.fileId);
    file.mutate(
      { caseId: view.id, grounds, documentFileIds },
      {
        intentKey: intent,
        onSuccess: (appeal) => setDone({ late: appeal.status === "late_waiting" }),
        onError: (error) => {
          if (isPersonRefusal(error)) setFieldError("person");
          else if (isApiError(error, "invalid_argument")) setFieldError("grounds");
          else if (isApiError(error, "failed_precondition") && error.reason)
            notify.error(
              t(
                error.reason === "appeal_exists"
                  ? "oversight.appealFile.error.appeal_exists"
                  : error.reason === "step_not_appealable"
                    ? "oversight.appealFile.error.step_not_appealable"
                    : "oversight.appealFile.error.generic",
              ),
            );
          else notify.error(t("oversight.appealFile.error.generic"));
        },
      },
    );
  };

  const sending = Object.values(busy).some(Boolean);
  const setSlotBusy = useCallback(
    (slot: number, now: boolean) =>
      setBusy((all) => (all[slot] === now ? all : { ...all, [slot]: now })),
    [],
  );
  return (
    <OverlaySheet
      dirty={done === null && (grounds !== "" || Object.keys(files).length > 0)}
      footer={
        done ? (
          <Button size="sm" variant="primary" onPress={onClose}>
            {t("oversight.success.finish")}
          </Button>
        ) : (
          <>
            <OverlayCancel>{t("oversight.plan.cancel")}</OverlayCancel>
            <Button
              form={FORM_ID}
              isDisabled={sending || wait.waiting}
              isPending={file.isPending}
              size="sm"
              type="submit"
              variant="primary"
            >
              {t("oversight.appealFile.submit")}
            </Button>
          </>
        )
      }
      kicker={
        <>
          <Ltr>{view.id}</Ltr> · {text(view.academy.name)}
        </>
      }
      title={t("oversight.appealFile.title")}
      onClose={onClose}
    >
      <RateLimitNotice error={file.error} />
      {done ? (
        <SuccessState
          next={t(done.late ? "oversight.appealFile.doneLate" : "oversight.appealFile.doneNext")}
          title={t("oversight.appealFile.done")}
          onFinish={onClose}
        />
      ) : (
        <form
          noValidate
          className="space-y-5"
          id={FORM_ID}
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <CountedText
            counter={t("oversight.issue.counter", { count: n(grounds.length), max: n(MAX) })}
            description={t("oversight.appealFile.groundsNote")}
            errorMessage={
              fieldError === "person"
                ? t("oversight.person.refused")
                : fieldError
                  ? t("oversight.appealFile.error.grounds")
                  : undefined
            }
            label={t("oversight.appealFile.grounds")}
            max={MAX}
            value={grounds}
            onChange={(v) => {
              setGrounds(v);
              if (fieldError === "person") setFieldError(null);
            }}
          />
          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">{t("oversight.appealFile.documents")}</legend>
            <p className="text-xs text-muted">
              {t("oversight.appealFile.documentsNote", { max: n(MAX_DOCUMENTS) })}
            </p>
            {Array.from({ length: slots }, (_, slot) => (
              <FileUpload
                key={slot}
                label={t("oversight.appealFile.document", { number: n(slot + 1) })}
                purpose="appeal_document"
                showLabel
                onBusyChange={(now) => setSlotBusy(slot, now)}
                onChange={(picked) =>
                  setFiles((all) => {
                    const { [slot]: _gone, ...rest } = all;
                    return picked ? { ...rest, [slot]: picked } : rest;
                  })
                }
              />
            ))}
            {slots < MAX_DOCUMENTS ? (
              <Button size="sm" variant="tertiary" onPress={() => setSlots((v) => v + 1)}>
                {t("oversight.appealFile.addDocument")}
              </Button>
            ) : null}
            {sending ? (
              <p aria-live="polite" className="text-xs text-muted" role="status">
                {t("oversight.appealFile.sending")}
              </p>
            ) : null}
          </fieldset>
        </form>
      )}
    </OverlaySheet>
  );
}
