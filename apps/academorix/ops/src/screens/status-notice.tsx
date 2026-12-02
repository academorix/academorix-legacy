import { useOperatorIncidents } from "@academorix/api/react";
import {
  Button,
  Checkbox,
  Description,
  FieldError,
  Input,
  Label,
  TextArea,
  TextField,
} from "@heroui/react";
import { useState } from "react";

import { OpsDialogFrame } from "@/components/ops-dialog/ops-dialog";
import { useI18n } from "@/components/i18n/i18n";
import {
  AFFECTED,
  EMAIL_SEVERITIES,
  EMPTY_DRAFT,
  noticeRequest,
  sendReady,
  TEXTS,
  timesFor,
  withKind,
  type Affected,
  type NoticeDraft,
  type NoticeKind,
  type NoticeText,
} from "@/functions/status-notice";
import {
  usePreviewStatusNotice,
  useSendStatusNotice,
  type NoticePreview,
} from "@/functions/status-notice-api";
import { ActionError, Choice, PageHeader, Section, StatusNote } from "@/components/ui";

/*
 * Ops > Status email (ACA-2938): for a SEV1 or SEV2 incident and for planned maintenance, email the
 * owners and admins of the academies (all, or the ones named) the owner-approved status texts. The
 * operator chooses; the server fills the words and shows them before anything is sent. Never
 * automatic, never to families. Sending asks a reason, where the owner approved this email (each
 * send names one until an email template is approved), a fresh second factor (asked by the
 * transport), and goes once per text per incident or maintenance. Existing Ops parts only (Section,
 * Choice, StatusNote, the reason field, OpsDialogFrame), as Maintenance.
 */
