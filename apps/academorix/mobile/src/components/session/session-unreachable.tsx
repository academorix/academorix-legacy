/*
 * The full-screen can't-reach state for a cold start whose session read got no answer (ACA-2949):
 * the shared words and illustration of `QueryState` (error-kind.ts: offline, or "something went
 * wrong on our side"), "Try again", and a quiet "Sign out" so nobody is stuck. Nothing is signed
 * out until the member chooses it; the stored token stays in SecureStore.
 */

import { useT } from "@/src/components/i18n/i18n";
import { MessageScreen } from "@/src/components/ui/message-screen";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";

import { useSession } from "./session";

/** The root layout renders this in place of the stack while `status === "unreachable"`. */
export function SessionUnreachable() {
  const t = useT();
  const online = useIsOnline();
  const { retry, signOut } = useSession();
  return (
    <MessageScreen
      shell="plain"
      illustration="error"
      testID="state.sessionUnreachable"
      title={online ? t("mobile.queryState.error.title") : t("mobile.queryState.offline.title")}
      description={t(online ? "mobile.queryState.error.server" : "mobile.queryState.error.network")}
      action={{
        label: t("mobile.queryState.retry"),
        testID: "state.retry",
        onPress: () => {
          void Haptics.selectionAsync();
          retry();
        },
      }}
      secondaryAction={{
        label: t("mobile.me.signOut"),
        testID: "state.signOut",
        onPress: () => void signOut(),
      }}
    />
  );
}
