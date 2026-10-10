import { Button, FieldError, Input, Label, Modal, TextField } from "@heroui/react";
import { useEffect, useState } from "react";

import { useT } from "@/lib/i18n";

/** Name the current filters, search, sort and columns as a personal view (spec 051 D8). */
export function SaveViewDialog({
  isOpen,
  onOpenChange,
  onSave,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (label: string) => void;
}) {
  const t = useT();
  const [label, setLabel] = useState("");
  const [tried, setTried] = useState(false);
  useEffect(() => {
    if (isOpen) {
      setLabel("");
      setTried(false);
    }
  }, [isOpen]);
  const name = label.trim();
  const submit = () => {
    setTried(true);
    if (!name) return;
    onSave(name.slice(0, 60));
    onOpenChange(false);
  };
  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal.Container size="sm">
        <Modal.Dialog>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{t("console.table.saveView")}</Modal.Heading>
          </Modal.Header>
          <Modal.Body>
            <form
              id="save-view"
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              <TextField
                autoFocus
                className="w-full"
                isInvalid={tried && !name}
                isRequired
                name="label"
                value={label}
                onChange={setLabel}
              >
                <Label>{t("console.table.viewName")}</Label>
                <Input maxLength={60} />
                <FieldError>{t("console.table.viewNameRequired")}</FieldError>
              </TextField>
            </form>
          </Modal.Body>
          <Modal.Footer>
            <Button slot="close" variant="tertiary">
              {t("common.cancel")}
            </Button>
            <Button form="save-view" type="submit" variant="primary">
              {t("console.table.saveView")}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
