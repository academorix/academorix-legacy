import { Description, Modal } from "@heroui/react";

import { useT } from "@/components/i18n/i18n";
import type { LockStorage, PinRecord } from "@/functions/kiosk-lock.function";

import { PinEntry } from "./pin-entry";

/**
 * "A member of staff, please": a dialog that asks for the station's PIN before an action that
 * must not be done by whoever is standing at the screen. `onVerified` runs only after the PIN
 * was accepted; closing the dialog does nothing.
 */
export function PinConfirm({
  isOpen,
  title,
  description,
  storage,
  storageKey,
  record,
  onVerified,
  onCancel,
  onSignOut,
}: {
  isOpen: boolean;
  title: string;
  description: string;
  storage: LockStorage;
  storageKey: string;
  record: PinRecord;
  onVerified: () => void;
  onCancel: () => void;
  onSignOut: () => void;
}) {
  const t = useT();
  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={(open) => !open && onCancel()}>
      <Modal.Container size="sm">
        <Modal.Dialog>
          <Modal.CloseTrigger aria-label={t("console.kiosk.settings.close")} />
          <Modal.Header>
            <Modal.Heading>{title}</Modal.Heading>
            <Description>{description}</Description>
          </Modal.Header>
          <Modal.Body>
            {isOpen ? (
              <PinEntry
                record={record}
                storage={storage}
                storageKey={storageKey}
                onSignOut={onSignOut}
                onVerified={() => onVerified()}
              />
            ) : null}
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
