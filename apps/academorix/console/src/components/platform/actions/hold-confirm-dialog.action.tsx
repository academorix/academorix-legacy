import { AlertDialog, Button, Description, Input, Label, TextField } from "@heroui/react";
import { useEffect, useRef, useState } from "react";

import { PhoneSheet } from "../shell/phone-sheet";
import { useSheetOverlays } from "../responsive-menu";
import { useT } from "@/components/i18n/i18n";

import { HOLD_MS, holdFraction, typedNameMatches } from "./model.action";

/**
 * For an action that cannot be undone (ui.md, "Confirming (one rule)"): type the name of the
 * thing, then press and hold the button. Typing unlocks it; holding fills it from the start
 * edge. Space or Enter held does the same, so it works without a pointer. Letting go early
 * empties it and nothing runs. `onConfirm` resolves to close the dialog.
 */
export function HoldConfirmDialog({
  isOpen,
  onOpenChange,
  action,
  name,
  onConfirm,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  /** The verb ("Delete athlete"). */
  action: string;
  /** What must be typed: "Adam Saleh", "3 athletes". */
  name: string;
  onConfirm: () => void | Promise<unknown>;
}) {
  const t = useT();
  const [typed, setTyped] = useState("");
  const [fraction, setFraction] = useState(0);
  const [busy, setBusy] = useState(false);
  const frame = useRef<number | undefined>(undefined);
  const started = useRef(0);
  const fired = useRef(false);
  const unlocked = typedNameMatches(typed, name);

  // Each opening starts clean, set while rendering (the state starts clean too, so a dialog mounted
  // open needs nothing). The ref and the frame stay with the effect.
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      setTyped("");
      setFraction(0);
    }
  }
  useEffect(() => {
    if (isOpen) fired.current = false;
    return () => {
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    };
  }, [isOpen]);

  const stop = () => {
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    frame.current = undefined;
    if (!fired.current) setFraction(0);
  };

  const finish = async () => {
    fired.current = true;
    setBusy(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } finally {
      setBusy(false);
      fired.current = false;
      setFraction(0);
    }
  };

  const tick = () => {
    // oxlint-disable-next-line react/purity -- tick runs in requestAnimationFrame, never during render
    const f = holdFraction(performance.now() - started.current, HOLD_MS);
    setFraction(f);
    if (f >= 1) {
      frame.current = undefined;
      void finish();
      return;
    }
    frame.current = requestAnimationFrame(tick);
  };

  const start = () => {
    if (!unlocked || busy || frame.current !== undefined) return;
    started.current = performance.now();
    frame.current = requestAnimationFrame(tick);
  };

  const sheet = useSheetOverlays();
  const fields = (
    <>
      <p className="type-small text-muted">{t("console.actions.hold.body")}</p>
      <TextField className="w-full" value={typed} onChange={setTyped}>
        <Label>{t("console.actions.hold.field", { name })}</Label>
        <Input autoComplete="off" className="w-full" />
        <Description>
          {unlocked ? t("console.actions.hold.unlocked") : t("console.actions.hold.locked")}
        </Description>
      </TextField>
    </>
  );
  const holdButton = (
    <Button
      className="relative min-h-11 overflow-hidden"
      isDisabled={!unlocked}
      isPending={busy}
      variant="danger"
      onPressEnd={stop}
      onPressStart={start}
    >
      <span
        aria-hidden
        className="absolute inset-y-0 start-0 bg-danger-foreground/25"
        style={{ width: `${fraction * 100}%` }}
      />
      <span className="relative">{t("console.actions.hold.button", { action })}</span>
    </Button>
  );
  if (sheet) {
    // A phone: a sheet at half height (the field needs room above the keyboard); the button is
    // still press-and-hold, full width.
    const title = t("console.actions.hold.title", { action, name });
    return (
      <PhoneSheet
        ariaLabel={title}
        isOpen={isOpen}
        testId="hold-confirm-sheet"
        onOpenChange={onOpenChange}
      >
        <div className="flex flex-col gap-3 px-4 pt-2">
          <h2 className="type-h4">{title}</h2>
          {fields}
          <div className="flex flex-col-reverse gap-2 [&>button]:min-h-11">
            <Button variant="tertiary" onPress={() => onOpenChange(false)}>
              {t("console.drawer.cancel")}
            </Button>
            {holdButton}
          </div>
        </div>
      </PhoneSheet>
    );
  }
  return (
    <AlertDialog.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[440px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status="danger" />
            <AlertDialog.Heading>
              {t("console.actions.hold.title", { action, name })}
            </AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">{fields}</AlertDialog.Body>
          <AlertDialog.Footer>
            <Button slot="close" variant="tertiary">
              {t("console.drawer.cancel")}
            </Button>
            {holdButton}
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
