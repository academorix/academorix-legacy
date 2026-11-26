import {
  AlertDialog,
  Button,
  Description,
  FieldError,
  Label,
  TextArea,
  TextField,
} from "@heroui/react";
import { useState, type ReactNode } from "react";

import { describeError } from "../refine/http-error";
import { noteMissing, noteToSend } from "./decision-model";

/*
 * One dialog for a decision that may ask for a note: approve, decline with a reason, cancel,
 * suspend. ReasonDialog, NoteDialog and the athlete status dialog are thin wrappers that
 * only choose words, width and button style. `onConfirm` resolves to close; a throw keeps
 * the dialog open with the error shown.
 */
export interface DecisionNote {
  label: string;
  hint?: string;
  required: boolean;
  requiredMessage: string;
  name?: string;
  maxLength?: number;
}

export function DecisionDialog({
  isOpen,
  onOpenChange,
  title,
  body,
  confirmLabel,
  cancelLabel,
  tone = "danger",
  neutralVariant = "primary",
  width = 440,
  tall = false,
  note,
  extra,
  onConfirm,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  body?: ReactNode;
  confirmLabel: ReactNode;
  cancelLabel: string;
  tone?: "danger" | "default";
  /** Confirm button style when the tone is not danger. */
  neutralVariant?: "primary" | "secondary";
  width?: 440 | 460;
  /** 44 px buttons on a phone. */
  tall?: boolean;
  /** Omit for a plain confirmation. */
  note?: DecisionNote;
  /** Rendered above the note, part of the same decision. */
  extra?: ReactNode;
  onConfirm: (note: string) => Promise<unknown>;
}) {
  const [text, setText] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Each opening starts clean (adjusted while rendering, not in an effect).
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      setText("");
      setTried(false);
      setError(null);
    }
  }

  const danger = tone === "danger";
  const missing = noteMissing(Boolean(note?.required), text);
  const confirm = async () => {
    setTried(true);
    if (missing) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm(noteToSend(text));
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
        <AlertDialog.Dialog className={width === 460 ? "sm:max-w-[460px]" : "sm:max-w-[440px]"}>
          <AlertDialog.Header>
            <AlertDialog.Icon status={danger ? "danger" : "accent"} />
            <AlertDialog.Heading>{title}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">
            {body ? <div className="type-small text-muted">{body}</div> : null}
            {extra}
            {note ? (
              <TextField
                className="w-full"
                isInvalid={tried && missing}
                isRequired={note.required}
                name={note.name ?? "reason"}
                value={text}
                onChange={setText}
              >
                <Label>{note.label}</Label>
                <TextArea className="w-full" maxLength={note.maxLength} rows={3} />
                {note.hint ? <Description>{note.hint}</Description> : null}
                <FieldError>{note.requiredMessage}</FieldError>
              </TextField>
            ) : null}
            {error ? (
              <p className="type-small text-danger" role="alert">
                {error}
              </p>
            ) : null}
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button
              className={tall ? "min-h-11 sm:min-h-9" : undefined}
              slot="close"
              variant="tertiary"
            >
              {cancelLabel}
            </Button>
            <Button
              className={tall ? "min-h-11 sm:min-h-9" : undefined}
              isPending={busy}
              variant={danger ? "danger" : neutralVariant}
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
