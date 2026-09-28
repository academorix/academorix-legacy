import type { AthleteStatusAction } from "@academorix/domain";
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

import { describeError } from "../refine/http-error";

/*
 * Suspend / reactivate / archive — one confirmation for a single athlete (profile) and
 * for a selection (bulk). Suspend and archive need a reason; it's recorded on the
 * athlete's lifecycle history and shown on the timeline.
 */

export const STATUS_ACTION_LABEL: Readonly<Record<AthleteStatusAction, string>> = {
  suspend: "Suspend",
  reactivate: "Reactivate",
  archive: "Archive",
};

export const STATUS_ACTION_PAST: Readonly<Record<AthleteStatusAction, string>> = {
  suspend: "Suspended",
  reactivate: "Reactivated",
  archive: "Archived",
};

const BODY: Readonly<Record<AthleteStatusAction, string>> = {
  suspend:
    "Suspended athletes stay on their teams' records but show as suspended until someone reactivates them.",
  reactivate: "They return to active lists and rosters.",
  archive:
    "They leave rosters and active lists and their active enrollments end today. Their history stays, and they can be reactivated later.",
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
  const label = STATUS_ACTION_LABEL[action];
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
              {label} {subject}?
            </AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">
            <p className="text-sm text-muted">{BODY[action]}</p>
            {action !== "reactivate" ? (
              <TextField
                className="w-full"
                isInvalid={tried && missing}
                isRequired={reasonRequired}
                name="reason"
                value={reason}
                onChange={setReason}
              >
                <Label>Reason</Label>
                <TextArea className="w-full" rows={3} />
                <Description>Recorded on the athlete&apos;s history.</Description>
                <FieldError>Give a reason</FieldError>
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
              Cancel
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
