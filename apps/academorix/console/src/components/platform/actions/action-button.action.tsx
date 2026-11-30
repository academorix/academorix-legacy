import { Check, TriangleExclamation } from "@gravity-ui/icons";
import { Button, Tooltip } from "@heroui/react";
import type { ComponentProps } from "react";

import { useT } from "@/components/i18n/i18n";

import { ShortcutKbd, useAriaKeyShortcuts } from "../command-center/shortcut-kbd";
import { useShortcut } from "../command-center/use-shortcut";
import { ConfirmPressButton, DISARM_PEOPLE_MS } from "../confirm-press-button";

import { audienceOf, type ActionSpot, type PlacedAction } from "./model.action";
import type { ActionRunner } from "./runner.action";

/** A shortcut that never matches: hooks cannot be conditional, so an action without a key binds this. */
const NO_KEY = { key: "\u0000" } as const;

type ButtonProps = Omit<ComponentProps<typeof Button>, "onPress" | "children" | "isPending">;

/**
 * One placed action as a button (page, view, bulk and record spots). It draws the six states in
 * place without changing size: working is a spinner, long says "Still working", done a check,
 * failed "Try again", not now is disabled with the reason in a tooltip. An action that reaches
 * people turns into its own confirmation naming who is reached. The key is shown in the
 * tooltip, never on the button (ui.md, "Keyboard keys").
 */
export function ActionButton<T>({
  placed,
  records = [],
  runner,
  spot,
  onDone,
  ...button
}: ButtonProps & {
  placed: PlacedAction<T>;
  records?: readonly T[];
  runner: ActionRunner;
  spot: ActionSpot;
  onDone?: () => void;
}) {
  const t = useT();
  const def = placed.def;
  const state = runner.stateOf(placed.id);
  const busy = state === "working" || state === "long";
  const blocked = placed.notNow !== null;
  const variant = button.variant ?? (placed.tone === "danger" ? "danger-soft" : "secondary");
  const ariaKeys = useAriaKeyShortcuts(...(def.shortcut ? [def.shortcut] : []));
  useShortcut(
    def.shortcut ?? NO_KEY,
    () => {
      // Something open over the page (a drawer, a dialog) owns the keyboard.
      if (!document.querySelector('[role="dialog"], [role="alertdialog"]'))
        void runner.run(placed, records, { spot, anchor: "menu", after: onDone });
    },
    Boolean(def.shortcut) && !busy && !blocked,
  );

  const label =
    state === "long"
      ? t("console.actions.state.long")
      : state === "failed"
        ? t("console.actions.state.failed")
        : placed.label;
  const announce =
    state === "working"
      ? t("console.actions.state.working", { action: placed.label })
      : state === "long"
        ? t("console.actions.state.long")
        : state === "done"
          ? t("console.actions.state.done", { action: placed.label })
          : state === "failed"
            ? t("console.actions.state.failedAnnounce", { action: placed.label })
            : "";
  const icon =
    state === "done" ? (
      <Check aria-hidden className="size-4" />
    ) : state === "failed" ? (
      <TriangleExclamation aria-hidden className="size-4" />
    ) : (
      placed.icon
    );

  const inPlace = placed.confirmation === "in-place" && !blocked;
  const control = inPlace ? (
    <ConfirmPressButton
      {...button}
      announce={t("console.actions.people.announce", {
        action: placed.label,
        count: audienceOf(def, records),
      })}
      armedLabel={t("console.actions.people.armed", {
        action: placed.label,
        count: audienceOf(def, records),
      })}
      aria-keyshortcuts={ariaKeys}
      disarmMs={DISARM_PEOPLE_MS}
      isPending={busy}
      label={label}
      variant={variant}
      onConfirm={() => void runner.run(placed, records, { spot, confirmed: true, after: onDone })}
    />
  ) : (
    <Button
      {...button}
      aria-keyshortcuts={ariaKeys}
      isDisabled={blocked || button.isDisabled}
      isPending={busy}
      variant={variant}
      onPress={() => void runner.run(placed, records, { spot, after: onDone })}
    >
      {icon}
      {label}
    </Button>
  );

  const status = (
    <span aria-live="polite" className="sr-only" role="status">
      {announce}
    </span>
  );

  if (!blocked && !def.shortcut) {
    return (
      <>
        {control}
        {status}
      </>
    );
  }
  return (
    <>
      <Tooltip delay={300}>
        <Tooltip.Trigger
          // A disabled button cannot take focus, so the wrapper does, and the reason is its name.
          aria-label={blocked ? `${placed.label}. ${placed.notNow}` : undefined}
          className="inline-flex rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          tabIndex={blocked ? 0 : undefined}
        >
          {control}
        </Tooltip.Trigger>
        <Tooltip.Content placement="top">
          <span className="flex items-center gap-2">
            {blocked ? placed.notNow : placed.label}
            {def.shortcut && !blocked ? <ShortcutKbd shortcut={def.shortcut} /> : null}
          </span>
        </Tooltip.Content>
      </Tooltip>
      {status}
    </>
  );
}
