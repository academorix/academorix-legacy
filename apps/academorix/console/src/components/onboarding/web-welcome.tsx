import { useMediaQuery } from "@academorix/console-kit";
import { Button } from "@heroui/react";

import { useT } from "@/components/i18n/i18n";
import { OPENING_PACE, openingSchedule, startOpening } from "@/functions/opening-audio.function";
import {
  TOUCH_QUERY,
  WEB_OPENING_HOLD_MS,
  openingHintKey,
  type WelcomeEnd,
} from "@/functions/web-welcome-model";

import { OPENING_SPORTS, Opening } from "./opening";

/*
 * The web console's first-open welcome (ACA-2835): the desktop app's brand opening as it is,
 * silent (browsers block sound that no one asked for, and the owner asked for none outside the
 * desktop app), with a shorter rest on the mark so the whole of it fits in three seconds. A
 * screen reader hears "Welcome to Academorix" and lands on Skip; any key or click skips too.
 * Under reduced motion it is the mark alone. Loaded only when it plays (`web-welcome-gate.tsx`).
 */

const SCHEDULE = openingSchedule(OPENING_SPORTS.length, {
  ...OPENING_PACE,
  holdMs: WEB_OPENING_HOLD_MS,
});

const startSilent = () => startOpening(SCHEDULE, { sound: false, hitUrl: null, platform: "other" });

export default function WebWelcome({
  onDone,
  touch,
}: {
  onDone: (how: WelcomeEnd) => void;
  /** Whether the input is a finger; the screen's own answer when not given (a test gives it). */
  touch?: boolean;
}) {
  const t = useT();
  const touchScreen = useMediaQuery(TOUCH_QUERY);
  const hint = t(openingHintKey(touch ?? touchScreen));
  return (
    <div
      aria-labelledby="web-welcome-title"
      aria-modal="true"
      className="web-welcome fixed inset-0 isolate flex min-h-0 flex-col overflow-hidden bg-background text-foreground"
      data-testid="web-welcome"
      role="dialog"
    >
      <h1 className="sr-only" id="web-welcome-title">
        {t("console.opening.title")}
      </h1>
      <div className="flex h-16 shrink-0 items-center justify-end px-6">
        {/* The first focus, so a screen reader or keyboard can leave at once. */}
        <Button
          autoFocus
          className="text-muted"
          size="sm"
          variant="ghost"
          onPress={() => onDone("skip")}
        >
          {t("console.opening.skip")}
        </Button>
      </div>
      <div className="min-h-0 flex-1">
        <Opening hint={hint} schedule={SCHEDULE} start={startSilent} onDone={onDone} />
      </div>
    </div>
  );
}
