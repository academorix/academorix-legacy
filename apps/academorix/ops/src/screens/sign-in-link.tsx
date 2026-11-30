import { createWebSafeStore } from "@academorix/logic/react";
import { useEffect, useRef, useState } from "react";

import { BootSplash } from "@/components/boot-splash/boot-splash";
import type { SessionEnd } from "@/functions/access.function";
import { identity } from "@/functions/backend.function";
import { useT } from "@/components/i18n/i18n";
import {
  emailSignInProblem,
  linkPlan,
  PENDING_KEY,
  SIGN_IN_PATH,
  type EmailSignInProblem,
} from "@/functions/passwordless.function";
import { SignIn } from "@/screens/sign-in";

/*
 * The sign-in email's button: `<ops>/sign-in/link#t=<token>` (identity operator-sign-in.ts). The
 * token rides in the fragment, which a browser never sends to a server, a log or a Referer. The
 * app takes it out of the address and the history as it loads, before the session is even read
 * (`takeLinkFragment`, app.tsx); this page uses it once and finishes the sign-in with the
 * verifier this tab kept when it asked: a link opened in another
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

export function SignInLink({
  fragment,
  end,
  onSignedIn,
}: {
  /** The link's fragment, already out of the address (`takeLinkFragment`, app.tsx). */
  fragment: string;
  end: SessionEnd;
  onSignedIn: () => void;
}) {
  const t = useT();
  const [state, setState] = useState<State>({ kind: "working" });
  // Once per opened link, React's development double effect included: the token works once.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const plan = linkPlan(fragment, pendingStore.getString(PENDING_KEY), Date.now());
    // The address reads as the plain sign-in from here on.
    window.history.replaceState(window.history.state, "", SIGN_IN_PATH);
    if (plan.kind !== "redeem") {
      // oxlint-disable-next-line react/set-state-in-effect -- a link that can't be redeemed here is refused the moment it is read, once per opened link (auth: logic left as it is)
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
    // oxlint-disable-next-line react/exhaustive-effect-dependencies, react-hooks/exhaustive-deps -- once per opened link on purpose: a second run would spend the one-time token again (auth: logic left as it is)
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
