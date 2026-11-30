import { isIdentityError } from "@academorix/identity";
import { Button, Card, Spinner } from "@heroui/react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";

import { AuthFrame } from "@/components/auth/auth-frame";
import { useI18n } from "@/components/i18n/i18n";
import { identity } from "@/functions/identity.function";
import {
  afterSsoTarget,
  decodeSsoNote,
  readSsoAnswer,
  SSO_NOTE_KEY,
  type SsoAnswer,
  type SsoFailure,
  type SsoNote,
} from "@/functions/sign-in-realm.function";
import { CONSOLE_APEX } from "@/functions/workspace-host.function";

/*
 * `/sso/complete` on the sign-in host: where a realm's identity provider sends the browser back
 * (identity sso.ts `completePage`; ADR 0056, board AuthRealmStates D). The fragment holds one of:
 *
 *   #code=…            a one-time hand-off (60 s, single use), redeemed for this browser's session
 *                      cookie; then on to the realm host's own hand-off or the person's address
 *                      (lib/sign-in-realm.ts `afterSsoTarget`, never anywhere else);
 *   #error=…&ref=…     what went wrong in words, what to do, and a reference that holds the time and
 *                      the kind of error, no personal details;
 *   #test=passed|failed an administrator's connection test, from the realm's settings.
 *
 * The fragment never reaches a server and leaves the address bar before anything else.
 */

/** The note the sign-in page left in this tab (read in render, dropped once the page has started). */
function readNote(): SsoNote | null {
  try {
    return decodeSsoNote(sessionStorage.getItem(SSO_NOTE_KEY));
  } catch {
    return null;
  }
}

function dropNote() {
  try {
    sessionStorage.removeItem(SSO_NOTE_KEY);
  } catch {
    /* storage blocked: nothing was kept */
  }
}

type Shown =
  | { kind: "working" }
  | { kind: "failed"; reason: SsoFailure; reference: string | null }
  | { kind: "test"; passed: boolean };

const initial = (a: SsoAnswer): Shown =>
  a.kind === "failed"
    ? { kind: "failed", reason: a.reason, reference: a.reference }
    : a.kind === "test"
      ? { kind: "test", passed: a.passed }
      : a.kind === "none"
        ? { kind: "failed", reason: "sso_failed", reference: null }
        : { kind: "working" };

export default function SsoCompletePage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [answer] = useState(() => readSsoAnswer(window.location.hash));
  const [note] = useState(readNote);
  const [shown, setShown] = useState<Shown>(() => initial(answer));
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // The code leaves the address bar and history before anything else.
    window.history.replaceState(null, "", window.location.pathname);
    // A test or a failure keeps nothing either: "Try again" already holds the sign-in's address.
    dropNote();
    if (answer.kind !== "code") return;
    void identity.redeemSso(answer.code).then(
      ({ returnHost }) =>
        window.location.replace(afterSsoTarget({ returnHost, note, apex: CONSOLE_APEX })),
      (e: unknown) =>
        setShown({
          kind: "failed",
          reason:
            isIdentityError(e) && e.detail === "SIGNED_IN_AS_OTHER"
              ? "signed_in_as_other"
              : isIdentityError(e, "link_expired")
                ? "expired"
                : "sso_failed",
          reference: null,
        }),
    );
  }, [answer, note]);

  return (
    <AuthFrame
      context="signin"
      docTitle={t("auth.realm.sso.docTitle")}
      realmHost={note?.host ?? null}
    >
      {shown.kind === "working" ? (
        <Card className="flex-row items-center gap-3 p-5" data-testid="sso-complete">
          <Spinner size="sm" />
          <p className="type-small" role="status">
            {t("auth.realm.sso.working")}
          </p>
        </Card>
      ) : shown.kind === "test" ? (
        <Card className="space-y-2 p-5" data-testid="sso-test">
          <h1 className="type-h3">
            {t(shown.passed ? "auth.realm.sso.testPassed" : "auth.realm.sso.testFailed")}
          </h1>
          <p className="type-small text-muted">{t("auth.realm.sso.testBody")}</p>
        </Card>
      ) : (
        <Card className="space-y-5 p-5" data-testid="sso-failed">
          <div className="space-y-1">
            <h1 className="type-h3">{t("auth.realm.sso.failedTitle")}</h1>
            <p className="type-small" role="alert">
              {t(`auth.realm.sso.reason.${shown.reason}`)}
            </p>
          </div>
          {shown.reason === "signed_in_as_other" || shown.reason === "expired" ? null : (
            <div className="space-y-3">
              <h2 className="type-small font-semibold">{t("auth.realm.sso.whatToDo")}</h2>
              <ol className="space-y-3">
                <li className="flex items-start gap-3">
                  <span
                    aria-hidden
                    className="grid size-6 shrink-0 place-items-center rounded-control bg-accent-soft type-small font-semibold text-accent-soft-foreground"
                  >
                    1
                  </span>
                  <p className="type-small">{t("auth.realm.sso.askAdmin")}</p>
                </li>
                {shown.reference ? (
                  <li className="flex items-start gap-3">
                    <span
                      aria-hidden
                      className="grid size-6 shrink-0 place-items-center rounded-control bg-accent-soft type-small font-semibold text-accent-soft-foreground"
                    >
                      2
                    </span>
                    <div className="min-w-0 space-y-2">
                      <p className="type-small">{t("auth.realm.sso.giveReference")}</p>
                      <p className="type-small">
                        <span className="text-muted">{t("auth.realm.sso.reference")}</span>{" "}
                        <span className="font-mono font-semibold" dir="ltr">
                          {shown.reference}
                        </span>
                      </p>
                    </div>
                  </li>
                ) : null}
              </ol>
            </div>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              className="sm:flex-1"
              onPress={() => void navigate(note?.back ?? "/sign-in", { replace: true })}
            >
              {t("auth.realm.sso.tryAgain")}
            </Button>
            <Button
              className="sm:flex-1"
              variant="secondary"
              onPress={() => void navigate("/sign-in", { replace: true })}
            >
              {t("auth.realm.sso.backToSignIn")}
            </Button>
          </div>
        </Card>
      )}
    </AuthFrame>
  );
}
