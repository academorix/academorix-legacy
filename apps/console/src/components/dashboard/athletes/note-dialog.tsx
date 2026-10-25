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

import { useT } from "@/lib/i18n";

import { describeError } from "../refine/http-error";

export interface NoteDialogSpec {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  tone?: "danger" | "default";
  /** Omit for a plain confirmation. */
  note?: { label: string; required: boolean; description?: string };
  /** Resolve to close; throw to keep the dialog open with the error shown. */
  run: (note: string) => Promise<unknown>;
}

/**
 * A confirmation with an optional note (reject a transfer, remove a guardian, end an
 * enrollment). Controlled by `spec`: non-null opens it.
 */
export function NoteDialog({
  spec,
  onClose,
}: {
  spec: NoteDialogSpec | null;
  onClose: () => void;
}) {
  const t = useT();
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (spec) {
      setNote("");
      setTried(false);
      setError(null);
    }
  }, [spec]);

  const missing = Boolean(spec?.note?.required) && !note.trim();
  const danger = spec?.tone === "danger";

  const confirm = async () => {
    if (!spec) return;
    setTried(true);
    if (missing) return;
    setBusy(true);
    setError(null);
    try {
      await spec.run(note.trim());
      onClose();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog.Backdrop isOpen={spec !== null} onOpenChange={(open) => !open && onClose()}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[440px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status={danger ? "danger" : "accent"} />
            <AlertDialog.Heading>{spec?.title}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">
            <div className="type-small text-muted">{spec?.body}</div>
            {spec?.note ? (
              <TextField
                className="w-full"
                isInvalid={tried && missing}
                isRequired={spec.note.required}
                name="note"
                value={note}
                onChange={setNote}
              >
                <Label>{spec.note.label}</Label>
                <TextArea className="w-full" rows={3} />
                {spec.note.description ? <Description>{spec.note.description}</Description> : null}
                <FieldError>{t("console.athletes.note.required")}</FieldError>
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
              {spec?.confirmLabel}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
