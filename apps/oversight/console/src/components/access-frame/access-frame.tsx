import type { BetaAccess } from "@academorix/oversight-api";
import { useBetaAccess } from "@academorix/oversight-api/react";
import { Envelope } from "@gravity-ui/icons";
import type { ReactNode } from "react";

import { EnvironmentStrip } from "@/components/environment-strip/environment-strip";
import { Loading, LoadError } from "@/components/kit/kit";
import { PoweredBy } from "@/components/powered-by/powered-by";
import { LanguageMenu, ThemeToggle } from "@/components/preferences/preferences";
import { useI18n } from "@/components/i18n/i18n";
import { isDemo } from "@/functions/mode.function";

/*
 * The frame of the request-access pages and of the demo host's page (design canvas, boards CcBetaAccess and
 * CcBetaRequest): two panels. The brand panel says this is Academorix Oversight, by invitation, with the
 * address the page is on and where its data is held; the other panel is the page's own content. It stays in
 * Academorix's own look: the page is Academorix's, not an authority's.
 */

/** Loads what the frame says (the region, the demo's addresses) and draws the page once it is there. */
export function WithAccess({ children }: { children: (access: BetaAccess) => ReactNode }) {
  const access = useBetaAccess();
  if (access.data) return <>{children(access.data)}</>;
  return (
    <div className="flex min-h-screen flex-col">
      <EnvironmentStrip />
      <div className="mx-auto w-full max-w-xl flex-1 px-6 py-16">
        {access.isError ? (
          <LoadError error={access.error} onRetry={() => void access.refetch()} />
        ) : (
          <Loading rows={4} />
        )}
      </div>
    </div>
  );
}

export function AccessFrame({
  access,
  host,
  children,
}: {
  access: BetaAccess;
  /** Which address the page is on: the request pages' own, or the demo host (demo builds only). */
  host: "request" | "demo";
  children: ReactNode;
}) {
  const { t, text } = useI18n();
  // The demo names its two sample addresses; a real build names the host the page is served on.
  const address = isDemo && host === "demo" ? access.hosts.demo : window.location.host;
  return (
    <div className="flex min-h-screen flex-col">
      <EnvironmentStrip />
      <div className="grid flex-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <aside className="flex flex-col justify-between gap-10 bg-accent p-8 text-accent-foreground sm:p-12">
          <div className="space-y-3">
            <p className="text-lg font-semibold">{t("oversight.requestAccess.frame.brand")}</p>
            <p className="inline-flex items-center gap-2 text-sm font-semibold">
              <Envelope aria-hidden className="size-4" />
              {t("oversight.requestAccess.frame.byInvitation")}
            </p>
          </div>
          <div className="max-w-md space-y-4">
            <p className="type-page-title text-4xl">{t("oversight.requestAccess.frame.product")}</p>
            <p className="text-lg opacity-90">{t("oversight.requestAccess.frame.pitch")}</p>
          </div>
          <p className="text-sm opacity-90">
            <span dir="ltr">{address}</span>
            {" · "}
            {t("oversight.requestAccess.frame.region", { region: text(access.dataRegion) })}
          </p>
        </aside>
        <main className="flex flex-col p-6 sm:p-10">
          <div className="flex items-center justify-end gap-1">
            <ThemeToggle />
            <LanguageMenu />
          </div>
          <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 py-8">
            {children}
          </div>
          <PoweredBy className="justify-center" />
        </main>
      </div>
    </div>
  );
}
