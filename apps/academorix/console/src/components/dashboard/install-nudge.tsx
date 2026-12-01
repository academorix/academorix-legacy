import { ArrowDownToSquare, Xmark } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";
import { useLocation } from "react-router";

import { isPhoneBrowser } from "@/functions/app-promo.function";
import { isDesktop } from "@/functions/desktop-env.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  dismissNudge,
  iosAddToHomeScreen,
  nudgeDue,
  promptInstall,
  readNudge,
  useCanInstall,
} from "@/functions/install-prompt.function";

/*
 * A quiet "install the console" card (launch feedback #32): from the second dashboard visit,
 * never during onboarding, never in the desktop app or an installed copy. Chromium offers the
 * browser's install dialog; iPhone / iPad Safari shows the Share → Add to Home Screen steps.
 * Dismissed, it stays away for 30 days (this browser only). A phone's browser gets the native
 * app's banner instead (`AppBanner`), never both.
 */
export function InstallNudge() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const canInstall = useCanInstall();
  const [due, setDue] = useState(() => nudgeDue(readNudge(), Date.now()));
  const [ios] = useState(() => iosAddToHomeScreen());
  if (
    !due ||
    isDesktop() ||
    isPhoneBrowser() ||
    pathname.startsWith("/onboarding") ||
    (!canInstall && !ios)
  )
    return null;
  const close = () => {
    dismissNudge();
    setDue(false);
  };
  return (
    <aside
      aria-label={t("console.installNudge.label")}
      className="fixed inset-x-4 bottom-4 z-40 rounded-surface border border-separator bg-overlay p-4 shadow-overlay motion-overlay sm:inset-x-auto sm:end-4 sm:w-80"
    >
      <div className="flex items-start gap-3">
        <ArrowDownToSquare aria-hidden className="mt-0.5 size-5 shrink-0 text-accent" />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="type-small font-semibold">{t("console.installNudge.title")}</p>
          <p className="type-small text-muted">
            {canInstall ? t("console.installNudge.body") : t("console.installNudge.iosSteps")}
          </p>
        </div>
        <Button
          isIconOnly
          aria-label={t("console.installNudge.dismiss")}
          size="sm"
          variant="ghost"
          onPress={close}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
      </div>
      {canInstall ? (
        <div className="mt-3 flex justify-end">
          <Button
            size="sm"
            onPress={() =>
              void promptInstall().then((outcome) => outcome === "dismissed" && close())
            }
          >
            {t("console.installNudge.install")}
          </Button>
        </div>
      ) : null}
    </aside>
  );
}
