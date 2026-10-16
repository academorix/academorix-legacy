import { Button, Description, Modal } from "@heroui/react";
import { useState } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";
import {
  saveIdleMinutes,
  savePin,
  type IdleMinutes,
  type LockStorage,
  type PinRecord,
} from "@/lib/kiosk-lock";

import { IdlePicker } from "./idle-picker";
import { PinSetup } from "./pin-setup";

/*
 * Lock settings, reached from the unlocked station (so the person has already proved the PIN):
 * the idle timeout, and a new PIN. Both stay on this device.
 */
export function SettingsDialog({
  isOpen,
  onOpenChange,
  storage,
  storageKey,
  record,
  onChanged,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  storage: LockStorage;
  storageKey: string;
  record: PinRecord;
  onChanged: (record: PinRecord) => void;
}) {
  const t = useT();
  const [changing, setChanging] = useState(false);
  const close = (open: boolean) => {
    if (!open) setChanging(false);
    onOpenChange(open);
  };
  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={close}>
      <Modal.Container size="sm">
        <Modal.Dialog>
          <Modal.CloseTrigger aria-label={t("console.kiosk.settings.close")} />
          <Modal.Header>
            <Modal.Heading>{t("console.kiosk.station.settings")}</Modal.Heading>
            <Description>{t("console.kiosk.settings.description")}</Description>
          </Modal.Header>
          <Modal.Body className="space-y-5">
            {changing ? (
              <PinSetup
                onChosen={async (pin) => {
                  const saved = await savePin(storage, storageKey, pin, record.idleMinutes);
                  onChanged(saved);
                  setChanging(false);
                  notify.success(t("console.kiosk.lock.saved"));
                }}
              />
            ) : (
              <>
                <IdlePicker
                  value={record.idleMinutes}
                  onChange={(minutes: IdleMinutes) => {
                    const next = saveIdleMinutes(storage, storageKey, minutes);
                    if (next) onChanged(next);
                  }}
                />
                <Button variant="secondary" onPress={() => setChanging(true)}>
                  {t("console.kiosk.settings.changePin")}
                </Button>
              </>
            )}
          </Modal.Body>
          {changing ? (
            <Modal.Footer>
              <Button variant="ghost" onPress={() => setChanging(false)}>
                {t("console.kiosk.lock.cancel")}
              </Button>
            </Modal.Footer>
          ) : null}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