export function StatusNoticeScreen() {
  const { t } = useI18n();
  const incidents = useOperatorIncidents({ state: "open" });
  const preview = usePreviewStatusNotice();
  const sendIt = useSendStatusNotice();
  const [draft, setDraft] = useState<NoticeDraft>(EMPTY_DRAFT);
  const [shown, setShown] = useState<{ preview: NoticePreview; key: string } | null>(null);
  const [reason, setReason] = useState("");
  const [approval, setApproval] = useState("");
  const [tried, setTried] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const req = noticeRequest(draft);
  const reqKey = req ? JSON.stringify(req) : "";
  // A preview counts only for the choices it was made from.
  const current = shown && shown.key === reqKey ? shown.preview : null;
  const emailable = (incidents.data?.items ?? []).filter((i) =>
    EMAIL_SEVERITIES.includes(i.severity),
  );
  const set = (patch: Partial<NoticeDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const times = timesFor(draft.text);

  const doPreview = () => {
    if (!req) return;
    sendIt.reset();
    preview.mutate(req, { onSuccess: (p) => setShown({ preview: p, key: reqKey }) });
  };
  const doSend = () => {
    setConfirming(false);
    if (!req || !current) return;
    sendIt.mutate({
      ...req,
      previewToken: current.previewToken,
      reason: reason.trim(),
      ownerApproval: approval.trim(),
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader description={t("ops.desc.statusEmail")} title={t("ops.statusEmail.title")} />
      <Section title={t("ops.statusEmail.what")}>
        <Choice<NoticeKind>
          label={t("ops.statusEmail.kind")}
          options={[
            { id: "incident", label: t("ops.statusEmail.kind.incident") },
            { id: "maintenance", label: t("ops.statusEmail.kind.maintenance") },
          ]}
          value={draft.kind}
          onChange={(kind) => setDraft((d) => withKind(d, kind))}
        />
        {draft.kind === "incident" ? (
          emailable.length > 0 ? (
            <Choice<string>
              label={t("ops.statusEmail.incident")}
              options={emailable.map((i) => ({ id: i.id, label: i.title }))}
              value={draft.ref || null}
              onChange={(ref) => set({ ref })}
            />
          ) : (
            <StatusNote title={t("ops.statusEmail.noIncident")} />
          )
        ) : (
          <TextField isRequired name="ref" value={draft.ref} onChange={(ref) => set({ ref })}>
            <Label>{t("ops.statusEmail.maintenanceRef")}</Label>
            <Input dir="ltr" maxLength={64} />
            <Description>{t("ops.statusEmail.maintenanceRefHint")}</Description>
          </TextField>
        )}
        <Choice<NoticeText>
          label={t("ops.statusEmail.text")}
          options={TEXTS[draft.kind].map((id) => ({
            id,
            label: t.dynamic(`ops.statusEmail.text.${id}`, id),
          }))}
          value={draft.text}
          onChange={(text) => set({ text })}
        />
        <Choice<Affected>
          label={t("ops.statusEmail.affected")}
          options={AFFECTED.map((id) => ({
            id,
            label: t.dynamic(`ops.statusEmail.affected.${id}`, id),
          }))}
          value={draft.affected}
          onChange={(affected) => set({ affected })}
        />
        {times.includes("nextUpdate") ? (
          <TextField
            isRequired
            name="nextUpdate"
            type="datetime-local"
            value={draft.nextUpdate}
            onChange={(nextUpdate) => set({ nextUpdate })}
          >
            <Label>{t("ops.statusEmail.nextUpdate")}</Label>
            <Input dir="ltr" />
          </TextField>
        ) : null}
        {times.includes("normalSince") ? (
          <TextField
            isRequired
            name="normalSince"
            type="datetime-local"
            value={draft.normalSince}
            onChange={(normalSince) => set({ normalSince })}
          >
            <Label>{t("ops.statusEmail.normalSince")}</Label>
            <Input dir="ltr" />
          </TextField>
        ) : null}
        {times.includes("window") ? (
          <>
            <TextField
              isRequired
              name="startsAt"
              type="datetime-local"
              value={draft.startsAt}
              onChange={(startsAt) => set({ startsAt })}
            >
              <Label>{t("ops.statusEmail.startsAt")}</Label>
              <Input dir="ltr" />
            </TextField>
            <TextField
              isRequired
              name="endsAt"
              type="datetime-local"
              value={draft.endsAt}
              onChange={(endsAt) => set({ endsAt })}
            >
              <Label>{t("ops.statusEmail.endsAt")}</Label>
              <Input dir="ltr" />
            </TextField>
            <Checkbox
              isSelected={draft.othersKeepWorking}
              onChange={(othersKeepWorking) => set({ othersKeepWorking })}
            >
              <Checkbox.Content>
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <span className="text-sm">{t("ops.statusEmail.othersKeepWorking")}</span>
              </Checkbox.Content>
            </Checkbox>
          </>
        ) : null}
        <p className="text-xs text-muted">{t("ops.statusEmail.timesHint")}</p>
        <Choice<"all" | "named">
          label={t("ops.statusEmail.audience")}
          options={[
            { id: "all", label: t("ops.statusEmail.audience.all") },
            { id: "named", label: t("ops.statusEmail.audience.named") },
          ]}
          value={draft.all ? "all" : "named"}
          onChange={(v) => set({ all: v === "all" })}
        />
        {draft.all ? null : (
          <TextField
            isRequired
            name="academies"
            value={draft.academies}
            onChange={(academies) => set({ academies })}
          >
            <Label>{t("ops.statusEmail.academies")}</Label>
            <TextArea dir="ltr" rows={2} />
            <Description>{t("ops.statusEmail.academiesHint")}</Description>
          </TextField>
        )}
        <ActionError error={preview.error} />
        <div className="flex flex-wrap gap-2">
          <Button
            isDisabled={!req}
            isPending={preview.isPending}
            variant="secondary"
            onPress={doPreview}
          >
            {t("ops.statusEmail.preview")}
          </Button>
        </div>
      </Section>

      {current ? (
        <Section title={t("ops.statusEmail.previewTitle")}>
          <p className="text-sm" role="status">
            {t("ops.statusEmail.reach", { count: current.academies })}
          </p>
          {current.alreadySent ? (
            <StatusNote status="warning" title={t("ops.statusEmail.alreadySent")} />
          ) : null}
          <div className="space-y-2 rounded-control border border-separator p-3">
            <p className="text-sm font-semibold" dir="ltr" lang="en">
              {current.subject.en}
            </p>
            <p className="text-sm" dir="ltr" lang="en">
              {current.text.en}
            </p>
            <p className="text-sm font-semibold" dir="rtl" lang="ar">
              {current.subject.ar}
            </p>
            <p className="text-sm" dir="rtl" lang="ar">
              {current.text.ar}
            </p>
          </div>
          <TextField
            isInvalid={tried && approval.trim().length < 3}
            isRequired
            name="ownerApproval"
            value={approval}
            onChange={setApproval}
          >
            <Label>{t("ops.statusEmail.ownerApproval")}</Label>
            <Input maxLength={200} />
            <Description>{t("ops.statusEmail.ownerApprovalHint")}</Description>
            <FieldError>{t("ops.statusEmail.ownerApprovalMissing")}</FieldError>
          </TextField>
          <TextField
            isInvalid={tried && (reason.trim().length < 10 || reason.trim().length > 500)}
            isRequired
            name="reason"
            value={reason}
            onChange={setReason}
          >
            <Label>{t("ops.tenants.reason")}</Label>
            <TextArea maxLength={500} rows={2} />
            <FieldError>{t("ops.detail.reasonShort", { min: 10 })}</FieldError>
          </TextField>
          <ActionError error={sendIt.error} />
          {sendIt.data ? (
            <p className="text-sm text-success" role="status">
              {t("ops.statusEmail.sent", {
                sent: sendIt.data.sent,
                count: sendIt.data.recipients,
                failed: sendIt.data.failed,
              })}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              isDisabled={current.alreadySent || !!sendIt.data}
              isPending={sendIt.isPending}
              variant="primary"
              onPress={() => {
                setTried(true);
                if (sendReady(reason, approval)) setConfirming(true);
              }}
            >
              {t("ops.statusEmail.send")}
            </Button>
          </div>
        </Section>
      ) : null}

      <OpsDialogFrame
        cancelLabel={t("ops.tenants.cancel")}
        canConfirm
        confirmLabel={t("ops.statusEmail.send")}
        isOpen={confirming}
        isPending={sendIt.isPending}
        maxWidth="sm:max-w-[460px]"
        title={t("ops.statusEmail.confirmTitle")}
        onClose={() => setConfirming(false)}
        onConfirm={doSend}
      >
        <p className="text-sm text-muted">
          {t("ops.statusEmail.confirmBody", { count: current?.academies ?? 0 })}
        </p>
      </OpsDialogFrame>
    </div>
  );
}
