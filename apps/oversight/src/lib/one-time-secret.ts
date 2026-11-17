/*
 * A secret that is shown once (no React: the node test runs this file as it is). An API key's secret and a
 * provisioning token are in the answer of the call that made them and nowhere else: the screen puts
 * the secret in this state, shows it, and when the dialog closes the state is `closed` and the secret
 * is gone. Nothing here reads or writes the address, storage or a log, and a closed dialog cannot be
 * opened again with the same secret: there is no action that brings it back.
 *
 *   show        a new secret came: the dialog opens (an empty one opens nothing)
 *   copied      the person copied it: closing no longer asks
 *   ask_close   Done, Escape or the close button: closes at once when it was copied; before that, the
 *               first press asks "you have not copied it", the second closes for good
 *   keep        "Keep it open" after that question
 *   close       closes at once and drops the secret (a screen leaving, a revoked key)
 */

export type SecretState =
  | { phase: "closed" }
  | { phase: "open"; secret: string; copied: boolean; confirmClose: boolean };

export type SecretAction =
  | { type: "show"; secret: string }
  | { type: "copied" }
  | { type: "ask_close" }
  | { type: "keep" }
  | { type: "close" };

export const NO_SECRET: SecretState = { phase: "closed" };

export function secretReducer(state: SecretState, action: SecretAction): SecretState {
  switch (action.type) {
    case "show":
      return action.secret === ""
        ? NO_SECRET
        : { phase: "open", secret: action.secret, copied: false, confirmClose: false };
    case "copied":
      return state.phase === "open" ? { ...state, copied: true, confirmClose: false } : state;
    case "ask_close":
      if (state.phase !== "open") return state;
      return state.copied || state.confirmClose ? NO_SECRET : { ...state, confirmClose: true };
    case "keep":
      return state.phase === "open" ? { ...state, confirmClose: false } : state;
    case "close":
      return NO_SECRET;
  }
}

/** The secret while the dialog is open, else `null`: the one way a view reads it. */
export const secretOf = (state: SecretState): string | null =>
  state.phase === "open" ? state.secret : null;
