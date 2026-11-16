import type { CaseView } from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import { useFileAppeal } from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { Ltr } from "@/components/case-kit";
import { ChoiceCards, CountedText } from "@/components/fields";
import { OverlayCancel, OverlaySheet } from "@/components/overlay";
import { SuccessState } from "@/components/success-state";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { notify } from "@/lib/notify";
import { isPersonRefusal } from "@/lib/person";

/*
 * Record an appeal (board CcAppeal's filing, standing in for the academy's portal in the demo):
 * the academy's own words and how many documents came with them. The server works out whether
 * it is in time; a late filing waits for the committee chair. Never a child's name.
 */

const FORM_ID = "oversight-record-appeal";
const MAX = 1000;
const COUNTS = ["0", "1", "2", "3"] as const;

export function AppealFileSheet({ view, onClose }: { view: CaseView; onClose: () => void }) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const file = useFileAppeal();
  const [grounds, setGrounds] = useState("");
  const [documents, setDocuments] = useState<(typeof COUNTS)[number] | null>("0");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [done, setDone] = useState<{ late: boolean } | null>(null);

  const submit = () => {
    setFieldError(null);
    file.mutate(
      { caseId: view.id, grounds, documents: Number(documents ?? 0) },
      {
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

  return (
    <OverlaySheet
      dirty={done === null && (grounds !== "" || documents !== "0")}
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
          <ChoiceCards
            columns={3}
            label={t("oversight.appealFile.documents")}
            options={COUNTS.map((c) => ({
              id: c,
              label: t("oversight.appealFile.documentsCount", { count: Number(c) }),
            }))}
            value={documents}
            onChange={setDocuments}
          />
        </form>
      )}
    </OverlaySheet>
  );
}
