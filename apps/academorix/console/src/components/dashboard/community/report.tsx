import { useReportContent } from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/react";
import { communityReportReasonsFor, type CommunityReportReason } from "@academorix/domain";
import { Description, Label, Radio, RadioGroup, TextArea } from "@heroui/react";
import { useState } from "react";

import { errorSentence, notify } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import type { ReportTarget } from "./kit";

/*
 * Report a post, comment or live session. The reporter is never named to moderators or the author.
 * A child-safety report hides the item for everyone at once and goes to the safeguarding lead.
 * "A child without a photo yes" (ACA-3280) is offered only for an item with a picture, as the server
 * accepts it only there; the thank-you line follows the server's `held`.
 */
export function ReportSheet({
  target,
  onClose,
}: {
  target: ReportTarget | null;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.community.report.title")}
      isOpen={target !== null}
      size="sm"
      onOpenChange={(o) => !o && onClose()}
    >
      {target ? <ReportBody target={target} onClose={onClose} /> : null}
    </OverlaySheet>
  );
}

function ReportBody({ target, onClose }: { target: ReportTarget; onClose: () => void }) {
  const t = useT();
  const track = useTrack();
  const report = useReportContent();
  const reasons = communityReportReasonsFor(target);
  const [reason, setReason] = useState<CommunityReportReason | null>(null);
  const [note, setNote] = useState("");
  const [shown, setShown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const missing = !reason
    ? t("console.community.report.chooseReason")
    : reason === "other" && !note.trim()
      ? t("console.community.report.noteRequired")
      : null;
  const id = "community-report";
  return (
    <ResourceDrawer
      primary={{
        label: t("console.community.report.submit"),
        form: id,
        isPending: report.isPending,
      }}
      subtitle={t("console.community.report.intro")}
      title={t("console.community.report.title")}
    >
      <OverlayForm
        id={id}
        isDirty={(reason !== null || note.trim().length > 0) && !report.isPending}
        onSubmit={async () => {
          setShown(true);
          if (missing || !reason) return;
          setError(null);
          try {
            const r = await report.mutateAsync({
              targetType: target.targetType,
              targetId: target.targetId,
              reason,
              ...(note.trim() ? { note: note.trim() } : {}),
            });
            track("community_reported", { target: target.analyticsTarget, reason });
            // The server's sentence is English only: say the same thing in the member's language.
            notify.success(
              t(
                reason === "child_safety"
                  ? "console.community.report.doneSafety"
                  : reason === "no_photo_consent"
                    ? r.held
                      ? "console.community.report.doneConsent"
                      : "console.community.report.doneConsentChecking"
                    : "console.community.report.doneOther",
              ),
            );
            setReason(null);
            setNote("");
            onClose();
          } catch (e) {
            const msg = errorSentence(e);
            setError(msg);
            notify.danger(msg);
          }
        }}
      >
        <div className="space-y-4">
          <RadioGroup
            isInvalid={shown && !reason}
            value={reason ?? ""}
            onChange={(v) => setReason(reasons.find((x) => x === v) ?? null)}
          >
            <Label>{t("console.community.report.reasonLabel")}</Label>
            {reasons.map((r) => (
              <Radio key={r} value={r}>
                <Radio.Content>
                  <Radio.Control>
                    <Radio.Indicator />
                  </Radio.Control>
                  <Label>{t.dynamic(`console.community.reason.${r}`, r)}</Label>
                  <Description>{t.dynamic(`console.community.reason.${r}.help`, r)}</Description>
                </Radio.Content>
              </Radio>
            ))}
          </RadioGroup>
          <div className="space-y-1">
            <Label htmlFor="community-report-note">{t("console.community.report.noteLabel")}</Label>
            <TextArea
              className="w-full"
              id="community-report-note"
              maxLength={500}
              placeholder={
                reason === "other"
                  ? t("console.community.report.noteRequiredHint")
                  : t("console.community.report.noteOptional")
              }
              rows={4}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          {shown && missing ? (
            <p className="type-small text-danger" role="alert">
              {missing}
            </p>
          ) : null}
          {error ? (
            <p className="type-small text-danger" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      </OverlayForm>
    </ResourceDrawer>
  );
}
