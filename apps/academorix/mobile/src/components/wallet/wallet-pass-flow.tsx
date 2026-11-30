/*
 * WalletPassFlow: the data side of the Wallet pass sheet. Reads the child (`useAthlete`), the
 * caller's passes (`useWalletPasses`) and the family overview for the valid-until date
 * (`useFamily`, the membership's period end), writes with `useIssueWalletPass` and
 * `useRevokeWalletPass`, and hands everything to the props-driven `WalletPassPanel`.
 *
 * The pass code (`token`), the Google save link and the signed Apple file are returned once at issue:
 * the code and link are held in this component's state for the pass on screen only, never logged,
 * stored or put in a query. The issue mutation is a settled mutation the cache would keep for five
 * minutes (the hook takes no `gcTime: 0`, owed to the api package) and `reset()` only detaches this
 * screen's observer, so `dropPassMutations` removes it from the mutation cache the moment its result
 * has been copied out and again when the sheet leaves. A pass is not "on this phone" knowledge: the
 * server only knows it issued one, so the sheet says "issued", never "in Wallet".
 */
import {
  useAthlete,
  useIssueWalletPass,
  useRevokeWalletPass,
  useWalletPasses,
} from "@academorix/api/react";
import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions/locales";
import type { Id } from "@academorix/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Platform } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { QueryState, Screen } from "@/src/components/ui/screen";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { dropPassMutations } from "@/src/functions/pass-secret-cache.function";
import { useToast } from "@/src/functions/toast.function";

import { sweepPassFiles } from "./hand-off";
import { handOffFor, latestPassFor, passLocale, passStateOf } from "./pass-model";
import { WalletPassPanel, type WalletPassPanelState } from "./pass-panel";
import { usePassFacts } from "./use-pass-facts";

/** What was just issued and is still on screen (never stored). */
/** The pass just issued, with its id: Remove revokes this one, not whatever the cached list holds. */
type Held = ({ via: "google"; googleUrl: string } | { via: "in-app"; code: string }) & {
  passId: string;
};

export function WalletPassFlow({ athleteId }: { athleteId: Id<"athlete"> }) {
  const { t } = useI18n();
  const athlete = useAthlete(athleteId);
  const passes = useWalletPasses();
  return (
    <QueryState query={athlete} title={t("mobile.queryState.title.wallet")}>
      {(d) => (
        <QueryState query={passes} title={t("mobile.queryState.title.wallet")}>
          {(list) => (
            <Loaded
              athleteId={athleteId}
              firstName={d.athlete.firstName}
              avatar={d.athlete.avatar}
              sportKey={d.enrollments[0]?.sportKey ?? null}
              items={list.items}
              refresh={() => Promise.all([athlete.refetch(), passes.refetch()])}
            />
          )}
        </QueryState>
      )}
    </QueryState>
  );
}

function Loaded({
  athleteId,
  firstName,
  avatar,
  sportKey,
  items,
  refresh,
}: {
  athleteId: Id<"athlete">;
  firstName: string;
  avatar: unknown;
  sportKey: string | null;
  items: Parameters<typeof latestPassFor>[0];
  refresh: () => Promise<unknown>;
}) {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const issue = useIssueWalletPass();
  const revoke = useRevokeWalletPass();
  const [held, setHeld] = useState<Held | null>(null);
  const [removedHere, setRemovedHere] = useState(false);

  // Leaving removes the one-time result from the mutation cache (not just this observer's view).
  const mutations = useQueryClient().getMutationCache();
  const { reset: resetIssue } = issue;
  useEffect(
    () => () => {
      dropPassMutations(mutations);
      resetIssue();
    },
    [mutations, resetIssue],
  );
  // A pass file left in the cache by an earlier run (the app was closed with the sheet open) goes now.
  useEffect(() => sweepPassFiles(), []);

  const facts = usePassFacts({ id: athleteId, firstName, avatar, sportKey });

  const pass = latestPassFor(items, athleteId);
  const listed = passStateOf(pass);
  const state: WalletPassPanelState = held
    ? held.via === "in-app"
      ? { kind: "in-app", code: held.code }
      : { kind: "ready", via: "google", googleUrl: held.googleUrl }
    : listed === "active" && pass
      ? { kind: "added", issuedOn: pass.createdAt }
      : listed === "revoked"
        ? { kind: "invalid", reason: removedHere ? "removed" : null }
        : { kind: "add" };

  const lang = passLocale(ACADEMORIX_LOCALES.get(locale).catalog);

  const failure = (label: string, e: unknown) => {
    toastFailure(toast, label, e);
  };

  const add = () => {
    issue.mutate(
      { athleteId, locale: lang },
      {
        onSuccess: (res) => {
          const via = handOffFor(res, Platform.OS);
          setRemovedHere(false);
          // The signed Apple file (`res.applePkpassBase64`) is never shared (verdict M15): an "apple"
          // answer shows the in-app code until a PassKit module exists.
          if (via === "google" && res.googleSaveUrl) {
            setHeld({ via: "google", googleUrl: res.googleSaveUrl, passId: res.pass.id });
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
              () => undefined,
            );
          } else {
            setHeld({ via: "in-app", code: res.token, passId: res.pass.id });
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
              () => undefined,
            );
          }
          // Everything needed is copied out: remove the token, link and file from the mutation cache.
          dropPassMutations(mutations);
          resetIssue();
        },
        onError: (e) => failure(t("mobile.walletPass.add.failed"), e),
      },
    );
  };

  const remove = () => {
    // The pass just issued when there is one (the cached list may not have caught up), else the listed one.
    const id = held?.passId ?? pass?.id;
    if (!id) return;
    revoke.mutate(
      { id },
      {
        onSuccess: () => {
          setHeld(null);
          setRemovedHere(true);
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
            () => undefined,
          );
          toast.show({ variant: "success", label: t("mobile.walletPass.remove.done") });
        },
        onError: (e) => failure(t("mobile.walletPass.remove.failed"), e),
      },
    );
  };

  return (
    <Screen testID="walletpass.content" onRefresh={refresh} contentClassName="pt-4">
      <WalletPassPanel
        facts={facts}
        state={state}
        os={Platform.OS}
        busy={issue.isPending || revoke.isPending}
        onAdd={add}
        onRemove={remove}
      />
    </Screen>
  );
}
