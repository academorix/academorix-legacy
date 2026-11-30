"use client";

/**
 * The thin React hook over `land-form-machine.ts` (the reducer holds every state; see there). A
 * form gives it its empty values, its `validate` and its post adapter, and keeps its own fields,
 * words, ids and class names. The hook does what the forms each did in their `onSubmit`: stop the
 * browser's own submit, validate, focus the first field with an error, send the values with the
 * honeypot text, map the adapter's answer onto the machine, and move focus to the sent view.
 *
 * The request is the form's adapter's (`src/functions/forms/post.function.ts`, `src/functions/forms/submit.function.ts`): the hook adds
 * the honeypot field after the values, as the forms did.
 */
import { useCallback, useEffect, useReducer, useRef, type FormEvent, type RefObject } from "react";

import { HONEYPOT } from "@/src/functions/forms/schemas.function";

import { useCountdown } from "./form-states";
import {
  createSubmitGate,
  initLandForm,
  landFormReducer,
  postSafely,
  type LandFormErrors,
  type LandFormResult,
  type LandFormState,
} from "./land-form-machine";

export type { LandFormErrors, LandFormResult, LandFormState } from "./land-form-machine";

/** The answer of `postForm` (`src/functions/forms/post.function.ts`), structurally. */
type FormAnswerLike<F extends string> =
  | { kind: "sent"; reference?: string }
  | { kind: "already" }
  | { kind: "invalid"; errors: Record<string, string> }
  | { kind: "limit"; retryAfter: number }
  | { kind: "failed"; failure: F };

/** The answer of `submitLeadForm` / `submitForm` (`src/functions/forms/submit.function.ts`), structurally. */
type SubmitResultLike<F extends string> =
  | { ok: true }
  | { ok: false; errors?: Record<string, string>; failure: F };

/**
 * `postForm`'s answer as the machine reads it: "sent" and "already" are the sent view (only "sent"
 * carries a reference), "invalid" is the failure `invalid` with the server's field errors.
 */
export function fromAnswer<F extends string>(
  answer: FormAnswerLike<F>,
): LandFormResult<F | "invalid"> {
  if (answer.kind === "sent") return { kind: "sent", reference: answer.reference };
  if (answer.kind === "already") return { kind: "sent" };
  if (answer.kind === "limit") return answer;
  if (answer.kind === "invalid")
    return { kind: "failed", failure: "invalid", errors: answer.errors };
  return answer;
}

/**
 * `submitLeadForm`'s answer as the machine reads it: a failure always replaces the inline errors
 * with the server's (none when it named none).
 */
export function fromSubmit<F extends string>(result: SubmitResultLike<F>): LandFormResult<F> {
  if (result.ok) return { kind: "sent" };
  return { kind: "failed", failure: result.failure, errors: result.errors ?? {} };
}

export interface UseLandFormOptions<V, F extends string> {
  /** The form's values before the visitor types. */
  empty: V;
  /** The form's own validation (inline errors by field; empty when valid). */
  validate: (values: V) => LandFormErrors<V>;
  /** The form's post adapter: the values (with the honeypot field) in, what the machine reads out. */
  post: (values: Record<string, unknown>) => Promise<LandFormResult<F>>;
  /**
   * The failure shown when the adapter throws (default `deliveryFailed`, which every form's failure
   * names include): the form is never left pending.
   */
  rejected?: F;
  /** What counts as a field's control for `focus` (default: its input, textarea or button). */
  focusTargets?: readonly string[];
}

const DEFAULT_TARGETS = ["input", "textarea", "button"] as const;

export interface LandForm<V, F extends string> {
  state: LandFormState<V, F>;
  /** One field changes (re-validates once a submit was tried). */
  set: <K extends keyof V & string>(field: K, value: V[K]) => void;
  setTrap: (value: string) => void;
  /** The form's `onSubmit`. */
  submit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  /** "Send another": back to the empty form. */
  reset: () => void;
  /** Drop the failure and the limit now, keeping the visitor's text. */
  retry: () => void;
  /** Something outside the form changes its values: the sent view goes, nothing re-validates. */
  adopt: (update: (values: V) => V) => void;
  /** Put on the sent view: it takes focus when the form is sent. */
  successRef: RefObject<HTMLDivElement | null>;
  /** The limit's seconds left (0 when there is no limit). */
  left: number;
  /** A limit's wait lasts. */
  limited: boolean;
  /** A request is in flight or a limit lasts: no new submit. */
  resting: boolean;
}

export function useLandForm<V, F extends string>(opts: UseLandFormOptions<V, F>): LandForm<V, F> {
  const { empty, validate, post, focusTargets = DEFAULT_TARGETS } = opts;
  const rejected = opts.rejected ?? ("deliveryFailed" as F);
  const [state, dispatch] = useReducer(landFormReducer<V, F>, empty, (v: V) =>
    initLandForm<V, F>(v),
  );
  const successRef = useRef<HTMLDivElement>(null);
  // Not the render-time `resting`: two submit events before the next render must still send one request.
  const gate = useRef(createSubmitGate()).current;
  const left = useCountdown(state.limit?.seconds ?? null, state.limit?.key);
  const limited = state.limit !== null && left > 0;
  // The wait is over: the form is ready again (the visitor's text was never lost).
  useEffect(() => {
    if (state.limit) dispatch({ type: "tick", left });
  }, [state.limit, left]);

  const resting = state.pending || limited;
  const adopt = useCallback((update: (values: V) => V) => dispatch({ type: "adopt", update }), []);

  const focusFirst = (form: HTMLFormElement, errors: Record<string, string | undefined>) => {
    const first = Object.keys(errors)[0];
    if (!first) return false;
    form
      .querySelector<HTMLElement>(
        focusTargets.map((t) => `[data-field="${first}"] ${t}`).join(", "),
      )
      ?.focus();
    return true;
  };

  const send = async (form: HTMLFormElement) => {
    const values = state.values;
    const errors = validate(values);
    if (Object.keys(errors).length) {
      dispatch({ type: "validate-fail", errors });
      focusFirst(form, errors);
      return;
    }
    dispatch({ type: "submit-start" });
    const result = await postSafely(() => post({ ...values, [HONEYPOT]: state.trap }), rejected);
    dispatch({ type: "post-result", result, values, empty });
    if (result.kind === "sent") {
      requestAnimationFrame(() => successRef.current?.focus());
    } else if (result.kind === "failed" && result.errors) {
      focusFirst(form, result.errors);
    }
  };

  const submit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (resting || !gate.enter()) return;
    try {
      await send(ev.currentTarget);
    } finally {
      gate.leave();
    }
  };

  return {
    state,
    set: (field, value) => dispatch({ type: "change", field, value, validate }),
    setTrap: (value) => dispatch({ type: "trap", value }),
    submit,
    reset: () => dispatch({ type: "reset", values: empty }),
    retry: () => dispatch({ type: "retry" }),
    adopt,
    successRef,
    left,
    limited,
    resting,
  };
}
