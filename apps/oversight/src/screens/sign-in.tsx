import type { SignInContext } from "@academorix/oversight-api";
import { useStartSignIn } from "@academorix/oversight-api/react";
import { ArrowRightToSquare, ShieldCheck } from "@gravity-ui/icons";
import { Alert, Button } from "@heroui/react";

import { BetaStrip } from "@/components/beta-strip";
import { InitialsTile } from "@/components/kit";
import { PoweredBy } from "@/components/powered-by";
import { LanguageMenu, ThemeToggle } from "@/components/preferences";
import { useI18n } from "@/lib/i18n";

/*
 * The authority's own sign-in (design canvas, board CcSignIn): two panels. The brand panel says
 * whose Oversight this is; the form panel has one button per sign-in method of the authority's
 * profile. Oversight has no passwords: the official signs in on the authority's own page and
 * comes back. In this beta the button signs the sample official in.
 */
export function SignInScreen({ context }: { context: SignInContext }) {
  const { t, text } = useI18n();
  const start = useStartSignIn();
  const { authority, profile } = context;
  const product = t("oversight.shell.product", { authority: authority.shortName });

  const signIn = (method: string) =>
    start.mutate(
      { method },
      {
        onSuccess: ({ redirectUrl }) => {
          // A real server sends the official to the authority's sign-in page.
          if (redirectUrl) window.location.assign(redirectUrl);
        },
      },
    );

  return (
    <div className="flex min-h-screen flex-col">
      {context.environment === "beta" ? <BetaStrip /> : null}
      <div className="grid flex-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <aside className="flex flex-col justify-between gap-10 bg-accent p-8 text-accent-foreground sm:p-12">
          <div className="flex items-center gap-3">
            <span
              aria-hidden
              className="inline-grid size-12 shrink-0 place-items-center rounded-md bg-accent-foreground text-base font-semibold tracking-wide text-accent"
            >
              {authority.brand.markInitials}
            </span>
            <div className="min-w-0 leading-tight">
              <p className="font-semibold">{authority.shortName}</p>
              <p className="text-sm opacity-90">{text(authority.name)}</p>
            </div>
          </div>
          <div className="max-w-md space-y-4">
            <p className="type-page-title text-4xl">{product}</p>
            <p className="text-lg opacity-90">
              {t("oversight.signIn.pitch", { authority: authority.shortName })}
            </p>
          </div>
          <p className="text-sm opacity-90" dir="ltr">
            {authority.hosts.officials}
          </p>
        </aside>

        <main className="flex flex-col p-6 sm:p-10">
          <div className="flex items-center justify-end gap-1">
            <ThemeToggle />
            <LanguageMenu />
          </div>
          <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 py-8">
            <div className="space-y-2">
              <h1 className="type-page-title">{t("oversight.signIn.title", { product })}</h1>
              <p className="text-muted">
                {t("oversight.signIn.who", { authority: authority.shortName })}
              </p>
            </div>

            {start.isError ? (
              <Alert status="danger">
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Title>{t("oversight.signIn.failed.title")}</Alert.Title>
                  <Alert.Description>{t("oversight.signIn.failed.body")}</Alert.Description>
                </Alert.Content>
              </Alert>
            ) : null}

            <div className="space-y-3">
              {profile.signInMethods.map((method, i) => (
                <Button
                  key={method.key}
                  fullWidth
                  isPending={start.isPending}
                  size="lg"
                  variant={i === 0 ? "primary" : "secondary"}
                  onPress={() => signIn(method.key)}
                >
                  <ArrowRightToSquare aria-hidden className="size-4 rtl:-scale-x-100" />
                  {t("oversight.signIn.continueWith", { method: text(method.label) })}
                </Button>
              ))}
              <p className="text-sm text-muted">
                {t("oversight.signIn.how", { authority: authority.shortName })}
              </p>
            </div>

            <p className="flex items-start gap-2 text-sm text-muted">
              <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
              {t("oversight.signIn.recorded")}
            </p>
            <div className="flex items-start gap-2 rounded-md bg-surface-secondary p-3 text-sm">
              <InitialsTile initials="i" size="sm" />
              <p>{t("oversight.signIn.betaNote")}</p>
            </div>
          </div>
          <PoweredBy className="justify-center" />
        </main>
      </div>
    </div>
  );
}
