import { useT } from "@/lib/i18n";
import {
  AlertDialog,
  Button,
  Description,
  FieldError,
  Label,
  TextArea,
  TextField,
} from "@heroui/react";
import { useEffect, useState, type ReactNode } from "react";

import { describeError } from "./refine/http-error";

/*
 * A confirmation that asks why — pause / cancel a membership, take a player off a roster,
 * cancel a private session. The reason is recorded on the audit trail. `extra` renders
 * above the reason (a switch, a picker) and is part of the same decision.
 */
export function ReasonDialog({
  isOpen,
  onOpenChange,
  title,
  body,
  confirmLabel,
  tone = "danger",
  reasonLabel,
  reasonHint,
  reasonRequired = true,
  requiredMessage,
  extra,
  onConfirm,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  body?: ReactNode;
  confirmLabel: string;
  tone?: "danger" | "default";
  reasonLabel?: string;
  reasonHint?: string;
  reasonRequired?: boolean;
  /** Shown when the required field is left empty (default: "Give a reason"). */
  requiredMessage?: string;
  extra?: ReactNode;
  /** Resolve to close; throw to keep the dialog open with the error shown. */
  onConfirm: (reason: string) => Promise<unknown>;
}) {
  const t = useT();
  reasonLabel ??= t("console.reasonDialog.reason");
  reasonHint ??= t("console.reasonDialog.hint");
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

  const missing = reasonRequired && !reason.trim();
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
        <AlertDialog.Dialog className="sm:max-w-[460px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status={tone === "danger" ? "danger" : "accent"} />
            <AlertDialog.Heading>{title}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">
            {body ? <div className="type-small text-muted">{body}</div> : null}
            {extra}
            <TextField
              className="w-full"
              isInvalid={tried && missing}
              isRequired={reasonRequired}
              name="reason"
              value={reason}
              onChange={setReason}
            >
              <Label>{reasonLabel}</Label>
              <TextArea className="w-full" maxLength={500} rows={3} />
              <Description>{reasonHint}</Description>
              <FieldError>
                {requiredMessage ?? t("console.athletes.statusAction.reasonRequired")}
              </FieldError>
            </TextField>
            {error ? (
              <p className="type-small text-danger" role="alert">
                {error}
              </p>
            ) : null}
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button className="min-h-11 sm:min-h-9" slot="close" variant="tertiary">
              {t("console.onb.banner.cancel")}
            </Button>
            <Button
              className="min-h-11 sm:min-h-9"
              isPending={busy}
              variant={tone === "danger" ? "danger" : "primary"}
              onPress={() => void confirm()}
            >
              {confirmLabel}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
