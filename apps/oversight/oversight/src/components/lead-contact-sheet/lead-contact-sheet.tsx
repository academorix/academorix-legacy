import type { TriageOverdue } from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import {
  useContactSafeguardingLead,
  useIntentKey,
  useSession,
} from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { SuccessState } from "@/components/success-state/success-state";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { isDemo } from "@/functions/mode.function";
import { notify } from "@/components/notify/notify";

/*
 * "Contact the academy's lead" (board CcSafeguarding): the message to the safeguarding lead of
 * an academy whose triage is past its time, drafted from the alert's own figures and shown whole
 * before it is sent. Counts and times only: it holds no record, category, note or name, and the
 * sheet has no field to write one. In the beta preview nothing leaves the page; the server keeps that it
 * was sent, by whom and when, and the alert says so afterwards.
 */

export function LeadContactSheet({ item, onClose }: { item: TriageOverdue; onClose: () => void }) {
  const { t, text, inSentence } = useI18n();
  const { time } = useFmt();
  const send = useContactSafeguardingLead();
  const wait = useRetryAfter(send.error);
  // One intent per open sheet: a retry after a lost answer replays the first attempt, so the lead
  // is contacted once.
  const intent = useIntentKey();
  const session = useSession().data;
  const authority = session?.authority.shortName ?? "";
  // The preview says nothing leaves the page; a real environment says what the server keeps.
  const preview = isDemo && session?.environment === "beta";
  const [sentAt, setSentAt] = useState<string | null>(null);
  const academy = item.academy ? text(item.academy.name) : "";

  const submit = () =>
    send.mutate(
      { triageId: item.id },
      {
        intentKey: intent,
        onSuccess: (contact) => setSentAt(contact.at),
        onError: (error) => {
          const reason = isApiError(error, "failed_precondition")
            ? error.reason
            : isApiError(error, "permission_denied")
              ? "permission_denied"
              : undefined;
          notify.error(
            reason === "no_lead" || reason === "already_contacted" || reason === "permission_denied"
              ? t(`oversight.safeguarding.contact.error.${reason}`)
              : t("oversight.safeguarding.contact.error.generic"),
          );
        },
      },
    );

  return (
    <OverlaySheet
      footer={
        sentAt ? (
          <Button size="sm" variant="primary" onPress={onClose}>
            {t("oversight.success.finish")}
          </Button>
        ) : (
          <>
            <OverlayCancel>{t("oversight.plan.cancel")}</OverlayCancel>
            <Button
              isDisabled={wait.waiting}
              isPending={send.isPending}
              size="sm"
              variant="primary"
              onPress={submit}
            >
              {t("oversight.safeguarding.contact.send")}
            </Button>
          </>
        )
      }
      kicker={academy}
      title={t("oversight.safeguarding.contact.title")}
      onClose={onClose}
    >
      <RateLimitNotice error={send.error} />
      {sentAt ? (
        <SuccessState
          next={t("oversight.safeguarding.contact.doneNext", { time: sentAt })}
          title={t("oversight.safeguarding.contact.done")}
          onFinish={onClose}
        />
      ) : (
        <div className="space-y-4">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted">{t("oversight.safeguarding.contact.to")}</dt>
            <dd className="font-medium">
              {t("oversight.safeguarding.contact.toLead", { academy })}
            </dd>
            <dt className="text-muted">{t("oversight.safeguarding.contact.subject")}</dt>
            <dd>{t("oversight.safeguarding.contact.subjectLine")}</dd>
          </dl>
          <section
            aria-label={t("oversight.safeguarding.contact.message")}
            className="space-y-3 rounded-surface bg-surface-secondary p-4 text-sm"
          >
            <p>
              {t("oversight.safeguarding.contact.body.1", {
                raised: time(item.raisedAt),
                academy,
                severity: inSentence(t(`oversight.safeguarding.severity.${item.severity}`)),
                due: time(item.dueAt),
                hours: item.hoursOver,
              })}
            </p>
            <p>{t("oversight.safeguarding.contact.body.2", { authority })}</p>
            <p className="text-muted">{t("oversight.safeguarding.contact.body.3")}</p>
          </section>
          <p className="text-sm">{t("oversight.safeguarding.contact.note")}</p>
          <p className="text-xs text-muted">
            {t(
              preview
                ? "oversight.demo.safeguardingContact"
                : "oversight.safeguarding.contact.kept",
            )}
          </p>
        </div>
      )}
    </OverlaySheet>
  );
}
