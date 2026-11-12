import { Button, Description, Modal } from "@heroui/react";
import { useState } from "react";

import { notify } from "@/components/platform";
import { useT } from "@/lib/i18n";
import {
  changePin,
  saveIdleMinutes,
  type IdleMinutes,
  type LockStorage,
  type PinRecord,
} from "@/lib/kiosk-lock";

import { IdlePicker } from "./idle-picker";
import { PinEntry } from "./pin-entry";
import { PinSetup } from "./pin-setup";

/*
 * Lock settings, reached from the unlocked station: the idle timeout, and a new PIN. Both stay on
 * this device. A new PIN needs the current one first (review H1): the station is family-facing
 * while unlocked, so being at it is not proof of being staff.
 */
export function SettingsDialog({
  isOpen,
  onOpenChange,
  storage,
  storageKey,
  record,
  onChanged,
  onSignOut,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  storage: LockStorage;
  storageKey: string;
  record: PinRecord;
  onChanged: (record: PinRecord) => void;
  /** The tenth wrong PIN (here or anywhere on the station): end the session. */
  onSignOut: () => void;
}) {
  const t = useT();
  // "verify": the current PIN; "choose": the new one (with the verified current PIN kept to re-check).
  const [step, setStep] = useState<"list" | "verify" | "choose">("list");
  const [oldPin, setOldPin] = useState("");
  const back = () => {
    setStep("list");
    setOldPin("");
  };
  const close = (open: boolean) => {
    if (!open) back();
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
            {step === "verify" ? (
              <div className="space-y-4">
                <p className="type-small text-center text-muted">
                  {t("console.kiosk.settings.currentPin")}
                </p>
                <PinEntry
                  record={record}
                  storage={storage}
                  storageKey={storageKey}
                  onSignOut={onSignOut}
                  onVerified={(pin) => {
                    setOldPin(pin);
                    setStep("choose");
                  }}
                />
              </div>
            ) : step === "choose" ? (
              <PinSetup
                onChosen={async (pin) => {
                  const r = await changePin(storage, storageKey, oldPin, pin, Date.now());
                  if (!r.ok) {
                    if (r.reason === "none" || (r.reason === "wrong" && r.signOut)) onSignOut();
                    back();
                    throw new Error("change_pin_refused");
                  }
                  onChanged(r.record);
                  back();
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
                <Button variant="secondary" onPress={() => setStep("verify")}>
                  {t("console.kiosk.settings.changePin")}
                </Button>
              </>
            )}
          </Modal.Body>
          {step !== "list" ? (
            <Modal.Footer>
              <Button variant="ghost" onPress={back}>
                {t("console.kiosk.lock.cancel")}
              </Button>
            </Modal.Footer>
          ) : null}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
