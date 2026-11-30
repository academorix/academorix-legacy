import { isApiError, type DemoAccount } from "@academorix/api";
import { useDemoAccounts, useDevSeedSignIn } from "@academorix/api/react";
import { ArrowRight, Wrench } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { OverlaySheet, ResourceDrawer } from "@/components/dashboard/drawer";
import { EmptyState, notify } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

/*
 * Dev tools (R1-07; owner, 26 Nov: on dev, previews and staging too). The seed accounts of a test
 * environment in a drawer opened by a small button on the sign-in page. Picking an account fills
 * in its email; "Sign in now" signs that seed account straight in (`useDevSeedSignIn`,
 * `POST /auth/dev/seed-sign-in`: a normal session, audited as `auth.dev_sign_in`).
 *
 * It exists only in a build whose app env is development, staging or preview: the sign-in route
 * imports this file dynamically behind `__DEV_TOOLS__`, which vite.config.ts defines as `false` in
 * a production build, so that bundle holds neither this code nor its strings
 * (`scripts/__tests__/dev-tools-guard.test.mjs`, `scripts/no-dev-tools-in-prod.mjs`). The server is the
 * gate either way: the seed list and the sign-in answer only on a test environment, behind
 * Cloudflare Access outside a local run, and the sign-in refuses any account that is not a seed
 * account. Nothing here holds an address: the accounts come from the endpoint.
 */
export default function DevTools({
  onPick,
  onSignedIn,
}: {
  /** Fill the sign-in form with this address. */
  onPick: (email: string) => void;
  /** A seed account is signed in (the session cookie is set): open the console. */
  onSignedIn: () => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="flex justify-center">
        <Button
          data-testid="dev-tools-button"
          size="sm"
          variant="ghost"
          onPress={() => setOpen(true)}
        >
          <Wrench aria-hidden className="size-4" />
          {t("console.dev.button")}
        </Button>
      </div>
      <OverlaySheet
        ariaLabel={t("console.dev.title")}
        isOpen={open}
        size="sm"
        onOpenChange={setOpen}
      >
        <DevAccounts
          onPick={(email) => {
            onPick(email);
            setOpen(false);
          }}
          onSignedIn={onSignedIn}
        />
      </OverlaySheet>
    </>
  );
}

function DevAccounts({
  onPick,
  onSignedIn,
}: {
  onPick: (email: string) => void;
  onSignedIn: () => void;
}) {
  const t = useT();
  const demo = useDemoAccounts();
  const signIn = useDevSeedSignIn();
  /** The account being signed in: its button waits, the others ignore presses. */
  const [pending, setPending] = useState<string | null>(null);
  const accounts = (demo.data ?? []).filter((a: DemoAccount) => a.consoleRole);

  const signInNow = (a: DemoAccount) => {
    if (pending) return;
    setPending(a.email);
    signIn.mutate(a.email, {
      // The page loads afresh into the console; the button keeps waiting until it does.
      onSuccess: () => onSignedIn(),
      onError: (e) => {
        setPending(null);
        const known = isApiError(e, "permission_denied")
          ? "console.dev.signInRefused"
          : isApiError(e, "not_found")
            ? "console.dev.signInUnavailable"
            : null;
        if (known) notify.danger(t(known));
        else
          notify.danger(t("console.dev.signInFailed"), {
            description: e instanceof Error ? e.message : undefined,
          });
      },
    });
  };

  return (
    <ResourceDrawer subtitle={t("console.dev.hint")} title={t("console.dev.title")}>
      {accounts.length === 0 ? (
        <EmptyState title={t("console.dev.empty")} why={t("console.dev.emptyBody")} />
      ) : (
        <section aria-labelledby="dev-accounts" className="space-y-2" data-testid="dev-accounts">
          <h3 className="type-label text-muted" id="dev-accounts">
            {t("console.dev.accounts")}
          </h3>
          <ul className="space-y-2">
            {accounts.map((a) => (
              <li key={a.email} className="flex items-stretch gap-2">
                <Button
                  fullWidth
                  className="h-auto min-w-0 justify-between py-3 text-start"
                  isDisabled={pending !== null}
                  variant="tertiary"
                  onPress={() => onPick(a.email)}
                >
                  <span className="min-w-0">
                    <span className="block font-semibold">
                      {a.name}
                      {a.consoleRole ? (
                        <span className="type-small ms-2 font-normal text-muted">
                          {t.dynamic(`console.shell.role.${a.consoleRole}`, a.consoleRole)}
                        </span>
                      ) : null}
                    </span>
                    <span className="type-small block truncate font-normal text-muted" dir="ltr">
                      {a.email}
                    </span>
                  </span>
                  <ArrowRight aria-hidden className="size-4 shrink-0 rtl:-scale-x-100" />
                </Button>
                <Button
                  aria-label={t("console.dev.signInNowAs", { name: a.name })}
                  className="h-auto shrink-0 whitespace-nowrap"
                  data-testid="dev-tools-sign-in"
                  isDisabled={pending !== null && pending !== a.email}
                  isPending={pending === a.email}
                  variant="secondary"
                  onPress={() => signInNow(a)}
                >
                  {t("console.dev.signInNow")}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </ResourceDrawer>
  );
}
