import { useEffectiveSettings } from "@academorix/api/react";
import { Lock } from "@gravity-ui/icons";
import { Button, Description, Input, Label, Modal, TextField } from "@heroui/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";

import { useConsoleSession } from "@/lib/console-session";
import { useT } from "@/lib/i18n";

import {
  isIdle,
  MAX_MISSES,
  newPinRecord,
  parsePinRecord,
  relockMs,
  tryPin,
  validPin,
  type PinRecord,
} from "./desk-lock-model";
import { DESK_LOCKED_KEY as LOCKED_KEY } from "./desk-access";
import { DeskClock } from "./desk-clock";

/*
 * Shared-desk lock (OD-7) for the Desk: the lock button, the idle relock and the privacy cover
 * that hides every name and photo until the member's desk PIN unlocks it. The locked flag lives
 * in this tab's sessionStorage, so a reload stays locked. Without a PIN the only way back is to
 * sign out and in again.
 */

const pinKey = (userId: string) => `academorix.desk.pin.${userId}`;

const read = (store: () => Storage, key: string) => {
  try {
    return store().getItem(key);
  } catch {
    return null;
  }
};
const write = (store: () => Storage, key: string, value: string | null) => {
  try {
    if (value === null) store().removeItem(key);
    else store().setItem(key, value);
  } catch {
    /* private mode: the lock still works for this page's life */
  }
};
const session = () => sessionStorage;
const local = () => localStorage;

export function useDeskLock({ idleRelock }: { idleRelock: boolean }) {
  const userId = useConsoleSession().me?.user.id ?? "";
  const entries = useEffectiveSettings("user").data?.entries;
  const ms = relockMs(entries);
  const [locked, setLocked] = useState(() => read(session, LOCKED_KEY) === "1");
  const [settingPin, setSettingPin] = useState(false);
  const [pin, setPin] = useState<PinRecord | null>(() =>
    parsePinRecord(read(local, pinKey(userId))),
  );

  const savePin = useCallback(
    (r: PinRecord | null) => {
      setPin(r);
      write(local, pinKey(userId), r ? JSON.stringify(r) : null);
    },
    [userId],
  );
  const setLock = useCallback((on: boolean) => {
    setLocked(on);
    write(session, LOCKED_KEY, on ? "1" : null);
  }, []);
  /** The lock button: a first lock asks for a PIN, so the desk can be unlocked again. */
  const lock = useCallback(() => (pin ? setLock(true) : setSettingPin(true)), [pin, setLock]);

  const last = useRef(Date.now());
  useEffect(() => {
    if (!idleRelock || locked) return;
    last.current = Date.now();
    const touch = () => (last.current = Date.now());
    const events = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    for (const e of events) window.addEventListener(e, touch, { passive: true });
    const timer = window.setInterval(() => {
      if (isIdle(last.current, Date.now(), ms)) setLock(true);
    }, 5_000);
    return () => {
      for (const e of events) window.removeEventListener(e, touch);
      window.clearInterval(timer);
    };
  }, [idleRelock, locked, ms, setLock]);

  return {
    locked,
    lock,
    setLock,
    pin,
    savePin,
    settingPin,
    setSettingPin,
    relockMinutes: ms / 60_000,
  };
}

type DeskLock = ReturnType<typeof useDeskLock>;

export function DeskLockButton({ desk }: { desk: DeskLock }) {
  const t = useT();
  return (
    <Button
      isIconOnly
      aria-label={t("console.desk.lock.lock")}
      className="size-11 shrink-0"
      variant="ghost"
      onPress={desk.lock}
    >
      <Lock aria-hidden className="size-5" />
    </Button>
  );
}

