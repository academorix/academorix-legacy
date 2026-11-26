import { createWebSafeStore } from "@academorix/logic/react";
import { useEffect, useRef, useState } from "react";

import { BootSplash } from "@/components/boot-splash";
import type { SessionEnd } from "@/lib/access";
import { identity } from "@/lib/backend";
import { useT } from "@/lib/i18n";
import {
  emailSignInProblem,
  linkPlan,
  PENDING_KEY,
  SIGN_IN_PATH,
  type EmailSignInProblem,
} from "@/lib/passwordless";
import { SignIn } from "@/screens/sign-in";

/*
 * The sign-in email's button: `<ops>/sign-in/link#t=<token>` (identity operator-sign-in.ts). The
 * token rides in the fragment, which a browser never sends to a server, a log or a Referer. This
 * page reads it once, takes it out of the address and the history at once (`replaceState`), and
 * finishes the sign-in with the verifier this tab kept when it asked: a link opened in another
 * browser (or a forwarded one) cannot sign anyone in, and the page says to type the code there.
 * The token is never stored, logged or put anywhere else. Anything that is not a usable link
 * shows the ordinary sign-in.
 */

const pendingStore = createWebSafeStore("session");

type State = { kind: "working" } | { kind: "refused"; problem: EmailSignInProblem | "none" };

const REFUSAL_COPY = {
  other_browser: "ops.signIn.linkOtherBrowser",
  void: "ops.signIn.codeVoid",
  invalid: "ops.signIn.linkRefused",
  rate_limited: "auth.field.rateLimited",
  network: "auth.error.network",
  generic: "ops.signIn.linkRefused",
} as const satisfies Record<EmailSignInProblem, string>;

export function SignInLink({ end, onSignedIn }: { end: SessionEnd; onSignedIn: () => void }) {
  const t = useT();
  const [state, setState] = useState<State>({ kind: "working" });
  // Once per opened link, React's development double effect included: the token works once,
  // and the second run would find the address already cleared.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // Read once; then the token leaves the address bar and the back button before anything else.
    const plan = linkPlan(window.location.hash, pendingStore.getString(PENDING_KEY), Date.now());
    window.history.replaceState(window.history.state, "", SIGN_IN_PATH);
    if (plan.kind !== "redeem") {
      setState({ kind: "refused", problem: plan.kind === "none" ? "none" : "other_browser" });
      return;
    }
    void (async () => {
      try {
        await identity.operatorSignInWithLink({ token: plan.token, verifier: plan.verifier });
        pendingStore.remove(PENDING_KEY);
        onSignedIn();
      } catch (err) {
        setState({ kind: "refused", problem: emailSignInProblem(err) });
      }
    })();
    // Runs once per opened link (see `started`).
  }, []);

  if (state.kind === "working") return <BootSplash label={t("ops.signIn.linkWorking")} />;
  return (
    <SignIn
      end={end}
      notice={state.problem === "none" ? undefined : t(REFUSAL_COPY[state.problem])}
      onSignedIn={onSignedIn}
    />
  );
}
