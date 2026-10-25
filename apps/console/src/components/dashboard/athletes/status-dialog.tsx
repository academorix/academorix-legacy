import type { AthleteStatusAction } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import {
  AlertDialog,
  Button,
  Description,
  FieldError,
  Label,
  TextArea,
  TextField,
} from "@heroui/react";
import { useEffect, useState } from "react";

import { useT } from "@/lib/i18n";

import { describeError } from "../refine/http-error";

/*
 * Suspend / reactivate / archive — one confirmation for a single athlete (profile) and
 * for a selection (bulk). Suspend and archive need a reason; it's recorded on the
 * athlete's lifecycle history and shown on the timeline.
 */

/** Catalog keys — translate with `t()`. */
export const STATUS_ACTION_LABEL: Readonly<Record<AthleteStatusAction, AcademorixMessageKey>> = {
  suspend: "console.athletes.statusAction.suspend",
  reactivate: "console.athletes.statusAction.reactivate",
  archive: "console.athletes.statusAction.archive",
};

export const STATUS_ACTION_PAST: Readonly<Record<AthleteStatusAction, AcademorixMessageKey>> = {
  suspend: "console.athletes.statusAction.suspended",
  reactivate: "console.athletes.statusAction.reactivated",
  archive: "console.athletes.statusAction.archived",
};

const BODY: Readonly<Record<AthleteStatusAction, AcademorixMessageKey>> = {
  suspend: "console.athletes.statusAction.suspendBody",
  reactivate: "console.athletes.statusAction.reactivateBody",
  archive: "console.athletes.statusAction.archiveBody",
};

export function StatusActionDialog({
  action,
  subject,
  reasonRequired,
  isOpen,
  onOpenChange,
  onConfirm,
}: {
  action: AthleteStatusAction | null;
  /** "Adam Saleh" or "3 athletes". */
  subject: string;
  reasonRequired: boolean;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  /** Resolve to close; throw to keep the dialog open with the error shown. */
  onConfirm: (reason: string) => Promise<void>;
}) {
  const t = useT();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setReason("");
      setTried(false);
      setError(null);
    }
  }, [isOpen]);

  if (!action) return null;
  const label = t(STATUS_ACTION_LABEL[action]);
  const missing = reasonRequired && !reason.trim();
  const danger = action !== "reactivate";

  const confirm = async () => {
    setTried(true);
    if (missing) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
      onOpenChange(false);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[440px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status={danger ? "danger" : "accent"} />
            <AlertDialog.Heading>
              {t("console.athletes.statusAction.heading", { action: label, subject })}
            </AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">
            <p className="type-small text-muted">{t(BODY[action])}</p>
            {action !== "reactivate" ? (
              <TextField
                className="w-full"
                isInvalid={tried && missing}
                isRequired={reasonRequired}
                name="reason"
                value={reason}
                onChange={setReason}
              >
                <Label>{t("console.athletes.statusAction.reason")}</Label>
                <TextArea className="w-full" rows={3} />
                <Description>{t("console.athletes.statusAction.reasonHint")}</Description>
                <FieldError>{t("console.athletes.statusAction.reasonRequired")}</FieldError>
              </TextField>
            ) : null}
            {error ? (
              <p className="type-small text-danger" role="alert">
                {error}
              </p>
            ) : null}
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button slot="close" variant="tertiary">
              {t("console.athletes.common.cancel")}
            </Button>
            <Button
              isPending={busy}
              variant={danger ? "danger" : "secondary"}
              onPress={() => void confirm()}
            >
              {label}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
