import type { FileRef, PortalCase } from "@academorix/oversight-api";
import { useFileAppealAsAcademy, useIntentKey } from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useCallback, useState } from "react";

import { Ltr, useCaseWords } from "@/components/case-kit/case-kit";
import { CountedText } from "@/components/fields/fields";
import { FileUpload } from "@/components/file-upload/file-upload";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { useWriteFail } from "@/components/settings/write-fail";
import { SuccessState } from "@/components/success-state/success-state";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { knownFields } from "@/functions/write-failure.function";

/*
 * The academy files its appeal (board CcAppeal, from the academy's portal): its own words (20 to 1000
 * characters, never a child's name) and up to five documents, each one a `FileUpload` of purpose
 * `appeal_document` named in the filing by its `fileId`. The academy comes from the portal session, never
 * from the form. A filing after the window is still taken and waits for the committee chair, and the
 * sheet says so before the academy presses the button. One intent key for the filing: a press after a
 * lost answer replays the first, never files twice.
 */

const FORM_ID = "oversight-portal-appeal";
const MAX = 1000;
const MAX_DOCUMENTS = 5;
const FIELDS = ["grounds", "documentFileIds"] as const;

export function PortalAppealSheet({
  portalCase,
  onClose,
}: {
  portalCase: PortalCase;
  onClose: () => void;
}) {
  const { t, td } = useI18n();
  const { n, date } = useFmt();
  const words = useCaseWords();
  const file = useFileAppealAsAcademy();
  // A refusal that named a wait is counted down and the action waits for it.
  const wait = useRetryAfter(file.error);
  const fail = useWriteFail("oversight.portalAppeal.refused.");
  const intent = useIntentKey();
  const [grounds, setGrounds] = useState("");
  const [slots, setSlots] = useState(1);
  const [files, setFiles] = useState<Record<number, FileRef>>({});
  const [busy, setBusy] = useState<Record<number, boolean>>({});
  const [marked, setMarked] = useState<readonly (typeof FIELDS)[number][]>([]);
  const [person, setPerson] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [done, setDone] = useState<{ late: boolean } | null>(null);
  const late = portalCase.appealable !== null && !portalCase.appealable.open;
  const sending = Object.values(busy).some(Boolean);
  const setSlotBusy = useCallback(
    (slot: number, now: boolean) =>
      setBusy((all) => (all[slot] === now ? all : { ...all, [slot]: now })),
    [],
  );

  const submit = () => {
    setMarked([]);
    setPerson(false);
    setRefusal(null);
    file.mutate(
      {
        caseId: portalCase.caseId,
        grounds,
        documentFileIds: Object.values(files).map((f) => f.fileId),
      },
      {
        intentKey: intent,
        onSuccess: (appeal) => {
          notify.success(t("oversight.portalAppeal.done"));
          setDone({ late: appeal.status === "late_waiting" });
        },
        onError: (error) => {
          const failure = fail(error, ["fields", "person", "refused"]);
          if (failure?.kind === "person") setPerson(true);
          else if (failure?.kind === "fields") {
            const known = knownFields(failure, FIELDS);
            setMarked(known);
            if (!known.length) notify.error(t("oversight.settings.error.invalid_argument"));
          } else if (failure?.kind === "refused") setRefusal(failure.reason);
        },
      },
    );
  };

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
            <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
            <Button
              form={FORM_ID}
              isDisabled={sending || wait.waiting}
              isPending={file.isPending}
              size="sm"
              type="submit"
              variant="primary"
            >
              {t("oversight.portalAppeal.submit")}
            </Button>
          </>
        )
      }
      kicker={
        <>
          <Ltr>{portalCase.caseId}</Ltr> · {words.title(portalCase.caseTitleKey)}
        </>
      }
      title={t("oversight.portalAppeal.title")}
      onClose={onClose}
    >
      <RateLimitNotice error={file.error} />
      {done ? (
        <SuccessState
          links={[
            {
              label: t("oversight.portalAppeal.seeIt"),
              href: `/portal/cases/${encodeURIComponent(portalCase.caseId)}/appeal`,
            },
          ]}
          next={t(
            done.late ? "oversight.portalAppeal.doneLate" : "oversight.portalAppeal.doneNext",
          )}
          title={t("oversight.portalAppeal.done")}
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
          {late && portalCase.appealable ? (
            <Notice kind="warning" role="note" title={t("oversight.portalAppeal.late.title")}>
              {t("oversight.portalAppeal.late.body", {
                date: date(portalCase.appealable.windowEndsOn),
              })}
            </Notice>
          ) : portalCase.appealable ? (
            <p className="text-sm text-muted">
              {t("oversight.portalAppeal.window", {
                date: date(portalCase.appealable.windowEndsOn),
              })}
            </p>
          ) : null}
          {refusal ? (
            <Notice
              kind="danger"
              role="alert"
              title={td(
                `oversight.portalAppeal.refused.${refusal}`,
                t("oversight.settings.error.failed_precondition"),
              )}
            />
          ) : null}
          <CountedText
            counter={t("oversight.issue.counter", { count: n(grounds.length), max: n(MAX) })}
            description={t("oversight.portalAppeal.groundsNote")}
            errorMessage={
              person
                ? t("oversight.person.refused")
                : marked.includes("grounds")
                  ? t("oversight.appealFile.error.grounds")
                  : undefined
            }
            label={t("oversight.portalAppeal.grounds")}
            max={MAX}
            value={grounds}
            onChange={(v) => {
              setGrounds(v);
              setPerson(false);
              setMarked((m) => m.filter((f) => f !== "grounds"));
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
                onChange={(next) =>
                  setFiles((all) => {
                    const { [slot]: _gone, ...rest } = all;
                    return next ? { ...rest, [slot]: next } : rest;
                  })
                }
              />
            ))}
            {marked.includes("documentFileIds") ? (
              <p className="text-sm text-danger" role="alert">
                {t("oversight.portalAppeal.error.documents")}
              </p>
            ) : null}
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
