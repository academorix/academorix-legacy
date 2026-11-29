/**
 * The state of a landing form, as a pure reducer (no React, no browser global; a node test drives it
 * through every transition). The forms had each their own copy of this in six `useState`s; the
 * reducer holds what they held: the values, the inline errors, whether a submit was tried
 * (`submitted`: from then on every change re-validates), the request in flight (`pending`), the
 * sent view (`done`), the named failure the form shows in its banner or alert, the rate limit's
 * countdown, and the honeypot's text (`trap`).
 *
 * What stays with each form: its fields, its words, its `validate` and its post adapter. The
 * reducer never reads a word; a failure is only a name (`F`, the keys of `siteSettings.forms.common
 * .server`) and the form picks the words. Types are structural: no import of a content type.
 *
 * Moves (the hook `use-land-form.ts` maps what a form does onto these):
 * - `change`: one field changes; after the first submit the caller's `validate` runs on the new values.
 * - `trap`: the honeypot's text.
 * - `validate-fail`: a submit was tried and the values are not valid: the errors show, nothing is sent.
 * - `submit-start`: valid, so the request goes out (ignored while one is in flight: no double send).
 * - `post-result`: the answer came: sent, limit (countdown starts), or failed (a name, and field
 *   errors when the server named some).
 * - `tick`: the countdown's seconds left (0 ends the limit; the visitor's text was never lost).
 * - `retry`: drop the failure and the limit now, keeping the visitor's text.
 * - `reset`: "send another": back to the empty values (`values`), nothing sent.
 * - `adopt`: something outside the form changes its values (a button elsewhere on the page ticks a
 *   choice): the values are replaced by `update(values)`, the sent view goes away, the errors and
 *   the failure stay as they are (nothing re-validates).
 */

/** Field errors of a form with values `V`. */
export type LandFormErrors<V> = Partial<Record<keyof V & string, string>>;

/** What an answer from a post adapter means to the machine (each form maps its adapter's result to this). */
export type LandFormResult<F extends string> =
  /** Sent (or "already": the endpoint knew the address). `reference` when the endpoint named it. */
  | { kind: "sent"; reference?: string }
  /** The server asks to wait `retryAfter` seconds. */
  | { kind: "limit"; retryAfter: number }
  /**
   * The server could not take it. `errors`, when given (even empty), replace the inline errors; when
   * absent the inline errors stay as they are.
   */
  | { kind: "failed"; failure: F; errors?: Record<string, string> };

/** The rate limit while it lasts. `key` is new for every limit, so the same wait twice restarts. */
export interface LandFormLimit {
  seconds: number;
  key: number;
  left: number;
}

export interface LandFormState<V, F extends string> {
  values: V;
  errors: LandFormErrors<V>;
  /** A submit was tried at least once (and the form not reset since). */
  submitted: boolean;
  pending: boolean;
  /** The sent view: the values as they were when the request went out. */
  done: { values: V; reference?: string } | null;
  failure: F | null;
  limit: LandFormLimit | null;
  /** How many limits there have been (the next limit's `key`). */
  limits: number;
  /** The honeypot's text: empty for a person. */
  trap: string;
}

export type LandFormAction<V, F extends string> =
  | {
      type: "change";
      field: keyof V & string;
      value: V[keyof V & string];
      /** The form's `validate`: runs on the new values once a submit was tried. */
      validate?: (values: V) => LandFormErrors<V>;
    }
  | { type: "trap"; value: string }
  | { type: "validate-fail"; errors: LandFormErrors<V> }
  | { type: "submit-start" }
  /**
   * `values` are the values that went out (the sent view shows them). `empty`, when given, replaces the
   * form's values once it is sent, so a name, an address or a ticked consent never stays in memory
   * for the next visitor of a shared screen (follow-up 14).
   */
  | { type: "post-result"; result: LandFormResult<F>; values: V; empty?: V }
  | { type: "tick"; left: number }
  | { type: "retry" }
  | { type: "reset"; values: V }
  | { type: "adopt"; update: (values: V) => V };

