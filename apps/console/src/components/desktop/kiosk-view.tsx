import type { ReceptionSession } from "@academorix/api";
import { useDeskCheckIn, useReceptionBoard, useResolveRecord } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Button, Input, Label, TextField } from "@heroui/react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router";

import { useDeskCan } from "@/components/dashboard/front-desk/kit";
import { errorSentence, notify } from "@/components/platform/notify";
import {
  createScanReader,
  firstName,
  KIOSK_IDLE_LOCK_MS,
  locateArrival,
  normalizeScan,
  PIN_PATTERN,
} from "@/lib/desktop/kiosk-model";
import { pinStatus, setPin as savePin, verifyPin, type PinStatus } from "@/lib/desktop/kiosk-pin";
import { invoke, isDesktop, windowLabel } from "@/lib/desktop/runtime";
import { useI18n } from "@/lib/i18n";

/*
 * /front-desk/kiosk — the check-in station (docs/adr/0023, backlog 3D.7): a full-screen window
 * (opened from the menu or Reception) that checks athletes in from a badge. A USB / Bluetooth
 * barcode or QR scanner types the code like a keyboard (`createScanReader` tells a burst from a
 * person); the code is a display id (ATH-000123) or a record QR token, resolved by the server.
 * It checks in with the member's own session and permissions (`reception.checkin`), shows a first
 * name only, locks itself after two idle minutes behind a PIN the shell keeps as a salted hash in
 * the OS keychain (the page never sees it), and clears what it shows after a few seconds.
 */

type Outcome =
  | { tone: "success"; message: string; medical?: string }
  | { tone: "warning" | "danger"; message: string };

const SHOW_MS = 5_000;

