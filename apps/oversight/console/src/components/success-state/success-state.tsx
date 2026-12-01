import { CircleCheckFill } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { ActionLink } from "@/components/pressable/pressable";
import { useT } from "@/components/i18n/i18n";

/*
 * The last step of a flow (apps/academorix/help/src/internal/standards/ui.md "The last step: one success state"): a sheet's
 * or a stepped page's completion, never a hand-made "Done" line and never said twice (no toast
 * beside it). Top to bottom: the icon with a heading that says what was done, what happens next
 * in one or two plain sentences, links to what was made, then the step's own details.
 *
 * In a sheet (`onFinish`), Finish is the foot's main button and the step closes itself after a
 * countdown: the time left is text beside "Keep open", a screen reader hears it once, it waits
 * while the tab is hidden and stops for good at any press or key inside the step. No motion
 * carries meaning, so reduced motion changes nothing.
 */

const CLOSE_AFTER_SECONDS = 10;

export function SuccessState({
  title,
  next,
  links,
  children,
  onFinish,
}: {
  /** What was done, as a sentence. */
  title: ReactNode;
  /** What happens next, one or two plain sentences. */
  next?: ReactNode;
  /** Links to what was made (a handful at most). */
  links?: readonly { label: string; href: string }[];
  /** The step's own details and follow-ups. */
  children?: ReactNode;
  /** Closes the step (the sheet's Finish). Without it nothing counts down. */
  onFinish?: () => void;
}) {
  const t = useT();
  const nextId = useId();
  const [remaining, setRemaining] = useState(CLOSE_AFTER_SECONDS);
  const [stopped, setStopped] = useState(false);
  const finish = useRef(onFinish);
  useEffect(() => {
    finish.current = onFinish;
  }, [onFinish]);
  const running = Boolean(onFinish) && !stopped;

  // A live region announces a change, not its first content: fill it a moment after mount.
  const [announce, setAnnounce] = useState("");
  useEffect(() => {
    if (!running) return;
    const id = window.setTimeout(
      () => setAnnounce(t("oversight.success.closingAnnounce", { seconds: CLOSE_AFTER_SECONDS })),
      400,
    );
    return () => window.clearTimeout(id);
  }, [running, t]);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(
      () => setRemaining((r) => (document.visibilityState === "visible" ? Math.max(0, r - 1) : r)),
      1000,
    );
    return () => window.clearInterval(id);
  }, [running]);
  useEffect(() => {
    if (running && remaining === 0) finish.current?.();
  }, [running, remaining]);

  return (
    // Any press or key inside the step means the person is reading or acting: the countdown stops.
    <div
      className="space-y-4"
      onKeyDownCapture={() => setStopped(true)}
      onPointerDownCapture={() => setStopped(true)}
    >
      <div className="flex items-start gap-3" role="status">
        <CircleCheckFill aria-hidden className="mt-1 size-6 shrink-0 text-success" />
        <h2 className="type-section-title text-lg">{title}</h2>
      </div>
      {next ? (
        <section aria-labelledby={nextId} className="space-y-1">
          <h3 className="text-sm font-semibold text-muted" id={nextId}>
            {t("oversight.success.next")}
          </h3>
          <div className="max-w-prose text-sm">{next}</div>
        </section>
      ) : null}
      {links?.length ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {links.map((l) => (
            <li key={l.href}>
              <ActionLink href={l.href}>{l.label}</ActionLink>
            </li>
          ))}
        </ul>
      ) : null}
      {children}
      {running ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-separator pt-3">
          <p aria-hidden className="text-sm text-muted">
            {t("oversight.success.closingIn", { seconds: remaining })}
          </p>
          <Button size="sm" variant="ghost" onPress={() => setStopped(true)}>
            {t("oversight.success.keepOpen")}
          </Button>
        </div>
      ) : null}
      {/* Said once when the countdown starts; never every second. */}
      <p aria-live="polite" className="sr-only">
        {running ? announce : ""}
      </p>
    </div>
  );
}
