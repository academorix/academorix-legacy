/*
 * WalletPassFlow: the data side of the Wallet pass sheet. Reads the child (`useAthlete`), the
 * caller's passes (`useWalletPasses`) and the family overview for the valid-until date
 * (`useFamily`, the membership's period end), writes with `useIssueWalletPass` and
 * `useRevokeWalletPass`, and hands everything to the props-driven `WalletPassPanel`.
 *
 * The pass code (`token`) is returned once at issue: it is held in this component's state for the
 * in-app pass only, never logged, stored or put in a query, and the mutation is reset the moment
 * its result has been used and when the sheet leaves. A pass is not "on this phone" knowledge: the
 * server only knows it issued one, so the sheet says "issued", never "in Wallet".
 */
import {
  useAthlete,
  useIssueWalletPass,
  useRevokeWalletPass,
  useWalletPasses,
} from "@academorix/api/react";
import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions";
import type { Id } from "@academorix/domain";
import { useEffect, useState } from "react";
import { Platform } from "react-native";

import { QueryState, Screen } from "@/components/ui/screen";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

import { openApplePass, sweepPassFiles } from "./hand-off";
import { handOffFor, latestPassFor, passLocale, passStateOf } from "./pass-model";
import { WalletPassPanel, type WalletPassPanelState } from "./pass-panel";
import { usePassFacts } from "./use-pass-facts";

/** What was just issued and is still on screen (never stored). */
type Held =
  | { via: "apple" }
  | { via: "google"; googleUrl: string }
  | { via: "in-app"; code: string };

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

  // Leaving drops the one-time result from the mutation cache too.
  const { reset: resetIssue } = issue;
  useEffect(() => () => resetIssue(), [resetIssue]);
  // A pass file left in the cache by an earlier run (the app was closed with the sheet open) goes now.
  useEffect(() => sweepPassFiles(), []);

  const facts = usePassFacts({ id: athleteId, firstName, avatar, sportKey });

  const pass = latestPassFor(items, athleteId);
  const listed = passStateOf(pass);
  const state: WalletPassPanelState = held
    ? held.via === "in-app"
      ? { kind: "in-app", code: held.code }
      : held.via === "google"
        ? { kind: "ready", via: "google", googleUrl: held.googleUrl }
        : { kind: "ready", via: "apple" }
    : listed === "active" && pass
      ? { kind: "added", issuedOn: pass.createdAt }
      : listed === "revoked"
        ? { kind: "invalid", reason: removedHere ? "removed" : null }
        : { kind: "add" };

  const lang = passLocale(ACADEMORIX_LOCALES.get(locale).catalog);

  const failure = (label: string, e: unknown) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
    toast.show({
      variant: "danger",
      label,
      description: e instanceof Error ? e.message : undefined,
    });
  };

  const add = () => {
    issue.mutate(
      { athleteId, locale: lang },
      {
        onSuccess: (res) => {
          const via = handOffFor(res, Platform.OS);
          setRemovedHere(false);
          if (via === "apple" && res.applePkpassBase64) {
            setHeld({ via: "apple" });
            openApplePass(res.applePkpassBase64, "academorix-pass")
              .then((used) => {
                if (used)
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
                    () => undefined,
                  );
              })
              .catch((e: unknown) => failure(t("mobile.walletPass.add.handOffFailed"), e));
          } else if (via === "google" && res.googleSaveUrl) {
            setHeld({ via: "google", googleUrl: res.googleSaveUrl });
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
              () => undefined,
            );
          } else {
            setHeld({ via: "in-app", code: res.token });
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
              () => undefined,
            );
          }
          // Everything needed is copied out: drop the token from the mutation cache.
          resetIssue();
        },
        onError: (e) => failure(t("mobile.walletPass.add.failed"), e),
      },
    );
  };

  const remove = () => {
    if (!pass) return;
    revoke.mutate(
      { id: pass.id },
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
