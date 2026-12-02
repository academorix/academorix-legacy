import { formatMoney } from "@academorix/domain";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { ConfirmDialog } from "@/components/dashboard/crud/confirm-dialog";
import type { ConfirmSpec } from "@/components/dashboard/crud/types";
import { useT } from "@/components/i18n/i18n";

import { notify } from "../notify";

import { HoldConfirmDialog } from "./hold-confirm-dialog.action";
import {
  audienceOf,
  LONG_MS,
  nextState,
  SETTLE_MS,
  subjectOf,
  surfaceFor,
  type ActionEvent,
  type ActionSpot,
  type ActionState,
  type PlacedAction,
} from "./model.action";

/** How a press reached the runner. */
export interface RunOptions {
  spot: ActionSpot;
  /** A button can turn into its own confirmation; a menu item cannot. Default `button`. */
  anchor?: "button" | "menu";
  /** The in-place confirmation was already given. */
  confirmed?: boolean;
  /** Called once the action has run (clear the selection, close a drawer). */
  after?: () => void;
}

interface Request {
  placed: PlacedAction<never>;
  records: readonly never[];
  options: RunOptions;
  surface: "dialog" | "money" | "hold";
}

export interface ActionRunner {
  /** Ask by cost, then run. Resolves true once the action ran, false when it did not (or is waiting on a confirmation). */
  run<T>(placed: PlacedAction<T>, records: readonly T[], options: RunOptions): Promise<boolean>;
  /** The state of an action: ready, working, done, failed, not now, long. */
  stateOf(id: string): ActionState;
  /** The confirmation dialogs; render once, next to the surface that lists the actions. */
  host: ReactNode;
}

/**
 * Runs placed actions through the six states and confirms by cost (R1-11). The runner owns the
 * `working`, `long`, `done` and `failed` states; `notNow` comes from placement. A failure is
 * reported with `notify.apiError`; an action that tells the person itself says nothing more on
 * success unless it declares `done`. The server still decides: a refused call surfaces as the
 * failed state and its error sentence.
 */
export function useActionRunner(): ActionRunner {
  const t = useT();
  const [states, setStates] = useState<Readonly<Record<string, ActionState>>>({});
  const [request, setRequest] = useState<Request | null>(null);
  const timers = useRef(new Map<string, number[]>());
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const all = timers.current;
    return () => {
      mounted.current = false;
      all.forEach((list) => list.forEach((id) => window.clearTimeout(id)));
      all.clear();
    };
  }, []);

  const send = useCallback((id: string, event: ActionEvent) => {
    if (!mounted.current) return;
    setStates((s) => ({ ...s, [id]: nextState(s[id] ?? "ready", event) }));
  }, []);
  const later = useCallback((id: string, ms: number, fn: () => void) => {
    const handle = window.setTimeout(fn, ms);
    timers.current.set(id, [...(timers.current.get(id) ?? []), handle]);
  }, []);
  const clearTimers = useCallback((id: string) => {
    timers.current.get(id)?.forEach((h) => window.clearTimeout(h));
    timers.current.delete(id);
  }, []);

  const execute = useCallback(
    async <T,>(placed: PlacedAction<T>, records: readonly T[], options: RunOptions) => {
      const def = placed.def;
      // A form that collects (reason, composer) owns its working state and its own errors.
      if (def.collects) {
        try {
          await def.run(records, { spot: options.spot });
        } catch (e) {
          notify.apiError(e);
          return false;
        }
        options.after?.();
        return true;
      }
      clearTimers(def.id);
      send(def.id, "start");
      later(def.id, LONG_MS, () => send(def.id, "slow"));
      try {
        await def.run(records, { spot: options.spot });
      } catch (e) {
        clearTimers(def.id);
        send(def.id, "fail");
        notify.apiError(e);
        later(def.id, SETTLE_MS, () => send(def.id, "reset"));
        return false;
      }
      clearTimers(def.id);
      send(def.id, "succeed");
      if (def.done) notify.success(def.done(records));
      later(def.id, SETTLE_MS, () => send(def.id, "reset"));
      options.after?.();
      return true;
    },
    [send, later, clearTimers],
  );

  const run = useCallback(
    async <T,>(placed: PlacedAction<T>, records: readonly T[], options: RunOptions) => {
      const state = states[placed.id] ?? "ready";
      if (placed.notNow || state === "working" || state === "long") return false;
      const surface = options.confirmed
        ? "none"
        : surfaceFor(placed.confirmation, options.anchor ?? "button");
      if (surface === "none") return execute(placed, records, options);
      setRequest({
        placed: placed as unknown as PlacedAction<never>,
        records: records as readonly never[],
        options,
        // In place with no control to turn into (a menu, a command) is the dialog.
        surface: surface === "in-place" ? "dialog" : surface,
      });
      return false;
    },
    [execute, states],
  );

  const stateOf = useCallback((id: string): ActionState => states[id] ?? "ready", [states]);

  let host: ReactNode = null;
  if (request) {
    const { placed, records, options, surface } = request;
    const def = placed.def;
    const close = () => setRequest(null);
    const go = () => execute(placed, records, { ...options, confirmed: true });
    const subject = subjectOf(def, records);
    if (surface === "hold") {
      host = (
        <HoldConfirmDialog
          isOpen
          action={def.label}
          name={subject || String(records.length)}
          onConfirm={go}
          onOpenChange={(open) => !open && close()}
        />
      );
    } else {
      let spec: ConfirmSpec;
      const amount = surface === "money" ? def.amount?.(records) : null;
      if (def.confirm && surface === "dialog") {
        spec = def.confirm(records);
      } else if (surface === "money") {
        const shown = amount ? formatMoney(amount) : "";
        spec = {
          title: shown
            ? t("console.actions.money.title", { action: def.label, amount: shown })
            : t("console.actions.confirm.title", { action: def.label }),
          body: shown
            ? t("console.actions.money.body", { amount: shown, subject: subject || "—" })
            : t("console.actions.money.bodyNoAmount", { subject: subject || "—" }),
          confirmLabel: def.label,
          tone: placed.tone === "danger" ? "danger" : "default",
        };
      } else {
        spec = {
          title: t("console.actions.confirm.title", { action: def.label }),
          body: t("console.actions.people.body", { count: audienceOf(def, records) }),
          confirmLabel: def.label,
          tone: placed.tone === "danger" ? "danger" : "default",
        };
      }
      host = (
        <ConfirmDialog
          isOpen
          spec={spec}
          onConfirm={go}
          onOpenChange={(open) => !open && close()}
        />
      );
    }
  }

  return { run, stateOf, host };
}