/** The privacy cover: nothing of the desk shows underneath while locked. */
export function DeskLockScreen({ desk, academy }: { desk: DeskLock; academy: string }) {
  const t = useT();
  const navigate = useNavigate();
  const { signOut } = useConsoleSession();
  const [value, setValue] = useState("");
  const [misses, setMisses] = useState(desk.pin?.misses ?? 0);
  const [busy, setBusy] = useState(false);
  if (!desk.locked) return null;

  const leave = () => {
    desk.setLock(false);
    void signOut().then(() => navigate("/signed-out", { replace: true }));
  };
  const unlock = async () => {
    if (!desk.pin) return;
    setBusy(true);
    const r = await tryPin(desk.pin, value);
    setBusy(false);
    setValue("");
    desk.savePin(r.record);
    setMisses(r.record.misses);
    if (r.ok) desk.setLock(false);
    else if (r.signOut) {
      desk.savePin(null);
      leave();
    }
  };

  return (
    <div
      aria-labelledby="desk-locked-title"
      aria-modal="true"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-background p-4"
      data-testid="desk-locked"
      role="dialog"
    >
      <div className="w-full max-w-sm space-y-6 text-center">
        <div className="space-y-1">
          <Lock aria-hidden className="mx-auto size-8 text-muted" />
          <p className="bidi-name type-small text-muted" dir="auto">
            {academy}
          </p>
          <h1 className="type-h2" id="desk-locked-title">
            {t("console.desk.lock.title")}
          </h1>
          <DeskClock className="type-h2 block text-muted tabular-nums" />
        </div>
        {desk.pin ? (
          <form
            className="space-y-3 text-start"
            onSubmit={(e) => {
              e.preventDefault();
              void unlock();
            }}
          >
            <TextField fullWidth value={value} onChange={setValue}>
              <Label>{t("console.desk.lock.pin")}</Label>
              <Input
                autoFocus
                autoComplete="off"
                className="type-h3 min-h-12 text-center tracking-widest"
                dir="ltr"
                inputMode="numeric"
                maxLength={6}
                type="password"
              />
              {misses > 0 ? (
                <Description>
                  {t("console.desk.lock.wrong", { left: Math.max(MAX_MISSES - misses, 0) })}
                </Description>
              ) : null}
            </TextField>
            <Button
              fullWidth
              className="min-h-12"
              isDisabled={!validPin(value)}
              isPending={busy}
              type="submit"
              variant="primary"
            >
              {t("console.desk.lock.unlock")}
            </Button>
          </form>
        ) : (
          <p className="type-small text-muted">{t("console.desk.lock.noPin")}</p>
        )}
        <Button className="min-h-12" variant="ghost" onPress={leave}>
          {t("console.desk.lock.signOut")}
        </Button>
      </div>
    </div>
  );
}

/** Set (or change) the desk PIN; on save the desk locks. */
export function SetPinDialog({ desk }: { desk: DeskLock }) {
  const t = useT();
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const mismatch = again.length > 0 && again !== pin;
  const close = () => {
    setPin("");
    setAgain("");
    desk.setSettingPin(false);
  };
  const save = async () => {
    desk.savePin(await newPinRecord(pin));
    close();
    desk.setLock(true);
  };
  return (
    <Modal.Backdrop isOpen={desk.settingPin} onOpenChange={(o) => !o && close()}>
      <Modal.Container size="sm">
        <Modal.Dialog>
          <Modal.CloseTrigger aria-label={t("console.desk.lock.cancel")} />
          <Modal.Header>
            <Modal.Heading>{t("console.desk.lock.setTitle")}</Modal.Heading>
            <Description>
              {t("console.desk.lock.setHelp", { minutes: desk.relockMinutes })}
            </Description>
          </Modal.Header>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (validPin(pin) && pin === again) void save();
            }}
          >
            <Modal.Body className="space-y-3">
              <TextField fullWidth value={pin} onChange={setPin}>
                <Label>{t("console.desk.lock.newPin")}</Label>
                <Input dir="ltr" inputMode="numeric" maxLength={6} type="password" />
                <Description>{t("console.desk.lock.pinRule")}</Description>
              </TextField>
              <TextField fullWidth isInvalid={mismatch} value={again} onChange={setAgain}>
                <Label>{t("console.desk.lock.repeatPin")}</Label>
                <Input dir="ltr" inputMode="numeric" maxLength={6} type="password" />
                {mismatch ? <Description>{t("console.desk.lock.mismatch")}</Description> : null}
              </TextField>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="ghost" onPress={close}>
                {t("console.desk.lock.cancel")}
              </Button>
              <Button isDisabled={!validPin(pin) || pin !== again} type="submit" variant="primary">
                {t("console.desk.lock.setAndLock")}
              </Button>
            </Modal.Footer>
          </form>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
