import { Button } from "@heroui/react";
import { useEffect, useRef, useState, type ComponentProps } from "react";

import { useT } from "@/components/i18n/i18n";

/*
 * The inline "press again to confirm" button (apps/academorix/docs/src/internal/standards/ui.md, "Confirming"): for a
 * discard-style action whose mistake is cheap (throw away edits you can retype, a scan you
 * can redo). The first press arms it and the label says what the second press does; it
 * disarms after a few seconds or when focus leaves. Irreversible actions never use it: they
 * open a ConfirmDialog.
 */

const DISARM_MS = 4000;
/** An in-place confirmation of an action that reaches people stays armed longer: the person is reading who is reached. */
export const DISARM_PEOPLE_MS = 8000;

type ButtonProps = Omit<ComponentProps<typeof Button>, "onPress" | "children">;

export function ConfirmPressButton({
  label,
  armedLabel,
  announce,
  disarmMs = DISARM_MS,
  onConfirm,
  ...button
}: ButtonProps & {
  /** The resting label, e.g. "Discard". */
  label: string;
  /** The armed label, e.g. "Press again to discard". */
  armedLabel: string;
  /** What a screen reader hears when it arms ("Press again to message 12 guardians"). Defaults to the generic sentence. */
  announce?: string;
  /** How long it stays armed, in ms. */
  disarmMs?: number;
  onConfirm: () => void;
}) {
  const t = useT();
  const [armed, setArmed] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const disarm = () => {
    window.clearTimeout(timer.current);
    setArmed(false);
  };

  return (
    <>
      <Button
        {...button}
        onBlur={disarm}
        onKeyDown={(e) => {
          if (armed && e.key === "Escape") {
            e.stopPropagation();
            disarm();
          }
        }}
        onPress={() => {
          if (armed) {
            disarm();
            onConfirm();
            return;
          }
          setArmed(true);
          timer.current = window.setTimeout(() => setArmed(false), disarmMs);
        }}
      >
        {armed ? armedLabel : label}
      </Button>
      <span aria-live="polite" className="sr-only" role="status">
        {armed ? (announce ?? t("console.confirmPress.announce")) : ""}
      </span>
    </>
  );
}
