import { Check, Copy } from "@gravity-ui/icons";
import { AlertDialog, Button } from "@heroui/react";
import { useCallback, useReducer } from "react";

import { Notice } from "@/components/notice/notice";
import { useCopy } from "@/components/settings/copy-row";
import { useI18n } from "@/components/i18n/i18n";
import {
  NO_SECRET,
  secretOf,
  secretReducer,
  type SecretAction,
  type SecretState,
} from "@/functions/one-time-secret.function";

/*
 * The dialog that shows a secret once (an API key's secret, a provisioning token). The host
 * keeps the secret only in this reducer's state: it is put there from the answer of the call, the call's own
 * state is reset at once, and closing the dialog drops it for good. It is never in the address, in storage, in a
 * log or in the query cache, and there is no way to open it again: a lost secret is replaced, not read.
 * Escape and Done ask once if the secret was not copied; the copy button says nothing if the browser refused.
 */

export function useOneTimeSecret() {
  const [state, dispatch] = useReducer(secretReducer, NO_SECRET);
  const show = useCallback((secret: string) => dispatch({ type: "show", secret }), []);
  const drop = useCallback(() => dispatch({ type: "close" }), []);
  return { state, dispatch, show, drop };
}

export function OneTimeSecretDialog({
  state,
  dispatch,
  title,
  what,
  body,
}: {
  state: SecretState;
  dispatch: (action: SecretAction) => void;
  /** The dialog's heading ("Your new API key"). */
  title: string;
  /** What the secret is, for the copy button and its toast ("the key"). */
  what: string;
  /** What to do with it, one sentence. */
  body: string;
}) {
  const { t } = useI18n();
  const copy = useCopy();
  const secret = secretOf(state);
  const copied = state.phase === "open" && state.copied;
  const asking = state.phase === "open" && state.confirmClose;
  return (
    <AlertDialog.Backdrop
      className="overlay-scrim"
      isDismissable={false}
      isOpen={state.phase === "open"}
      onOpenChange={(open: boolean) => {
        if (!open) dispatch({ type: "ask_close" });
      }}
    >
      <AlertDialog.Container size="md">
        <AlertDialog.Dialog>
          <AlertDialog.Header>
            <AlertDialog.Icon status="accent" />
            <AlertDialog.Heading>{title}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body>
            <div className="space-y-3">
              <p className="text-sm">{body}</p>
              <div
                aria-label={t("oversight.secret.label", { what })}
                role="group"
                className="rounded-control bg-surface-secondary p-3 text-sm select-all"
                data-testid="one-time-secret"
                dir="ltr"
              >
                <code className="font-mono break-all">{secret ?? ""}</code>
              </div>
              <Notice kind="warning" title={t("oversight.secret.once", { what })} />
              {asking ? (
                <Notice kind="danger" role="alert" title={t("oversight.secret.notCopied")}>
                  {t("oversight.secret.notCopiedWhy", { what })}
                </Notice>
              ) : null}
            </div>
          </AlertDialog.Body>
          <AlertDialog.Footer>
            {asking ? (
              <>
                <Button size="sm" variant="primary" onPress={() => dispatch({ type: "keep" })}>
                  {t("oversight.secret.keepOpen")}
                </Button>
                <Button
                  size="sm"
                  variant="danger-soft"
                  onPress={() => dispatch({ type: "ask_close" })}
                >
                  {t("oversight.secret.closeAnyway")}
                </Button>
              </>
            ) : (
              <>
                <Button
                  size="sm"
                  variant={copied ? "secondary" : "primary"}
                  onPress={() => {
                    if (secret) copy(secret, what, () => dispatch({ type: "copied" }));
                  }}
                >
                  {copied ? (
                    <Check aria-hidden className="size-4" />
                  ) : (
                    <Copy aria-hidden className="size-4" />
                  )}
                  {t(copied ? "oversight.secret.copiedAgain" : "oversight.secret.copy", { what })}
                </Button>
                <Button
                  size="sm"
                  variant={copied ? "primary" : "secondary"}
                  onPress={() => dispatch({ type: "ask_close" })}
                >
                  {t("oversight.secret.done")}
                </Button>
              </>
            )}
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