/** The state before the visitor does anything. */
export function initLandForm<V, F extends string>(empty: V): LandFormState<V, F> {
  return {
    values: empty,
    errors: {},
    submitted: false,
    pending: false,
    done: null,
    failure: null,
    limit: null,
    limits: 0,
    trap: "",
  };
}

/** True while a request is in flight or a limit's wait lasts: the form takes no new submit. */
export function isResting<V, F extends string>(state: LandFormState<V, F>): boolean {
  return state.pending || (state.limit !== null && state.limit.left > 0);
}

export function landFormReducer<V, F extends string>(
  state: LandFormState<V, F>,
  action: LandFormAction<V, F>,
): LandFormState<V, F> {
  switch (action.type) {
    case "change": {
      const values = { ...state.values, [action.field]: action.value };
      return {
        ...state,
        values,
        errors: state.submitted && action.validate ? action.validate(values) : state.errors,
      };
    }
    case "trap":
      return state.trap === action.value ? state : { ...state, trap: action.value };
    case "validate-fail":
      return { ...state, submitted: true, failure: null, errors: action.errors };
    case "submit-start":
      if (state.pending) return state;
      return { ...state, submitted: true, failure: null, errors: {}, pending: true };
    case "post-result": {
      const { result } = action;
      const next = { ...state, pending: false };
      if (result.kind === "sent") {
        // The form is empty and fresh again behind the sent view: nothing counts as tried, so the first
        // key typed after an `adopt` (a button elsewhere ticking a choice) shows no error on an empty field.
        return {
          ...next,
          values: action.empty ?? state.values,
          submitted: false,
          errors: {},
          failure: null,
          done: { values: action.values, reference: result.reference },
        };
      }
      if (result.kind === "limit") {
        const key = state.limits + 1;
        return {
          ...next,
          limits: key,
          limit: { seconds: result.retryAfter, key, left: result.retryAfter },
        };
      }
      return {
        ...next,
        failure: result.failure,
        errors: result.errors ? (result.errors as LandFormErrors<V>) : state.errors,
      };
    }
    case "tick": {
      if (!state.limit) return state;
      if (action.left <= 0) return { ...state, limit: null };
      if (state.limit.left === action.left) return state;
      return { ...state, limit: { ...state.limit, left: action.left } };
    }
    case "retry":
      return state.failure === null && state.limit === null
        ? state
        : { ...state, failure: null, limit: null };
    case "adopt":
      return { ...state, done: null, values: action.update(state.values) };
    case "reset":
      return {
        ...state,
        done: null,
        values: action.values,
        errors: {},
        submitted: false,
        failure: null,
      };
  }
}

/**
 * A submit gate that does not wait for a render: two submit events dispatched before React re-renders
 * (the reducer's `pending` is only visible on the next render) must send ONE request. `enter()` answers
 * false while a submit is in flight; `leave()` opens it again. Pure, so a node test can drive it.
 */
export interface SubmitGate {
  enter: () => boolean;
  leave: () => void;
  readonly busy: boolean;
}

export function createSubmitGate(): SubmitGate {
  let busy = false;
  return {
    enter() {
      if (busy) return false;
      busy = true;
      return true;
    },
    leave() {
      busy = false;
    },
    get busy() {
      return busy;
    },
  };
}

/**
 * Runs a form's post adapter so that it never rejects the machine into a stuck `pending`: an adapter
 * that throws (or rejects) is a failure like any other, named `rejected`, with the visitor's text kept
 * (follow-up 13). The adapters in use catch every step themselves, so this only guards a new one.
 */
export async function postSafely<F extends string>(
  run: () => Promise<LandFormResult<F>>,
  rejected: F,
): Promise<LandFormResult<F>> {
  try {
    return await run();
  } catch {
    return { kind: "failed", failure: rejected };
  }
}
