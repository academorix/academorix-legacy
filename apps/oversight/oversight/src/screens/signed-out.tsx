import { ArrowRightToSquare } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useSearchParams } from "react-router";

import { EnvironmentStrip } from "@/components/environment-strip/environment-strip";
import { PoweredBy } from "@/components/powered-by/powered-by";
import { LanguageMenu, ThemeToggle } from "@/components/preferences/preferences";
import { useT } from "@/components/i18n/i18n";
import { signInStartUrl } from "@/functions/signin-url.function";

/*
 * Where a sign-out lands, and where the Worker sends a sign-in that did not finish (`/signed-out?why=`):
 * `state` (no cookie, or a state that is not the browser's), `link` (the one-time code expired, was
 * already used or did not match). It never starts the sign-in again by itself: the person presses.
 */
export function SignedOutScreen() {
  const t = useT();
  const [params] = useSearchParams();
  const why = params.get("why");
  const kind = why === "state" || why === "link" ? why : "out";
  return (
    <div className="flex min-h-screen flex-col">
      <EnvironmentStrip />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col p-6 sm:p-10">
        <div className="flex items-center justify-end gap-1">
          <ThemeToggle />
          <LanguageMenu />
        </div>
        <div className="flex flex-1 flex-col justify-center gap-4 py-8" data-signed-out={kind}>
          <h1 className="type-page-title">
            {kind === "out"
              ? t("oversight.auth.signedOut.title")
              : t(`oversight.auth.signedOut.${kind}.title`)}
          </h1>
          <p className="text-muted">
            {kind === "out"
              ? t("oversight.auth.signedOut.body")
              : t(`oversight.auth.signedOut.${kind}.body`)}
          </p>
          <div>
            <Button
              size="lg"
              variant="primary"
              onPress={() => window.location.assign(signInStartUrl("/"))}
            >
              <ArrowRightToSquare aria-hidden className="size-4 rtl:-scale-x-100" />
              {t("oversight.auth.signedOut.cta")}
            </Button>
          </div>
        </div>
        <PoweredBy className="justify-center" />
      </main>
    </div>
  );
}