export default function KioskView() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const allowed = useDeskCan("reception.checkin");
  const board = useReceptionBoard(undefined, allowed.can);
  const resolve = useResolveRecord();
  const checkIn = useDeskCheckIn();
  const sessions = useMemo(
    () => (board.data?.sessions ?? []) as readonly ReceptionSession[],
    [board.data],
  );

  // null until the shell has answered: the station starts locked when a PIN is set.
  const [pin, setPin] = useState<PinStatus | null>(null);
  const [locked, setLocked] = useState(true);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [manual, setManual] = useState("");
  const busy = useRef(false);

  useEffect(() => {
    let live = true;
    void pinStatus().then((status) => {
      if (!live) return;
      setPin(status);
      setLocked(status.set);
    });
    return () => {
      live = false;
    };
  }, []);

  // The result fades on its own so the next person in the queue never reads the last one's.
  useEffect(() => {
    if (!outcome) return;
    const timer = setTimeout(() => setOutcome(null), SHOW_MS);
    return () => clearTimeout(timer);
  }, [outcome]);

  // Idle → lock (only with a PIN set).
  useEffect(() => {
    if (!pin?.set || locked) return;
    let timer = setTimeout(() => setLocked(true), KIOSK_IDLE_LOCK_MS);
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setLocked(true), KIOSK_IDLE_LOCK_MS);
    };
    const events = ["keydown", "pointerdown", "pointermove"] as const;
    for (const e of events) window.addEventListener(e, reset, { passive: true });
    return () => {
      clearTimeout(timer);
      for (const e of events) window.removeEventListener(e, reset);
    };
  }, [pin, locked]);

  const handleCode = useCallback(
    async (raw: string) => {
      const code = normalizeScan(raw);
      if (!code || busy.current || locked || !allowed.can) return;
      busy.current = true;
      try {
        const ref = await resolve.mutateAsync(code);
        if (ref.type !== "athlete") {
          setOutcome({ tone: "warning", message: t("console.kiosk.notAthlete") });
          return;
        }
        const found = locateArrival(sessions, ref.publicId);
        if (found.kind === "none") {
          setOutcome({ tone: "warning", message: t("console.kiosk.notToday") });
          return;
        }
        if (found.kind === "already") {
          setOutcome({
            tone: "success",
            message: t("console.kiosk.alreadyIn", { name: firstName(found.name) }),
          });
          return;
        }
        await checkIn.mutateAsync({
          eventId: found.eventId as Id<"event">,
          athleteIds: [found.athleteId as Id<"athlete">],
          stage: "checked_in",
        });
        setOutcome({
          tone: "success",
          message: t("console.kiosk.checkedIn", { name: firstName(found.name) }),
          ...(found.medical ? { medical: t("console.kiosk.medical") } : {}),
        });
      } catch (e) {
        const code404 = (e as { code?: string }).code === "not_found";
        setOutcome({
          tone: "danger",
          message: code404 ? t("console.kiosk.notFound") : t("console.kiosk.failed"),
        });
      } finally {
        busy.current = false;
      }
    },
    [allowed.can, checkIn, locked, resolve, sessions, t],
  );

  // The scanner: bursts of keys ending in Enter, anywhere on the page except a text field.
  const handleRef = useRef(handleCode);
  useEffect(() => {
    handleRef.current = handleCode;
  }, [handleCode]);
  useEffect(() => {
    const reader = createScanReader();
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof HTMLElement ? e.target : null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const done = reader.push(e.key, e.timeStamp);
      if (done) {
        e.preventDefault();
        void handleRef.current(done);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The station's own window closes; the same page opened in a browser or the main window goes back to Reception.
  const exit = () => {
    if (isDesktop() && windowLabel() === "kiosk")
      void invoke("close_kiosk_window").catch(() => undefined);
    else void navigate("/front-desk");
  };

  if (!allowed.can)
    return (
      <Shell title={t("console.kiosk.title")}>
        <p className="type-body text-muted" role="alert">
          {t("console.kiosk.noAccess")}
        </p>
      </Shell>
    );

  if (!pin)
    return (
      <Shell title={t("console.kiosk.title")}>
        <p className="type-body text-muted" role="status">
          {t("console.kiosk.loading")}
        </p>
      </Shell>
    );

  if (locked && pin.set)
    return (
      <Shell title={t("console.kiosk.locked")}>
        <Keypad initialWait={pin.retryAfter} onUnlock={() => setLocked(false)} />
      </Shell>
    );

  return (
    <Shell
      actions={
        <>
          {pin.set ? (
            <Button size="sm" variant="secondary" onPress={() => setLocked(true)}>
              {t("console.kiosk.lock")}
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" onPress={exit}>
            {t("console.kiosk.exit")}
          </Button>
        </>
      }
      title={t("console.kiosk.title")}
    >
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-8">
        <div className="space-y-2 text-center">
          <p className="type-h1">{t("console.kiosk.scan")}</p>
          <p className="type-body text-muted">{t("console.kiosk.scanHint")}</p>
        </div>

        <div aria-live="polite" className="min-h-28 text-center" role="status">
          {outcome ? (
            <div className="space-y-2">
              <p
                className={
                  outcome.tone === "success"
                    ? "type-h2 text-success"
                    : outcome.tone === "warning"
                      ? "type-h2 text-warning"
                      : "type-h2 text-danger"
                }
              >
                {outcome.message}
              </p>
              {"medical" in outcome && outcome.medical ? (
                <p className="type-body font-semibold text-warning">{outcome.medical}</p>
              ) : null}
            </div>
          ) : null}
        </div>

        <form
          className="mx-auto flex w-full max-w-md items-end gap-2"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            const v = manual;
            setManual("");
            void handleCode(v);
          }}
        >
          <TextField className="flex-1" fullWidth name="code" value={manual} onChange={setManual}>
            <Label>{t("console.kiosk.manualLabel")}</Label>
            <Input
              autoComplete="off"
              dir="ltr"
              placeholder={t("console.kiosk.manualPlaceholder")}
            />
          </TextField>
          <Button isDisabled={!manual.trim()} type="submit" variant="primary">
            {t("console.kiosk.find")}
          </Button>
        </form>

        {!pin.available ? null : !pin.set ? (
          <SetPin onSet={() => setPin({ available: true, set: true, retryAfter: 0 })} />
        ) : (
          <p className="type-small text-center text-muted">{t("console.kiosk.idleLock")}</p>
        )}
      </div>
    </Shell>
  );
}

function Shell({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="flex min-h-dvh flex-col gap-6 bg-background px-6 py-5" id="main">
      <header className="flex items-center justify-between gap-3">
        <h1 className="type-h3">{title}</h1>
        <div className="flex items-center gap-2">{actions}</div>
      </header>
      {children}
    </main>
  );
}

/** Set the lock PIN (first run). The shell stores a salted hash in the OS keychain, never the digits. */
function SetPin({ onSet }: { onSet: () => void }) {
  const { t } = useI18n();
  const [value, setValue] = useState("");
  return (
    <form
      className="mx-auto flex w-full max-w-md flex-col gap-2 border-t border-separator pt-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (!PIN_PATTERN.test(value)) return;
        savePin(value).then(
          () => {
            setValue("");
            onSet();
          },
          (err: unknown) =>
            notify.danger(t("console.kiosk.failed"), { description: errorSentence(err) }),
        );
      }}
    >
      <p className="type-small text-muted">{t("console.kiosk.setPinHint")}</p>
      <div className="flex items-end gap-2">
        <TextField className="flex-1" fullWidth name="new-pin" value={value} onChange={setValue}>
          <Label>{t("console.kiosk.pin")}</Label>
          <Input
            autoComplete="off"
            dir="ltr"
            inputMode="numeric"
            maxLength={8}
            placeholder={t("console.kiosk.pinHint")}
            type="password"
          />
        </TextField>
        <Button isDisabled={!PIN_PATTERN.test(value)} type="submit" variant="secondary">
          {t("console.kiosk.setPin")}
        </Button>
      </div>
    </form>
  );
}

/**
 * The lock screen: a PIN field. The shell counts wrong tries (five in a row close the keypad for
 * 30 s, doubling to 5 min, and the wait survives a relaunch) and answers how long to wait.
 */
function Keypad({ initialWait, onUnlock }: { initialWait: number; onUnlock: () => void }) {
  const { t } = useI18n();
  const [value, setValue] = useState("");
  const [until, setUntil] = useState(() => (initialWait > 0 ? Date.now() + initialWait * 1000 : 0));
  const [now, setNow] = useState(() => Date.now());
  const [wrong, setWrong] = useState(false);
  const waiting = Math.max(0, Math.ceil((until - now) / 1000));

  useEffect(() => {
    if (until <= Date.now()) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [until]);

  return (
    <form
      className="mx-auto flex w-full max-w-xs flex-1 flex-col justify-center gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (waiting > 0 || !PIN_PATTERN.test(value)) return;
        verifyPin(value).then(
          (verdict) => {
            setValue("");
            if (verdict.ok) {
              onUnlock();
              return;
            }
            setWrong(true);
            if (verdict.retryAfter > 0) {
              setUntil(Date.now() + verdict.retryAfter * 1000);
              setNow(Date.now());
            }
          },
          () => setWrong(true),
        );
      }}
    >
      <TextField
        autoFocus
        fullWidth
        isInvalid={wrong}
        name="pin"
        value={value}
        onChange={(v) => {
          setValue(v);
          setWrong(false);
        }}
      >
        <Label>{t("console.kiosk.pin")}</Label>
        <Input
          autoComplete="off"
          dir="ltr"
          inputMode="numeric"
          maxLength={8}
          placeholder={t("console.kiosk.pinHint")}
          type="password"
        />
      </TextField>
      <div aria-live="polite" role="status">
        {waiting > 0 ? (
          <p className="type-small text-danger">{t("console.kiosk.wait", { seconds: waiting })}</p>
        ) : wrong ? (
          <p className="type-small text-danger">{t("console.kiosk.wrongPin")}</p>
        ) : null}
      </div>
      <Button isDisabled={waiting > 0 || !PIN_PATTERN.test(value)} type="submit" variant="primary">
        {t("console.kiosk.unlock")}
      </Button>
    </form>
  );
}
